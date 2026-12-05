import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { SettingsPatch } from '../../shared/schemas';
import type { MemberDto, SettingsDto } from '../../shared/types';
import { api, keys } from './api';

const SAVE_DELAY_MS = 500;

/**
 * Household preferences with optimistic local state: changes show immediately and are
 * saved shortly after, so onboarding and the settings page share the same step components.
 */
export function usePreferences() {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: keys.settings, queryFn: api.settings });
  const [draft, setDraft] = useState<SettingsDto | null>(null);
  const pending = useRef<SettingsPatch>({});
  const timer = useRef<number | null>(null);

  useEffect(() => {
    if (query.data) setDraft((current) => current ?? query.data);
  }, [query.data]);

  const save = useMutation({
    mutationFn: (patch: SettingsPatch) => api.patchSettings(patch),
    onSuccess: (data) => {
      // Keep members from the cache: they are edited through their own endpoints.
      queryClient.setQueryData<SettingsDto>(keys.settings, (old) => ({ ...data, members: old?.members ?? data.members }));
      // Budget, store and filters change what the plan and list look like.
      queryClient.invalidateQueries({ queryKey: ['plan'] });
      queryClient.invalidateQueries({ queryKey: ['recipes'] });
    },
  });
  const { mutateAsync } = save;

  const flush = useCallback(async () => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    const patch = pending.current;
    pending.current = {};
    if (Object.keys(patch).length) await mutateAsync(patch);
  }, [mutateAsync]);

  const update = useCallback(
    (patch: SettingsPatch) => {
      setDraft((current) => (current ? { ...current, ...patch } : current));
      // Also update the cache right away, so a remount before the save finished starts from the new values.
      queryClient.setQueryData<SettingsDto>(keys.settings, (old) => (old ? { ...old, ...patch } : old));
      pending.current = { ...pending.current, ...patch };
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        void flush().catch(() => undefined);
      }, SAVE_DELAY_MS);
    },
    [flush, queryClient],
  );

  const setMembers = useCallback(
    (members: MemberDto[]) => {
      setDraft((current) => (current ? { ...current, members } : current));
      queryClient.setQueryData<SettingsDto>(keys.settings, (old) => (old ? { ...old, members } : old));
      queryClient.invalidateQueries({ queryKey: ['plan'] });
    },
    [queryClient],
  );

  // Do not lose the last change when the page is left within the save delay.
  useEffect(
    () => () => {
      void flush().catch(() => undefined);
    },
    [flush],
  );

  return {
    settings: draft,
    isLoading: query.isPending,
    error: query.error ?? save.error,
    saving: save.isPending,
    update,
    flush,
    setMembers,
  };
}

export type Preferences = ReturnType<typeof usePreferences>;
