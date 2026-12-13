import { ErrorCode, type Role } from '@taskflow/shared';
import { AccessService } from '../access/access.service';
import type { MutationContext } from '../common/decorators/mutation-context';
import { AppError } from '../common/errors/app-error';
import type { DomainEvents } from '../events/domain-events.service';
import type { PrismaService } from '../prisma/prisma.service';
import { AttachmentsService, decodeFileName } from './attachments.service';
import type { CloudinaryService } from './cloudinary.service';

const WS = '22222222-2222-4222-8222-222222222222';
const BOARD = '33333333-3333-4333-8333-333333333333';
const CARD = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const ATT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ACTOR = '11111111-1111-4111-8111-111111111111';
const OTHER = '55555555-5555-4555-8555-555555555555';
const CTX: MutationContext = { actorId: ACTOR, clientMutationId: null, requestId: 'req-1' };
const T0 = new Date('2026-12-01T08:00:00.000Z');

const PNG = {
  originalname: 'cat.png',
  mimetype: 'image/png',
  size: 4,
  buffer: Buffer.from('png!'),
};

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: ATT,
    cardId: CARD,
    fileName: 'cat.png',
    mimeType: 'image/png',
    sizeBytes: 4,
    url: 'https://res.cloudinary.com/demo/image/upload/v1/tf/abc',
    resourceType: 'image',
    createdAt: T0,
    uploadedBy: { id: ACTOR, name: 'An', avatarUrl: null },
    ...overrides,
  };
}

function setup(role: Role = 'MEMBER', enabled = true, uploadedById: string | null = ACTOR) {
  const prisma = {
    card: {
      findUnique: jest.fn().mockResolvedValue({
        id: CARD,
        title: 'Card',
        listId: 'l1',
        createdById: ACTOR,
        assignees: [{ userId: OTHER }],
      }),
    },
    attachment: {
      create: jest.fn().mockResolvedValue(row()),
      delete: jest
        .fn()
        .mockResolvedValue({ cardId: CARD, publicId: 'tf/abc', resourceType: 'image' }),
    },
  };
  const scope = { userId: ACTOR, workspaceId: WS, boardId: BOARD, role };
  const accessReal = new AccessService(prisma as unknown as PrismaService);
  const access = Object.assign(accessReal, {
    forCard: jest.fn().mockResolvedValue({ ...scope, cardId: CARD }),
    forAttachment: jest
      .fn()
      .mockResolvedValue({ ...scope, attachmentId: ATT, cardId: CARD, uploadedById }),
  }) as unknown as AccessService;
  const events = { emit: jest.fn() };
  const cloudinary = {
    enabled,
    folder: 'taskflow-test',
    upload: jest.fn().mockResolvedValue({
      publicId: 'taskflow-test/ws/card/abc',
      secureUrl: 'https://res.cloudinary.com/demo/image/upload/v1/tf/abc',
      resourceType: 'image',
      bytes: 4,
    }),
    destroy: jest.fn().mockResolvedValue(undefined),
  };
  const service = new AttachmentsService(
    prisma as unknown as PrismaService,
    access,
    events as unknown as DomainEvents,
    cloudinary as unknown as CloudinaryService,
  );
  return { service, prisma, events, cloudinary };
}

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    return error instanceof AppError ? error.code : `OTHER:${String(error)}`;
  }
  return 'NO_ERROR';
}

describe('AttachmentsService.upload', () => {
  it('uploads, stores the row, and emits attachment.created', async () => {
    const { service, prisma, events, cloudinary } = setup();
    const dto = await service.upload(CTX, CARD, PNG);

    expect(cloudinary.upload).toHaveBeenCalledWith(
      PNG.buffer,
      expect.objectContaining({
        folder: `taskflow-test/${WS}/${CARD}`,
        resourceType: 'image',
        publicId: expect.stringMatching(/^[0-9a-f]{32}$/),
      }),
    );
    expect(prisma.attachment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          cardId: CARD,
          uploadedById: ACTOR,
          fileName: 'cat.png',
          publicId: 'taskflow-test/ws/card/abc',
        }),
      }),
    );
    expect(dto.thumbnailUrl).toContain('c_fill,w_320,h_180');
    expect(events.emit).toHaveBeenCalledWith(
      'attachment.created',
      expect.objectContaining({
        workspaceId: WS,
        boardId: BOARD,
        attachment: dto,
        card: expect.objectContaining({ id: CARD, assigneeIds: [OTHER] }),
      }),
    );
  });

  it('stores non-images as raw assets and keeps the extension in the public id', async () => {
    const { service, cloudinary } = setup();
    await service.upload(CTX, CARD, {
      originalname: 'Report.PDF',
      mimetype: 'application/pdf',
      size: 5,
      buffer: Buffer.from('%PDF-'),
    });
    expect(cloudinary.upload).toHaveBeenCalledWith(
      expect.any(Buffer),
      expect.objectContaining({
        resourceType: 'raw',
        publicId: expect.stringMatching(/^[0-9a-f]{32}\.pdf$/),
      }),
    );
  });

  it('answers 503 FEATURE_DISABLED before anything else when Cloudinary is not configured', async () => {
    const { service, cloudinary } = setup('MEMBER', false);
    expect(await codeOf(service.upload(CTX, CARD, PNG))).toBe(ErrorCode.FEATURE_DISABLED);
    expect(cloudinary.upload).not.toHaveBeenCalled();
  });

  it('rejects a missing or empty file with 400', async () => {
    const { service } = setup();
    expect(await codeOf(service.upload(CTX, CARD, undefined))).toBe(ErrorCode.BAD_REQUEST);
    expect(await codeOf(service.upload(CTX, CARD, { ...PNG, size: 0 }))).toBe(
      ErrorCode.BAD_REQUEST,
    );
  });

  it.each([
    ['malware.exe', 'application/x-msdownload'],
    ['cat.png', 'application/x-msdownload'],
    ['malware.exe', 'image/png'],
    ['cat', 'image/png'],
  ])('rejects %s (%s) with 415', async (originalname, mimetype) => {
    const { service, cloudinary } = setup();
    const code = await codeOf(service.upload(CTX, CARD, { ...PNG, originalname, mimetype }));
    expect(code).toBe(ErrorCode.UNSUPPORTED_FILE_TYPE);
    expect(cloudinary.upload).not.toHaveBeenCalled();
  });

  it('answers 502 UPLOAD_FAILED and writes no row when Cloudinary fails', async () => {
    const { service, prisma, cloudinary, events } = setup();
    cloudinary.upload.mockRejectedValue(new Error('boom'));
    expect(await codeOf(service.upload(CTX, CARD, PNG))).toBe(ErrorCode.UPLOAD_FAILED);
    expect(prisma.attachment.create).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('destroys the asset and rethrows when the DB insert fails', async () => {
    const { service, prisma, cloudinary, events } = setup();
    const failure = new Error('db down');
    prisma.attachment.create.mockRejectedValue(failure);
    await expect(service.upload(CTX, CARD, PNG)).rejects.toBe(failure);
    expect(cloudinary.destroy).toHaveBeenCalledWith('taskflow-test/ws/card/abc', 'image');
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('sanitizes the stored file name', async () => {
    const { service, prisma } = setup();
    const name = `a\u0000b/${'x'.repeat(300)}.png`;
    await service.upload(CTX, CARD, { ...PNG, originalname: name });
    const data = (prisma.attachment.create.mock.calls[0] as [{ data: { fileName: string } }])[0]
      .data;
    expect(data.fileName).toHaveLength(255);
    expect(data.fileName.includes('\u0000') || data.fileName.includes('/')).toBe(false);
  });
});

describe('AttachmentsService.remove', () => {
  it('lets the uploader (MEMBER) delete, emits, then destroys the asset', async () => {
    const { service, prisma, events, cloudinary } = setup('MEMBER');
    await service.remove(CTX, ATT);
    expect(prisma.attachment.delete).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: ATT } }),
    );
    expect(events.emit).toHaveBeenCalledWith(
      'attachment.deleted',
      expect.objectContaining({
        attachmentId: ATT,
        cardId: CARD,
        file: { publicId: 'tf/abc', resourceType: 'image' },
      }),
    );
    expect(cloudinary.destroy).toHaveBeenCalledWith('tf/abc', 'image');
  });

  it('forbids a MEMBER who is not the uploader, allows ADMIN', async () => {
    const stranger = setup('MEMBER', true, OTHER);
    expect(await codeOf(stranger.service.remove(CTX, ATT))).toBe(ErrorCode.FORBIDDEN);
    expect(stranger.prisma.attachment.delete).not.toHaveBeenCalled();

    const admin = setup('ADMIN', true, OTHER);
    await admin.service.remove(CTX, ATT);
    expect(admin.prisma.attachment.delete).toHaveBeenCalled();
  });

  it('still succeeds when the best-effort destroy fails', async () => {
    const { service, cloudinary } = setup('OWNER');
    cloudinary.destroy.mockRejectedValue(new Error('cloudinary down'));
    await expect(service.remove(CTX, ATT)).resolves.toBeUndefined();
  });

  it('skips Cloudinary when it is not configured', async () => {
    const { service, cloudinary, prisma } = setup('OWNER', false);
    await service.remove(CTX, ATT);
    expect(prisma.attachment.delete).toHaveBeenCalled();
    expect(cloudinary.destroy).not.toHaveBeenCalled();
  });
});

describe('decodeFileName', () => {
  it('repairs UTF-8 names that multer decoded as latin1', () => {
    const raw = Buffer.from('Báo cáo.pdf', 'utf8').toString('latin1');
    expect(decodeFileName(raw)).toBe('Báo cáo.pdf');
  });

  it('keeps plain ASCII names', () => {
    expect(decodeFileName('cat.png')).toBe('cat.png');
  });
});
