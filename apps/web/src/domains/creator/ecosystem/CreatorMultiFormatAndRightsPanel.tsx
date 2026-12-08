"use no memo";

import { AlertTriangle, CheckCircle2, Copy, Download, FileJson, Layers, ShieldAlert, ShieldCheck } from "lucide-react";
import { useMemo, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import {
  MULTIFORMAT_SAMPLE_MANUSCRIPTS,
  evaluateMultiFormatAndRights,
  type FormatSplitEvaluation,
  type RightsXRayItemResult,
  type SocialAspectVariant,
  type TrafficLightStatus,
} from "./creator-multiformat-rights-model";

export interface CreatorMultiFormatAndRightsPanelProps {
  readonly sourceJson: string;
  readonly onReplaceSourceJson: (nextJson: string) => void;
  readonly onStatusNotice?: (message: string) => void;
}

function statusPillClass(status: TrafficLightStatus | "green" | "amber" | "red"): string {
  if (status === "pass" || status === "green") {
    return "border-good/40 bg-good/10 text-good";
  }
  if (status === "warn" || status === "amber") {
    return "border-warn/45 bg-warn/10 text-warn";
  }
  return "border-bad/45 bg-bad/10 text-bad";
}

function formatStatusText(status: TrafficLightStatus): string {
  if (status === "pass") return "통과";
  if (status === "warn") return "주의";
  return "차단";
}

function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  globalThis.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

function FormatMiniPreviewCard({
  evaluation,
}: {
  readonly evaluation: FormatSplitEvaluation;
}) {
  const previewHeight = Math.max(120, Math.min(480, evaluation.totalHeightPx || 400));
  const safePad = evaluation.safeMarginPct;

  return (
    <article
      data-testid={`multiformat-card-${evaluation.formatId}`}
      className="flex flex-col justify-between rounded-2xl border border-line bg-card p-3.5 [word-break:keep-all]"
    >
      <div>
        <div className="flex items-start justify-between gap-2">
          <div>
            <h4 className="text-sm font-bold text-fg">{evaluation.labelKo}</h4>
            <p className="text-xs tabular-nums text-fg-3">{evaluation.specBadgeKo}</p>
          </div>
          <span
            data-testid={`multiformat-status-${evaluation.formatId}`}
            className={cn(
              "shrink-0 rounded-full border px-2 py-0.5 text-xs font-bold",
              statusPillClass(evaluation.overallStatus),
            )}
          >
            {formatStatusText(evaluation.overallStatus)}
          </span>
        </div>

        {/* 실시간 컷 분할 + 세이프존 SVG 미니 프리뷰 */}
        <div className="mt-3 flex items-center gap-3 rounded-xl border border-line/70 bg-panel p-2.5">
          <svg
            viewBox={`0 0 100 ${Math.round((previewHeight / Math.max(1, evaluation.targetWidthPx)) * 100) || 140}`}
            className="h-28 w-20 shrink-0 rounded-lg border border-line bg-canvas"
            aria-label={`${evaluation.labelKo} 분할 프리뷰`}
          >
            {/* 세이프존 가이드 */}
            <rect
              x={safePad}
              y={safePad}
              width={Math.max(10, 100 - safePad * 2)}
              height={Math.max(10, ((Math.round((previewHeight / Math.max(1, evaluation.targetWidthPx)) * 100) || 140) - safePad * 2))}
              fill="none"
              stroke="currentColor"
              strokeDasharray="3 2"
              strokeWidth="0.9"
              className="text-accent/55"
            />
            {evaluation.cutLayouts.map((cut) => {
              const totalH = Math.max(1, evaluation.totalHeightPx);
              const viewH = Math.round((previewHeight / Math.max(1, evaluation.targetWidthPx)) * 100) || 140;
              const y = (cut.yStartPx / totalH) * viewH;
              const h = Math.max(8, (cut.renderedHeightPx / totalH) * viewH - 2);
              return (
                <rect
                  key={cut.cutId}
                  x={safePad + 2}
                  y={y + 1}
                  width={Math.max(8, 100 - (safePad + 2) * 2)}
                  height={h}
                  rx="2"
                  className={cn(
                    "stroke-1",
                    cut.safeZoneOk && cut.legibilityOk
                      ? "fill-accent/10 stroke-accent/65"
                      : "fill-warn/15 stroke-warn",
                  )}
                />
              );
            })}
            {evaluation.safeSliceYs.map((sliceY, idx) => {
              const totalH = Math.max(1, evaluation.totalHeightPx);
              const viewH = Math.round((previewHeight / Math.max(1, evaluation.targetWidthPx)) * 100) || 140;
              const y = (sliceY / totalH) * viewH;
              return (
                <line
                  key={`slice-${idx}`}
                  x1="0"
                  y1={y}
                  x2="100"
                  y2={y}
                  stroke="var(--color-bad)"
                  strokeWidth="1.4"
                  strokeDasharray="4 2"
                />
              );
            })}
          </svg>

          <dl className="min-w-0 flex-1 space-y-1 text-xs tabular-nums">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-fg-3">분할 수</dt>
              <dd className="font-bold text-fg">{evaluation.sliceCount}장</dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-fg-3">세이프존</dt>
              <dd className="font-semibold text-fg">
                {evaluation.safeZoneStatus === "pass" ? "안전" : "여백 확인"}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-fg-3">최소 폰트</dt>
              <dd className="font-semibold text-fg">
                {evaluation.measuredMinFontPx}px ({evaluation.mobile375FontPx}px@375)
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-fg-3">컷 분할</dt>
              <dd className="font-semibold text-fg">
                {evaluation.splitStatus === "pass" ? "대사 보존" : "경계 보정"}
              </dd>
            </div>
          </dl>
        </div>
      </div>

      {evaluation.issuesKo.length > 0 ? (
        <ul className="mt-2.5 space-y-1 text-xs leading-snug text-fg-2">
          {evaluation.issuesKo.map((issue, idx) => (
            <li key={idx}>· {issue}</li>
          ))}
        </ul>
      ) : (
        <p className="mt-2.5 inline-flex items-center gap-1 text-xs font-semibold text-good">
          <CheckCircle2 size={13} aria-hidden />
          세이프존·가독성·컷 분할 모두 규격에 맞아요.
        </p>
      )}
    </article>
  );
}

function RightsXRayRow({ item }: { readonly item: RightsXRayItemResult }) {
  return (
    <li
      data-testid={`rights-xray-item-${item.id}`}
      className={cn(
        "flex flex-wrap items-center justify-between gap-2 rounded-xl border p-2.5 text-xs [word-break:keep-all]",
        statusPillClass(item.signal),
      )}
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="rounded-md bg-panel/80 px-1.5 py-0.5 font-semibold text-fg">
            {item.categoryLabelKo}
          </span>
          <strong className="text-fg">{item.name}</strong>
          <span className="tabular-nums text-fg-2">({item.license})</span>
        </div>
        <p className="mt-1 text-fg-2">
          {item.conflictReasonKo
            ? item.conflictReasonKo
            : `${item.author} · ${item.sourceUrl}`}
        </p>
      </div>
      <span className="shrink-0 rounded-full border border-current/30 bg-panel/75 px-2 py-0.5 font-bold">
        {item.statusLabelKo}
      </span>
    </li>
  );
}

/**
 * 1원고 4포맷 동시 분할 프리뷰 + Rights BOM 저작권 X-Ray 및 크레딧 시트 생성 패널.
 *
 * 주의: CreatorEcosystemPage.test.tsx의 단일 `getByRole("textbox")` 계약을 보존하기 위해
 * 추가 `<textarea>`나 `<input type="text">`를 노출하지 않고, 상위 원고 JSON 상태를 공유한다.
 */
export function CreatorMultiFormatAndRightsPanel({
  sourceJson,
  onReplaceSourceJson,
  onStatusNotice,
}: CreatorMultiFormatAndRightsPanelProps) {
  const bt = useBilingual("CreatorEcosystemPage");
  const [socialAspect, setSocialAspect] = useState<SocialAspectVariant>("4:5");
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);

  const report = useMemo(
    () => evaluateMultiFormatAndRights(sourceJson, socialAspect),
    [sourceJson, socialAspect],
  );

  const handleCopyCredit = async (kind: "txt" | "json") => {
    const text = kind === "txt" ? report.creditSheetText : report.creditSheetJson;
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        const msg = kind === "txt"
          ? "출고 크레딧 시트(TXT)를 클립보드에 복사했어요."
          : "Rights BOM JSON 시트를 클립보드에 복사했어요.";
        setCopyFeedback(msg);
        onStatusNotice?.(msg);
        return;
      }
    } catch {
      // 클립보드 권한이 제한된 환경에서는 아래 다운로드 폴백을 안내한다.
    }
    const fallbackMsg = kind === "txt"
      ? "클립보드가 제한되어 크레딧 시트(TXT)를 파일로 저장할 수 있어요."
      : "클립보드가 제한되어 Rights BOM(JSON)을 파일로 저장할 수 있어요.";
    setCopyFeedback(fallbackMsg);
    onStatusNotice?.(fallbackMsg);
  };

  return (
    <section
      data-testid="ecosystem-multiformat-rights-panel"
      aria-labelledby="multiformat-xray-heading"
      className="mt-5 space-y-4 rounded-2xl border border-line bg-panel/65 p-4 [word-break:keep-all]"
    >
      {/* 상단 요약 + 샘플 전환 + SNS 비율 토글 */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
        <div>
          <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.12em] text-accent">
            <Layers size={14} aria-hidden />
            {bt("1원고 4포맷 동시 분할 · Rights BOM X-Ray", "4-Format Simultaneous Split · Rights BOM X-Ray")}
          </p>
          <h3 id="multiformat-xray-heading" className="mt-1 text-base font-bold text-fg">
            {report.manuscript.title} · <span className="tabular-nums text-fg-2">{report.manuscript.cuts.length}컷 검증</span>
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="multiformat-load-mixed-sample-btn"
            onClick={() => {
              onReplaceSourceJson(MULTIFORMAT_SAMPLE_MANUSCRIPTS.mixedReview.json);
              onStatusNotice?.("4포맷 + 혼합 권리 검수 샘플을 원고 JSON에 불러왔어요.");
            }}
            className="inline-flex min-h-11 items-center rounded-xl border border-line bg-card px-3 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised hover:text-fg"
          >
            {MULTIFORMAT_SAMPLE_MANUSCRIPTS.mixedReview.labelKo}
          </button>
          <button
            type="button"
            data-testid="multiformat-load-clean-sample-btn"
            onClick={() => {
              onReplaceSourceJson(MULTIFORMAT_SAMPLE_MANUSCRIPTS.commercialClean.json);
              onStatusNotice?.("상업 출고 통과 클린 샘플을 원고 JSON에 불러왔어요.");
            }}
            className="inline-flex min-h-11 items-center rounded-xl border border-line bg-card px-3 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised hover:text-fg"
          >
            {MULTIFORMAT_SAMPLE_MANUSCRIPTS.commercialClean.labelKo}
          </button>
          <div className="inline-flex rounded-xl border border-line bg-card p-1" role="group" aria-label="SNS 4컷 비율 선택">
            {(["1:1", "4:5"] as const).map((ratio) => (
              <button
                key={ratio}
                type="button"
                aria-pressed={socialAspect === ratio}
                data-testid={`multiformat-social-ratio-${ratio}`}
                onClick={() => setSocialAspect(ratio)}
                className={cn(
                  "min-h-9 rounded-lg px-2.5 text-xs font-bold tabular-nums transition-colors",
                  socialAspect === ratio
                    ? "bg-accent text-on-accent"
                    : "text-fg-2 hover:bg-raised hover:text-fg",
                )}
              >
                {ratio}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 1. 4포맷 동시 분할 그리드 */}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {report.formats.map((evaluation) => (
          <FormatMiniPreviewCard key={evaluation.formatId} evaluation={evaluation} />
        ))}
      </div>

      {/* 2. Rights BOM 저작권 X-Ray & 출고 크레딧 시트 */}
      <div className="rounded-2xl border border-line bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {report.rightsXRay.overallSignal === "red" ? (
              <ShieldAlert size={18} className="text-bad" aria-hidden />
            ) : report.rightsXRay.overallSignal === "amber" ? (
              <AlertTriangle size={18} className="text-warn" aria-hidden />
            ) : (
              <ShieldCheck size={18} className="text-good" aria-hidden />
            )}
            <div>
              <h4 className="text-sm font-bold text-fg">
                Rights BOM 저작권 X-Ray
              </h4>
              <p className="text-xs tabular-nums text-fg-3">
                CC0 {report.rightsXRay.counts.cc0} · 상업 {report.rightsXRay.counts.commercial} · 표기필수 {report.rightsXRay.counts.attribution} · 충돌차단 {report.rightsXRay.counts.conflict}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="rights-copy-txt-btn"
              onClick={() => void handleCopyCredit("txt")}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 text-xs font-bold text-fg transition-colors hover:bg-raised"
            >
              <Copy size={14} aria-hidden />
              크레딧 시트 복사 (TXT)
            </button>
            <button
              type="button"
              data-testid="rights-copy-json-btn"
              onClick={() => void handleCopyCredit("json")}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 text-xs font-bold text-fg transition-colors hover:bg-raised"
            >
              <FileJson size={14} aria-hidden />
              BOM 복사 (JSON)
            </button>
            <button
              type="button"
              data-testid="rights-download-txt-btn"
              onClick={() => downloadTextFile("toonstudio-credit-sheet.txt", report.creditSheetText, "text/plain;charset=utf-8")}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 text-xs font-bold text-fg-2 transition-colors hover:bg-raised hover:text-fg"
            >
              <Download size={14} aria-hidden />
              TXT 저장
            </button>
          </div>
        </div>

        {copyFeedback ? (
          <p role="status" className="mt-2 rounded-lg bg-accent-soft/50 px-3 py-1.5 text-xs font-semibold text-accent">
            {copyFeedback}
          </p>
        ) : null}

        {report.rightsXRay.items.length > 0 ? (
          <ul className="mt-3 grid gap-2 md:grid-cols-2">
            {report.rightsXRay.items.map((item) => (
              <RightsXRayRow key={item.id} item={item} />
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-xs text-fg-3">
            원고 JSON에 `assets` 또는 `rightsBlocked` 항목이 없으면 권리 충돌이 표시되지 않아요. 상단 혼합 권리 샘플로 X-Ray 판정을 바로 확인할 수 있어요.
          </p>
        )}

        <pre
          data-testid="rights-credit-sheet-preview"
          className="mt-3 max-h-40 overflow-auto rounded-xl border border-line bg-panel p-3 font-mono text-xs leading-5 text-fg-2"
        >
          {report.creditSheetText}
        </pre>
      </div>
    </section>
  );
}
