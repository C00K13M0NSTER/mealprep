import { and, eq, gte, inArray, like } from 'drizzle-orm';
import type { Db } from '../client';
import { images } from '../schema';

/**
 * Largest image that can be stored: D1 caps a single value at 2 MB and base64 adds a third.
 * The app scales photos down in the browser, so real uploads stay far below this.
 */
export const MAX_IMAGE_BYTES = 1_400_000;

/** `recipes` are shown with a recipe; `imports` are screenshots that only feed the AI import. */
export type ImageKind = 'recipes' | 'imports';

export interface StoredImage {
  contentType: string;
  base64: string;
}

// Native base64 conversion: a loop in script would cost several milliseconds of CPU time per photo.
export const imageBytes = (image: StoredImage): Uint8Array<ArrayBuffer> => Uint8Array.fromBase64(image.base64);

/** Marks pictures the AI made for a dish; the rest of the key is random. */
export const AI_IMAGE_PREFIX = 'ai-';
export const isAiImageKey = (key: string | null): boolean => !!key && key.slice(key.lastIndexOf('/') + 1).startsWith(AI_IMAGE_PREFIX);

export function imagesRepo(db: Db, tenantId: string) {
  const scope = eq(images.tenantId, tenantId);
  return {
    /** Stores an image that already is base64 (as the image model returns it), without decoding it. */
    async putBase64(key: string, kind: ImageKind, contentType: string, base64: string): Promise<void> {
      const size = Math.floor((base64.length * 3) / 4);
      if (size > MAX_IMAGE_BYTES) throw new Error('image exceeds MAX_IMAGE_BYTES');
      await db.insert(images).values({ tenantId, key, kind, contentType, dataBase64: base64, size, createdAt: Date.now() });
    },

    /** How many AI pictures this household got since the given time (daily allowance). */
    async countAiSince(since: number): Promise<number> {
      // The pattern stays short on purpose: D1 allows at most 50 bytes in a LIKE pattern.
      const rows = await db
        .select({ key: images.key })
        .from(images)
        .where(and(scope, gte(images.createdAt, since), like(images.key, `%/${AI_IMAGE_PREFIX}%`)));
      return rows.length;
    },

    async put(key: string, kind: ImageKind, contentType: string, bytes: ArrayBuffer | Uint8Array): Promise<void> {
      const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
      if (view.byteLength > MAX_IMAGE_BYTES) throw new Error('image exceeds MAX_IMAGE_BYTES');
      await db.insert(images).values({
        tenantId,
        key,
        kind,
        contentType,
        dataBase64: view.toBase64(),
        size: view.byteLength,
        createdAt: Date.now(),
      });
    },

    async get(key: string): Promise<StoredImage | null> {
      const row = (
        await db
          .select({ contentType: images.contentType, base64: images.dataBase64 })
          .from(images)
          .where(and(scope, eq(images.key, key)))
          .limit(1)
      )[0];
      return row ?? null;
    },

    async remove(keys: string | readonly string[]): Promise<void> {
      const list = typeof keys === 'string' ? [keys] : [...keys];
      if (!list.length) return;
      await db.delete(images).where(and(scope, inArray(images.key, list)));
    },
  };
}
