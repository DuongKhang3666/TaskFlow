import { type AddressInfo, createServer, type Socket } from 'node:net';

export interface ReceivedMail {
  /** Envelope recipients (`RCPT TO`). */
  to: string[];
  /** Raw header block, folded lines joined. */
  headers: string;
  /** Decoded `Subject`. */
  subject: string;
  /** Every body part with its transfer encoding removed. */
  content: string;
}

export interface SmtpSink {
  port: number;
  mails: ReceivedMail[];
  /** While true every recipient is refused with `550`. */
  refuseRecipients: boolean;
  close(): Promise<void>;
}

/**
 * A minimal in-process SMTP server that accepts everything and keeps it, so the mail tests cover
 * the real nodemailer pool without Mailpit or any network access.
 */
export async function startSmtpSink(): Promise<SmtpSink> {
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => undefined);
    serve(socket, sink);
  });
  const sink: SmtpSink = {
    port: 0,
    mails: [],
    refuseRecipients: false,
    close: () =>
      new Promise((resolve) => {
        for (const socket of sockets) {
          socket.destroy();
        }
        server.close(() => resolve());
      }),
  };
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  sink.port = (server.address() as AddressInfo).port;
  return sink;
}

function serve(socket: Socket, sink: SmtpSink): void {
  let buffer = '';
  let inData = false;
  let to: string[] = [];
  const reply = (line: string) => socket.write(`${line}\r\n`);
  reply('220 sink ESMTP');
  socket.setEncoding('latin1');
  socket.on('data', (chunk: string) => {
    buffer += chunk;
    for (;;) {
      const end = buffer.indexOf(inData ? '\r\n.\r\n' : '\r\n');
      if (end === -1) {
        return;
      }
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + (inData ? 5 : 2));
      if (inData) {
        inData = false;
        sink.mails.push(parse(to, block));
        reply('250 stored');
        continue;
      }
      const command = block.toUpperCase();
      if (command.startsWith('MAIL FROM')) {
        to = [];
        reply('250 ok');
      } else if (command.startsWith('RCPT TO')) {
        const address = /<([^>]*)>/.exec(block)?.[1] ?? '';
        if (sink.refuseRecipients) {
          reply(`550 <${address}> unknown user`);
        } else {
          to.push(address);
          reply('250 ok');
        }
      } else if (command === 'DATA') {
        inData = true;
        reply('354 go ahead');
      } else if (command === 'QUIT') {
        reply('221 bye');
        socket.end();
      } else {
        reply('250 sink');
      }
    }
  });
}

function parse(to: string[], raw: string): ReceivedMail {
  const split = raw.indexOf('\r\n\r\n');
  const headers = raw.slice(0, split).replace(/\r\n[ \t]+/g, ' ');
  const boundary = /boundary="([^"]+)"/.exec(headers)?.[1];
  const parts = boundary ? raw.slice(split).split(`--${boundary}`).slice(1, -1) : [raw];
  const subject = /^Subject: (.*)$/im.exec(headers)?.[1] ?? '';
  return {
    to,
    headers,
    subject: decodeWords(subject),
    content: parts.map(decodePart).join('\n'),
  };
}

function decodeQuoted(value: string): string {
  return value.replace(/=([0-9A-F]{2})/g, (_match, hex: string) =>
    String.fromCharCode(parseInt(hex, 16)),
  );
}

/** RFC 2047 encoded words (`=?UTF-8?Q?...?=`), as nodemailer writes them. */
function decodeWords(value: string): string {
  return value
    .replace(/\?= +=\?/g, '?==?')
    .replace(/=\?UTF-8\?([QB])\?([^?]*)\?=/gi, (_match, kind: string, text: string) =>
      kind.toUpperCase() === 'B'
        ? Buffer.from(text, 'base64').toString('utf8')
        : Buffer.from(decodeQuoted(text.replaceAll('_', ' ')), 'latin1').toString('utf8'),
    );
}

function decodePart(part: string): string {
  const split = part.indexOf('\r\n\r\n');
  const encoding = /content-transfer-encoding: *([\w-]+)/i.exec(part.slice(0, split))?.[1];
  // Undo SMTP dot-stuffing first.
  const body = part.slice(split + 4).replace(/^\.\./gm, '.');
  if (encoding?.toLowerCase() === 'base64') {
    return Buffer.from(body, 'base64').toString('utf8');
  }
  if (encoding?.toLowerCase() === 'quoted-printable') {
    return Buffer.from(decodeQuoted(body.replace(/=\r\n/g, '')), 'latin1').toString('utf8');
  }
  return Buffer.from(body, 'latin1').toString('utf8');
}
