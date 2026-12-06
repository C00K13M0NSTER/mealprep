import type { MemberDto } from '../../shared/types';
import { cx } from './ui';

/** Grounds a person can pick for their initial; stored in `avatar` as the key. */
export const AVATAR_TINTS = [
  { key: 'tint-1', color: '#DDF2C4' },
  { key: 'tint-2', color: '#CFE9F5' },
  { key: 'tint-3', color: '#FBE7C6' },
  { key: 'tint-4', color: '#F9D6CF' },
  { key: 'tint-5', color: '#FFF3C4' },
  { key: 'tint-6', color: '#E7DCF4' },
  { key: 'tint-7', color: '#D3EEE4' },
  { key: 'tint-8', color: '#F5E6D3' },
] as const;

/** The ground of a person: the one they chose, otherwise one that stays the same for them. */
export function avatarTint(member: Pick<MemberDto, 'id' | 'avatar'>): (typeof AVATAR_TINTS)[number] {
  const chosen = AVATAR_TINTS.find((tint) => tint.key === member.avatar);
  if (chosen) return chosen;
  let hash = 0;
  for (const char of member.id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return AVATAR_TINTS[hash % AVATAR_TINTS.length]!;
}

/** A person shown as their initial on a coloured round ground. */
export function MemberAvatar({ member, size = 'md' }: { member: Pick<MemberDto, 'id' | 'avatar' | 'name'>; size?: 'sm' | 'md' | 'lg' }) {
  const initial = member.name.trim().charAt(0).toUpperCase() || '?';
  return (
    <span
      aria-hidden="true"
      className={cx(
        'text-forest-950 inline-flex shrink-0 items-center justify-center rounded-full leading-none font-bold',
        size === 'sm' ? 'h-6 w-6 text-xs' : size === 'md' ? 'h-8 w-8 text-sm' : 'h-12 w-12 text-xl',
      )}
      style={{ background: avatarTint(member).color }}
    >
      {initial}
    </span>
  );
}
