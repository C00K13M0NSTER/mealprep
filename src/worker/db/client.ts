import { drizzle } from 'drizzle-orm/d1';
import * as schema from './schema';

export const createDb = (d1: D1Database) => drizzle(d1, { schema });
export type Db = ReturnType<typeof createDb>;

/** D1 allows at most 100 bound parameters per statement, so multi-row inserts are chunked. */
export function chunkRows<T>(rows: readonly T[], columnsPerRow: number): T[][] {
  const size = Math.max(1, Math.floor(90 / columnsPerRow));
  const chunks: T[][] = [];
  for (let i = 0; i < rows.length; i += size) chunks.push(rows.slice(i, i + size));
  return chunks;
}

type BatchItem = Parameters<Db['batch']>[0][number];

/** Runs statements atomically; a no-op for an empty list (D1 rejects empty batches). */
export async function runBatch(db: Db, statements: BatchItem[]): Promise<void> {
  const [first, ...rest] = statements;
  if (!first) return;
  await db.batch([first, ...rest]);
}

export type { BatchItem };
