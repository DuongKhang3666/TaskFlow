import type {
  AttachmentDto,
  CardDetailDto,
  CardSummaryDto,
  ChecklistItemDto,
  UserSummary,
} from '@taskflow/shared';
import { ATTACHMENT_RESOURCE_TYPES } from '@taskflow/shared';
import type { Prisma } from '../generated/prisma/client';

/** Everything `CardSummaryDto` is built from, whichever query produced it. */
export interface CardSummaryParts {
  id: string;
  boardId: string;
  listId: string;
  title: string;
  position: string;
  dueAt: Date | null;
  completedAt: Date | null;
  assigneeIds: string[];
  labelIds: string[];
  commentCount: number;
  attachmentCount: number;
  checklistTotal: number;
  checklistDone: number;
  hasDescription: boolean;
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Single-card reads (create/get/update/move). The board detail uses a raw query instead. */
export const CARD_SELECT = {
  id: true,
  boardId: true,
  listId: true,
  title: true,
  description: true,
  position: true,
  dueAt: true,
  completedAt: true,
  createdById: true,
  createdAt: true,
  updatedAt: true,
  assignees: {
    select: { userId: true },
    orderBy: [{ assignedAt: 'asc' }, { userId: 'asc' }],
  },
  labels: { select: { labelId: true }, orderBy: { labelId: 'asc' } },
  checklist: { select: { done: true } },
  _count: { select: { comments: true, attachments: true } },
} satisfies Prisma.CardSelect;

export type CardRow = Prisma.CardGetPayload<{ select: typeof CARD_SELECT }>;

export const ATTACHMENT_SELECT = {
  id: true,
  cardId: true,
  fileName: true,
  mimeType: true,
  sizeBytes: true,
  url: true,
  resourceType: true,
  createdAt: true,
  uploadedBy: { select: { id: true, name: true, avatarUrl: true } },
} satisfies Prisma.AttachmentSelect;

export type AttachmentRow = Prisma.AttachmentGetPayload<{ select: typeof ATTACHMENT_SELECT }>;

export const CHECKLIST_ITEM_SELECT = {
  id: true,
  cardId: true,
  title: true,
  done: true,
  position: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.ChecklistItemSelect;

export type ChecklistItemRow = Prisma.ChecklistItemGetPayload<{
  select: typeof CHECKLIST_ITEM_SELECT;
}>;

/** `GET /cards/:cardId` and `PATCH`: the summary fields plus description and attachments. */
export const CARD_DETAIL_SELECT = {
  ...CARD_SELECT,
  attachments: {
    select: ATTACHMENT_SELECT,
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  },
  checklist: {
    select: CHECKLIST_ITEM_SELECT,
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
  },
} satisfies Prisma.CardSelect;

export type CardDetailRow = Prisma.CardGetPayload<{ select: typeof CARD_DETAIL_SELECT }>;

export function toCardSummaryParts(row: CardRow): CardSummaryParts {
  return {
    id: row.id,
    boardId: row.boardId,
    listId: row.listId,
    title: row.title,
    position: row.position,
    dueAt: row.dueAt,
    completedAt: row.completedAt,
    assigneeIds: row.assignees.map((assignee) => assignee.userId),
    labelIds: row.labels.map((label) => label.labelId),
    commentCount: row._count.comments,
    attachmentCount: row._count.attachments,
    checklistTotal: row.checklist.length,
    checklistDone: row.checklist.filter((item) => item.done).length,
    hasDescription: hasText(row.description),
    createdById: row.createdById,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function hasText(description: string | null): boolean {
  return description !== null && description.length > 0;
}

export function toCardSummaryDto(parts: CardSummaryParts): CardSummaryDto {
  return {
    id: parts.id,
    boardId: parts.boardId,
    listId: parts.listId,
    title: parts.title,
    position: parts.position,
    dueAt: parts.dueAt?.toISOString() ?? null,
    completedAt: parts.completedAt?.toISOString() ?? null,
    assigneeIds: parts.assigneeIds,
    labelIds: parts.labelIds,
    commentCount: parts.commentCount,
    attachmentCount: parts.attachmentCount,
    checklistTotal: parts.checklistTotal,
    checklistDone: parts.checklistDone,
    hasDescription: parts.hasDescription,
    createdById: parts.createdById,
    createdAt: parts.createdAt.toISOString(),
    updatedAt: parts.updatedAt.toISOString(),
  };
}

export function toCardSummary(row: CardRow): CardSummaryDto {
  return toCardSummaryDto(toCardSummaryParts(row));
}

const THUMBNAIL_TRANSFORMATION = 'c_fill,w_320,h_180';

/** Cloudinary thumbnail for images: the transformation goes right after `/upload/`. */
export function toThumbnailUrl(url: string, resourceType: string): string | null {
  if (resourceType !== 'image' || !url.includes('/upload/')) {
    return null;
  }
  return url.replace('/upload/', `/upload/${THUMBNAIL_TRANSFORMATION}/`);
}

export function toAttachmentDto(row: AttachmentRow): AttachmentDto {
  const uploadedBy: UserSummary | null = row.uploadedBy
    ? { id: row.uploadedBy.id, name: row.uploadedBy.name, avatarUrl: row.uploadedBy.avatarUrl }
    : null;
  return {
    id: row.id,
    cardId: row.cardId,
    fileName: row.fileName,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    url: row.url,
    thumbnailUrl: toThumbnailUrl(row.url, row.resourceType),
    resourceType: ATTACHMENT_RESOURCE_TYPES.find((type) => type === row.resourceType) ?? 'raw',
    uploadedBy,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toChecklistItemDto(row: ChecklistItemRow): ChecklistItemDto {
  return {
    id: row.id,
    cardId: row.cardId,
    title: row.title,
    done: row.done,
    position: row.position,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toCardDetailDto(row: CardDetailRow): CardDetailDto {
  return {
    ...toCardSummary(row),
    description: row.description,
    attachments: row.attachments.map(toAttachmentDto),
    checklist: row.checklist.map(toChecklistItemDto),
  };
}
