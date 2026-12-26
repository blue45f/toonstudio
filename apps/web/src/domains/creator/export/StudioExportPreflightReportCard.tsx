import { useState } from "react";

import type { ExportPreviewKind } from "./studio-export-preview-model";
import { exportPreflightHeadlineKo } from "./studio-export-preflight-report";
import type {
  ExportPreflightGrade,
  ExportPreflightItem,
  ExportPreflightReport,
} from "./studio-export-preflight-report";

const GRADE_LABEL: Readonly<Record<ExportPreflightGrade, string>> = {
  pass: "통과",
  warn: "주의",
  blocked: "차단",
};

const GRADE_DOT: Readonly<Record<ExportPreflightGrade, string>> = {
  pass: "bg-good",
  warn: "bg-warn",
  blocked: "bg-bad",
};

const GRADE_TEXT: Readonly<Record<ExportPreflightGrade, string>> = {
  pass: "text-good",
  warn: "text-warn",
  blocked: "text-bad",
};

const AREA_LABEL = {
  spec: "규격",
  phone: "스마트폰",
  provenance: "출처 표시",
} as const;


const PREVIEW_TABS: readonly { kind: ExportPreviewKind; labelKo: string }[] = [
  { kind: "phone", labelKo: "스마트폰" },
  { kind: "platform", labelKo: "플랫폼 규격" },
  { kind: "print", labelKo: "인쇄 페이지" },
];

function formatBytes(bytes: number | null): string {
  if (bytes === null) return "용량 모름";
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)}MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)}KB`;
  return `${bytes}B`;
}

/** 미리보기 3종 — 세로 스크롤 화면, 규격 슬라이스, 인쇄 쪽을 그림으로 보여 준다. */
function ExportPreviewTabs({ report }: { readonly report: ExportPreflightReport }) {
  const [kind, setKind] = useState<ExportPreviewKind>("phone");
  const phone = report.phonePreview;
  const platform = report.platformPreview;
  const print = report.printPreview;
  return (
    <div className="mt-3 min-w-0">
      <div role="tablist" aria-label="출고 미리보기" className="flex gap-1">
        {PREVIEW_TABS.map((tab) => (
          <button
            key={tab.kind}
            type="button"
            role="tab"
            aria-selected={kind === tab.kind}
            data-testid={`studio-export-preview-tab-${tab.kind}`}
            onClick={() => setKind(tab.kind)}
            className={`min-h-11 flex-1 rounded-lg border px-2 text-xs font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none ${
              kind === tab.kind
                ? "border-accent/60 bg-accent-soft/60 text-accent"
                : "border-line bg-panel text-fg-2 hover:bg-raised"
            }`}
          >
            {tab.labelKo}
          </button>
        ))}
      </div>

      {kind === "phone" ? (
        <div data-testid="studio-export-preview-phone" className="mt-2 min-w-0">
          <p className="text-xs font-semibold tabular-nums text-fg-2">
            {phone.viewportWidthPx}×{phone.viewportHeightPx} · {phone.screenCount}화면
            {phone.smallestTextPx !== null ? ` · 가장 작은 글자 ${phone.smallestTextPx}px` : ""}
          </p>
          <div aria-hidden="true" className="mt-2 flex gap-1 overflow-hidden">
            {phone.screens.slice(0, 12).map((screen) => (
              <span
                key={screen.index}
                className="flex h-16 min-w-0 flex-1 flex-col items-center justify-between rounded-md border border-line bg-panel py-1 text-xs font-bold tabular-nums text-fg-3"
              >
                <span>{screen.index + 1}</span>
                <span>{screen.cutIds.length > 0 ? `컷 ${screen.cutIds.length}` : ""}</span>
              </span>
            ))}
            {phone.screenCount > 12 ? (
              <span className="flex h-16 items-center px-1 text-xs font-bold tabular-nums text-fg-3">
                +{phone.screenCount - 12}
              </span>
            ) : null}
          </div>
        </div>
      ) : null}

      {kind === "platform" ? (
        <div data-testid="studio-export-preview-platform" className="mt-2 min-w-0">
          <p className="flex flex-wrap items-center gap-x-2 text-xs font-semibold tabular-nums text-fg-2">
            <span
              aria-hidden="true"
              className={`size-2.5 rounded-full ${platform.formatOk && platform.widthOk && platform.overCount === 0 ? "bg-good" : "bg-bad"}`}
            />
            규격 폭 {platform.specWidthPx}px
            {platform.maxSliceHeightPx !== null
              ? ` · 파일당 최대 ${platform.maxSliceHeightPx.toLocaleString("ko-KR")}px`
              : ""}
            {platform.maxFileSizeBytes !== null
              ? ` · 장당 ${formatBytes(platform.maxFileSizeBytes)}`
              : ""}
            {` · ${platform.allowedFormats.join(", ").toUpperCase()}`}
          </p>
          <div aria-hidden="true" className="mt-2 flex items-end gap-1 overflow-hidden">
            {platform.frames.slice(0, 12).map((frame) => (
              <span
                key={frame.index}
                title={`${frame.heightPx}px · ${formatBytes(frame.bytes)}`}
                className={`flex min-w-0 flex-1 items-end justify-center rounded-t-md border pb-1 text-xs font-bold tabular-nums ${
                  frame.grade === "pass"
                    ? "border-line bg-panel text-fg-3"
                    : "border-bad/50 bg-bad/10 text-bad"
                }`}
                style={{
                  height: `${Math.max(
                    24,
                    Math.min(72, (frame.heightPx / Math.max(1, platform.maxSliceHeightPx ?? frame.heightPx)) * 72),
                  )}px`,
                }}
              >
                {frame.index + 1}
              </span>
            ))}
            {platform.frames.length > 12 || platform.framesTruncated ? (
              <span className="px-1 text-xs font-bold tabular-nums text-fg-3">
                +{platform.frames.length - Math.min(12, platform.frames.length)}
                {platform.framesTruncated ? "…" : ""}
              </span>
            ) : null}
          </div>
        </div>
      ) : null}

      {kind === "print" ? (
        <div data-testid="studio-export-preview-print" className="mt-2 min-w-0">
          <p className="flex flex-wrap items-center gap-x-2 text-xs font-semibold tabular-nums text-fg-2">
            <span aria-hidden="true" className={`size-2.5 rounded-full ${GRADE_DOT[print.grade]}`} />
            {print.presetLabel} · 도련 {print.bleedMm}mm · 실효 {print.effectiveDpi}dpi
            {` · ${print.pageCount}쪽`}
          </p>
          <div aria-hidden="true" className="mt-2 flex gap-1 overflow-hidden">
            {print.pages.slice(0, 8).map((page) => (
              <span
                key={page.index}
                className={`relative h-20 min-w-0 flex-1 rounded-sm border bg-panel ${
                  page.cutNearEdge ? "border-warn/70" : "border-line"
                }`}
              >
                <span
                  className="absolute border border-dashed border-bad/50"
                  style={{
                    inset: `${print.bleedRatioY * 100}% ${print.bleedRatioX * 100}%`,
                  }}
                />
                <span
                  className="absolute border border-dotted border-accent/60"
                  style={{
                    inset: `${print.safeRatioY * 100}% ${print.safeRatioX * 100}%`,
                  }}
                />
                <span className="absolute inset-x-0 bottom-0.5 text-center text-xs font-bold tabular-nums text-fg-3">
                  {page.index + 1}
                  {page.cutIds.length > 0 ? ` · 컷 ${page.cutIds.length}` : ""}
                </span>
              </span>
            ))}
            {print.pageCount > 8 ? (
              <span className="flex h-20 items-center px-1 text-xs font-bold tabular-nums text-fg-3">
                +{print.pageCount - 8}
              </span>
            ) : null}
          </div>
          <p className="mt-1 text-xs font-semibold tabular-nums text-fg-3">
            점선: 재단선 · 안쪽 점선: 안전 여백 {print.safeMarginMm}mm
          </p>
        </div>
      ) : null}
    </div>
  );
}

interface StudioExportPreflightReportCardProps {
  readonly report: ExportPreflightReport;
  /** 작품 상태까지 합친 신호. 주면 숫자와 한 줄 판정이 이 값을 따른다. */
  readonly signal?: Pick<ExportPreflightReport, "grade" | "counts" | "items">;
  /** 고칠 행동을 눌렀을 때. 없으면 행동 문장만 보여 준다. */
  readonly onFix?: (item: ExportPreflightItem) => void;
}

/**
 * 출고 프리플라이트 한눈 카드.
 * 상태 점과 큰 숫자 먼저, 고칠 항목만 목록으로 보여 준다.
 */
export function StudioExportPreflightReportCard({
  report,
  signal = report,
  onFix,
}: StudioExportPreflightReportCardProps) {
  const attentionItems = signal.items.filter((entry) => entry.grade !== "pass");

  return (
    <section
      aria-label="출고 프리플라이트"
      data-testid="studio-export-preflight-report"
      className="min-w-0 [word-break:keep-all]"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-3">
        <p className="flex min-w-0 items-center gap-2 text-sm font-bold text-fg">
          <span
            aria-hidden="true"
            data-testid="studio-export-preflight-dot"
            className={`size-3 shrink-0 rounded-full ${GRADE_DOT[signal.grade]}`}
          />
          {exportPreflightHeadlineKo(signal.grade)}
        </p>
        <dl className="flex items-end gap-4 tabular-nums" aria-label="점검 결과 수">
          {(["blocked", "warn", "pass"] as const).map((grade) => (
            <div key={grade} className="text-center">
              <dd className={`text-3xl font-extrabold leading-none ${signal.counts[grade] > 0 ? GRADE_TEXT[grade] : "text-fg-3"}`}>
                {signal.counts[grade]}
              </dd>
              <dt className="mt-1 text-xs font-semibold text-fg-3">{GRADE_LABEL[grade]}</dt>
            </div>
          ))}
        </dl>
        <dl className="flex items-end gap-4 tabular-nums" aria-label="출력 규모">
          <div className="text-center">
            <dd className="text-3xl font-extrabold leading-none text-fg">{report.fileCount}</dd>
            <dt className="mt-1 text-xs font-semibold text-fg-3">파일</dt>
          </div>
          <div className="text-center">
            <dd className="text-3xl font-extrabold leading-none text-fg">
              {report.phonePreview.screenCount}
            </dd>
            <dt className="mt-1 text-xs font-semibold text-fg-3">스마트폰 화면</dt>
          </div>
          {report.phonePreview.smallestTextPx !== null ? (
            <div className="text-center">
              <dd className="text-3xl font-extrabold leading-none text-fg">
                {report.phonePreview.smallestTextPx}
                <span className="text-sm font-bold text-fg-3">px</span>
              </dd>
              <dt className="mt-1 text-xs font-semibold text-fg-3">가장 작은 글자</dt>
            </div>
          ) : null}
        </dl>
      </div>

      <ExportPreviewTabs report={report} />

      {attentionItems.length > 0 ? (
        <ul className="mt-4 border-t border-line/60">
          {attentionItems.map((entry) => (
            <li
              key={entry.id}
              className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 gap-y-1.5 border-b border-line/60 py-3 sm:grid-cols-[auto_minmax(0,1fr)_auto]"
            >
              <span
                aria-hidden="true"
                className={`size-2.5 shrink-0 rounded-full ${GRADE_DOT[entry.grade]}`}
              />
              <span className="min-w-0">
                <strong className="text-xs font-bold text-fg">
                  {AREA_LABEL[entry.area]} · {entry.labelKo}
                  {entry.area === "provenance" && entry.grade !== "pass" ? (
                    <span className="ml-2 rounded-full border border-bad/40 bg-bad/10 px-2 py-0.5 text-xs font-bold text-bad">
                      누락
                    </span>
                  ) : null}
                </strong>
                <span className="block break-words text-xs leading-5 text-fg-2">
                  {entry.detailKo}
                </span>
              </span>
              {entry.fixKo ? (
                onFix ? (
                  <button
                    type="button"
                    onClick={() => onFix(entry)}
                    className="col-start-2 min-h-11 justify-self-start rounded-lg border border-accent/45 bg-accent-soft/45 px-3 text-xs font-bold text-accent transition-colors hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none sm:col-start-3 sm:max-w-72"
                  >
                    {entry.fixKo}
                  </button>
                ) : (
                  <span className="col-start-2 min-w-0 text-xs font-bold leading-5 text-accent sm:col-start-3 sm:max-w-72">{entry.fixKo}</span>
                )
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-xs font-semibold text-good">
          규격·스마트폰·출처 표시 모두 통과했어요.
        </p>
      )}
    </section>
  );
}
