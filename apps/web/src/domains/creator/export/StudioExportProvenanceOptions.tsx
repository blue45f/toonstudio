import { Suspense, useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { lazyRetry } from "@/shared/lib/lazy-retry";
import { translateBilingualValueForActiveLocale } from "@/shared/lib/i18n-bilingual-copy";
import { downloadBlob, safeExportBaseName, setStudioExportC2paRuntimeConfig } from "./studio-export";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("StudioExportProvenanceOptions", ko, en);

const LazyMockupComposerDialog = lazyRetry(
  () => import("./StudioMockupComposerDialog").then((m) => ({ default: m.StudioMockupComposerDialog })),
  "StudioMockupComposerDialog",
);

type SourceKind = "human" | "ai-assisted";

interface StudioExportProvenanceOptionsProps {
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly outputWidth: number;
  readonly outputHeight: number;
  readonly exportTitle: string;
}

/**
 * 파일 안 출처 표시(C2PA·AI 학습 거부)와 목업 만들기. 접힌 "더 많은 형식과 표시" 안에 있어도
 * 패널이 열려 있는 동안 런타임 설정을 유지한다 — 기본값과 인코딩 계약은 그대로다.
 */
export function StudioExportProvenanceOptions({
  canvasWidth, canvasHeight, outputWidth, outputHeight, exportTitle,
}: StudioExportProvenanceOptionsProps) {
  const [embedEnabled, setEmbedEnabled] = useState(true);
  const [sourceKind, setSourceKind] = useState<SourceKind>("human");
  const [receipt, setReceipt] = useState<{ badgeKo: string; digest: string } | null>(null);
  const [mockupOpen, setMockupOpen] = useState(false);

  useEffect(() => {
    setStudioExportC2paRuntimeConfig({ enabled: embedEnabled, aiContributionSource: sourceKind, tdmOptOut: true, episodeTitle: exportTitle });
    return () => {
      setStudioExportC2paRuntimeConfig({ enabled: false, aiContributionSource: "human", tdmOptOut: true });
    };
  }, [embedEnabled, sourceKind, exportTitle]);

  const sourceLabel = sourceKind === "human"
    ? bi("창작자 직접 작화 · AI 학습 거부(TDM Opt-Out)", "Drawn by the creator · AI training opt-out (TDM Opt-Out)")
    : bi("AI 보조 포함 · AI 학습 거부(TDM Opt-Out)", "Includes AI assistance · AI training opt-out (TDM Opt-Out)");
  const badge = receipt ? `${bi(receipt.badgeKo, sourceLabel)} (${receipt.digest})` : sourceLabel;

  return (
    <div data-studio-export-provenance="true" className="space-y-2 border-b border-line/60 pb-3 text-xs [word-break:keep-all]">
      <p className="font-semibold text-fg">{bi("출처 표시와 목업", "Provenance labels and mockups")}</p>
      <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-fg">
        <span>{bi("내보내는 파일에 만든 사람과 AI 학습 거부 표시 넣기 (C2PA · TDM Opt-Out)", "Add creator and AI-training opt-out labels to exported files (C2PA · TDM Opt-Out)")}</span>
        <input type="checkbox" data-testid="export-c2pa-embed-checkbox" checked={embedEnabled} onChange={(e) => setEmbedEnabled(e.target.checked)} className="size-5 shrink-0 accent-accent" />
      </label>
      <label className="flex min-w-0 flex-col gap-1 text-fg-2">
        <span>{bi("누가 그렸나요", "Who made it")}</span>
        <select
          data-testid="export-c2pa-source-select"
          value={sourceKind}
          onChange={(e) => setSourceKind(e.target.value as SourceKind)}
          className="min-h-11 w-full rounded-lg border border-line bg-card px-2 text-xs text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
        >
          <option value="human">{bi("창작자 직접 작화", "Drawn by the creator")}</option>
          <option value="ai-assisted">{bi("AI 보조 포함", "Includes AI assistance")}</option>
        </select>
      </label>
      <p data-testid="export-c2pa-provenance-badge" className="leading-5 text-fg-2">{badge}</p>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          data-testid="export-c2pa-sidecar-btn"
          onClick={() => void (async () => {
            const { buildExportC2paReceipt } = await import("./studio-export-c2pa-embedder");
            const sampleSeed = new Uint8Array([canvasWidth & 0xff, canvasHeight & 0xff, outputWidth & 0xff, outputHeight & 0xff]);
            const built = buildExportC2paReceipt(sampleSeed, { episodeTitle: exportTitle, aiContributionSource: sourceKind, tdmOptOut: true });
            setReceipt({ badgeKo: built.provenanceSummaryBadgeKo, digest: built.perceptualDigest });
            downloadBlob(new Blob([JSON.stringify(built, null, 2)], { type: "application/json" }), `${safeExportBaseName(exportTitle)}.c2pa-receipt.json`);
          })()}
          className="min-h-11 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg-2 hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
        >
          {bi("출처 기록 받기 (C2PA JSON)", "Download provenance record (C2PA JSON)")}
        </button>
        <button
          type="button"
          data-testid="export-open-mockup-composer-btn"
          onClick={() => setMockupOpen(true)}
          className="min-h-11 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
        >
          {bi("목업 이미지 만들기 (4종)", "Make mockup images (4 kinds)")}
        </button>
      </div>
      {/* 시트 머리·바닥 행동 줄 위로 덮도록 body에 띄운다. 표식은 바깥 누름 닫기가 패널 안으로 보게 한다. */}
      {mockupOpen ? createPortal(
        <div data-studio-export-menu-panel="nested-dialog">
          <Suspense fallback={null}>
            <LazyMockupComposerDialog open={mockupOpen} exportTitle={exportTitle} onClose={() => setMockupOpen(false)} />
          </Suspense>
        </div>,
        document.body,
      ) : null}
    </div>
  );
}
