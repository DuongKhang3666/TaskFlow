import { Module } from '@nestjs/common';
import { InvitationsService } from './invitations.service';
import { MyInvitationsController, WorkspaceInvitationsController } from './invitations.controller';
import { InviteRateLimitGuard } from './invite-rate-limit.guard';
import { MembersController } from './members.controller';
import { MembersService } from './members.service';
import { WorkspacesController } from './workspaces.controller';
import { WorkspacesService } from './workspaces.service';

/** Prisma, AppConfig, DomainEvents and AccessService come from their @Global modules. */
@Module({
  controllers: [
    WorkspacesController,
    MembersController,
    WorkspaceInvitationsController,
    MyInvitationsController,
  ],
  providers: [WorkspacesService, MembersService, InvitationsService, InviteRateLimitGuard],
})
export class WorkspacesModule {}
