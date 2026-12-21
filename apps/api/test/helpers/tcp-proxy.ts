import { type AddressInfo, connect, createServer, type Socket } from 'node:net';

export interface TcpProxy {
  port: number;
  /** Drops every connection and refuses new ones: the server "goes down". */
  cut(): void;
  restore(): void;
  /** Keeps connections open but forwards nothing: the server "hangs". */
  freeze(on: boolean): void;
  close(): Promise<void>;
}

/** Forwards a local port to host:port, so a test can break one app's connection to Redis. */
export async function startTcpProxy(host: string, port: number): Promise<TcpProxy> {
  const sockets = new Set<Socket>();
  let down = false;
  const dropAll = () => {
    for (const socket of sockets) {
      socket.destroy();
    }
  };
  const track = (socket: Socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => undefined);
  };
  const server = createServer((client) => {
    track(client);
    if (down) {
      client.destroy();
      return;
    }
    const upstream = connect({ host, port });
    track(upstream);
    client.pipe(upstream).pipe(client);
    client.on('close', () => upstream.destroy());
    upstream.on('close', () => client.destroy());
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    port: (server.address() as AddressInfo).port,
    cut: () => {
      down = true;
      dropAll();
    },
    restore: () => {
      down = false;
    },
    freeze: (on) => {
      for (const socket of sockets) {
        if (on) {
          socket.pause();
        } else {
          socket.resume();
        }
      }
    },
    close: () =>
      new Promise((resolve) => {
        dropAll();
        server.close(() => resolve());
      }),
  };
}
