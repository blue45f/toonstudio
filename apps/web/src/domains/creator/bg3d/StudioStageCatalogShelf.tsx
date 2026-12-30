import { Search, X } from "lucide-react";
import { useState, type ReactNode } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { StudioStageScenePreview, StudioStageEmptyPreview, type StudioStagePreviewSurface } from "./StudioStageScenePreview";
import { StudioStageAddCard } from "./StudioStageAddCard";
import {
  STUDIO_STAGE_SELECTABLE_GENRE_STARTER_BUNDLES,
  STUDIO_STAGE_CATALOG_PROPS,
  selectableStageLocations,
  type StudioStageGenreStarterBundle,
  type StudioStageVerifiedMcpAssetEntry,
} from "./studio-stage-mcp-asset-packs";
import { stageGenreItems, type StageGenreChoice } from "./studio-stage-genre";
import { canSelectStudioStageCatalogEntry } from "./studio-stage-catalog-review";
import { stageBundlePreview, stageLocationPreview, WEBTOON_STAGE_FOLDER } from "./studio-stage-illustrated-models";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

type Item = StudioStageVerifiedMcpAssetEntry;
type Bundle = StudioStageGenreStarterBundle;

type Props = {
  readonly busy: boolean;
  readonly genre?: StageGenreChoice | null;
  readonly profile?: "desktop" | "mobile";
  readonly preview?: StudioStagePreviewSurface | null;
  readonly browse?: "sets" | "props";
  readonly placed: readonly string[];
  readonly includeExisting: boolean;
  readonly onIncludeExisting: (value: boolean) => void;
  readonly onItem: (item: Item) => void;
  readonly onBundle: (bundle: Bundle) => void;
};

const normalize = (text: string) => text.normalize("NFKC").toLowerCase();
const matches = (terms: readonly string[], item: Item | Bundle) => {
  const socket = "socketBinding" in item ? item.socketBinding : undefined;
  const text = normalize([item.labelKo, item.labelEn, item.badgeKo, item.badgeEn, socket?.labelKo, socket?.labelEn,
    ...("summaryKo" in item ? [item.summaryKo, item.summaryEn] : [])].join(" "));
  return terms.every(term => text.includes(term));
};

function ShelfGroup({ title, count, children, expanded }: {
  readonly title: string;
  readonly count: number;
  readonly children: ReactNode;
  readonly expanded: boolean;
}) {
  if (count === 0) return null;
  return (
    <details open={expanded} className="rounded-xl border border-line bg-panel">
      <summary className={cn("min-h-11 cursor-pointer rounded-xl px-3 py-3 text-sm font-semibold text-fg hover:bg-raised", STUDIO_FOCUS_RING)}>
        {title} <span className="ml-1 text-xs tabular-nums text-fg-2">{count}</span>
      </summary>
      <div className={cn("grid gap-2 px-2 pb-2", count === 1 ? "grid-cols-1" : "grid-cols-2 @[440px]:grid-cols-3")}>{children}</div>
    </details>
  );
}

function catalogChoices(profile: "desktop" | "mobile", terms: readonly string[], genre: StageGenreChoice | null) {
  const sets = selectableStageLocations(profile).filter(item => matches(terms, item));
  const props = STUDIO_STAGE_CATALOG_PROPS.filter(item => matches(terms, item) && canSelectStudioStageCatalogEntry(item));
  const bundles = STUDIO_STAGE_SELECTABLE_GENRE_STARTER_BUNDLES.filter(item => matches(terms, item));
  const all = { sets, props, bundles };
  if (!genre) return { ...all, outsideGenre: false };

  // 묶음 이름이 검색어와 달라도 그 안의 소재는 낱개로 찾을 수 있다.
  const featured = stageGenreItems(STUDIO_STAGE_SELECTABLE_GENRE_STARTER_BUNDLES, genre.bundles);
  const ids = new Set([...genre.extras, ...featured.flatMap(bundle => bundle.assetIds)]);
  const recommended = {
    sets: sets.filter(item => ids.has(item.id)),
    props: props.filter(item => ids.has(item.id)),
    bundles: stageGenreItems(bundles, genre.bundles),
  };
  if (recommended.sets.length || recommended.props.length || recommended.bundles.length) {
    return { ...recommended, outsideGenre: false };
  }
  return { ...all, outsideGenre: Boolean(sets.length || props.length || bundles.length) };
}

export function StudioStageCatalogShelf({
  busy, genre = null, profile = "desktop", onItem, onBundle, placed, includeExisting, onIncludeExisting, preview, browse,
}: Props) {
  const bt = useBilingual("StudioStageCatalogShelf");
  const [query, setQuery] = useState("");
  const terms = normalize(query).split(/\s+/u).filter(Boolean);
  const searching = terms.length > 0;
  const { sets, props, bundles, outsideGenre } = catalogChoices(profile, terms, genre);
  const surface = props.filter(item => ["deskSurface", "floorSnap"].includes(item.socketBinding?.slot ?? ""));
  const wearable = props.filter(item => !surface.includes(item));

  const model = (item: Item) => {
    const socket = item.socketBinding;
    const location = sets.includes(item);
    const provider = item.providerId.replace("-3d", "");
    const height = item.furnitureHeightMeters && Math.round(item.furnitureHeightMeters * 100);
    const caption = socket ? bt(socket.labelKo, socket.labelEn)
      : height ? bt(`높이 ${height} cm`, `${height} cm tall`) : bt(item.badgeKo, item.badgeEn);
    return {
      id: item.id, testId: `unified-${provider}-item-${item.id}`,
      thumbnail: (!location && item.thumbnailUrl) || `${WEBTOON_STAGE_FOLDER}/catalog/${item.id}.webp`,
      fullSource: location ? stageLocationPreview(item.id) : undefined,
      label: bt(item.labelKo, item.labelEn), caption, onAdd: () => onItem(item),
    };
  };

  const present = new Set(placed);
  const bundle = (item: Bundle) => {
    const count = item.assetIds.filter(id => !present.has(id)).length;
    const detail = bt(item.badgeKo, item.badgeEn);
    const caption = includeExisting || count === item.assetIds.length ? detail
      : count ? bt(`${count}개만 추가 · ${detail}`, `Add ${count} missing · ${detail}`)
      : bt("모두 배치됨", "All placed");
    return {
      id: item.id, testId: `unified-genre-bundle-${item.id}`,
      thumbnail: `${WEBTOON_STAGE_FOLDER}/catalog/${item.id}.webp`,
      fullSource: stageBundlePreview(item.id),
      label: bt(item.labelKo, item.labelEn), caption, onAdd: () => onBundle(item),
    };
  };

  const spaces = [
    { id: "sets", title: bt("장르별 묶음", "Genre sets"), cards: bundles.map(bundle) },
    { id: "locations", title: bt("공간", "Locations"), cards: sets.map(model) },
  ];
  const objects = [
    { id: "props", title: bt("가구와 생활 소품", "Furniture and everyday items"), cards: surface.map(model) },
    { id: "wearable", title: bt("착용하거나 손에 드는 소품", "Accessories and handheld items"), cards: wearable.map(model) },
  ];
  const groups = browse === "props" ? [...objects, ...spaces] : [...spaces, ...objects];
  const expanded = genre ? groups.find(group => group.cards.length)?.id : browse ?? "locations";
  type Card = ReturnType<typeof model | typeof bundle>;
  const cards = groups.flatMap<Card>(group => group.cards);
  const count = cards.length;
  const [previewId, setPreviewId] = useState<string | null>(null);
  const index = Math.max(0, cards.findIndex(card => card.id === previewId));
  const active = preview && !busy ? cards[index] : undefined;
  function search(next: string) {
    setQuery(next);
    setPreviewId(null);
  }

  return (
    <div className="mb-2 grid min-w-0 gap-2 [word-break:keep-all]" data-testid="unified-stage-catalog" data-profile={profile}>
      {preview && active && (
        <StudioStageScenePreview surface={preview} title={active.label} caption={active.caption}
          source={active.thumbnail} fullSource={active.fullSource}
          showSetOnly busy={busy} count={count} index={index} onPick={next => setPreviewId(cards[next].id)} onAdd={active.onAdd} />
      )}
      {preview && !count && <StudioStageEmptyPreview surface={preview} busy={busy} onReset={() => search("")} />}
      <div className="flex min-w-0 items-center gap-2 rounded-xl border border-line bg-card pl-3 focus-within:border-accent">
        <Search size={16} className="shrink-0 text-fg-2" aria-hidden />
        <input type="search" value={query} onChange={event => search(event.currentTarget.value)}
          aria-label={bt("배경과 소품 검색", "Search sets and props")}
          placeholder={bt("교실, 노트북, 헤어밴드", "Classroom, laptop, headband")}
          className="min-h-11 min-w-0 flex-1 bg-transparent text-sm text-fg placeholder:text-fg-2 [&::-webkit-search-cancel-button]:hidden" />
        {query && (
          <button type="button" aria-label={bt("검색어 지우기", "Clear search")} onClick={() => search("")}
            className={cn("grid size-11 shrink-0 place-items-center rounded-xl text-fg-2 hover:bg-raised", STUDIO_FOCUS_RING)}>
            <X size={16} aria-hidden />
          </button>
        )}
      </div>
      <p role="status" className="text-xs leading-relaxed text-fg-2">
        {outsideGenre
          ? bt(`추천 항목이 없어 모든 장르에서 ${count}개를 찾았어요.`, `No genre matches. Found ${count} across all genres.`)
          : searching
            ? count
              ? bt(`검색 결과 ${count}개`, `${count} results`)
              : bt("맞는 장면이나 소품을 찾지 못했어요. 다른 이름으로 검색해 보세요.", "No matches. Try another name.")
            : bundles.length
              ? bt("묶음을 추가할 때 장면에 있는 소재는 건너뛰어요.", "Sets skip items already in the scene.")
              : bt(`소재 ${count}개`, `${count} items`)}
      </p>
      {placed.length > 0 && bundles.length > 0 && (
        <label className="flex min-h-11 cursor-pointer items-center gap-2 px-2 text-xs text-fg [word-break:keep-all]">
          <input className="size-4 shrink-0 accent-accent" type="checkbox" checked={includeExisting} disabled={busy}
            onChange={event => onIncludeExisting(event.currentTarget.checked)} />
          {bt("묶음에 이미 있는 소재도 추가", "Include existing items when adding sets")}
        </label>
      )}
      {groups.map(({ id, title, cards: items }) => (
        <ShelfGroup key={id} title={title} count={items.length} expanded={searching || id === expanded}>
          {items.map(({ id: cardId, ...card }) => <StudioStageAddCard key={cardId} {...card} disabled={busy} horizontal={items.length === 1}
            previewing={active?.id === cardId} onPreview={preview ? () => setPreviewId(cardId) : undefined} />)}
        </ShelfGroup>
      ))}
    </div>
  );
}
