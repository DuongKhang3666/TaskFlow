-- CreateEnum
CREATE TYPE "ActivityType" AS ENUM ('CARD_CREATED', 'CARD_RENAMED', 'CARD_MOVED', 'CARD_DELETED', 'CARD_DUE_CHANGED', 'CARD_COMPLETED', 'CARD_REOPENED', 'CARD_ASSIGNEE_ADDED', 'CARD_ASSIGNEE_REMOVED', 'CARD_LABEL_ADDED', 'CARD_LABEL_REMOVED', 'COMMENT_ADDED', 'ATTACHMENT_ADDED', 'LIST_CREATED', 'LIST_RENAMED', 'LIST_DELETED', 'BOARD_RENAMED');

-- CreateTable
CREATE TABLE "activities" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "board_id" UUID NOT NULL,
    "card_id" UUID,
    "actor_id" UUID,
    "type" "ActivityType" NOT NULL,
    "data" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "activities_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "activities_board_id_created_at_id_idx" ON "activities"("board_id", "created_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "activities_card_id_created_at_id_idx" ON "activities"("card_id", "created_at" DESC, "id" DESC);

-- AddForeignKey
ALTER TABLE "activities" ADD CONSTRAINT "activities_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activities" ADD CONSTRAINT "activities_board_id_fkey" FOREIGN KEY ("board_id") REFERENCES "boards"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activities" ADD CONSTRAINT "activities_card_id_fkey" FOREIGN KEY ("card_id") REFERENCES "cards"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activities" ADD CONSTRAINT "activities_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

