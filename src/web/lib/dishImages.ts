import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useSyncExternalStore, type RefObject } from 'react';
import type { SessionDto } from '../../shared/types';
import { api, ApiError, keys } from './api';

/**
 * AI pictures for dishes without a photo. A picture is requested when its card becomes
 * visible, at most two at a time; the server creates it once and stores it, so this
 * store only bridges the time until the next data refresh.
 */
const urls = new Map<string, string>();
const pending = new Set<string>();
const failed = new Set<string>();
const queue: string[] = [];
const listeners = new Set<() => void>();
const MAX_PARALLEL = 2;
let active = 0;
let version = 0;
/** Set when the server says no more pictures for now (daily allowance used up, AI unavailable). */
let paused = false;

function notify(): void {
  version++;
  for (const listener of listeners) listener();
}

function pump(): void {
  while (active < MAX_PARALLEL && queue.length && !paused) {
    const id = queue.shift() as string;
    active++;
    api
      .dishImage(id)
      .then(({ imageUrl }) => {
        urls.set(id, imageUrl);
      })
      .catch((error: unknown) => {
        failed.add(id);
        if (error instanceof ApiError && (error.status === 429 || error.status === 503 || error.status === 0)) {
          paused = true;
          for (const waiting of queue.splice(0)) pending.delete(waiting);
        }
      })
      .finally(() => {
        active--;
        pending.delete(id);
        notify();
        pump();
      });
  }
}

function request(id: string): void {
  if (paused || urls.has(id) || pending.has(id) || failed.has(id)) return;
  pending.add(id);
  queue.push(id);
  notify();
  pump();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/**
 * Picture state of a dish. With `wanted` (the dish has no photo) the picture is requested
 * as soon as `target` scrolls into view.
 */
export function useDishImage(
  id: string | undefined,
  wanted: boolean,
  target: RefObject<Element | null>,
): { url: string | null; pending: boolean } {
  useSyncExternalStore(subscribe, () => version);
  const enabled = useQueryClient().getQueryData<SessionDto>(keys.session)?.dishImages === true;

  useEffect(() => {
    const element = target.current;
    if (!id || !wanted || !enabled || !element || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          request(id);
        }
      },
      { rootMargin: '200px' },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [id, wanted, enabled, target]);

  return { url: id ? (urls.get(id) ?? null) : null, pending: !!id && pending.has(id) };
}
