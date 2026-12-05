import { useMemo, useState } from "react";
import { CheckCircle2, RotateCcw, ShieldCheck, Sparkles } from "lucide-react";

import { getActiveI18nLocale } from "@/shared/lib/i18n-bilingual-copy";

import {
  applyTerminologyUnificationToText,
  auditKoreanAiAndTranslationese,
  inspectKoreanOrthography,
  inspectKoreanStyleConsistency,
  runKoreanThreeStagePipeline,
  type TerminologyDriftItem,
} from "./korean-editorial-humanizer-style-engine";
import type { WritingPolishDocument } from "./studio-writing-polish";

const BTN =
  "inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg-2 hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50";

export function StudioKoreanEditorialAuditSection({
  documents,
  onApplyDocument,
}: {
  readonly documents: readonly WritingPolishDocument[];
  readonly onApplyDocument: (documentId: string, nextText: string) => void;
}) {
  const isEn = getActiveI18nLocale().startsWith("en");
  const tr = (ko: string, en: string) => (isEn ? en : ko);

  const [undoStack, setUndoStack] = useState<
    readonly { readonly documentId: string; readonly previousText: string }[] | null
  >(null);

  const proseReports = useMemo(
    () => documents.map((doc) => auditKoreanAiAndTranslationese(doc)).filter((r) => !r.skippedDialogueGenre),
    [documents],
  );

  const orthographyReports = useMemo(
    () => documents.map((doc) => inspectKoreanOrthography(doc)).filter((r) => r.issues.length > 0),
    [documents],
  );

  const consistency = useMemo(() => inspectKoreanStyleConsistency(documents), [documents]);

  const actionableHumanizerReports = proseReports.filter(
    (r) => r.edits.length > 0 && r.lockTokensVerified && !r.overEditBlocked,
  );

  const pipelinePreview = useMemo(() => runKoreanThreeStagePipeline(documents), [documents]);
  const hasAnyPipelineChange = pipelinePreview.some((item) => item.changed);

  const worstGrade = useMemo(() => {
    const order = { A: 0, B: 1, C: 2, D: 3 } as const;
    let current: "A" | "B" | "C" | "D" = "A";
    for (const r of proseReports) {
      if (order[r.grade] > order[current]) current = r.grade;
    }
    return current;
  }, [proseReports]);

  const totalS1 = proseReports.reduce((acc, r) => acc + r.s1Count, 0);
  const totalS2 = proseReports.reduce((acc, r) => acc + r.s2Count, 0);
  const totalLocks = proseReports.reduce((acc, r) => acc + r.lockTokens.length, 0);

  const handleApplyHumanizer = (documentId: string, humanizedText: string) => {
    const target = documents.find((d) => d.id === documentId);
    if (!target || target.text === humanizedText) return;
    setUndoStack([{ documentId: target.id, previousText: target.text }]);
    onApplyDocument(target.id, humanizedText);
  };

  const handleApplyOrthography = (documentId: string, correctedText: string) => {
    const target = documents.find((d) => d.id === documentId);
    if (!target || target.text === correctedText) return;
    setUndoStack([{ documentId: target.id, previousText: target.text }]);
    onApplyDocument(target.id, correctedText);
  };

  const handleUnifyTerm = (drift: TerminologyDriftItem) => {
    const snapshots: { readonly documentId: string; readonly previousText: string }[] = [];
    for (const doc of documents) {
      if (doc.kind === "dialogue") continue;
      const unified = applyTerminologyUnificationToText(doc.text, drift);
      if (unified !== doc.text) {
        snapshots.push({ documentId: doc.id, previousText: doc.text });
        onApplyDocument(doc.id, unified);
      }
    }
    if (snapshots.length > 0) setUndoStack(snapshots);
  };

  const handleApplyThreeStageAll = () => {
    const snapshots: { readonly documentId: string; readonly previousText: string }[] = [];
    for (const step of pipelinePreview) {
      if (!step.changed) continue;
      const orig = documents.find((d) => d.id === step.documentId);
      if (!orig) continue;
      snapshots.push({ documentId: orig.id, previousText: orig.text });
      onApplyDocument(orig.id, step.nextText);
    }
    if (snapshots.length > 0) setUndoStack(snapshots);
  };

  const handleUndo = () => {
    if (!undoStack) return;
    for (const item of undoStack) {
      onApplyDocument(item.documentId, item.previousText);
    }
    setUndoStack(null);
  };

  if (documents.length === 0) return null;

  return (
    <section
      aria-label={tr("한국어 AI 윤문 및 표기 일관성 검수", "Korean AI humanizer & style consistency audit")}
      data-testid="studio-korean-editorial-audit-section"
      className="flex flex-col gap-2.5 rounded-xl border border-line bg-panel/60 p-3 text-xs [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Sparkles size={14} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
          <h3 className="text-xs font-semibold text-fg">
            {tr(
              "3단계 한국어 윤문 · 어문 교열 · 일관성 감사",
              "3-Stage Korean Humanizer, Orthography & Style Audit",
            )}
          </h3>
          {proseReports.length > 0 && (
            <span
              data-testid="writing-polish-humanizer-grade-badge"
              className="inline-flex items-center gap-1 rounded border border-line bg-card px-2 py-0.5 font-mono text-[11px] tabular-nums text-fg-2"
            >
              <ShieldCheck size={12} strokeWidth={1.5} className="shrink-0 text-good" aria-hidden />
              <span>
                {tr(
                  `자연도 ${worstGrade} · S1 ${totalS1}건 · S2 ${totalS2}건 · LOCK ${totalLocks}건 보호`,
                  `Grade ${worstGrade} · S1 ${totalS1} · S2 ${totalS2} · ${totalLocks} LOCKs`,
                )}
              </span>
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {hasAnyPipelineChange && (
            <button
              type="button"
              data-testid="writing-polish-apply-3stage-pipeline"
              onClick={handleApplyThreeStageAll}
              className={`${BTN} border-accent text-fg`}
            >
              {tr("3단계 통합 다듬기 일괄 적용", "Apply 3-stage editorial pipeline")}
            </button>
          )}
          {undoStack && (
            <button
              type="button"
              data-testid="writing-polish-editorial-undo-btn"
              onClick={handleUndo}
              className={BTN}
            >
              <RotateCcw size={12} strokeWidth={1.5} aria-hidden />
              <span>{tr("직전 윤문·통일 되돌리기", "Undo last editorial apply")}</span>
            </button>
          )}
        </div>
      </div>

      {actionableHumanizerReports.map((report) => (
        <div
          key={report.documentId}
          data-testid={`writing-polish-humanizer-card-${report.documentId}`}
          className="flex flex-col gap-1.5 rounded-lg border border-line bg-card p-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-fg">
              [1단계 윤문] {report.documentLabel} ·{" "}
              <span className="font-mono text-[11px] tabular-nums text-fg-3">
                {tr(
                  `교정 ${report.edits.length}건 · 음절 변경률 ${report.estimatedTokenChangePct}% (<=30% 안전선)`,
                  `${report.edits.length} edits · ${report.estimatedTokenChangePct}% delta`,
                )}
              </span>
            </span>
            <button
              type="button"
              data-testid={`writing-polish-apply-humanizer-${report.documentId}`}
              onClick={() => handleApplyHumanizer(report.documentId, report.humanizedText)}
              className={`${BTN} border-accent text-fg`}
            >
              {tr("AI·번역투 윤문 적용", "Apply humanizer")}
            </button>
          </div>
          <ul className="space-y-1 text-fg-2">
            {report.edits.map((edit, idx) => (
              <li key={`${edit.code}-${idx}`} className="leading-5">
                <span className="mr-1.5 rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-[10px] text-fg-3">
                  {edit.code} · {edit.categoryLabelKo}
                </span>
                <del className="mr-1 text-fg-3">{edit.beforeSnippet}</del>
                <span className="font-medium text-fg">→ {edit.afterSnippet}</span>
              </li>
            ))}
          </ul>
          {report.warningsKo.map((w, idx) => (
            <p key={idx} className="font-mono text-[11px] text-warn">
              {w}
            </p>
          ))}
        </div>
      ))}

      {orthographyReports.map((ortho) => (
        <div
          key={`ortho-${ortho.documentId}`}
          data-testid={`writing-polish-orthography-card-${ortho.documentId}`}
          className="flex flex-col gap-1.5 rounded-lg border border-line bg-card p-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-fg">
              [2단계 어문·조사 교열] {ortho.documentLabel} ·{" "}
              <span className="font-mono text-[11px] tabular-nums text-fg-3">
                {tr(`규정 위반 ${ortho.issues.length}건`, `${ortho.issues.length} orthography issues`)}
              </span>
            </span>
            <button
              type="button"
              data-testid={`writing-polish-apply-orthography-${ortho.documentId}`}
              onClick={() => handleApplyOrthography(ortho.documentId, ortho.correctedText)}
              className={BTN}
            >
              {tr("어문 교열 적용", "Apply orthography")}
            </button>
          </div>
          <ul className="space-y-1 text-fg-2">
            {ortho.issues.map((issue, idx) => (
              <li key={`${issue.code}-${idx}`} className="leading-5">
                <span className="mr-1.5 rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-[10px] text-fg-3">
                  {issue.code}
                </span>
                <del className="mr-1 text-fg-3">{issue.beforeSnippet}</del>
                <span className="mr-1.5 font-medium text-fg">→ {issue.afterSnippet}</span>
                <span className="text-[11px] text-fg-3">({issue.ruleBasisKo})</span>
              </li>
            ))}
          </ul>
        </div>
      ))}

      {(consistency.terminologyDrifts.length > 0 ||
        consistency.registerMixWarnings.length > 0 ||
        consistency.hasDateDrift) && (
        <div
          data-testid="writing-polish-style-consistency-card"
          className="flex flex-col gap-2 rounded-lg border border-line bg-card p-2.5"
        >
          <span className="font-semibold text-fg">
            {tr("[3단계 일관성 통일] 문서 표기·어조 점검", "[Stage 3] Document Style & Terminology Consistency")}
          </span>

          {consistency.terminologyDrifts.map((drift) => {
            const breakdown = Object.entries(drift.countsByVariant)
              .filter(([, cnt]) => cnt > 0)
              .map(([term, cnt]) => `${term}(${cnt})`)
              .join(" vs ");
            return (
              <div
                key={drift.conceptLabelKo}
                className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-panel px-2.5 py-1.5"
              >
                <div className="space-y-0.5">
                  <p className="font-medium text-fg">
                    {drift.conceptLabelKo}: <span className="font-mono text-fg-2">{breakdown}</span> →{" "}
                    <strong className="text-accent">{drift.recommendedTerm}</strong>
                  </p>
                  <p className="text-[11px] text-fg-3">{drift.rationaleKo}</p>
                </div>
                <button
                  type="button"
                  data-testid={`writing-polish-unify-term-${drift.recommendedTerm}`}
                  onClick={() => handleUnifyTerm(drift)}
                  className={BTN}
                >
                  {tr(`'${drift.recommendedTerm}'(으)로 통일`, `Unify to '${drift.recommendedTerm}'`)}
                </button>
              </div>
            );
          })}

          {consistency.registerMixWarnings.map((warn) => (
            <p
              key={warn.documentId}
              data-testid={`writing-polish-register-mix-${warn.documentId}`}
              className="font-mono text-[11px] text-warn"
            >
              [{warn.documentLabel}] {tr("어조 혼용 감지:", "Mixed speech registers:")}{" "}
              {warn.detectedRegistersKo.join(" + ")}
            </p>
          ))}

          {consistency.hasDateDrift && (
            <p data-testid="writing-polish-date-drift" className="font-mono text-[11px] text-warn">
              {tr("날짜 표기 형식 혼용:", "Mixed date formats:")} {consistency.dateFormatsDetected.join(" / ")}
            </p>
          )}
        </div>
      )}

      {actionableHumanizerReports.length === 0 && orthographyReports.length === 0 && consistency.isClean && (
        <p data-testid="writing-polish-editorial-clean" className="inline-flex items-center gap-1.5 text-fg-3">
          <CheckCircle2 size={13} strokeWidth={1.5} className="shrink-0 text-good" aria-hidden />
          <span>
            {tr(
              "AI 번역투 신호, 맞춤법 위반, 용어·어조 불일치가 모두 깨끗해요 (자연도 A).",
              "No AI translationese, orthography errors, or terminology drift detected (Grade A).",
            )}
          </span>
        </p>
      )}
    </section>
  );
}
