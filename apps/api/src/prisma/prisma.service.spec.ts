import type { AppConfig } from '../config/app-config';
import { PrismaClient } from '../generated/prisma/client';
import { PrismaService } from './prisma.service';

describe('PrismaService', () => {
  it('connects on module init and disconnects on module destroy', async () => {
    const connect = jest
      .spyOn(PrismaClient.prototype, '$connect')
      .mockResolvedValue(undefined as never);
    const disconnect = jest
      .spyOn(PrismaClient.prototype, '$disconnect')
      .mockResolvedValue(undefined as never);
    const config = {
      env: { DATABASE_URL: 'postgresql://user:pass@localhost:5432/unused' },
    } as unknown as AppConfig;
    const service = new PrismaService(config);

    await service.onModuleInit();
    expect(connect).toHaveBeenCalledTimes(1);

    await service.onModuleDestroy();
    expect(disconnect).toHaveBeenCalledTimes(1);

    connect.mockRestore();
    disconnect.mockRestore();
  });
});
