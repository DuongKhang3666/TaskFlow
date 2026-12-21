import { Injectable } from '@nestjs/common';
import type { UpdateMeInput, UserDto } from '@taskflow/shared';
import { AppError } from '../common/errors/app-error';
import { PrismaService } from '../prisma/prisma.service';
import { toUserDto, USER_DTO_INCLUDE } from './user.mapper';

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  /** The JWT is valid but the account may have been removed since: answer 401. */
  async getMe(userId: string): Promise<UserDto> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: USER_DTO_INCLUDE,
    });
    if (!user) {
      throw AppError.unauthorized();
    }
    return toUserDto(user);
  }

  async updateMe(userId: string, input: UpdateMeInput): Promise<UserDto> {
    const data: { name?: string; locale?: string; emailNotifications?: boolean } = {};
    if (input.name !== undefined) {
      data.name = input.name;
    }
    if (input.locale !== undefined) {
      data.locale = input.locale;
    }
    if (input.emailNotifications !== undefined) {
      data.emailNotifications = input.emailNotifications;
    }
    if (Object.keys(data).length === 0) {
      return this.getMe(userId);
    }
    const { count } = await this.prisma.user.updateMany({ where: { id: userId }, data });
    if (count === 0) {
      throw AppError.unauthorized();
    }
    return this.getMe(userId);
  }
}
