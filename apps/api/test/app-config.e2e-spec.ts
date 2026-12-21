import { ALLOWED_MIME_TYPES, appConfigDtoSchema, LOCALES } from '@taskflow/shared';
import { createTestApp, type TestApp } from './helpers';

describe('GET /config', () => {
  let t: TestApp | undefined;

  afterEach(async () => {
    await t?.close();
    t = undefined;
  });

  it('is public and reflects an environment without optional integrations', async () => {
    t = await createTestApp();
    const res = await t.get('/config').expect(200);
    expect(appConfigDtoSchema.parse(res.body)).toEqual({
      googleOAuthEnabled: false,
      attachmentsEnabled: false,
      demoMode: false,
      mailEnabled: false,
      uploadMaxBytes: 10 * 1024 * 1024,
      allowedMimeTypes: [...ALLOWED_MIME_TYPES],
      locales: [...LOCALES],
    });
  });

  it('turns every feature on when its environment variables are set', async () => {
    t = await createTestApp({
      env: {
        GOOGLE_CLIENT_ID: 'fake-client-id',
        GOOGLE_CLIENT_SECRET: 'fake-client-secret',
        GOOGLE_CALLBACK_URL: 'http://localhost:3000/api/v1/auth/google/callback',
        CLOUDINARY_CLOUD_NAME: 'fake-cloud',
        CLOUDINARY_API_KEY: 'fake-key',
        CLOUDINARY_API_SECRET: 'fake-secret',
        DEMO_MODE: 'true',
        UPLOAD_MAX_BYTES: '1048576',
      },
    });
    const res = await t.get('/config').expect(200);
    expect(res.body).toMatchObject({
      googleOAuthEnabled: true,
      attachmentsEnabled: true,
      demoMode: true,
      uploadMaxBytes: 1_048_576,
    });
  });

  it('keeps a feature off when its credentials are only partly configured', async () => {
    t = await createTestApp({
      env: { GOOGLE_CLIENT_ID: 'fake-client-id', CLOUDINARY_CLOUD_NAME: 'fake-cloud' },
    });
    const res = await t.get('/config').expect(200);
    expect(res.body).toMatchObject({ googleOAuthEnabled: false, attachmentsEnabled: false });
  });
});
