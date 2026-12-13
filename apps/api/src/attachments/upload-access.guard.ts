import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { cardIdParamSchema, ErrorCode } from '@taskflow/shared';
import { AccessService } from '../access/access.service';
import { AppError } from '../common/errors/app-error';
import type { AppRequest } from '../common/http/request-context';
import { CloudinaryService } from './cloudinary.service';

/**
 * Runs before the multipart interceptor so that a disabled feature, an outsider or a read-only
 * caller never makes the server buffer a file. The service checks access again.
 */
@Injectable()
export class UploadAccessGuard implements CanActivate {
  constructor(
    private readonly cloudinary: CloudinaryService,
    private readonly access: AccessService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (!this.cloudinary.enabled) {
      throw new AppError(ErrorCode.FEATURE_DISABLED, 'Attachments are not configured');
    }
    const req = context.switchToHttp().getRequest<AppRequest & { params: unknown }>();
    const params = cardIdParamSchema.safeParse(req.params);
    if (!params.success) {
      throw params.error;
    }
    if (!req.user) {
      throw AppError.unauthorized();
    }
    const access = await this.access.forCard(req.user.id, params.data.cardId);
    this.access.assert(access, 'attachment:write');
    return true;
  }
}
