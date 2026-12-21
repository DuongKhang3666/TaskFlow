-- CreateEnum
CREATE TYPE "ListColor" AS ENUM ('BLUE', 'PURPLE', 'ORANGE', 'PINK', 'GREEN', 'TEAL', 'GRAY');

-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'MENTIONED';

-- AlterTable
ALTER TABLE "users" ADD COLUMN "email_notifications" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "lists" ADD COLUMN "color" "ListColor" NOT NULL DEFAULT 'BLUE';

-- Existing lists get the default cycle (LIST_COLOR_CYCLE in @taskflow/shared) in board order.
UPDATE "lists" AS l
SET "color" = (ARRAY['BLUE', 'PURPLE', 'ORANGE', 'PINK', 'GREEN']::"ListColor"[])[1 + (o.rank % 5)::int]
FROM (
  SELECT "id", row_number() OVER (PARTITION BY "board_id" ORDER BY "position", "id") - 1 AS rank
  FROM "lists"
) AS o
WHERE o."id" = l."id";

-- CreateTable
CREATE TABLE "checklist_items" (
    "id" UUID NOT NULL,
    "card_id" UUID NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "done" BOOLEAN NOT NULL DEFAULT false,
    "position" TEXT COLLATE "C" NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "checklist_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "comment_mentions" (
    "comment_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,

    CONSTRAINT "comment_mentions_pkey" PRIMARY KEY ("comment_id","user_id")
);

-- CreateIndex
CREATE INDEX "checklist_items_card_id_position_idx" ON "checklist_items"("card_id", "position");

-- CreateIndex
CREATE INDEX "comment_mentions_user_id_idx" ON "comment_mentions"("user_id");

-- AddForeignKey
ALTER TABLE "checklist_items" ADD CONSTRAINT "checklist_items_card_id_fkey" FOREIGN KEY ("card_id") REFERENCES "cards"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comment_mentions" ADD CONSTRAINT "comment_mentions_comment_id_fkey" FOREIGN KEY ("comment_id") REFERENCES "comments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comment_mentions" ADD CONSTRAINT "comment_mentions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
