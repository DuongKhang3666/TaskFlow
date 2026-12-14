import { v2 as cloudinary } from 'cloudinary';
import type { AppConfig } from '../config/app-config';
import { CloudinaryService } from './cloudinary.service';

jest.mock('cloudinary', () => ({
  v2: {
    config: jest.fn(),
    uploader: { upload_stream: jest.fn(), destroy: jest.fn() },
  },
}));

const sdk = cloudinary as unknown as {
  config: jest.Mock;
  uploader: { upload_stream: jest.Mock; destroy: jest.Mock };
};

function makeService(enabled: boolean): CloudinaryService {
  const config = {
    features: { attachmentsEnabled: enabled },
    env: {
      CLOUDINARY_CLOUD_NAME: 'cloud',
      CLOUDINARY_API_KEY: 'key',
      CLOUDINARY_API_SECRET: 'secret',
      CLOUDINARY_FOLDER: 'taskflow-test',
    },
  } as unknown as AppConfig;
  return new CloudinaryService(config);
}

const OPTIONS = {
  folder: 'taskflow-test/ws/card',
  publicId: 'abc',
  resourceType: 'image',
} as const;

describe('CloudinaryService', () => {
  beforeEach(() => jest.clearAllMocks());

  it('configures the SDK only when attachments are enabled and exposes the config', () => {
    const disabled = makeService(false);
    expect(sdk.config).not.toHaveBeenCalled();
    expect(disabled.enabled).toBe(false);

    const enabled = makeService(true);
    expect(sdk.config).toHaveBeenCalledWith({
      cloud_name: 'cloud',
      api_key: 'key',
      api_secret: 'secret',
      secure: true,
    });
    expect(enabled.enabled).toBe(true);
    expect(enabled.folder).toBe('taskflow-test');
  });

  describe('upload', () => {
    function stubUpload(error: { message: string } | Error | null, result?: object): jest.Mock {
      const end = jest.fn();
      sdk.uploader.upload_stream.mockImplementation(
        (_options: object, callback: (e: unknown, r?: object) => void) => {
          end.mockImplementation(() => callback(error, result));
          return { end };
        },
      );
      return end;
    }

    it('streams the buffer with a non-guessable public id and maps the result', async () => {
      const end = stubUpload(null, {
        public_id: 'taskflow-test/ws/card/abc',
        secure_url: 'https://res.cloudinary.com/cloud/image/upload/abc',
        bytes: 4,
      });
      const buffer = Buffer.from('png!');

      await expect(makeService(true).upload(buffer, OPTIONS)).resolves.toEqual({
        publicId: 'taskflow-test/ws/card/abc',
        secureUrl: 'https://res.cloudinary.com/cloud/image/upload/abc',
        resourceType: 'image',
        bytes: 4,
      });
      expect(sdk.uploader.upload_stream).toHaveBeenCalledWith(
        expect.objectContaining({
          folder: OPTIONS.folder,
          public_id: 'abc',
          resource_type: 'image',
          overwrite: false,
          use_filename: false,
          unique_filename: false,
        }),
        expect.any(Function),
      );
      expect(end).toHaveBeenCalledWith(buffer);
    });

    it('rejects with the SDK error, wrapping plain error objects', async () => {
      stubUpload(new Error('boom'));
      await expect(makeService(true).upload(Buffer.alloc(1), OPTIONS)).rejects.toThrow('boom');

      stubUpload({ message: 'bad credentials' });
      await expect(makeService(true).upload(Buffer.alloc(1), OPTIONS)).rejects.toThrow(
        'bad credentials',
      );
    });

    it('rejects when the SDK returns neither an error nor a result', async () => {
      stubUpload(null, undefined);
      await expect(makeService(true).upload(Buffer.alloc(1), OPTIONS)).rejects.toThrow(
        'Upload failed',
      );
    });
  });

  describe('destroy', () => {
    it.each(['ok', 'not found'])('treats "%s" as success', async (result) => {
      sdk.uploader.destroy.mockResolvedValue({ result });
      await expect(makeService(true).destroy('id', 'raw')).resolves.toBeUndefined();
      expect(sdk.uploader.destroy).toHaveBeenCalledWith('id', {
        resource_type: 'raw',
        invalidate: true,
      });
    });

    it('throws on any other result so the caller can log or retry', async () => {
      sdk.uploader.destroy.mockResolvedValue({ result: 'error' });
      await expect(makeService(true).destroy('id', 'image')).rejects.toThrow(
        'Cloudinary destroy failed: error',
      );
    });
  });
});
