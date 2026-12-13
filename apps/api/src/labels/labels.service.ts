import { Injectable } from '@nestjs/common';
import type { CreateLabelInput, LabelDto, UpdateLabelInput } from '@taskflow/shared';
import { AccessService } from '../access/access.service';
import { toLabelDto } from '../boards/board.mappers';
import type { MutationContext } from '../common/decorators/mutation-context';
import { AppError } from '../common/errors/app-error';
import { DOMAIN_EVENTS } from '../events/domain-events';
import { baseEvent, DomainEvents } from '../events/domain-events.service';
import { PrismaService } from '../prisma/prisma.service';
import { LABEL_SELECT } from './label.mappers';

@Injectable()
export class LabelsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly events: DomainEvents,
  ) {}

  /** `boardId` of the new label comes from the URL resource, never from the body (S9). */
  async create(ctx: MutationContext, boardId: string, input: CreateLabelInput): Promise<LabelDto> {
    const access = await this.access.forBoard(ctx.actorId, boardId);
    this.access.assert(access, 'label:write');

    const row = await this.prisma.label.create({
      data: { boardId, name: input.name, color: input.color },
      select: LABEL_SELECT,
    });

    const label = toLabelDto(row);
    this.events.emit(DOMAIN_EVENTS.LABEL_CREATED, { ...baseEvent(ctx, access), label });
    return label;
  }

  /** Writes and emits only when name or color really change. */
  async update(ctx: MutationContext, labelId: string, input: UpdateLabelInput): Promise<LabelDto> {
    const access = await this.access.forLabel(ctx.actorId, labelId);
    this.access.assert(access, 'label:write');

    const { row, changed } = await this.prisma.$transaction(async (tx) => {
      const current = await tx.label.findUnique({ where: { id: labelId }, select: LABEL_SELECT });
      if (!current) {
        throw AppError.notFound();
      }
      const data: UpdateLabelInput = {};
      if (input.name !== undefined && input.name !== current.name) {
        data.name = input.name;
      }
      if (input.color !== undefined && input.color !== current.color) {
        data.color = input.color;
      }
      if (Object.keys(data).length === 0) {
        return { row: current, changed: false };
      }
      const updated = await tx.label.update({
        where: { id: labelId },
        data,
        select: LABEL_SELECT,
      });
      return { row: updated, changed: true };
    });

    const label = toLabelDto(row);
    if (changed) {
      this.events.emit(DOMAIN_EVENTS.LABEL_UPDATED, { ...baseEvent(ctx, access), label });
    }
    return label;
  }

  /** The label leaves every card (`card_labels` cascade); clients learn it from `label.deleted`. */
  async remove(ctx: MutationContext, labelId: string): Promise<void> {
    const access = await this.access.forLabel(ctx.actorId, labelId);
    this.access.assert(access, 'label:delete');

    const row = await this.prisma.$transaction(async (tx) => {
      const current = await tx.label.findUnique({ where: { id: labelId }, select: LABEL_SELECT });
      if (!current) {
        throw AppError.notFound();
      }
      await tx.label.delete({ where: { id: labelId } });
      return current;
    });

    this.events.emit(DOMAIN_EVENTS.LABEL_DELETED, {
      ...baseEvent(ctx, access),
      label: toLabelDto(row),
    });
  }
}
