import { Injectable } from '@nestjs/common';
import { createTransport } from 'nodemailer';
import { AppConfig } from '../config/app-config';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

const SMTPS_PORT = 465;

/**
 * SMTP connection pool of nodemailer (`SMTP_HOST`, `SMTP_PORT`, `MAIL_FROM`). It exists only with
 * `MAIL_ENABLED=true` and connects on the first mail. Short timeouts: a dead server must not keep
 * messages, which hold personal data, in memory for minutes.
 */
@Injectable()
export class MailTransport {
  private readonly from: string;
  private readonly pool: ReturnType<typeof createPool> | null;

  constructor({ env, features }: AppConfig) {
    this.from = env.MAIL_FROM;
    this.pool = features.mailEnabled ? createPool(env.SMTP_HOST, env.SMTP_PORT) : null;
  }

  get enabled(): boolean {
    return this.pool !== null;
  }

  /** Rejects when the server refused the message or could not be reached. */
  async send(message: MailMessage): Promise<void> {
    await this.pool?.sendMail({
      from: this.from,
      // An object, so the address is never parsed as a list of recipients.
      to: { name: '', address: message.to },
      subject: message.subject,
      text: message.text,
      html: message.html,
      headers: { 'Auto-Submitted': 'auto-generated' },
    });
  }

  close(): void {
    this.pool?.close();
  }
}

function createPool(host: string, port: number) {
  return createTransport({
    pool: true,
    host,
    port,
    secure: port === SMTPS_PORT,
    maxConnections: 3,
    maxRequeues: 1,
    connectionTimeout: 5_000,
    greetingTimeout: 5_000,
    socketTimeout: 10_000,
    // Bodies are strings built here: never let one be read as a path or a URL.
    disableFileAccess: true,
    disableUrlAccess: true,
  });
}
