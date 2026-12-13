import type { ExecutionContext } from '@nestjs/common';
import { ErrorCode } from '@taskflow/shared';
import { ZodError } from 'zod';
import type { AccessService } from '../access/access.service';
import { normalizeError } from '../common/filters/all-exceptions.filter';
import type { CloudinaryService } from './cloudinary.service';
import { UploadAccessGuard } from './upload-access.guard';

function contextFor(params: unknown): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ params, user: { id: 'u1' } }) }),
  } as unknown as ExecutionContext;
}

function guard(enabled = true, role = 'MEMBER') {
  const access = {
    forCard: jest.fn().mockResolvedValue({ role }),
    assert: jest.fn(),
  };
  return {
    access,
    guard: new UploadAccessGuard(
      { enabled } as unknown as CloudinaryService,
      access as unknown as AccessService,
    ),
  };
}

describe('UploadAccessGuard', () => {
  it('maps a malformed cardId to 400 VALIDATION_ERROR', async () => {
    const { guard: g } = guard();
    const error = await g.canActivate(contextFor({ cardId: 'nope' })).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ZodError);
    expect(normalizeError(error).code).toBe(ErrorCode.VALIDATION_ERROR);
  });

  it('answers 503 before looking at access when disabled', async () => {
    const { guard: g, access } = guard(false);
    const error = await g.canActivate(contextFor({ cardId: 'nope' })).catch((e: unknown) => e);
    expect(normalizeError(error).code).toBe(ErrorCode.FEATURE_DISABLED);
    expect(access.forCard).not.toHaveBeenCalled();
  });

  it('allows a valid card id after the access check', async () => {
    const { guard: g, access } = guard();
    await expect(
      g.canActivate(contextFor({ cardId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' })),
    ).resolves.toBe(true);
    expect(access.assert).toHaveBeenCalledWith({ role: 'MEMBER' }, 'attachment:write');
  });
});
