import { Controller, Get, Patch } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { type UpdateMeInput, updateMeSchema, type UserDto } from '@taskflow/shared';
import { ApiOk, R, ApiSecured } from '../common/swagger/api-docs';
import { CurrentUser } from '../common/decorators/current-user';
import { ZodBody } from '../common/decorators/zod-body';
import type { AuthUser } from '../common/http/request-context';
import { UsersService } from './users.service';

@ApiTags('users')
@ApiSecured()
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get('me')
  @ApiOk(R.user)
  @ApiOperation({ summary: 'Current user profile' })
  getMe(@CurrentUser() user: AuthUser): Promise<UserDto> {
    return this.users.getMe(user.id);
  }

  @Patch('me')
  @ApiOk(R.user)
  @ApiOperation({ summary: 'Update name and/or UI locale of the current user' })
  updateMe(
    @CurrentUser() user: AuthUser,
    @ZodBody(updateMeSchema) input: UpdateMeInput,
  ): Promise<UserDto> {
    return this.users.updateMe(user.id, input);
  }
}
