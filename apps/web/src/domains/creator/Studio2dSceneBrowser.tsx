import { panelStatusText } from "./studio-panel-primary-status-i18n";
import { Search, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import {
  filterStudio2dScenes,
  findVerifiedStudio2dReplacement,
  getStudio2dAssetMetadata,
  isFeaturedStudio2dScene,
  isLargeStudio2dAsset,
  isRightsUnverifiedStudio2dScene,
  studio2dDisplayName,
  studio2dResolutionLabel,
  studio2dRightsLabelKo,
} from "./workspace/studio-2d-asset-quality";
import { currentStudio2dPreview, studio2dImageSource, studio2dSceneIdentity } from "./workspace/studio-2d-image-source";
import { Studio2dContentFilters } from "./workspace/Studio2dContentFilters";
import { Studio2dScenePreview } from "./Studio2dScenePreview";
import { StudioSurfaceState } from "./workspace/StudioSurfaceState";
import { useStudio2dImageReadiness } from "./workspace/useStudio2dImageReadiness";

import type { Studio2dEnvironment, Studio2dOrientation, Studio2dQualityFilter, Studio2dScene, Studio2dSort, Studio2dTimeOfDay } from "./workspace/studio-2d-asset-quality";

import { cn } from "@/shared/lib/utils";

export interface Studio2dSceneBrowserProps {
  readonly groups: readonly { readonly genre: string; readonly scenes: readonly Studio2dScene[] }[];
  readonly query: string;
  readonly onQueryChange: (query: string) => void;
  readonly genre: string;
  readonly onGenreChange: (genre: string) => void;
  readonly loading: boolean;
  readonly error: string | null;
  readonly disabled: boolean;
  readonly onPick: (scene: Studio2dScene) => void;
}

function SceneCard({ scene, replacement, disabled, onPick, onPreview }: {
  readonly scene: Studio2dScene;
  readonly replacement: Studio2dScene | null;
  readonly disabled: boolean;
  readonly onPick: (scene: Studio2dScene) => void;
  readonly onPreview: (scene: Studio2dScene) => void;
}) {
  const asset = getStudio2dAssetMetadata(scene);
  const title = studio2dDisplayName(scene);
  const source = studio2dImageSource(scene);
  const { imageRef, imageKey, state, retry } = useStudio2dImageReadiness(source, asset);
  const status = state.status;
  return <article className="min-w-0 overflow-hidden rounded-xl border border-line bg-card" data-studio-2d-asset={scene.id}>
    <button type="button" onClick={() => onPreview(scene)} aria-label={`${title} 확대 미리보기`}
      className="relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
      <img key={imageKey} ref={imageRef} src={source} alt={title} loading="lazy" decoding="async"
        className="h-full w-full object-contain" />
      {isFeaturedStudio2dScene(scene) && <span className="absolute left-1.5 top-1.5 rounded bg-card px-1.5 py-0.5 text-xs font-semibold text-accent">검수 추천</span>}
      {isRightsUnverifiedStudio2dScene(scene) && <span className="absolute left-1.5 top-1.5 rounded bg-card px-1.5 py-0.5 text-xs font-semibold text-warn">권리 미확인</span>}
    </button>
    <div className="space-y-1.5 p-2">
      <p className="line-clamp-2 min-h-8 text-xs font-semibold leading-4 text-fg" title={title}>{title}</p>
      <p className="text-xs text-fg-3">{studio2dResolutionLabel(scene)}</p>
      {asset && <p className="text-xs text-fg-3">{asset.environment} · {asset.timeOfDay}{studio2dRightsLabelKo(scene) ? ` · ${studio2dRightsLabelKo(scene)}` : ""}</p>}
      {isRightsUnverifiedStudio2dScene(scene) && <p className="text-xs leading-relaxed text-warn">권리 확인 전이에요. 상업 이용 전 확인이 필요해요.</p>}
      {asset && (asset.containsPeople || asset.containsText) && <p className="text-xs leading-relaxed text-fg-3">
        {[asset.containsPeople ? "인물 포함" : null, asset.containsText ? "문자 형태 포함" : null].filter(Boolean).join(" · ")}
      </p>}
      {asset && !isLargeStudio2dAsset(asset) && <p className="text-xs text-fg-3">소형 컷용 · 확대 주의</p>}
      {state.reason === "timeout" && <p className="text-xs text-bad">{panelStatusText("studio.panelStatus.sceneBrowser.imageDelayed", "연결이 지연됐어요. 다시 불러와 주세요.")}</p>}
      {status === "mismatch" && <p className="text-xs text-bad">원본 크기가 검수 기록과 달라요.</p>}
      {(status === "error" || status === "mismatch") ? <button type="button" className="w-full rounded-lg border border-bad/40 px-1 py-1.5 text-xs text-bad"
        onClick={retry}>{panelStatusText("studio.panelStatus.sceneBrowser.imageReload", "이미지 다시 불러오기")}</button>
        : <button type="button" aria-label={`${title} 삽입`} disabled={disabled || status !== "ready"}
          onClick={() => { if (!disabled && status === "ready") onPick(scene); }}
          className="min-h-11 w-full rounded-lg border border-line px-2 py-1.5 text-xs font-medium hover:border-accent disabled:cursor-not-allowed disabled:opacity-40">삽입</button>}
      {replacement && <button type="button" aria-label={`${title} 대신 권리 확인된 배경 ${studio2dDisplayName(replacement)} 삽입`} disabled={disabled}
        onClick={() => { if (!disabled) onPick(replacement); }}
        className="min-h-11 w-full rounded-lg border border-accent/50 px-2 py-1.5 text-xs font-semibold text-accent hover:border-accent disabled:cursor-not-allowed disabled:opacity-40">확인된 배경으로 교체</button>}
    </div>
  </article>;
}

export function Studio2dSceneBrowser({ groups, query, onQueryChange, genre, onGenreChange, loading, error, disabled, onPick }: Studio2dSceneBrowserProps) {
  const id = useId();
  const gridRef = useRef<HTMLDivElement>(null);
  const [quality, setQuality] = useState<Studio2dQualityFilter>("all");
  const [orientation, setOrientation] = useState<Studio2dOrientation>("all");
  const [sort, setSort] = useState<Studio2dSort>("recommended");
  const [emptySceneOnly, setEmptySceneOnly] = useState(false);
  const [environment, setEnvironment] = useState<Studio2dEnvironment>("all");
  const [timeOfDay, setTimeOfDay] = useState<Studio2dTimeOfDay>("all");
  const [textFreeOnly, setTextFreeOnly] = useState(false);
  const [preview, setPreview] = useState<Studio2dScene | null>(null);
  const [visibleCount, setVisibleCount] = useState(48);
  const activePreview = useMemo(() => currentStudio2dPreview(groups, preview), [groups, preview]);
  useEffect(() => {
    if (preview && !activePreview) setPreview(null);
  }, [preview, activePreview]);
  const genres = useMemo(() => [...new Set(groups.map((group) => group.genre))], [groups]);
  // Old sessions may retain the obsolete "추천" genre. Quality and genre are now independent.
  const activeGenre = genres.includes(genre) ? genre : "all";
  const results = useMemo(() => filterStudio2dScenes(groups, { query, genre: activeGenre, quality, orientation, sort, emptySceneOnly, environment, timeOfDay, textFreeOnly }),
    [groups, query, activeGenre, quality, orientation, sort, emptySceneOnly, environment, timeOfDay, textFreeOnly]);
  useEffect(() => {
    setVisibleCount(48);
    if (gridRef.current) gridRef.current.scrollTop = 0;
  }, [query, activeGenre, quality, orientation, sort, emptySceneOnly, environment, timeOfDay, textFreeOnly]);
  const reset = () => { onQueryChange(""); onGenreChange("all"); setQuality("all"); setOrientation("all"); setEmptySceneOnly(false); setSort("recommended"); setEnvironment("all"); setTimeOfDay("all"); setTextFreeOnly(false); };
  const field = "min-w-0 rounded-lg border border-line bg-card px-2 py-1.5 text-xs text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent";

  return <div className="min-w-0 space-y-3" data-studio-2d-browser="true">
    <div className="rounded-xl border border-line bg-card p-3">
      <p className="text-xs font-bold text-fg">2D 장면 라이브러리</p>
      <p className="mt-1 text-xs leading-relaxed text-fg-3">이미지를 누르면 크게 미리 보고, 삽입 버튼을 누르면 지금 고른 패널 범위에 놓여요.</p>
    </div>
    <div className="relative">
      <label htmlFor={`${id}-search`} className="sr-only">배경 이름·장소·분위기 검색</label>
      <Search size={14} aria-hidden className="absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-3" />
      <input id={`${id}-search`} type="search" placeholder="예: 비 밤, 학교, 판타지 숲" value={query} onChange={(event) => onQueryChange(event.target.value)}
        className={`${field} w-full py-2 pl-8 pr-8`} />
      {query && <button type="button" aria-label="배경 검색어 지우기" onClick={() => onQueryChange("")}
        className="absolute right-1 top-1/2 -translate-y-1/2 rounded p-1.5"><X size={14} /></button>}
    </div>
    <div className="flex flex-wrap gap-1.5" aria-label="빠른 배경 검색">
      {["학교", "실내", "밤", "비", "판타지", "로맨스"].map((tag) => <button type="button" key={tag} onClick={() => onQueryChange(tag)}
        className="rounded-full border border-line px-2 py-1 text-xs text-fg-3 hover:border-accent">{tag}</button>)}
    </div>
    <div className="grid grid-cols-2 gap-2">
      <div className="flex min-w-0 flex-col gap-1 text-xs text-fg-3"><label htmlFor={`${id}-genre`}>장르</label>
        <select id={`${id}-genre`} className={field} value={activeGenre} onChange={(event) => onGenreChange(event.target.value)}>
          <option value="all">전체 장르</option>{genres.map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
      </div>
      <div className="flex min-w-0 flex-col gap-1 text-xs text-fg-3"><label htmlFor={`${id}-quality`}>소재 구분</label>
        <select id={`${id}-quality`} className={field} value={quality} onChange={(event) => setQuality(event.target.value as Studio2dQualityFilter)}>
          <option value="all">모든 소재</option><option value="recommended">검수 추천</option><option value="rights-verified">권리 확인된 배경만</option><option value="large">큰 원본만</option><option value="raster">이미지</option><option value="vector">벡터</option>
        </select>
      </div>
      <div className="flex min-w-0 flex-col gap-1 text-xs text-fg-3"><label htmlFor={`${id}-orientation`}>원본 비율</label>
        <select id={`${id}-orientation`} className={field} value={orientation} onChange={(event) => setOrientation(event.target.value as Studio2dOrientation)}>
          <option value="all">모든 비율</option><option value="landscape">가로형</option><option value="portrait">세로형</option><option value="square">정사각형</option>
        </select>
      </div>
      <div className="flex min-w-0 flex-col gap-1 text-xs text-fg-3"><label htmlFor={`${id}-sort`}>정렬</label>
        <select id={`${id}-sort`} className={field} value={sort} onChange={(event) => setSort(event.target.value as Studio2dSort)}>
          <option value="recommended">검수 추천 우선</option><option value="resolution">원본 큰 순</option><option value="name">이름순</option>
        </select>
      </div>
    </div>
    <Studio2dContentFilters environment={environment} timeOfDay={timeOfDay} textFreeOnly={textFreeOnly}
      onEnvironmentChange={setEnvironment} onTimeOfDayChange={setTimeOfDay} onTextFreeOnlyChange={setTextFreeOnly} />
    <label htmlFor={`${id}-empty`} className="flex items-center gap-2 text-xs text-fg-2">
      <input id={`${id}-empty`} type="checkbox" checked={emptySceneOnly} onChange={(event) => setEmptySceneOnly(event.target.checked)} />인물 없는 이미지 배경만
    </label>
    <div className="flex items-center justify-between gap-2 text-xs">
      <p role="status" aria-live="polite" className="text-fg-3">{loading ? panelStatusText("studio.panelStatus.sceneBrowser.loading", "배경을 불러오는 중…") : `${results.length}개 장면`}</p>
      <button type="button" className="rounded px-2 py-1 text-fg-3 underline" onClick={reset}>필터 초기화</button>
    </div>
    {loading && !error ? <StudioSurfaceState
      state="loading" announce="none" compact
      visual={{ src: "/brand/theme-scenes/starlight-studio.svg", objectPosition: "center 42%" }}
      title="장면을 준비하고 있어요"
      description={panelStatusText("studio.panelStatus.sceneBrowser.loadingDescription", "검수된 2D 배경과 원본 크기 정보를 함께 불러오고 있어요.")}
    /> : null}
    {error ? <StudioSurfaceState
      state="error" compact
      visual={{ src: "/brand/theme-scenes/graphite-studio.svg", objectPosition: "center 44%" }}
      title={panelStatusText("studio.panelStatus.sceneBrowser.loadFailedTitle", "배경 목록을 불러오지 못했어요")}
      description={error}
    /> : null}
    {disabled && <p className="text-xs text-fg-3">{panelStatusText("studio.panelStatus.sceneBrowser.insertUnavailable", "현재 편집 상태에서는 삽입할 수 없어요. 미리보기는 사용할 수 있어요.")}</p>}
    {!loading && !error && results.length === 0 ? <StudioSurfaceState
      state="empty" announce="none" compact
      visual={{ src: "/brand/theme-scenes/ink-studio.svg", objectPosition: "center 46%" }}
      title={panelStatusText("studio.panelStatus.sceneBrowser.emptyTitle", "조건에 맞는 배경이 없어요.")}
      description={panelStatusText("studio.panelStatus.sceneBrowser.emptyDescription", "검색어나 필터를 바꾸거나 모든 장면으로 돌아가 보세요.")}
      action={<button type="button" className="rounded-lg border border-current/25 bg-card/80 px-3 py-1.5 text-xs font-semibold text-fg hover:bg-raised" onClick={reset}>모든 장면 보기</button>}
    /> : null}
    <div ref={gridRef} data-studio-2d-grid="true" className={cn("grid max-h-[min(52dvh,32rem)] grid-cols-2 gap-2 overflow-y-auto pr-1", loading && "opacity-70")}>
      {results.slice(0, visibleCount).map((scene) => <SceneCard key={studio2dSceneIdentity(scene)} scene={scene} replacement={findVerifiedStudio2dReplacement(scene, groups.flatMap((group) => group.scenes))} disabled={disabled} onPick={onPick} onPreview={setPreview} />)}
      {visibleCount < results.length && <button type="button" onClick={() => setVisibleCount((count) => count + 48)}
        className="col-span-2 rounded-lg border border-line p-3 text-xs">장면 더 보기 ({results.length - visibleCount}개 남음)</button>}
    </div>
    {activePreview && <Studio2dScenePreview key={studio2dSceneIdentity(activePreview)} scene={activePreview} disabled={disabled} onPick={onPick} onClose={() => setPreview(null)} />}
  </div>;
}
