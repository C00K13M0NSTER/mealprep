import { Link } from 'react-router';
import { SOURCES } from '../../shared/domain';
import type { RecipeCardDto } from '../../shared/types';
import { formatCents } from '../../shared/units';
import { Icon } from './icons';
import { Badge, cx } from './ui';

const ILLUSTRATIONS: Record<string, { emoji: string; from: string; to: string }> = {
  poultry: { emoji: '🍗', from: '#FBE7C6', to: '#F4C98A' },
  meat: { emoji: '🥩', from: '#F9D6CF', to: '#EFA796' },
  fish: { emoji: '🐟', from: '#CFE9F5', to: '#9FD0E8' },
  egg: { emoji: '🍳', from: '#FFF3C4', to: '#FBDD7E' },
  pasta: { emoji: '🍝', from: '#FCE5B8', to: '#F6C56F' },
  soup: { emoji: '🍲', from: '#FBD9B5', to: '#F2A86B' },
  bowl: { emoji: '🥗', from: '#DDF2C4', to: '#B4DE85' },
  oven: { emoji: '🥘', from: '#F8DDC0', to: '#EDB27C' },
  breakfast: { emoji: '🥣', from: '#F5E6D3', to: '#E5C7A0' },
  veggie: { emoji: '🥦', from: '#D9F0D0', to: '#A8D79A' },
};

/** Recipe photo, or a placeholder illustration by category when there is none (CLAUDE.md §6a.5). */
export function RecipeImage({
  recipe,
  className,
}: {
  recipe: Pick<RecipeCardDto, 'imageUrl' | 'illustration' | 'title'>;
  className?: string;
}) {
  if (recipe.imageUrl) {
    return <img src={recipe.imageUrl} alt="" loading="lazy" decoding="async" className={cx('object-cover', className)} />;
  }
  const art = ILLUSTRATIONS[recipe.illustration] ?? ILLUSTRATIONS.veggie!;
  return (
    <div
      aria-hidden="true"
      className={cx('flex items-center justify-center', className)}
      style={{ background: `linear-gradient(135deg, ${art.from}, ${art.to})` }}
    >
      <span className="text-[min(4.5rem,45cqh)] drop-shadow-sm" style={{ containerType: 'normal' }}>
        {art.emoji}
      </span>
    </div>
  );
}

/** "Favorit · KptnCook" or "Neu für euch" (CLAUDE.md §6.2). */
export function OriginBadge({ recipe }: { recipe: Pick<RecipeCardDto, 'status' | 'source' | 'favorite'> }) {
  if (recipe.status === 'suggested') {
    return (
      <Badge tone="accent">
        <Icon name="sparkle" size={13} /> Neu für euch
      </Badge>
    );
  }
  const source = SOURCES.find((s) => s.key === recipe.source);
  const label = recipe.source === 'generated' ? 'Übernommen' : (source?.short ?? 'Eigenes');
  return (
    <Badge tone={recipe.favorite ? 'dark' : 'neutral'}>
      {recipe.favorite ? <Icon name="star" size={12} fill="currentColor" /> : null}
      {recipe.favorite ? `Favorit · ${label}` : label}
    </Badge>
  );
}

export function RecipeMeta({ recipe, servings, costCents }: { recipe: RecipeCardDto; servings?: number; costCents?: number }) {
  return (
    <ul className="text-muted flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
      <li className="inline-flex items-center gap-1.5">
        <Icon name="clock" size={15} />
        <span>
          {recipe.totalMin > 0 ? `${recipe.totalMin} Min` : 'Zeit offen'}
          <span className="sr-only"> Zubereitungszeit</span>
        </span>
      </li>
      <li className="inline-flex items-center gap-1.5">
        <Icon name="users" size={15} />
        Für {(servings ?? recipe.servings).toLocaleString('de-DE')}
      </li>
      <li className="inline-flex items-center gap-1.5">
        <Icon name="euro" size={15} />
        ca. {formatCents(costCents ?? recipe.costPerServingCents * (servings ?? recipe.servings))}
      </li>
      {recipe.kcal !== null ? (
        <li>
          {recipe.nutritionEstimated ? 'ca. ' : ''}
          {Math.round(recipe.kcal)} kcal
        </li>
      ) : null}
    </ul>
  );
}

/** Compact card for the library grid and for swap alternatives. */
export function RecipeCard({ recipe, to, footer }: { recipe: RecipeCardDto; to?: string; footer?: React.ReactNode }) {
  const body = (
    <>
      <RecipeImage recipe={recipe} className="aspect-[4/3] w-full" />
      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex flex-wrap gap-1.5">
          <OriginBadge recipe={recipe} />
          {recipe.tags.slice(0, 2).map((tag) => (
            <Badge key={tag}>{tag}</Badge>
          ))}
        </div>
        <h3 className="text-[1.05rem] leading-snug">{recipe.title}</h3>
        {recipe.description ? <p className="text-muted line-clamp-2 text-sm">{recipe.description}</p> : null}
        <div className="mt-auto pt-1">
          <RecipeMeta recipe={recipe} />
        </div>
      </div>
    </>
  );
  return (
    <article className="card flex h-full flex-col overflow-hidden">
      {to ? (
        <Link to={to} className="flex flex-1 flex-col hover:bg-forest-50/50" aria-label={recipe.title}>
          {body}
        </Link>
      ) : (
        body
      )}
      {footer ? <div className="border-line border-t p-3">{footer}</div> : null}
    </article>
  );
}
