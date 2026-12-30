"use no memo";
import { Box, Replace, SlidersHorizontal } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { frozenStatus5Text } from "../status-i18n/studio-viewport-chrome-status-i18n";
import { StudioStagePropTemplates } from "./StudioStagePropTemplates";
import { StudioBg3dLibraryAccountNotice } from "./StudioBg3dLibraryAccountNotice";
import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import { AssetCard, type StudioBg3dAssistantAssetItem as AssistantAsset } from "./StudioBg3dSceneAssistantChrome";

const PAGE_SIZE = 8;
const CONTROL = `inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-3 text-sm text-fg disabled:opacity-45 ${STUDIO_FOCUS_RING}`;
const normalize = (value: string) => value.normalize("NFKC").toLowerCase();

/** 보관함의 작은 페이지만 표시하고 원본은 배치나 교체를 선택한 뒤 읽는다. */
export function StudioStagePrivateAssets({ h, assets, goal, busy, onAdd, onOpenProfessional, onTemplatePreview }: {
  readonly h?: StudioBg3dSceneAssistantHost;
  readonly onTemplatePreview?: () => void;
  readonly assets: readonly AssistantAsset[];
  readonly goal: "character" | "props";
  readonly busy: boolean;
  readonly onAdd: (asset: AssistantAsset, replace?: () => Promise<boolean>) => void;
  readonly onOpenProfessional: () => void;
}) {
  const bt = useBilingual("StudioStagePrivateAssets");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const pending = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => pending.current?.abort(), []);
  const swap = goal === "props" ? h?.readPropSwap?.() : undefined;
  const replace = (asset: AssistantAsset) => {
    if (!swap || busy || pending.current || !swap.accepts(asset)) return;
    onAdd(asset, async () => {
      const controller = new AbortController();
      pending.current = controller;
      try { return await swap.replace(asset, controller.signal); }
      finally { pending.current = null; }
    });
  };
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
  if (!assets.length) return <><StudioBg3dLibraryAccountNotice />{templates}<div className="scene-assistant__empty-state">
    <Box size={24} aria-hidden />
    <strong>{frozenStatus5Text("studio.frozenStatus5.bg3dAssistant.assetsEmpty", "표시할 준비된 소재가 없어요.")}</strong>
    <span>{goal === "props"
      ? bt("전체 라이브러리에서 GLB 소품을 하나씩 또는 여러 개 함께 가져오세요.", "Import one or more GLB props from the full library.")
      : bt("정밀 편집에서 모델을 가져오거나 전체 라이브러리를 확인할 수 있어요.", "Import models or open the full library in advanced editing.")}</span>
    {openLibrary}
  </div></>;
  return <div className="grid min-w-0 gap-2" data-testid="scene-assistant-private-assets">
    <StudioBg3dLibraryAccountNotice />
    {templates}
    <input type="search" aria-label={label} placeholder={label} value={query} maxLength={160} disabled={busy}
      className={`min-h-11 w-full min-w-0 rounded-lg border border-line bg-card px-3 text-sm text-fg ${STUDIO_FOCUS_RING}`}
      onChange={event => { setQuery(event.target.value); setPage(0); }} />
    {matches.length > 0 ? <>
      {swap && <p className="text-xs leading-5 text-fg [word-break:keep-all] [overflow-wrap:anywhere]">
        {swap.blocked ?? bt(`‘${swap.name}’의 자리와 각도, 높이를 유지해요. 실행 취소로 되돌릴 수 있어요.`,
          `Keep the position, rotation and height of “${swap.name}”. You can undo the change.`)}
      </p>}
      <p className="text-xs text-fg-2 tabular-nums" role="status">
        {bt(`${matches.length}개 중 ${start + 1}–${Math.min(start + PAGE_SIZE, matches.length)}개 표시`,
          `Showing ${start + 1}–${Math.min(start + PAGE_SIZE, matches.length)} of ${matches.length}`)}
      </p>
      <div className="scene-assistant__asset-grid" data-testid="scene-assistant-private-asset-grid">
        {matches.slice(start, start + PAGE_SIZE).map(asset => {
          const card = <AssetCard key={asset.id} asset={asset} disabled={busy} onAdd={onAdd} />;
          if (!swap || !swap.accepts(asset)) return card;
          return <div key={asset.id} className="grid min-w-0 content-start gap-1">
            {card}
            <button type="button" disabled={busy || !asset.canUse} onClick={() => replace(asset)}
              aria-label={bt(`‘${swap.name}’ 교체 · 새 소품 ‘${asset.name}’`, `Replace “${swap.name}” with “${asset.name}”`)}
              className={CONTROL + " w-full [word-break:keep-all] [overflow-wrap:anywhere]"}>
              <Replace size={15} aria-hidden className="shrink-0" />
              <span className="min-w-0">{bt(`‘${swap.name}’ 교체`, `Replace “${swap.name}”`)}</span>
            </button>
            {swap.restricted(asset) && <span className="text-xs text-fg-2 [word-break:keep-all]">
              {bt("상업 이용 권한을 확인해 주세요.", "Check commercial use rights.")}
            </span>}
          </div>;
        })}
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
    {goal === "props" && <p className="text-xs leading-5 text-fg-2 [word-break:keep-all]">
      {bt("전체 라이브러리에서 GLB 여러 개를 한 번에 가져와 펼쳐 놓을 수 있어요.", "Open the full library to import and arrange multiple GLB props at once.")}
    </p>}
    {openLibrary}
  </div>;
}
