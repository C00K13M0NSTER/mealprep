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

/**
 * A read that can travel together with other reads in one D1 batch. Cloudflare's free
 * plan allows 50 D1 queries per invocation and a batch counts once, so everything a
 * request needs up front is fetched in one round trip instead of one query per table.
 */
export interface Read<T> {
  readonly queries: readonly BatchItem[];
  readonly map: (results: unknown[]) => T;
}

/** Declares a read; `results` carries the row types of `queries`, in the same order. */
export function defineRead<const Q extends readonly BatchItem[], T>(
  queries: Q,
  map: (results: { [K in keyof Q]: Awaited<Q[K]> }) => T,
): Read<T> {
  return { queries, map: map as unknown as (results: unknown[]) => T };
}

/** Runs all reads in a single D1 batch and returns their mapped results in order. */
export async function readAll<const R extends readonly Read<unknown>[]>(
  db: Db,
  reads: R,
): Promise<{ -readonly [K in keyof R]: R[K] extends Read<infer T> ? T : never }> {
  const [first, ...rest] = reads.flatMap((read) => read.queries);
  const results: unknown[] = first ? await db.batch([first, ...rest]) : [];
  let offset = 0;
  const mapped = reads.map((read) => {
    const slice = results.slice(offset, offset + read.queries.length);
    offset += read.queries.length;
    return read.map(slice);
  });
  return mapped as { -readonly [K in keyof R]: R[K] extends Read<infer T> ? T : never };
}

export const readOne = async <T>(db: Db, read: Read<T>): Promise<T> => (await readAll(db, [read]))[0];
