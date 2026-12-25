import { ChevronDown, Image as ImageIcon } from "lucide-react";

import { preferredScrollBehavior } from "@/shared/lib/preferred-scroll-behavior";
import { useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { resolveAtelierClarityHeroLocale } from "@/shared/audio/atelier-clarity-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { PictureGrid, PictureTile } from "@/shared/components/scene/PictureTile";
import { SCENE_NARROW } from "@/shared/components/scene/scene-breakpoint";
import { useMediaQuery } from "@/shared/hooks/use-media-query";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { useI18n } from "@/shared/lib/i18n";
import catalogData from "./material-atlas/catalog.json";
import {
  filterMaterials, makeMaterialBoard, materialSelectionFromParams, materialShareUrl,
  materialSpecification, MATERIAL_KINDS, MATERIAL_PROVIDERS, MAX_MATERIAL_NOTE,
  MAX_MATERIAL_SELECTION, parseMaterialBoard, parseMaterialCatalog, sortMaterials, toggleMaterialSelection,
} from "./material-atlas/model";
import type { MaterialAsset, MaterialCatalog, MaterialKind, MaterialProvider, MaterialSortMode } from "./material-atlas/model";
import { MATERIAL_STUDIES } from "./material-atlas/studies";
import {
  buildMaterialAtlasCsv,
  parseShaderPassParam,
  parseTileScaleParam,
  type AtlasShaderPassId,
  type AtlasTileScaleId,
} from "./material-atlas-csv";
import { MaterialAdvantageBanner } from "./material-discovery/MaterialAdvantageBanner";
import { MaterialFilterChips } from "./material-discovery/MaterialFilterChips";
import { MaterialFirstVisitGuide } from "./material-discovery/MaterialFirstVisitGuide";
import { MaterialSearchAutocomplete } from "./material-discovery/MaterialSearchAutocomplete";
import { MaterialTrendingCarousel } from "./material-discovery/MaterialTrendingCarousel";
import {
  MATERIAL_DRAG_MIME,
  TRENDING_MATERIAL_KEYWORDS,
  buildTrendingMaterials,
  saveRecentMaterialSearch,
  serializeMaterialDrag,
  storeMaterialDrop,
} from "./material-discovery/material-search-ux";
import "./material-discovery/material-discovery.css";
import { RESOURCE_BUTTON, RESOURCE_INPUT } from "./navigation";
import { AtelierScreentoneSwatchStrip } from "./AtelierScreentoneSwatchStrip";
import { MaterialAtlasVisualStrip } from "./MaterialAtlasVisualStrip";
import { r5ResourcesStatusText } from "./r5-cat1-status-i18n";
import { resourceStatusText } from "./resource-status-i18n";
import { ResourceLayout } from "./ResourceLayout";
import "./resource-search.css";

const CATALOG = parseMaterialCatalog(catalogData);
const PAGE_SIZE = 12;
const TRENDING = CATALOG ? buildTrendingMaterials(CATALOG.assets, 6) : [];

function ShaderPassSwatch({ passId }: { passId: AtlasShaderPassId }) {
  if (passId === "cel-step-2tone") {
    return (
      <svg viewBox="0 0 24 24" className="size-4 shrink-0" aria-hidden="true">
        <circle cx="12" cy="12" r="9" fill="currentColor" fillOpacity="0.14" stroke="currentColor" strokeWidth="1.6" />
        <path d="M12 3a9 9 0 0 1 0 18c-3.5 0-5.2-4-5.2-9S8.5 3 12 3Z" fill="currentColor" fillOpacity="0.45" />
      </svg>
    );
  }
  if (passId === "hatching-screentone-lt") {
    return (
      <svg viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
        <rect x="4" y="4" width="16" height="16" rx="3" />
        <path d="M5 13 13 5M5 19 19 5M11 19 19 11" opacity="0.75" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <rect x="4" y="5" width="16" height="14" rx="3" fill="currentColor" fillOpacity="0.12" />
      <path d="M7 15c2.5-2.5 5-2.5 7.5-1M8 9.5l3 2" strokeLinecap="round" />
      <circle cx="15.5" cy="9.5" r="1.4" fill="currentColor" stroke="none" />
    </svg>
  );
}

const SHADER_PASS_OPTIONS: readonly {
  readonly id: AtlasShaderPassId;
  readonly ko: string;
  readonly en: string;
  readonly detailKo: string;
  readonly detailEn: string;
}[] = [
  {
    id: "cel-step-2tone",
    ko: "2단 셀 음영 툰 패스",
    en: "2-Tone Cel Shader Pass",
    detailKo: "PBR 알베도·노멀 맵을 웹툰 배경용 2단 셀 셰이딩 음영으로 양자화해요.",
    detailEn: "Quantizes PBR albedo and normal maps into clean 2-step cel-shaded webtoon shadow bands.",
  },
  {
    id: "hatching-screentone-lt",
    ko: "선화·스크린톤 LT 추출",
    en: "Hatching Screentone LT",
    detailKo: "깊이·곡률 경계에서 외곽선과 망점 스크린톤(LT) 레이어를 분리 추출해요.",
    detailEn: "Extracts contour linework and halftone screentone LT layers from depth and curvature edges.",
  },
  {
    id: "pbr-wet-specular",
    ko: "젖은 노면 PBR 하이라이트",
    en: "PBR Wet Specular Pass",
    detailKo: "야경·우천 씬을 위해 거칠기(Roughness) 맵 기반 수면 반사 하이라이트를 강조해요.",
    detailEn: "Boosts roughness-driven wet surface specular highlights for rain and night alley scenes.",
  },
];

const TILE_SCALE_OPTIONS: readonly {
  readonly id: AtlasTileScaleId;
  readonly ko: string;
  readonly en: string;
  readonly detailKo: string;
  readonly detailEn: string;
}[] = [
  {
    id: "1k-mobile-fast",
    ko: "1K 모바일 경량 타일",
    en: "1K Mobile Fast Tile",
    detailKo: "1024px 심리스 반복 타일 · 원거리 배경 및 모바일 브라우저 고속 프리뷰용",
    detailEn: "1024px seamless repeat tile optimized for distant backdrops and mobile canvas preview",
  },
  {
    id: "2k-webtoon-standard",
    ko: "2K 웹툰 원고 표준",
    en: "2K Webtoon Standard",
    detailKo: "2048px 표준 해상도 · 가로 690~800px 세로 스크롤 웹툰 본편 클로즈업 대응",
    detailEn: "2048px standard resolution matched to 690-800px vertical-scroll webtoon close-ups",
  },
  {
    id: "4k-print-master",
    ko: "4K 단행본 인쇄 마스터",
    en: "4K Print Master",
    detailKo: "4096px 무손실 디테일 · 300~600dpi 단행본 인쇄 및 키비주얼 포스터 원고용",
    detailEn: "4096px master detail suitable for 300-600dpi print volumes and key visual posters",
  },
];
/** 종류 셋은 우리 그림으로 고른다. 제공처 그림은 켤 때만 받는다. */
const KIND_TILES = [
  { id: "texture", scene: "stamp", ko: "재질", en: "Textures" },
  { id: "model", scene: "model", ko: "소품", en: "Props" },
  { id: "hdri", scene: "sky", ko: "하늘빛", en: "Skies" },
] as const;
function downloadMaterialFile(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const anchor = document.createElement("a");
  anchor.href = url; anchor.download = name; document.body.append(anchor);
  try { anchor.click(); } finally { anchor.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
}
function MaterialPreview({ asset, enabled }: { asset: MaterialAsset; enabled: boolean }) {
  const [failed, setFailed] = useState(false);
  return <div className="grid size-full place-items-center overflow-hidden bg-raised">
    {enabled && asset.thumbnailUrl && !failed
      ? <img className="h-full w-full object-contain" src={asset.thumbnailUrl} alt={`${asset.title} 제공처 미리보기`} width={256} height={256} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
      : <div className="p-4 text-center"><p className="m-0 text-5xl text-accent" aria-hidden="true">{asset.kind === "texture" ? "▧" : asset.kind === "model" ? "◇" : "◐"}</p>{failed || enabled ? <p className="mt-2 mb-0 text-xs text-fg-2">{failed ? resourceStatusText("resources.status.atlas.previewFailed", "미리보기를 불러오지 못했어요") : "원문에서 이미지 확인"}</p> : null}</div>}
  </div>;
}
/** 그림을 누르면 담는다. 캔버스로 보내기와 원문은 담은 목록에 있다. */
function MaterialCard({ asset, selected, previews, onToggle }: {
  asset: MaterialAsset; selected: boolean; previews: boolean; onToggle: () => void;
}) {
  const [dragging, setDragging] = useState(false);
  return <div
    draggable
    onDragStart={(event) => { event.dataTransfer.setData(MATERIAL_DRAG_MIME, serializeMaterialDrag(asset)); event.dataTransfer.effectAllowed = "copy"; setDragging(true); }}
    onDragEnd={() => setDragging(false)}
    className={`min-w-0 ${dragging ? "md-dragging" : ""}`}>
    <PictureTile
      label={asset.title}
      art={<MaterialPreview asset={asset} enabled={previews} />}
      selected={selected}
      onSelect={onToggle}
      description={`${selected ? "담은 소재 해제" : "소재 담기"}. ${MATERIAL_PROVIDERS[asset.provider].name} · ${MATERIAL_KINDS[asset.kind]} · CC0. ${asset.tags.slice(0, 6).join(" · ")}. 크레딧: ${asset.authors.join(", ") || MATERIAL_PROVIDERS[asset.provider].name}`}
    />
  </div>;
}
function MaterialAtlasWorkspace({ catalog }: { catalog: MaterialCatalog }) {
  const lang = useI18n((state) => state.lang);
  const isKo = lang.startsWith("ko");
  const pickLang = (ko: string, en: string) => (isKo ? ko : en);
  const [params, setParams] = useSearchParams();
  const shaderPass = parseShaderPassParam(params.get("pass"));
  const tileScale = parseTileScaleParam(params.get("scale"));
  const activePass = SHADER_PASS_OPTIONS.find((item) => item.id === shaderPass) ?? SHADER_PASS_OPTIONS[0];
  const activeScale = TILE_SCALE_OPTIONS.find((item) => item.id === tileScale) ?? TILE_SCALE_OPTIONS[0];
  const [previews, setPreviews] = useState(false);
  const [note, setNote] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [shareUrl, setShareUrl] = useState("");
  const query = (params.get("q") ?? "").slice(0, 80);
  const providerValue = params.get("provider") ?? "all";
  const provider: MaterialProvider | "all" = providerValue === "polyhaven" || providerValue === "ambientcg" ? providerValue : "all";
  const kindValue = params.get("kind") ?? "all";
  const kind: MaterialKind | "all" = kindValue === "texture" || kindValue === "model" || kindValue === "hdri" ? kindValue : "all";
  const study = MATERIAL_STUDIES.find((candidate) => candidate.id === params.get("study"));
  const selectedIds = materialSelectionFromParams(params, catalog.assets);
  const sortRaw = params.get("sort") ?? "curated";
  const sortMode: MaterialSortMode = sortRaw === "relevance" || sortRaw === "title-asc" || sortRaw === "tag-rich" ? sortRaw : "curated";
  const selectedOnly = params.get("picked") === "1";
  const selected = selectedIds.flatMap((id) => catalog.assets.find((asset) => asset.id === id) ?? []);
  const filteredResults = filterMaterials(catalog.assets, { query, provider, kind, study, selectedOnly, selectedIds });
  const results = sortMaterials(filteredResults, sortMode === "curated" && query.trim() ? "relevance" : sortMode, query);
  const totalPages = Math.max(1, Math.ceil(results.length / PAGE_SIZE));
  const rawPage = Number(params.get("page") ?? 1);
  const page = Math.min(totalPages, Math.max(1, Number.isSafeInteger(rawPage) ? rawPage : 1));
  const shown = results.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const providerCounts: Record<string, number> = {};
  const kindCounts: Record<string, number> = {};
  for (const asset of catalog.assets) {
    providerCounts[asset.provider] = (providerCounts[asset.provider] ?? 0) + 1;
    kindCounts[asset.kind] = (kindCounts[asset.kind] ?? 0) + 1;
  }
  const changeParams = (changes: Record<string, string>, resetPage = true) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) { if (value && value !== "all") next.set(key, value); else next.delete(key); }
    if (resetPage) next.delete("page");
    setParams(next, { replace: true }); setShareUrl("");
  };
  const selectShaderPass = (nextPass: AtlasShaderPassId) => {
    changeParams({ pass: nextPass === "cel-step-2tone" ? "" : nextPass }, false);
  };
  const selectTileScale = (nextScale: AtlasTileScaleId) => {
    changeParams({ scale: nextScale === "1k-mobile-fast" ? "" : nextScale }, false);
  };
  const toggleSelected = (id: string) => {
    const next = toggleMaterialSelection(selectedIds, id);
    if (next === selectedIds) { setStatus(`소재는 최대 ${MAX_MATERIAL_SELECTION}개까지 담을 수 있어요. 먼저 담은 소재를 해제하세요.`); return; }
    changeParams({ items: next.join(",") }, false);
    setStatus(next.includes(id) ? "장면 소재 목록에 담았어요." : "장면 소재 목록에서 해제했어요.");
  };
  const sendToStudio = (asset: MaterialAsset) => {
    if (storeMaterialDrop(asset)) {
      setStatus(resourceStatusText("resources.status.atlas.sentToStudio", { title: asset.title }, "\"{title}\" 소재를 스튜디오로 보냈어요. 새 작업 화면에서 불러오세요."));
    } else {
      setError(resourceStatusText("resources.status.atlas.dropSaveFailed", "소재 전달 정보를 저장하지 못했어요. 브라우저 저장소를 확인하세요."));
    }
  };
  const submitSearch = (term: string) => {
    saveRecentMaterialSearch(term);
    changeParams({ q: term, study: "" });
  };
  const exportFile = (format: "json" | "markdown" | "csv") => {
    setError("");
    try {
      if (format === "json") downloadMaterialFile("toonstudio-material-board.json", JSON.stringify(makeMaterialBoard(selectedIds, note, study?.id ?? ""), null, 2), "application/json;charset=utf-8");
      else if (format === "csv") downloadMaterialFile("toonstudio-material-board.csv", buildMaterialAtlasCsv(selected, { selectedIds, shaderPassLabel: activePass.ko, tileScaleLabel: activeScale.ko, studyTitle: study?.title }), "text/csv;charset=utf-8");
      else downloadMaterialFile("toonstudio-material-specification.md", materialSpecification(catalog, selectedIds, note, study), "text/markdown;charset=utf-8");
      setStatus(format === "json" ? "보드 JSON 내보내기를 요청했어요. 다운로드 목록을 확인하세요." : format === "csv" ? "선택 소재 CSV 내보내기를 요청했어요. 다운로드 목록을 확인하세요." : "출처가 포함된 소재 명세서 내보내기를 요청했어요.");
    } catch { setError(resourceStatusText("resources.status.atlas.exportStartFailed", "파일 내보내기를 시작하지 못했어요. 브라우저의 다운로드 권한을 확인하세요.")); }
  };
  const importFile = async (file: File) => {
    setError("");
    try {
      if (file.size > 40_000) throw new Error("40KB 이하의 소재 보드 JSON만 불러올 수 있어요.");
      const { board, missing } = parseMaterialBoard(await file.text(), catalog.assets, MATERIAL_STUDIES);
      changeParams({ items: board.selectedIds.join(","), study: board.studyId, q: "", kind: "", provider: "" });
      setNote(board.note);
      setStatus(missing ? r5ResourcesStatusText("r5cat1.creatorResources.atlas.boardLoadedMissing", { missing }, "보드를 불러왔어요. 현재 카탈로그에 없는 소재 {missing}개는 제외했어요.") : r5ResourcesStatusText("r5cat1.creatorResources.atlas.boardLoaded", "보드와 제작 메모를 불러왔어요."));
    } catch (cause) { setError(cause instanceof Error ? cause.message : resourceStatusText("resources.status.atlas.boardLoadFailed", "보드를 불러오지 못했어요.")); }
  };
  const share = async () => {
    const url = materialShareUrl(window.location.origin, selectedIds, study?.id ?? ""); setShareUrl(url);
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(url); setStatus(resourceStatusText("resources.status.atlas.linkCopied", "소재 링크를 복사했어요. 제작 메모는 링크에 포함되지 않아요."));
    } catch { setStatus(resourceStatusText("resources.status.atlas.linkCreatedFallback", "소재 링크를 만들었어요. 아래 링크 입력란에서 직접 복사하세요. 제작 메모는 포함되지 않아요.")); }
  };
  const activeFilters = Number(provider !== "all") + Number(kind !== "all") + Number(selectedOnly) + Number(sortMode !== "curated");
  const narrow = useMediaQuery(SCENE_NARROW);
  const refineRef = useRef<HTMLElement>(null);
  const activeKind = KIND_TILES.find((tile) => tile.id === kind);
  const matchedTextureCount = results.filter((asset) => asset.kind === "texture").length;
  const matchedModelCount = results.filter((asset) => asset.kind === "model").length;
  const matchedHdriCount = results.filter((asset) => asset.kind === "hdri").length;
  // 처음에는 종류 그림을 크게 두고, 하나라도 고르면 결과를 위로 올린 뒤 그림은 거르기 안으로 옮긴다.
  const starting = activeFilters === 0 && !query.trim() && !study && page === 1;
  const kindPictures = (ratio: "photo" | "tall") => (
    <PictureGrid min="5rem" label={pickLang("소재 종류", "Asset kind")} className="grid-cols-3!">
      {KIND_TILES.map((tile) => (
        <PictureTile key={tile.id} scene={tile.scene} ratio={ratio} label={pickLang(tile.ko, tile.en)} note={kindCounts[tile.id]} selected={kind === tile.id}
          onSelect={() => {
            changeParams({ kind: kind === tile.id ? "" : tile.id });
            if (starting) refineRef.current?.focus({ preventScroll: true });
          }} />
      ))}
    </PictureGrid>
  );
  return <ResourceLayout title={pickLang("무료 소재", "Free assets")} intro="Poly Haven·ambientCG 공개 CC0 소재(재질·3D 소품·HDRI)를 한글로 찾고 장면별 출처 명세서로 정리하세요.">
    <AtelierPageVisualHero
      {...resolveAtelierClarityHeroLocale("material-swatch-atlas", isKo ? "ko" : "en")}
      imageAlt=""
      testId="material-atlas-visual-hero"
    />
    <PageExtra><MaterialAdvantageBanner assetCount={catalog.assets.length} providerCount={Object.keys(MATERIAL_PROVIDERS).length} /></PageExtra>
    <PageExtra><MaterialAtlasVisualStrip assetCount={catalog.assets.length} selectedCount={selected.length} /></PageExtra>
    <PageExtra>
    <SurfaceTelemetryAudioHud
      testId="material-atlas-telemetry-hud"
      title={pickLang("소재 유형·담은 보드 분포", "Material kind & picked board mix")}
      summaryBadge={pickLang(`검색 ${results.length}개 · 보드 ${selected.length}/${MAX_MATERIAL_SELECTION}`, `${results.length} matched · board ${selected.length}/${MAX_MATERIAL_SELECTION}`)}
      locale={isKo ? "ko" : "en"}
      segments={[
        { id: "texture", label: pickLang("텍스처", "Textures"), value: matchedTextureCount, tone: "accent" },
        { id: "model", label: pickLang("3D 소품", "3D Props"), value: matchedModelCount, tone: "cool" },
        { id: "hdri", label: pickLang("HDRI 환경광", "HDRI Lighting"), value: matchedHdriCount, tone: "good" },
        { id: "picked", label: pickLang("담은 소재", "Picked"), value: selected.length, tone: "warn" },
      ]}
    />
    </PageExtra>
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
    <section id="material-search" aria-labelledby="material-search-title" className="min-w-0 flex-[1_1_12rem] scroll-mt-24">
      <h2 id="material-search-title" className="sr-only">선별 카탈로그 검색</h2>
      <MaterialSearchAutocomplete value={query} assets={catalog.assets}
        onChange={(value) => changeParams({ q: value })}
        onSubmitSearch={submitSearch} />
      <PageExtra><p className="m-0 text-xs text-fg-2">기본은 외부 요청 없음이며, 켤 때만 작은 썸네일을 불러와요(원본 자동 다운로드 없음).</p></PageExtra>
    </section>
        <details className="resource-refine open:basis-full">
          <summary ref={refineRef}>{activeKind ? pickLang(activeKind.ko, activeKind.en) : pickLang("거르기", "Filter")}{activeFilters ? <span className="tabular-nums text-accent">{activeFilters}</span> : null}<ChevronDown size={16} aria-hidden="true" /></summary>
          <div className="grid gap-4 pb-4">
      {starting ? null : <div className="max-w-xl">{kindPictures("photo")}</div>}
      <div><MaterialFilterChips provider={provider} kind={kind} counts={{ provider: providerCounts, kind: kindCounts }}
        onProvider={(value) => changeParams({ provider: value })} /></div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2" aria-label="한글 추천 검색어">{["나무", "벽돌", "콘크리트", "대리석", "의자", "숲", "야경"].map((word) => <button key={word} type="button" className={RESOURCE_BUTTON} onClick={() => { saveRecentMaterialSearch(word); changeParams({ q: word, study: "" }); }}>{word}</button>)}<button type="button" className={RESOURCE_BUTTON} onClick={() => changeParams({ q: "", provider: "", kind: "", study: "", sort: "", picked: "", pass: "", scale: "" })}>검색 조건 초기화</button></div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={`${RESOURCE_BUTTON} ${selectedOnly ? "border-accent bg-accent-soft text-accent" : ""}`} aria-pressed={selectedOnly} onClick={() => changeParams({ picked: selectedOnly ? "" : "1" })}>담은 소재만 보기 ({selected.length})</button>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-fg-2">정렬
            <select aria-label="정렬 기준" value={sortMode} onChange={(event) => changeParams({ sort: event.target.value === "curated" ? "" : event.target.value }, false)} className={`${RESOURCE_INPUT} w-auto py-1.5 text-xs`}>
              <option value="curated">선별 기본순</option>
              <option value="relevance">검색어 관련도순</option>
              <option value="title-asc">이름순 (A-Z)</option>
              <option value="tag-rich">태그 풍부순</option>
            </select>
          </label>
        </div>
      </div>
      <p className="text-xs text-fg-3">초성(ㅂㄷ), 제외어(나무 -의자), 종류 연산자(kind:hdri) 조합 가능</p>
          </div>
        </details>
      </div>
    {starting ? <div className="mb-14">{kindPictures(narrow ? "tall" : "photo")}</div> : null}
    <div className="flex min-h-11 items-center justify-between gap-3">
      <p role="status" className="m-0 text-sm tabular-nums text-fg-2">{results.length}개<span className="sr-only"> 검색 결과 · {page}/{totalPages} 페이지 · 표시 {shown.length}개</span></p>
      {/* 제공처 서버에서 그림을 받아 오므로 누를 때만 켠다. */}
      {shown.length ? <button type="button" aria-pressed={previews} title={pickLang("제공처 미리보기 이미지 불러오기", "Load provider previews")} onClick={() => setPreviews((value) => !value)}
        className={`${RESOURCE_BUTTON} inline-flex items-center gap-2 ${previews ? "border-accent bg-accent-soft text-accent" : ""}`}>
        <ImageIcon size={18} aria-hidden="true" />{pickLang("그림 보기", "Show pictures")}
      </button> : null}
    </div>
    {selected.length ? <a className="inline-flex min-h-11 items-center text-sm font-semibold text-accent" href="#material-board">담은 소재 {selected.length}</a> : null}
    {shown.length ? <div className="grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-4" aria-label="소재 검색 결과">{shown.map((asset) => <MaterialCard key={asset.id} asset={asset} selected={selectedIds.includes(asset.id)} previews={previews} onToggle={() => toggleSelected(asset.id)} />)}</div>
      : <div className="rounded-2xl border border-line bg-panel p-6"><h3 className="font-bold">{resourceStatusText("resources.status.atlas.searchEmpty", "조건에 맞는 소재가 없어요")}</h3><p className="mt-2 text-sm leading-7 text-fg-2">이 도감은 선별된 작은 목록이에요. 적용 중인 필터를 한 단계씩 풀거나 추천 검색어로 다시 찾아보세요.</p>
        {(provider !== "all" || kind !== "all" || Boolean(study) || selectedOnly) && <div className="mt-3 flex flex-wrap gap-2" aria-label="필터 단계별 해제">
          {selectedOnly && <button type="button" className={RESOURCE_BUTTON} onClick={() => changeParams({ picked: "" })}>담은 소재 필터 해제</button>}
          {provider !== "all" && <button type="button" className={RESOURCE_BUTTON} onClick={() => changeParams({ provider: "" })}>제공처 제한 해제 ({MATERIAL_PROVIDERS[provider].name})</button>}
          {kind !== "all" && <button type="button" className={RESOURCE_BUTTON} onClick={() => changeParams({ kind: "" })}>종류 제한 해제 ({MATERIAL_KINDS[kind]})</button>}
          {study && <button type="button" className={RESOURCE_BUTTON} onClick={() => changeParams({ study: "" })}>제작 가이드 해제</button>}
        </div>}
        <div className="md-empty-suggest" aria-label="추천 검색어">{TRENDING_MATERIAL_KEYWORDS.slice(0, 8).map((word) => <button key={word} type="button" className={RESOURCE_BUTTON} onClick={() => { saveRecentMaterialSearch(word); changeParams({ q: word, provider: "", kind: "", study: "", picked: "" }); }}>{word}</button>)}</div></div>}
    <nav className="flex flex-wrap items-center justify-center gap-3" aria-label="소재 결과 페이지"><button type="button" className={RESOURCE_BUTTON} disabled={page <= 1} onClick={() => changeParams({ page: String(page - 1) }, false)}>이전</button><span className="text-sm">{page}/{totalPages}</span><button type="button" className={RESOURCE_BUTTON} disabled={page >= totalPages} onClick={() => changeParams({ page: String(page + 1) }, false)}>다음</button></nav>
    <details open={selected.length > 0 || undefined} className="rounded-2xl border border-line bg-panel p-4">
      <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 text-sm font-bold text-fg">
        <span>{pickLang("담은 소재", "Picked assets")}</span>
        <span className="text-xs tabular-nums text-fg-3">{selected.length}/{MAX_MATERIAL_SELECTION}</span>
      </summary>
    <section id="material-board" aria-labelledby="material-board-title" className="scroll-mt-24 space-y-4 pt-3">
      <h2 id="material-board-title" className="sr-only">장면 소재 목록 {selected.length}/{MAX_MATERIAL_SELECTION}</h2>
      <p className="text-sm text-fg-2">선택 목록은 주소에 유지되며, 메모는 보드 JSON 내보내기로 기기에만 보관돼요(서버 전송 없음).</p>
      {selected.length ? <ul className="space-y-2">{selected.map((asset) => <li key={asset.id} className="flex items-center justify-between gap-3 rounded-xl border border-line p-3"><div className="min-w-0"><p className="break-words font-semibold">{asset.title}</p><p className="text-xs text-fg-3">{MATERIAL_PROVIDERS[asset.provider].name} · {MATERIAL_KINDS[asset.kind]} · CC0</p></div><div className="flex shrink-0 flex-wrap gap-2"><a className={RESOURCE_BUTTON} href={asset.sourceUrl} target="_blank" rel="noopener noreferrer" aria-label={`${asset.title} 원문·다운로드 확인`}>원문</a><Link className={RESOURCE_BUTTON} aria-label={`${asset.title} 스튜디오로 보내기`} to="/studio/new" onClick={() => sendToStudio(asset)}>스튜디오로 보내기</Link><button type="button" className={RESOURCE_BUTTON} aria-label={`${asset.title} 목록에서 해제`} onClick={() => toggleSelected(asset.id)}>해제</button></div></li>)}</ul> : <p className="text-sm text-fg-3">그림을 누르면 여기에 담겨요.</p>}
      <label htmlFor="material-note" className="block text-sm font-semibold">내 제작 메모<textarea id="material-note" className={`${RESOURCE_INPUT} mt-2 min-h-32 resize-y`} value={note} maxLength={MAX_MATERIAL_NOTE} onChange={(event) => setNote(event.target.value)} placeholder="예: 3컷의 왼쪽 벽에 벽돌 질감, 7컷에는 같은 소품을 재사용" /></label>
      <p className="text-xs text-fg-3">{note.length}/{MAX_MATERIAL_NOTE}자 · 메모는 공유 링크에 포함되지 않아요.</p>
      <div className="flex flex-wrap gap-2"><button type="button" className={RESOURCE_BUTTON} disabled={!selected.length && !note.trim()} onClick={() => exportFile("markdown")}>출처 포함 명세서 내보내기</button><button type="button" className={RESOURCE_BUTTON} disabled={!selected.length && !note.trim()} onClick={() => exportFile("json")}>보드 JSON 내보내기</button><button type="button" className={RESOURCE_BUTTON} disabled={!selected.length} onClick={() => exportFile("csv")}>선택 소재 CSV 내보내기</button><button type="button" className={RESOURCE_BUTTON} disabled={!selected.length} onClick={() => void share()}>소재 링크 복사</button></div>
      <label htmlFor="material-import" className="block text-sm font-semibold">소재 보드 JSON 불러오기<input id="material-import" type="file" accept="application/json,.json" className="mt-2 block min-h-11 max-w-full text-sm" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void importFile(file); }} /></label>
      {shareUrl ? <label htmlFor="material-share" className="block text-sm font-semibold">메모를 제외한 소재 공유 링크<input id="material-share" className={`${RESOURCE_INPUT} mt-2`} readOnly value={shareUrl} onFocus={(event) => event.target.select()} /></label> : null}
      <p role="status" aria-live="polite" className="text-sm leading-7 text-fg-2">{status}</p>{error ? <p role="alert" className="text-sm leading-7 text-danger">{error}</p> : null}
    </section>
    </details>
    <details open={Boolean(study)} className="rounded-2xl border border-line bg-panel p-4">
      <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 text-sm font-bold text-fg">
        <span>{pickLang("인기 소재와 가이드", "Trending & guides")}</span>
        <span className="text-xs font-medium text-fg-3">{TRENDING.length + MATERIAL_STUDIES.length}</span>
      </summary>
      <div className="mt-4 space-y-6 border-t border-line/70 pt-4">
        <MaterialTrendingCarousel assets={TRENDING} previews={previews} onSelect={(asset) => { saveRecentMaterialSearch(asset.title); changeParams({ q: asset.title, study: "" }); document.querySelector("#material-search")?.scrollIntoView?.({ behavior: preferredScrollBehavior(), block: "start" }); }} />
        <section aria-labelledby="material-studies-title" className="space-y-4">
          <h2 id="material-studies-title" className="break-keep text-xl font-bold">소재를 콘텐츠로 바꾸는 제작 가이드</h2>
          <p className="text-sm leading-7 text-fg-2">가이드를 선택하면 관련 소재만 모아 봐요. 아래 내용은 ToonStudio의 고정 연습 안내이며, 이미지 분석이나 AI 생성 결과가 아니에요.</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{MATERIAL_STUDIES.map((candidate) => <button type="button" key={candidate.id} aria-pressed={study?.id === candidate.id}
            className={`rounded-2xl border p-4 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${study?.id === candidate.id ? "border-accent bg-accent-soft" : "border-line bg-card hover:bg-raised"}`}
            onClick={() => changeParams({ study: candidate.id, q: "", provider: "", kind: "" })}>
            <span className="block font-bold">{candidate.title}</span><span className="mt-2 block text-xs leading-6 text-fg-2">{candidate.intro}</span>
          </button>)}</div>
          {study ? <article className="rounded-2xl border border-accent/30 bg-card p-5"><div className="flex flex-wrap items-center justify-between gap-3"><h3 className="text-lg font-bold">{study.title}</h3><button type="button" className={RESOURCE_BUTTON} onClick={() => changeParams({ study: "" })}>가이드 필터 해제</button></div>
            <ol className="mt-4 list-decimal space-y-2 pl-6 text-sm leading-7 text-fg-2">{study.steps.map((step) => <li key={step}>{step}</li>)}</ol></article> : null}
        </section>
      </div>
    </details>
    <details className="rounded-2xl border border-line bg-card p-4">
      <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 text-sm font-bold text-fg">
        <span>{pickLang("내보내기 설정", "Export options")}</span>
        <span className="text-xs tabular-nums text-fg-3">{SHADER_PASS_OPTIONS.length + TILE_SCALE_OPTIONS.length}</span>
      </summary>
      <section
        data-testid="material-atlas-pbr-toon-bar"
        aria-label={pickLang("PBR-툰 셰이더·타일 해상도 워크벤치", "PBR-to-toon shader and tile resolution workbench")}
        className="mt-3 border-t border-line/70 pt-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-accent">
            {pickLang("PBR-툰 셰이더 패스 · 타일 배율 설정", "PBR-to-Toon Shader & Tile Scale Presets")}
          </span>
          <span className="rounded-lg border border-line bg-panel px-3 py-1.5 font-mono text-xs text-fg-3">
            Poly Haven · ambientCG · CC0 PBR
          </span>
        </div>
        <div
          className="mt-3 flex flex-wrap items-center gap-2"
          role="group"
          aria-label={pickLang("툰 셰이더 변환 패스", "Toon shader conversion pass")}
        >
          <span className="text-xs font-semibold text-fg-2">
            {pickLang("셰이더 패스", "Shader Pass")}
          </span>
          {SHADER_PASS_OPTIONS.map((item) => {
            const active = item.id === shaderPass;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`material-pass-${item.id}`}
                aria-pressed={active}
                onClick={() => selectShaderPass(item.id)}
                className={
                  active
                    ? "inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent bg-accent-soft px-3 py-1.5 text-xs font-semibold text-accent [word-break:keep-all]"
                    : "inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg-2 [word-break:keep-all]"
                }
              >
                <ShaderPassSwatch passId={item.id} />
                <span>{pickLang(item.ko, item.en)}</span>
              </button>
            );
          })}
        </div>
        <div
          className="mt-2 flex flex-wrap items-center gap-2"
          role="group"
          aria-label={pickLang("타일 해상도 배율", "Tile resolution scale")}
        >
          <span className="text-xs font-semibold text-fg-2">
            {pickLang("타일 배율", "Tile Scale")}
          </span>
          {TILE_SCALE_OPTIONS.map((item) => {
            const active = item.id === tileScale;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`material-scale-${item.id}`}
                aria-pressed={active}
                onClick={() => selectTileScale(item.id)}
                className={
                  active
                    ? "inline-flex min-h-11 items-center rounded-lg border border-accent bg-accent-soft px-3 py-1.5 text-xs font-semibold text-accent [word-break:keep-all]"
                    : "inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg-2 [word-break:keep-all]"
                }
              >
                {pickLang(item.ko, item.en)}
              </button>
            );
          })}
        </div>
        <p
          data-testid="material-atlas-status"
          aria-live="polite"
          className="mt-3 rounded-xl border border-line bg-panel px-3 py-1.5 font-mono text-xs text-fg"
        >
          {pickLang(
            `${activePass.ko} + ${activeScale.ko} · ${activePass.detailKo} (${activeScale.detailKo})`,
            `${activePass.en} + ${activeScale.en} · ${activePass.detailEn} (${activeScale.detailEn})`,
          )}
        </p>
      </section>
    </details>
    <PageExtra><AtelierScreentoneSwatchStrip /></PageExtra>
    <details className="rounded-2xl border border-line bg-panel p-4">
      <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 text-sm font-bold text-fg">
        <span>{pickLang("제공처와 이용 범위", "Providers & terms")}</span>
        <span className="text-xs tabular-nums text-fg-3">{Object.keys(MATERIAL_PROVIDERS).length}</span>
      </summary>
      <div className="mt-4 space-y-5 border-t border-line/70 pt-4">
        <MaterialFirstVisitGuide />
        <section className="grid gap-4 rounded-2xl border border-line bg-card p-5 md:grid-cols-[minmax(0,1fr)_auto]" aria-labelledby="material-free-title">
          <div className="min-w-0"><h2 id="material-free-title" className="text-lg font-bold">{pickLang("확인 시점의 선별 목록", "A curated snapshot")}</h2>
            <p className="mt-2 text-sm leading-7 text-fg-2">{pickLang(
              `실시간 전체 검색이 아니라 확인 시점에 고른 목록이에요. 제작 가이드 ${MATERIAL_STUDIES.length}종이 함께 있고, 검색·선택·문서 내보내기는 브라우저에서 처리해요.`,
              `Not a live search of every source — a list picked on the check date, with ${MATERIAL_STUDIES.length} making guides. Search, picking and document export run in your browser.`,
            )}</p>
            <p className="mt-2 text-xs leading-6 text-fg-3">{pickLang("자료 확인", "Checked")}: <time dateTime={catalog.fetchedAt}>{catalog.fetchedAt.slice(0, 10)} UTC</time> · {pickLang("가입·API 키·카드 등록 없이 써요", "No sign-up, API key or card needed")}</p></div>
          <div className="flex flex-wrap items-center gap-2 md:flex-col md:items-stretch"><a className={RESOURCE_BUTTON} href="#material-board">{pickLang("장면 소재 목록", "Scene material list")} {selected.length}/{MAX_MATERIAL_SELECTION}</a><Link className={RESOURCE_BUTTON} to="/insights/resources">{pickLang("전체 출처·이용 조건", "All sources and terms")}</Link></div>
        </section>
        <section aria-labelledby="material-source-title" className="space-y-4"><h2 id="material-source-title" className="text-xl font-bold">제공처와 무료 이용 범위</h2>
          <div className="grid gap-4 sm:grid-cols-2">{Object.entries(MATERIAL_PROVIDERS).map(([id, source]) => <article key={id} className="space-y-3 rounded-2xl border border-line bg-card p-5"><h3 className="font-bold">{source.name}</h3><p className="text-sm leading-7 text-fg-2">공개 API에서 확인한 선별 자산 메타데이터를 사용해요. CC0 표기는 제공처의 공개 자산 정책을 근거로 하며, 실제 사용 시 원문과 제3자 권리를 다시 확인하세요.</p><div className="flex flex-wrap gap-2"><a className={RESOURCE_BUTTON} href={source.api} target="_blank" rel="noopener noreferrer">공식 API ↗</a><a className={RESOURCE_BUTTON} href={source.license} target="_blank" rel="noopener noreferrer">자료 라이선스 ↗</a><a className={RESOURCE_BUTTON} href={source.policy} target="_blank" rel="noopener noreferrer">API 이용 안내 ↗</a></div></article>)}</div>
          <p className="text-xs leading-7 text-fg-3">이 도감은 두 제공처의 공식·제휴 제품이 아니에요. 추가 유료 AI, API 인증키, 데이터베이스, 예약 수집 작업은 사용하지 않아요. 기존 사이트의 호스팅·도메인·전송량 한도까지 무제한 무료라는 뜻은 아니에요.</p>
        </section>
      </div>
    </details>
  </ResourceLayout>;
}
export function MaterialAtlasPage() {
  if (!CATALOG) return <ResourceLayout title="무료 소재" intro={resourceStatusText("resources.status.atlas.catalogCheckFailed", "소재 카탈로그를 확인하지 못했어요.")}><p role="alert">{resourceStatusText("resources.status.atlas.catalogInvalidStopped", "잘못된 자료를 표시하지 않도록 검색을 중단했어요. 자료 출처 페이지에서 제공처 원문을 확인하세요.")}</p><Link to="/insights/resources" className={RESOURCE_BUTTON}>자료 출처로 돌아가기</Link></ResourceLayout>;
  return <MaterialAtlasWorkspace catalog={CATALOG} />;
}
