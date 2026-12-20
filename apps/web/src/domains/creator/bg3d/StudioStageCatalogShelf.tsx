import { Search, X } from "lucide-react";
import { useState, type ReactNode } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { StudioStageAddCard } from "./StudioStageAddCard";
import {
  STUDIO_STAGE_SELECTABLE_GENRE_STARTER_BUNDLES,
  STUDIO_STAGE_VERIFIED_PROP_PACK,
  STUDIO_STAGE_SELECTABLE_TRIPO_SET_PACK,
  type StudioStageGenreStarterBundle,
  type StudioStageVerifiedMcpAssetEntry,
} from "./studio-stage-mcp-asset-packs";
import { WEBTOON_STAGE_FOLDER } from "./studio-stage-webtoon-scenes";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

type Item = StudioStageVerifiedMcpAssetEntry;
type Bundle = StudioStageGenreStarterBundle;
type Props = {
  readonly busy: boolean;
  readonly onItem: (item: Item) => void;
  readonly onBundle: (bundle: Bundle) => void;
};

// 기존 원고의 참조는 유지하되, 질감 없는 카페와 간판이 어색한 구형 매장은 추천에서 뺀다.
const previousScenes = new Set(["tripo-stage-street-cafe", "tripo-stage-convenience-store"]);
const isPrevious = (bundle: Bundle) => bundle.assetIds.some(id => previousScenes.has(id));
const normalize = (text: string) => text.normalize("NFKC").toLowerCase();
const matches = (terms: readonly string[], item: Item | Bundle) => {
  const socket = "socketBinding" in item ? item.socketBinding : undefined;
  const text = normalize([item.labelKo, item.labelEn, item.badgeKo, item.badgeEn, socket?.labelKo, socket?.labelEn].join(" "));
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
      <div className="grid grid-cols-2 gap-2 px-2 pb-2 @[440px]:grid-cols-3">{children}</div>
    </details>
  );
}

export function StudioStageCatalogShelf({ busy, onItem, onBundle }: Props) {
  const bt = useBilingual("StudioStageCatalogShelf");
  const [query, setQuery] = useState("");
  const terms = normalize(query).split(/\s+/u).filter(Boolean);
  const searching = terms.length > 0;
  const locations = STUDIO_STAGE_SELECTABLE_TRIPO_SET_PACK.filter(item => matches(terms, item));
  const sets = locations.filter(item => !previousScenes.has(item.id));
  const props = STUDIO_STAGE_VERIFIED_PROP_PACK.filter(item => matches(terms, item));
  const surface = props.filter(item => ["deskSurface", "floorSnap"].includes(item.socketBinding?.slot ?? ""));
  const wearable = props.filter(item => !surface.includes(item));
  const scenes = STUDIO_STAGE_SELECTABLE_GENRE_STARTER_BUNDLES.filter(item => matches(terms, item));
  const bundles = scenes.filter(item => !isPrevious(item));
  const archived = locations.filter(item => previousScenes.has(item.id));
  const archivedBundles = scenes.filter(isPrevious);
  const count = sets.length + props.length + bundles.length;
  const previousCount = archived.length + archivedBundles.length;

  const model = (item: Item) => {
    const socket = item.socketBinding;
    const provider = item.providerId === "tripo-3d" ? "tripo" : "meshy";
    const height = item.furnitureHeightMeters && Math.round(item.furnitureHeightMeters * 100);
    const caption = socket ? bt(socket.labelKo, socket.labelEn)
      : height ? bt(`높이 ${height} cm`, `${height} cm tall`) : bt(item.badgeKo, item.badgeEn);
    return (
      <StudioStageAddCard key={item.id} disabled={busy}
        testId={`unified-${provider}-item-${item.id}`}
        thumbnail={`${WEBTOON_STAGE_FOLDER}/catalog/${item.id}.webp`}
        label={bt(item.labelKo, item.labelEn)} caption={caption}
        onAdd={() => onItem(item)} />
    );
  };

  const bundle = (item: Bundle) => (
    <StudioStageAddCard key={item.id} disabled={busy} testId={`unified-genre-bundle-${item.id}`}
      label={bt(item.labelKo, item.labelEn)} caption={bt(item.badgeKo, item.badgeEn)}
      onAdd={() => onBundle(item)} />
  );

  return (
    <div className="mb-2 grid min-w-0 gap-2 [word-break:keep-all]" data-testid="unified-stage-catalog">
      <div className="flex min-w-0 items-center gap-2 rounded-xl border border-line bg-card pl-3 focus-within:border-accent">
        <Search size={16} className="shrink-0 text-fg-2" aria-hidden />
        <input type="search" value={query} onChange={event => setQuery(event.currentTarget.value)}
          aria-label={bt("배경과 소품 검색", "Search sets and props")}
          placeholder={bt("교실, 노트북, 헤어밴드", "Classroom, laptop, headband")}
          className="min-h-11 min-w-0 flex-1 bg-transparent text-sm text-fg placeholder:text-fg-2 [&::-webkit-search-cancel-button]:hidden" />
        {query && (
          <button type="button" aria-label={bt("검색어 지우기", "Clear search")} onClick={() => setQuery("")}
            className={cn("grid size-11 shrink-0 place-items-center rounded-xl text-fg-2 hover:bg-raised", STUDIO_FOCUS_RING)}>
            <X size={16} aria-hidden />
          </button>
        )}
      </div>
      <p role="status" className="text-xs leading-relaxed text-fg-2">
        {searching
          ? count + previousCount
            ? bt(`검색 결과 ${count + previousCount}개`, `${count + previousCount} results`)
            : bt("맞는 장면이나 소품을 찾지 못했어요. 다른 이름으로 검색해 보세요.", "No matches. Try another name.")
          : bt("묶음은 이 패널에서 이미 추가한 항목을 빼고 배치해요.", "Sets skip items already added from this panel.")}
      </p>
      <ShelfGroup title={bt("공간", "Locations")} count={sets.length} expanded>
        {sets.map(model)}
      </ShelfGroup>
      <ShelfGroup title={bt("가구와 생활 소품", "Furniture and everyday items")} count={surface.length} expanded={searching}>
        {surface.map(model)}
      </ShelfGroup>
      <ShelfGroup title={bt("착용하거나 손에 드는 소품", "Accessories and handheld items")} count={wearable.length} expanded={searching}>
        {wearable.map(model)}
      </ShelfGroup>
      <ShelfGroup title={bt("장르별 묶음", "Genre sets")} count={bundles.length} expanded={searching}>
        {bundles.map(bundle)}
      </ShelfGroup>
      <div data-testid="unified-stage-previous-scenes" hidden={!previousCount}>
        <ShelfGroup title={bt("기존 장면", "Earlier sets")} count={previousCount} expanded={searching}>
          {archived.map(model)}
          {archivedBundles.map(bundle)}
        </ShelfGroup>
      </div>
    </div>
  );
}
