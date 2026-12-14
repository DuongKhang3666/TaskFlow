-- WP 3.5: trigram indexes for the workspace card search (ILIKE '%q%' on title and description).
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- CreateIndex
CREATE INDEX "cards_title_trgm_idx" ON "cards" USING GIN ("title" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "cards_description_trgm_idx" ON "cards" USING GIN ("description" gin_trgm_ops);
