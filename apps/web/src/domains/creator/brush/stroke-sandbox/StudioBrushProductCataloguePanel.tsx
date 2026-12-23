import { ArrowRight, ChevronDown, Cpu, Library, Search, SlidersHorizontal } from "lucide-react";
import { Suspense, useMemo, useState } from "react";
import { useLocation } from "react-router-dom";

import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";
import { useT } from "@/shared/lib/i18n";
import { lazyRetry } from "@/shared/lib/lazy-retry";

import "../../studio-brush-canvas-status-i18n";

import {
  BRUSH_QUALITY_CATALOG,
  brushQualityCatalogGroups,
} from "./brush-studio-quality-catalog";
import { StarterBrushStroke } from "./StarterBrushStroke";
import { BRUSH_STUDIO_V6_RECIPES } from "./brush-studio-engine";
import { resolveProductBrushV6RecipeId } from "./brush-studio-version-integration";

const LazyStudioProAtelierStyleSyncPanel = lazyRetry(
  () =>
    import("../../multipass-style-sync/StudioProAtelierStyleSyncPanel").then((module) => ({
      default: module.StudioProAtelierStyleSyncPanel,
    })),
  "StudioProAtelierStyleSyncPanel",
);

const INTERNALIZED_ENGINE_BADGES = [
  {
    title: "2차계 G펜·마루펜 닙 물리",
    detail: "필압·속도에 따른 펜촉 갈라짐과 날카로운 끝 테이퍼",
  },
  {
    title: "Kubelka-Munk 분광 안료 혼색",
    detail: "파란색+노란색이 회색이 아닌 자연스러운 녹색으로 섞이는 감산 혼색",
  },
  {
    title: "Krita·Libmypaint 다이내믹",
    detail: "기울기·속도·슬로 트래킹 및 캔버스 하부 안료 스머지 반응",
  },
  {
    title: "캘리그라피 리본 & 모서리 보존",
    detail: "급격한 방향 전환에서도 뭉개지지 않는 선화·리본 외곽선",
  },
  {
    title: "Rebelle 모세관 수채 확산·과립화",
    detail: "종이 요철 저항, 중력 기울기 이류, 꽃양배추(Backrun) 테두리 집적",
  },
  {
    title: "SAI S-레벨 · 견인줄(Pulled-String) 보정",
    detail: "가상 견인줄 데드존으로 미세 손떨림 제거 및 직각·예각 코너 보존",
  },
  {
    title: "WASM64 1-Euro C2 · 38밴드 유한층 K-M · 64KB CoW",
    detail: "90° 만화 칼선 보존 원심 스플라인, 자기 교차 무탁화 수채 워시, 무그을음 소벨 임파스토",
  },
] as const;

function editorHref(
  baseHref: string,
  productBrushId: string,
  recipeId: string,
): string {
  const separator = baseHref.includes("?") ? "&" : "?";
  const params = new URLSearchParams({
    applyRecipe: "1",
    productBrush: productBrushId,
    recipe: recipeId,
  });
  params.sort();
  return `${baseHref}${separator}${params.toString()}`;
}

function pickerHref(productBrushId: string): string {
  return `/studio/assets/brushes?selected=${encodeURIComponent(productBrushId)}`;
}

const FIRST_BRUSHES = 8;

/** Shows the single curated product catalogue shared by the picker and Brush Editor. */
export function StudioBrushProductCataloguePanel({
  baseHref,
}: {
  readonly baseHref: string;
}) {
  const t = useT();
  const location = useLocation();
  const selectedProductBrush = useMemo(
    () => new URLSearchParams(location.search).get("productBrush"),
    [location.search],
  );
  const bt = useBilingual("StudioBrushProductCataloguePanel");
  const [showDetail, setShowDetail] = useState(false);
  const [proAtelierOpen, setProAtelierOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [selectedGroup, setSelectedGroup] = useState<string>(selectedProductBrush ? "all" : "essential");
  const [expanded, setExpanded] = useState(Boolean(selectedProductBrush));
  const groups = useMemo(() => brushQualityCatalogGroups(), []);
  const recipeNames = useMemo(
    () =>
      new Map(
        BRUSH_STUDIO_V6_RECIPES.map((recipe) => [recipe.id, recipe.label]),
      ),
    [],
  );
  const filtered = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase("ko-KR");
    return BRUSH_QUALITY_CATALOG.filter((entry) => {
      // 이름을 찾을 때는 고른 묶음에 가두지 않고 기본 추천 밖도 함께 찾는다.
      if (!normalized && selectedGroup === "essential" && !entry.quick) return false;
      if (
        selectedGroup !== "all" &&
        selectedGroup !== "essential" &&
        entry.group !== selectedGroup
      ) {
        return false;
      }
      if (!normalized) return true;
      return `${entry.name} ${entry.id} ${entry.group} ${entry.signature} ${entry.engine}`
        .toLocaleLowerCase("ko-KR")
        .includes(normalized);
    });
  }, [query, selectedGroup]);
  const filters = [
    { id: "essential", label: bt(`입문자 필수 추천 (${BRUSH_QUALITY_CATALOG.filter((entry) => entry.quick).length})`, `Essentials (${BRUSH_QUALITY_CATALOG.filter((entry) => entry.quick).length})`) },
    { id: "all", label: bt(`전체 (${BRUSH_QUALITY_CATALOG.length})`, `All (${BRUSH_QUALITY_CATALOG.length})`) },
    ...groups.map((group) => ({ id: group, label: group })),
  ].map((item) => ({ ...item, active: selectedGroup === item.id, onSelect: () => { setSelectedGroup(item.id); setExpanded(false); } }));
  // 찾는 중이거나 이미 고른 붓이 있으면 모두 보인다. 처음에는 몇 자루만 꺼내 둔다.
  const shown = expanded || query.trim() ? filtered : filtered.slice(0, FIRST_BRUSHES);
  const activeFilter = filters.find((item) => item.active) ?? { label: selectedGroup };

  return (
    <section aria-label={bt("시작 브러시", "Starter brushes")}>
      <SiteDisclosure
        title={bt("시작 브러시", "Starter brushes")}
        icon={Library}
        badge={<span className="text-sm tabular-nums text-fg-2">{BRUSH_QUALITY_CATALOG.length}</span>}
        defaultOpen
      >
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label={bt("브러시 용도별 빠른 필터", "Filter brushes by use")}>
            <MoreMenu label={bt("브러시 용도", "Brush use")} text={activeFilter.label} items={filters} />
          </div>
          <button
            type="button"
            aria-pressed={showDetail}
            onClick={() => setShowDetail((current) => !current)}
            className="inline-flex min-h-11 items-center rounded-xl border border-line bg-panel px-3 text-sm font-semibold text-fg-2 hover:bg-raised aria-pressed:border-accent/60 aria-pressed:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
          >
            {bt("설명", "Details")}
          </button>
          <label className="relative block min-w-40 flex-1">
            <span className="sr-only">제품 브러시 검색</span>
            <Search
              size={16}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-3"
              aria-hidden="true"
            />
            <input
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
              placeholder="이름·재질·엔진·그룹 검색"
              className="min-h-11 w-full rounded-xl border border-line bg-panel pl-10 pr-3 text-sm text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
            />
          </label>
        </div>
        <p className="sr-only" aria-live="polite">
          {filtered.length} / {BRUSH_QUALITY_CATALOG.length}종
        </p>
        <div className="mt-4">
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            {shown.map((entry) => {
              const recipeId = resolveProductBrushV6RecipeId(entry);
              const href = recipeId
                ? editorHref(baseHref, entry.id, recipeId)
                : pickerHref(entry.id);
              const isSelected = selectedProductBrush === entry.id;
              return (
                <Link
                  key={entry.id}
                  href={href}
                  aria-current={isSelected ? "true" : undefined}
                  data-studio-brush-product-target={entry.id}
                  className={`group rounded-2xl border p-3.5 transition-colors hover:border-accent/45 hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 ${
                    isSelected
                      ? "border-accent/65 bg-accent/10"
                      : "border-line bg-panel/55"
                  }`}
                >
                  <StarterBrushStroke brushId={entry.id} erase={entry.group === "지우개"} />
                  <span className="mt-2 flex items-start justify-between gap-3">
                    <span>
                      <strong className="block text-sm text-fg">{entry.name}</strong>
                      {showDetail ? <span className="mt-1 block text-xs font-semibold text-fg-2">{entry.group}</span> : null}
                    </span>
                  </span>
                  {showDetail ? (
                    <>
                      <span className="mt-2 block text-xs font-bold text-fg-3">{entry.quick ? "기본" : "전문"}</span>
                      <span className="mt-2 block text-xs leading-5 text-fg-3">
                        {entry.signature}
                      </span>
                      <span className="mt-2 block rounded-lg border border-line bg-card/70 px-2.5 py-1.5 text-xs font-semibold text-fg-2">
                        {entry.engine}
                      </span>
                      <span className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-accent">
                        {recipeId
                          ? `${recipeNames.get(recipeId) ?? recipeId} 기반으로 시작`
                          : "브러시 선택에서 사용하기"}
                        <ArrowRight
                          size={13}
                          className="transition-transform group-hover:translate-x-1"
                          aria-hidden="true"
                        />
                      </span>
                    </>
                  ) : null}
                </Link>
              );
            })}
          </div>
          {filtered.length > shown.length ? (
            <button type="button" onClick={() => setExpanded(true)}
              className="mt-3 flex min-h-11 w-full items-center justify-center rounded-xl border border-line bg-transparent px-4 text-sm font-bold text-fg hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent">
              {bt(`${filtered.length - shown.length}개 더`, `${filtered.length - shown.length} more`)}
            </button>
          ) : null}
          {filtered.length === 0 ? (
            <p
              className="mt-4 rounded-xl border border-line bg-panel/55 px-3 py-5 text-center text-sm text-fg-3"
              role="status"
            >
              {t("studio.brushCanvasStatus.brushLab.catalogueEmpty", "일치하는 제품 브러시가 없어요.")}
            </p>
          ) : null}
        </div>
      </SiteDisclosure>

      <SiteDisclosure
        className="mt-3"
        title={bt("브러시 엔진", "Brush engines")}
        icon={Cpu}
        badge={<span className="text-sm tabular-nums text-fg-2">{INTERNALIZED_ENGINE_BADGES.length}</span>}
      >
          <p className="mt-1 max-w-4xl text-xs leading-5 text-fg-3">
            실제 렌더 결과·손맛·재질이 구분되는 대표만 남겼어요. 비슷한 구현 변형과 이전
            설계명은 별도 브러시로 노출하지 않으며, 브러시 선택과 전체 편집이 같은 목록·엔진 설명·특성 정보를
            사용해요.
          </p>
      <div
        data-testid="brush-catalogue-engine-summary"
        className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4"
        aria-label="내재화 브러시 엔진 핵심 기술"
      >
        {INTERNALIZED_ENGINE_BADGES.map((item) => (
          <div
            key={item.title}
            className="rounded-2xl border border-line bg-panel/45 px-3 py-2.5"
          >
            <p className="flex items-center gap-1.5 text-xs font-extrabold text-fg">
              <Cpu size={13} className="shrink-0 text-accent" aria-hidden="true" />
              {item.title}
            </p>
            <p className="mt-1 text-xs leading-4 text-fg-3">{item.detail}</p>
          </div>
        ))}
      </div>

      </SiteDisclosure>

      <div className="mt-3">
        <details
          data-testid="studio-pro-atelier-style-sync-disclosure"
          className="group/pro-atelier rounded-2xl border border-line bg-panel/65"
          onToggle={(event) => setProAtelierOpen(event.currentTarget.open)}
        >
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm font-bold text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent/70 [&::-webkit-details-marker]:hidden">
            <span className="flex min-w-0 items-center gap-2.5">
              <SlidersHorizontal size={15} className="shrink-0 text-accent" aria-hidden="true" />
              <span className="min-w-0 [word-break:keep-all]">
                전문가 드로잉 8선 · 실시간 컷-대-컷 화풍 일체화 엔진
              </span>
            </span>
            <ChevronDown
              size={16}
              className="shrink-0 text-fg-3 transition-transform group-open/pro-atelier:rotate-180 motion-reduce:transition-none"
              aria-hidden="true"
            />
          </summary>
          {proAtelierOpen ? (
            <div className="border-t border-line p-3 sm:p-4">
              <Suspense
                fallback={
                  <div
                    role="status"
                    className="rounded-xl border border-line bg-card px-4 py-3 text-xs text-fg-2"
                  >
                    {t("studio.brushCanvasStatus.brushLab.connecting", "브러시 프로그램 연결 중")}
                  </div>
                }
              >
                <LazyStudioProAtelierStyleSyncPanel />
              </Suspense>
            </div>
          ) : null}
        </details>
      </div>
    </section>
  );
}
