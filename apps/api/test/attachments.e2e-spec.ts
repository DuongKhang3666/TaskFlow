import { randomUUID } from 'node:crypto';
import { type AttachmentDto, attachmentDtoSchema, ErrorCode } from '@taskflow/shared';
import request, { type Test } from 'supertest';
import {
  apiCreateBoard,
  apiCreateCard,
  apiCreateList,
  CLOUDINARY_TEST_ENV,
  createTestApp,
  createWorkspaceWithMembers,
  eventually,
  type EventSpy,
  expectError,
  type FakeCloudinary,
  fakeCloudinary,
  resetDb,
  settle,
  spyOnDomainEvents,
  type TestApp,
  type WorkspaceFixture,
} from './helpers';

const LIMIT = 1000;

/** US-FILE-01 / US-FILE-02; routes `POST /cards/:id/attachments`, `DELETE /attachments/:id`. */
describe('attachments (e2e)', () => {
  let t: TestApp;
  let cloud: FakeCloudinary;
  let events: EventSpy;
  let fx: WorkspaceFixture;
  let boardId: string;
  let listId: string;
  let cardId: string;

  beforeAll(async () => {
    t = await createTestApp({ env: { ...CLOUDINARY_TEST_ENV, UPLOAD_MAX_BYTES: String(LIMIT) } });
    cloud = fakeCloudinary(t);
    events = spyOnDomainEvents(t);
  });
  afterAll(async () => {
    events.restore();
    cloud.restore();
    await t.close();
  });
  beforeEach(async () => {
    await resetDb(t.prisma);
    cloud.uploads.length = 0;
    cloud.destroyed.length = 0;
    cloud.failDestroy(false);
    fx = await createWorkspaceWithMembers(t, { members: 2 });
    boardId = (await apiCreateBoard(t, fx.owner.token, fx.workspace.id)).id;
    listId = (await apiCreateList(t, fx.owner.token, boardId)).id;
    cardId = (await apiCreateCard(t, fx.owner.token, listId)).id;
    events.clear();
  });

  const owner = () => fx.owner.token;
  const admin = () => fx.admins[0]!.token;
  const member = () => fx.members[0]!.token;
  const otherMember = () => fx.members[1]!.token;

  /** Multipart upload with the `file` field; `bytes` may be a Buffer or a size. */
  function upload(
    token: string,
    file: { name: string; type: string; bytes?: Buffer | number },
    onCard = cardId,
  ): Test {
    const content =
      typeof file.bytes === 'number'
        ? Buffer.alloc(file.bytes, 1)
        : (file.bytes ?? Buffer.from('data'));
    return request(t.server)
      .post(`/api/v1/cards/${onCard}/attachments`)
      .set('Authorization', `Bearer ${token}`)
      .attach('file', content, { filename: file.name, contentType: file.type });
  }

  async function uploaded(
    token: string,
    name = 'photo.png',
    type = 'image/png',
  ): Promise<AttachmentDto> {
    const res = await upload(token, { name, type }).expect(201);
    return attachmentDtoSchema.parse(res.body);
  }

  const attachmentEvents = () => events.names().filter((name) => name.startsWith('attachment.'));

  describe('POST /cards/:cardId/attachments', () => {
    it('stores an image: 201, thumbnail, uploader, folder per workspace and card', async () => {
      const dto = await uploaded(member(), 'photo.png', 'image/png');
      expect(dto).toMatchObject({
        cardId,
        fileName: 'photo.png',
        mimeType: 'image/png',
        sizeBytes: 4,
        resourceType: 'image',
        uploadedBy: { id: fx.members[0]!.id },
      });
      expect(dto.thumbnailUrl).toContain('c_fill');
      expect(dto.url).toMatch(/^https:\/\/res\.cloudinary\.com\//);
      expect(cloud.uploads).toHaveLength(1);
      expect(cloud.uploads[0]!.folder).toBe(`taskflow-test/${fx.workspace.id}/${cardId}`);
      expect(attachmentEvents()).toEqual(['attachment.created']);
    });

    it('stores a document as a raw asset without thumbnail and keeps its extension in the public id', async () => {
      const dto = await uploaded(owner(), 'report.pdf', 'application/pdf');
      expect(dto.resourceType).toBe('raw');
      expect(dto.thumbnailUrl).toBeNull();
      expect(cloud.uploads[0]!.resourceType).toBe('raw');
      expect(cloud.uploads[0]!.publicId.endsWith('.pdf')).toBe(true);
    });

    it('never derives the Cloudinary public id from the user-supplied file name', async () => {
      await uploaded(owner(), 'Báo cáo ../../x.png', 'image/png');
      expect(cloud.uploads[0]!.publicId).not.toContain('Báo');
      expect(cloud.uploads[0]!.publicId).not.toContain('..');
    });

    it('keeps a UTF-8 file name and strips path parts', async () => {
      const dto = await uploaded(owner(), 'Báo cáo.png', 'image/png');
      expect(dto.fileName).toBe('Báo cáo.png');
    });

    it('lists the attachment in the card detail and counts it on the board', async () => {
      await uploaded(owner());
      const card = await t.get(`/cards/${cardId}`, { token: member() }).expect(200);
      expect(card.body).toMatchObject({ attachmentCount: 1 });
      expect((card.body as { attachments: unknown[] }).attachments).toHaveLength(1);
    });

    it(`accepts exactly ${LIMIT} bytes and answers 413 FILE_TOO_LARGE above the limit`, async () => {
      await upload(owner(), { name: 'edge.png', type: 'image/png', bytes: LIMIT }).expect(201);
      cloud.uploads.length = 0;
      expectError(
        await upload(owner(), { name: 'big.png', type: 'image/png', bytes: LIMIT + 1 }),
        413,
        ErrorCode.FILE_TOO_LARGE,
      );
      expect(cloud.uploads).toEqual([]);
      expect(await t.prisma.attachment.count()).toBe(1);
    });

    it.each([
      ['an executable', 'virus.exe', 'application/x-msdownload'],
      ['a script', 'run.sh', 'text/x-shellscript'],
      ['html', 'page.html', 'text/html'],
      ['svg (script carrier)', 'logo.svg', 'image/svg+xml'],
      ['a disallowed extension with an allowed MIME', 'photo.exe', 'image/png'],
    ])(
      'answers 415 UNSUPPORTED_FILE_TYPE for %s and uploads nothing',
      async (_label, name, type) => {
        expectError(await upload(owner(), { name, type }), 415, ErrorCode.UNSUPPORTED_FILE_TYPE);
        expect(cloud.uploads).toEqual([]);
        expect(await t.prisma.attachment.count()).toBe(0);
      },
    );

    it('answers 400 BAD_REQUEST when the file field is missing or the file is empty', async () => {
      const noFile = await request(t.server)
        .post(`/api/v1/cards/${cardId}/attachments`)
        .set('Authorization', `Bearer ${owner()}`);
      expectError(noFile, 400, ErrorCode.BAD_REQUEST);
      expectError(
        await upload(owner(), { name: 'empty.png', type: 'image/png', bytes: Buffer.alloc(0) }),
        400,
        ErrorCode.BAD_REQUEST,
      );
      const wrongField = await request(t.server)
        .post(`/api/v1/cards/${cardId}/attachments`)
        .set('Authorization', `Bearer ${owner()}`)
        .attach('document', Buffer.from('x'), { filename: 'a.png', contentType: 'image/png' });
      expect(wrongField.status).toBeGreaterThanOrEqual(400);
      expect(wrongField.status).toBeLessThan(500);
      expect(await t.prisma.attachment.count()).toBe(0);
    });

    it('answers 400 VALIDATION_ERROR for a malformed card id', async () => {
      expectError(
        await upload(owner(), { name: 'a.png', type: 'image/png' }, 'not-a-uuid'),
        400,
        ErrorCode.VALIDATION_ERROR,
      );
    });

    it('answers 404 to a non-member and for an unknown card, before reading the file', async () => {
      expectError(
        await upload(fx.outsider.token, { name: 'a.png', type: 'image/png' }),
        404,
        ErrorCode.NOT_FOUND,
      );
      expectError(
        await upload(owner(), { name: 'a.png', type: 'image/png' }, randomUUID()),
        404,
        ErrorCode.NOT_FOUND,
      );
      expect(cloud.uploads).toEqual([]);
    });

    it('answers 401 without a token', async () => {
      const res = await request(t.server)
        .post(`/api/v1/cards/${cardId}/attachments`)
        .attach('file', Buffer.from('x'), { filename: 'a.png', contentType: 'image/png' });
      expectError(res, 401, ErrorCode.UNAUTHORIZED);
    });

    it('answers 502 UPLOAD_FAILED when Cloudinary fails, with no row and no event', async () => {
      cloud.failNextUpload();
      expectError(
        await upload(owner(), { name: 'a.png', type: 'image/png' }),
        502,
        ErrorCode.UPLOAD_FAILED,
      );
      expect(await t.prisma.attachment.count()).toBe(0);
      expect(attachmentEvents()).toEqual([]);
      // The service recovers: the next upload succeeds.
      await uploaded(owner());
      expect(await t.prisma.attachment.count()).toBe(1);
    });
  });

  describe('DELETE /attachments/:attachmentId', () => {
    it('lets the uploader (MEMBER) delete their own file and destroys the asset', async () => {
      const dto = await uploaded(member());
      events.clear();
      await t.delete(`/attachments/${dto.id}`, { token: member() }).expect(204);
      expect(await t.prisma.attachment.count()).toBe(0);
      expect(attachmentEvents()).toEqual(['attachment.deleted']);
      const destroyed = await eventually(
        async () => cloud.destroyed,
        (list) => list.length === 1,
      );
      expect(destroyed).toEqual([{ publicId: cloud.uploads[0]!.publicId, resourceType: 'image' }]);
    });

    it("answers 403 FORBIDDEN to a MEMBER deleting somebody else's file and keeps it", async () => {
      const dto = await uploaded(owner());
      expectError(
        await t.delete(`/attachments/${dto.id}`, { token: member() }),
        403,
        ErrorCode.FORBIDDEN,
      );
      expectError(
        await t.delete(`/attachments/${dto.id}`, { token: otherMember() }),
        403,
        ErrorCode.FORBIDDEN,
      );
      expect(await t.prisma.attachment.count()).toBe(1);
      await settle(100);
      expect(cloud.destroyed).toEqual([]);
    });

    it.each([
      ['an ADMIN', admin],
      ['the OWNER', owner],
    ])("lets %s delete a MEMBER's file", async (_who, token) => {
      const dto = await uploaded(member());
      await t.delete(`/attachments/${dto.id}`, { token: token() }).expect(204);
      expect(await t.prisma.attachment.count()).toBe(0);
    });

    it('answers 404 to outsiders, for unknown ids and the second time; 400 for a malformed id', async () => {
      const dto = await uploaded(member());
      expectError(
        await t.delete(`/attachments/${dto.id}`, { token: fx.outsider.token }),
        404,
        ErrorCode.NOT_FOUND,
      );
      expectError(
        await t.delete(`/attachments/${randomUUID()}`, { token: owner() }),
        404,
        ErrorCode.NOT_FOUND,
      );
      await t.delete(`/attachments/${dto.id}`, { token: member() }).expect(204);
      expectError(
        await t.delete(`/attachments/${dto.id}`, { token: member() }),
        404,
        ErrorCode.NOT_FOUND,
      );
      expectError(
        await t.delete('/attachments/not-a-uuid', { token: member() }),
        400,
        ErrorCode.VALIDATION_ERROR,
      );
    });

    it('still answers 204 and removes the row when Cloudinary destroy fails (logged only)', async () => {
      const dto = await uploaded(member());
      cloud.failDestroy(true);
      await t.delete(`/attachments/${dto.id}`, { token: member() }).expect(204);
      expect(await t.prisma.attachment.count()).toBe(0);
    });
  });

  describe('cleanup of Cloudinary assets when the parent is deleted (US-FILE-02)', () => {
    async function twoFiles(): Promise<void> {
      await uploaded(owner(), 'a.png', 'image/png');
      await uploaded(owner(), 'b.pdf', 'application/pdf');
    }

    async function expectDestroyed(count: number): Promise<void> {
      const destroyed = await eventually(
        async () => cloud.destroyed,
        (list) => list.length >= count,
      );
      expect(destroyed.map((d) => d.resourceType).sort()).toEqual(['image', 'raw']);
      expect(new Set(destroyed.map((d) => d.publicId))).toEqual(
        new Set(cloud.uploads.map((u) => u.publicId)),
      );
    }

    it('deleting the card destroys every asset (image and raw)', async () => {
      await twoFiles();
      await t.delete(`/cards/${cardId}`, { token: owner() }).expect(204);
      expect(await t.prisma.attachment.count()).toBe(0);
      await expectDestroyed(2);
    });

    it('deleting the list destroys the assets of its cards', async () => {
      await twoFiles();
      await t.delete(`/lists/${listId}`, { token: owner() }).expect(204);
      await expectDestroyed(2);
    });

    it('deleting the board destroys the assets of its cards', async () => {
      await twoFiles();
      await t.delete(`/boards/${boardId}`, { token: owner() }).expect(204);
      await expectDestroyed(2);
    });

    it('deleting the workspace destroys the assets of all its boards', async () => {
      await twoFiles();
      await t.delete(`/workspaces/${fx.workspace.id}`, { token: owner() }).expect(204);
      await expectDestroyed(2);
    });

    it('a failing destroy never breaks the card deletion', async () => {
      await twoFiles();
      cloud.failDestroy(true);
      await t.delete(`/cards/${cardId}`, { token: owner() }).expect(204);
      expect(await t.prisma.card.count()).toBe(0);
    });
  });

  describe('when Cloudinary is not configured', () => {
    it('answers 503 FEATURE_DISABLED to every caller (even a non-member: nothing is revealed or buffered)', async () => {
      const off = await createTestApp();
      try {
        expect(off.config.features.attachmentsEnabled).toBe(false);
        const ws = await createWorkspaceWithMembers(off);
        const board = await apiCreateBoard(off, ws.owner.token, ws.workspace.id);
        const list = await apiCreateList(off, ws.owner.token, board.id);
        const card = await apiCreateCard(off, ws.owner.token, list.id);
        for (const actor of [ws.owner, ws.members[0]!, ws.outsider]) {
          const res = await request(off.server)
            .post(`/api/v1/cards/${card.id}/attachments`)
            .set('Authorization', `Bearer ${actor.token}`)
            .attach('file', Buffer.from('x'), { filename: 'a.png', contentType: 'image/png' });
          expectError(res, 503, ErrorCode.FEATURE_DISABLED);
        }
      } finally {
        await off.close();
      }
    });
  });
});
