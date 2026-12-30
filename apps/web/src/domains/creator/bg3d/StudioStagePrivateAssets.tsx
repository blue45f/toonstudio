import { Box, SlidersHorizontal } from "lucide-react";
import { useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { frozenStatus5Text } from "../status-i18n/studio-viewport-chrome-status-i18n";
import { StudioStagePropTemplates } from "./StudioStagePropTemplates";
import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import { AssetCard, type StudioBg3dAssistantAssetItem as AssistantAsset } from "./StudioBg3dSceneAssistantChrome";

const PAGE_SIZE = 8;
const CONTROL = `inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-3 text-sm text-fg disabled:opacity-45 ${STUDIO_FOCUS_RING}`;
const normalize = (value: string) => value.normalize("NFKC").toLowerCase();

/** 이미 가져온 라이브러리 목록의 작은 페이지만 보여 준다. 모델 원본은 기존 배치 핸들러에서만 읽는다. */
export function StudioStagePrivateAssets({ h, assets, goal, busy, onAdd, onOpenProfessional, onTemplatePreview }: {
  readonly h?: StudioBg3dSceneAssistantHost;
  readonly onTemplatePreview?: () => void;
  readonly assets: readonly AssistantAsset[];
  readonly goal: "character" | "props";
  readonly busy: boolean;
  readonly onAdd: (asset: AssistantAsset) => void;
  readonly onOpenProfessional: () => void;
}) {
  const bt = useBilingual("StudioStagePrivateAssets");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const terms = normalize(query).trim().split(/\s+/u).filter(Boolean);
  const matches = terms.length ? assets.filter(asset => {
    const name = normalize(asset.name);
    return terms.every(term => name.includes(term));
  }) : assets;
  const pageCount = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const start = currentPage * PAGE_SIZE;
  const label = goal === "character" ? bt("인물 모델 검색", "Search character models") : bt("소품 모델 검색", "Search prop models");
  const openLibrary = <button type="button" className={CONTROL} disabled={busy} onClick={onOpenProfessional}>
    <SlidersHorizontal size={15} aria-hidden /> {bt("전체 라이브러리 열기", "Open full library")}
  </button>;
  const templates = h && goal === "props" ? <StudioStagePropTemplates h={h} busy={busy} onPreview={onTemplatePreview} /> : null;
  if (!assets.length) return <>{templates}<div className="scene-assistant__empty-state">
    <Box size={24} aria-hidden />
    <strong>{frozenStatus5Text("studio.frozenStatus5.bg3dAssistant.assetsEmpty", "표시할 준비된 소재가 없어요.")}</strong>
    <span>{bt("정밀 편집에서 모델을 가져오거나 전체 라이브러리를 확인할 수 있어요.", "Import models or open the full library in advanced editing.")}</span>
    {openLibrary}
  </div></>;
  return <div className="grid min-w-0 gap-2" data-testid="scene-assistant-private-assets">
    {templates}
    <input type="search" aria-label={label} placeholder={label} value={query} maxLength={160} disabled={busy}
      className={`min-h-11 w-full min-w-0 rounded-lg border border-line bg-card px-3 text-sm text-fg ${STUDIO_FOCUS_RING}`}
      onChange={event => { setQuery(event.target.value); setPage(0); }} />
    {matches.length > 0 ? <>
      <p className="text-xs text-fg-2 tabular-nums" role="status">
        {bt(`${matches.length}개 중 ${start + 1}–${Math.min(start + PAGE_SIZE, matches.length)}개 표시`,
          `Showing ${start + 1}–${Math.min(start + PAGE_SIZE, matches.length)} of ${matches.length}`)}
      </p>
      <div className="scene-assistant__asset-grid" data-testid="scene-assistant-private-asset-grid">
        {matches.slice(start, start + PAGE_SIZE).map(asset => <AssetCard key={asset.id} asset={asset} disabled={busy} onAdd={onAdd} />)}
      </div>
      {pageCount > 1 ? <nav className="grid grid-cols-[1fr_auto_1fr] items-center gap-2" aria-label={bt("소재 목록 페이지", "Model result pages")}>
        <button type="button" className={CONTROL} disabled={busy || currentPage === 0} onClick={() => setPage(currentPage - 1)}>{bt("이전 목록", "Previous results")}</button>
        <span className="text-xs text-fg-2 tabular-nums" aria-hidden>{currentPage + 1}/{pageCount}</span>
        <button type="button" className={CONTROL} disabled={busy || currentPage + 1 === pageCount} onClick={() => setPage(currentPage + 1)}>{bt("다음 목록", "Next results")}</button>
      </nav> : null}
    </> : <div className="scene-assistant__empty-state">
      <p role="status">{bt("검색한 모델이 없어요.", "No matching models.")}</p>
      <button type="button" className={CONTROL} disabled={busy} onClick={() => { setQuery(""); setPage(0); }}>{bt("검색 지우기", "Clear search")}</button>
    </div>}
    {openLibrary}
  </div>;
}
