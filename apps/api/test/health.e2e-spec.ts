import request from 'supertest';
import { healthOkDtoSchema } from '@taskflow/shared';
import { createTestApp, type TestApp } from './helpers';

describe('GET /health', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(() => t.close());

  it('is public and reports ok with the database ping and the version', async () => {
    const res = await t.get('/health').expect(200);
    expect(healthOkDtoSchema.parse(res.body)).toEqual({
      status: 'ok',
      db: 'ok',
      version: expect.any(String),
    });
  });

  it('answers 503 { status: "error", db: "down" } when the database is unreachable', async () => {
    const failing = jest
      .spyOn(t.prisma, '$queryRaw')
      .mockRejectedValueOnce(new Error('connection refused'));
    const res = await t.get('/health').expect(503);
    expect(res.body).toEqual({ status: 'error', db: 'down' });
    failing.mockRestore();
  });

  it('is served under the /api/v1 prefix only', async () => {
    await request(t.server).get('/health').expect(404);
  });
});
