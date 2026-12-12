import { Module } from '@nestjs/common';
import { BoardsController, WorkspaceBoardsController } from './boards.controller';
import { BoardsService } from './boards.service';

/** Prisma, DomainEvents and AccessService come from their @Global modules. */
@Module({
  controllers: [WorkspaceBoardsController, BoardsController],
  providers: [BoardsService],
})
export class BoardsModule {}
