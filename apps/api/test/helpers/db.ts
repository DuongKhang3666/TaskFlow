import { Prisma } from '../../src/generated/prisma/client';
import type { PrismaService } from '../../src/prisma/prisma.service';

const tableCache = new WeakMap<object, string>();

/**
 * Empties every table (except Prisma's `_prisma_migrations`) and restarts identities.
 *
 * The table list comes from the catalog (`pg_tables`), so new migrations are picked up
 * automatically. TRUNCATE cannot take bind parameters for identifiers, hence `Prisma.raw`: it is
 * safe here ONLY because every identifier is read from the database catalog and double-quoted
 * (embedded quotes doubled); no test input ever reaches it. `$executeRawUnsafe` is not used.
 */
export async function resetDb(prisma: PrismaService): Promise<void> {
  let identifiers = tableCache.get(prisma);
  if (identifiers === undefined) {
    const rows = await prisma.$queryRaw<{ tablename: string }[]>`
      SELECT tablename FROM pg_tables
      WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
      ORDER BY tablename`;
    identifiers = rows.map((row) => `"${row.tablename.replaceAll('"', '""')}"`).join(', ');
    tableCache.set(prisma, identifiers);
  }
  await prisma.$executeRaw`TRUNCATE TABLE ${Prisma.raw(identifiers)} RESTART IDENTITY CASCADE`;
}
