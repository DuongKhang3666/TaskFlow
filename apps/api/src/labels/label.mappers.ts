import type { Prisma } from '../generated/prisma/client';

export const LABEL_SELECT = {
  id: true,
  boardId: true,
  name: true,
  color: true,
} satisfies Prisma.LabelSelect;

export type LabelRow = Prisma.LabelGetPayload<{ select: typeof LABEL_SELECT }>;
