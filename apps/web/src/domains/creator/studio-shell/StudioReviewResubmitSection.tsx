import {
  AlertCircle,
  Check,
  CheckCircle2,
  ClipboardCopy,
  FileDiff,
  RefreshCcw,
  ShieldAlert,
  Sparkles,
  UserCheck,
} from "lucide-react";
import { useState } from "react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { buildResubmissionAutoNote } from "../production-hub/production-submission-resubmit-model";
import {
  SYNTHETIC_STUDIO_REVIEW_CUTS,
  SYNTHETIC_STUDIO_REVIEW_PERSONAS,
  type StudioReviewSession,
} from "../studio-review-workflow";

function personaName(actorId: string, bt: (ko: string, en: string) => string): string {
  const found = SYNTHETIC_STUDIO_REVIEW_PERSONAS.find((item) => item.actorId === actorId);
  return found ? bt(found.labelKo, found.labelEn) : actorId;
}

export function StudioReviewResubmitSection({
  session,
  selectedCutId,
  canEditManuscript,
  noteValue,
  onNoteChange,
  onSelectCut,
  onResubmit,
}: {
  readonly session: StudioReviewSession;
  readonly selectedCutId: string;
  readonly canEditManuscript: boolean;
  readonly noteValue?: string;
  readonly onNoteChange?: (next: string) => void;
  readonly onSelectCut: (cutId: string) => void;
  readonly onResubmit: (input: {
    readonly changedCutIds: readonly string[];
    readonly resolveThreadIds?: readonly string[];
    readonly note: string;
  }) => void;
}) {
  const bt = useBilingual("StudioReviewResubmitSection");
  const allStudioCutIds = SYNTHETIC_STUDIO_REVIEW_CUTS.map((cut) => cut.cutId);
  const [changedCutIds, setChangedCutIds] = useState<readonly string[]>(() => [selectedCutId || "cut-01"]);
  const [resolveThreadIds, setResolveThreadIds] = useState<readonly string[]>([]);
  const [briefCopied, setBriefCopied] = useState(false);
  const [internalNote, setInternalNote] = useState("");
  const note = noteValue ?? internalNote;
  const setNote = (next: string) => {
    setInternalNote(next);
    onNoteChange?.(next);
  };

  const toggleCut = (cutId: string) => {
    setChangedCutIds((current) =>
      current.includes(cutId) ? current.filter((id) => id !== cutId) : [...current, cutId],
    );
  };

  const toggleResolveThread = (threadId: string) => {
    setResolveThreadIds((current) =>
      current.includes(threadId) ? current.filter((id) => id !== threadId) : [...current, threadId],
    );
  };

  const canShowComposer = session.status === "changes-requested";
  const meta = session.resubmissionMeta ?? null;
  const openThreads = session.threads.filter((thread) => thread.status === "open");
  const openCount = openThreads.length;
  const resolvedCount = session.threads.filter((thread) => thread.status === "resolved").length;
  const validResolveThreadIds = resolveThreadIds.filter((id) => openThreads.some((t) => t.id === id));
  const currentApprovedCount = session.decisions.filter((d) => d.decision === "approved").length;
  const requiredCount = session.requiredReviewerIds.length || 1;
  const priorApprovedInDraft = session.decisions.filter((d) => d.decision === "approved");

  if (!canShowComposer && !meta) return null;

  const submitStudioResubmit = () => {
    if (!canEditManuscript || changedCutIds.length === 0) return;
    onResubmit({
      changedCutIds,
      resolveThreadIds: validResolveThreadIds,
      note,
    });
    setResolveThreadIds([]);
    setNote("");
  };

  const handleCopyStudioBrief = async () => {
    if (!meta) return;
    const lines = [
      bt(
        `## ${session.versionId} 재제출 검수 요약 (이전 ${meta.previousVersionId} 대체)`,
        `## ${session.versionId} Resubmission Summary (Supersedes ${meta.previousVersionId})`,
      ),
      meta.note ? bt(`- 수정 요약: ${meta.note}`, `- Revision note: ${meta.note}`) : null,
      bt(
        `- 변경된 컷 (${meta.changedCutIds.length}): ${meta.changedCutIds.join(", ")}`,
        `- Changed cuts (${meta.changedCutIds.length}): ${meta.changedCutIds.join(", ")}`,
      ),
      bt(
        `- 요청 현황: 해결 ${resolvedCount}건 · 미해결 ${openCount}건`,
        `- Requests: ${resolvedCount} resolved · ${openCount} open`,
      ),
      bt(
        `- 승인 현황: ${currentApprovedCount}/${requiredCount} (이전 승인 ${meta.previousApprovedReviewerIds.length}건 미승계)`,
        `- Approvals: ${currentApprovedCount}/${requiredCount} (${meta.previousApprovedReviewerIds.length} prior approval(s) reset)`,
      ),
    ].filter((line): line is string => Boolean(line));
    try {
      await navigator.clipboard?.writeText(lines.join("\n"));
      setBriefCopied(true);
    } catch {
      // 클립보드 미지원 환경에서는 화면 요약으로 확인한다.
    }
  };

  return (
    <div className="mt-4 space-y-3">
      {canShowComposer ? (
        <section
          data-testid="studio-review-resubmit-composer"
          className="rounded-2xl border border-accent/40 bg-accent-soft/25 p-4 text-xs text-fg"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className="flex items-center gap-1.5 text-sm font-black text-fg">
              <RefreshCcw size={15} className="text-accent" aria-hidden="true" />
              {bt("수정 요청 반영 후 새 리비전 재제출", "Resubmit new revision after changes")}
            </strong>
            <span className="rounded-full border border-warning/40 bg-warning-soft/20 px-2.5 py-0.5 text-[0.68rem] font-bold text-warning">
              {bt(
                `해결 ${resolvedCount + validResolveThreadIds.length}건 · 미해결 ${Math.max(0, openCount - validResolveThreadIds.length)}건 · 새 리비전 0승인 재검수`,
                `${resolvedCount + validResolveThreadIds.length} resolved · ${Math.max(0, openCount - validResolveThreadIds.length)} open · resets approvals to 0`,
              )}
            </span>
          </div>

          {priorApprovedInDraft.length > 0 ? (
            <p className="mt-2 rounded-xl border border-warning/35 bg-card px-3 py-2 text-xs text-fg-2">
              {bt(
                `이전 승인 ${priorApprovedInDraft.length}건(${priorApprovedInDraft.map((d) => personaName(d.reviewerId, bt)).join(", ")})은 ${session.versionId} 이력으로 보관되며 새 리비전 승인으로 승계되지 않아요.`,
                `${priorApprovedInDraft.length} prior approval(s) stay archived on ${session.versionId} and never carry over to the new revision.`,
              )}
            </p>
          ) : null}

          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className="font-bold text-fg-2">{bt("변경된 컷 선택:", "Select changed cuts:")}</span>
            {SYNTHETIC_STUDIO_REVIEW_CUTS.map((cut) => {
              const checked = changedCutIds.includes(cut.cutId);
              return (
                <button
                  key={cut.cutId}
                  type="button"
                  data-testid={`studio-resubmit-cut-${cut.cutId}`}
                  aria-pressed={checked}
                  disabled={!canEditManuscript}
                  onClick={() => toggleCut(cut.cutId)}
                  className={cn(
                    "min-h-8 rounded-lg border px-2.5 text-xs font-bold",
                    checked ? "border-accent bg-accent text-on-accent" : "border-line bg-card text-fg-2",
                  )}
                >
                  {cut.cutId} {checked ? bt("· 변경됨", "· Changed") : bt("· 유지", "· Unchanged")}
                </button>
              );
            })}
            <button
              type="button"
              data-testid="studio-resubmit-select-all-cuts"
              disabled={!canEditManuscript || changedCutIds.length === allStudioCutIds.length}
              onClick={() => setChangedCutIds(allStudioCutIds)}
              className="min-h-8 rounded-lg border border-line bg-panel px-2.5 text-xs font-bold text-fg-2 hover:text-fg disabled:opacity-45"
            >
              {bt("전체 컷", "All cuts")}
            </button>
          </div>

          {openThreads.length > 0 ? (
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              <span className="font-bold text-fg-2">{bt("해결 반영할 항목:", "Mark resolved:")}</span>
              {openThreads.map((thread) => {
                const marked = validResolveThreadIds.includes(thread.id);
                return (
                  <button
                    key={thread.id}
                    type="button"
                    data-testid={`studio-resubmit-resolve-${thread.id}`}
                    aria-pressed={marked}
                    disabled={!canEditManuscript}
                    onClick={() => toggleResolveThread(thread.id)}
                    className={cn(
                      "min-h-7 rounded-lg border px-2.5 text-xs font-bold",
                      marked
                        ? "border-success/45 bg-success-soft/25 text-success"
                        : "border-line bg-card text-fg-2",
                    )}
                  >
                    {thread.targetId} · {marked ? bt("해결 반영", "Resolve") : bt("열림 유지", "Keep open")}
                  </button>
                );
              })}
              <button
                type="button"
                data-testid="studio-resubmit-resolve-all"
                disabled={!canEditManuscript || validResolveThreadIds.length === openThreads.length}
                onClick={() => setResolveThreadIds(openThreads.map((t) => t.id))}
                className="min-h-7 rounded-lg border border-line bg-panel px-2.5 text-xs font-bold text-fg-2 hover:text-fg disabled:opacity-45"
              >
                {bt("모두 해결 반영", "Resolve all")}
              </button>
            </div>
          ) : null}

          <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={note}
              disabled={!canEditManuscript}
              onChange={(event) => setNote(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing || event.keyCode === 229) return;
                if (event.key === "Escape") {
                  event.preventDefault();
                  setNote("");
                  return;
                }
                if (event.key === "Enter") {
                  event.preventDefault();
                  submitStudioResubmit();
                }
              }}
              aria-label={bt("스튜디오 재제출 메모", "Studio resubmission note")}
              placeholder={bt("수정 반영 요약 입력 (Enter 재제출)", "Enter revision summary (Enter to resubmit)")}
              className="min-h-10 flex-1 rounded-xl border border-line bg-card px-3 text-xs text-fg"
            />
            <button
              type="button"
              data-testid="studio-resubmit-autofill-btn"
              disabled={!canEditManuscript}
              onClick={() =>
                setNote(
                  buildResubmissionAutoNote({
                    changedCutIds,
                    resolvedCount: resolvedCount + validResolveThreadIds.length,
                    openCount: Math.max(0, openCount - validResolveThreadIds.length),
                    bt,
                  }),
                )
              }
              className={buttonClass({ variant: "outline", size: "sm", className: "min-h-10 shrink-0 gap-1 text-xs" })}
            >
              <Sparkles size={14} aria-hidden="true" />
              {bt("자동 요약", "Auto-fill")}
            </button>
            <button
              type="button"
              data-testid="studio-review-resubmit-btn"
              disabled={!canEditManuscript || changedCutIds.length === 0}
              onClick={submitStudioResubmit}
              className={buttonClass({ size: "sm", className: "min-h-10 shrink-0 gap-1.5 text-xs" })}
            >
              <RefreshCcw size={14} aria-hidden="true" />
              {bt("새 리비전 재제출", "Resubmit new revision")}
            </button>
          </div>
        </section>
      ) : null}

      {meta ? (
        <section
          data-testid="studio-review-resubmission-summary"
          className="space-y-2.5 rounded-2xl border border-accent/40 bg-panel p-4 text-xs text-fg"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className="flex items-center gap-1.5 text-sm font-black text-fg">
              <FileDiff size={15} className="text-accent" aria-hidden="true" />
              {bt(
                `${session.versionId} 재제출 검수 요약 (이전 ${meta.previousVersionId} 대체)`,
                `${session.versionId} resubmission summary (from ${meta.previousVersionId})`,
              )}
            </strong>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                data-testid="studio-resubmit-copy-brief"
                onClick={() => { void handleCopyStudioBrief(); }}
                className="inline-flex items-center gap-1 rounded-full border border-line bg-card px-2.5 py-0.5 text-[0.68rem] font-bold text-fg-2 hover:text-fg"
              >
                {briefCopied ? <Check size={13} className="text-success" aria-hidden="true" /> : <ClipboardCopy size={13} aria-hidden="true" />}
                {briefCopied ? bt("복사됨", "Copied") : bt("브리핑 복사", "Copy brief")}
              </button>
              <span
                data-testid="studio-review-prior-approval-reset"
                className="inline-flex items-center gap-1 rounded-full border border-warning/40 bg-warning-soft/20 px-2.5 py-0.5 text-[0.68rem] font-bold text-warning"
              >
                <ShieldAlert size={13} aria-hidden="true" />
                {meta.previousApprovedReviewerIds.length > 0
                  ? bt(
                      `이전 승인 ${meta.previousApprovedReviewerIds.length}건 미승계 · 현재 승인 ${currentApprovedCount}/${requiredCount}`,
                      `${meta.previousApprovedReviewerIds.length} prior approval(s) reset · current ${currentApprovedCount}/${requiredCount}`,
                    )
                  : bt(
                      `새 리비전 승인 ${currentApprovedCount}/${requiredCount}`,
                      `New revision approvals ${currentApprovedCount}/${requiredCount}`,
                    )}
              </span>
            </div>
          </div>

          {meta.note ? (
            <p className="rounded-xl border border-line bg-card px-3 py-2 text-xs text-fg-2">
              <strong className="text-fg">{bt("수정 요약:", "Revision note:")}</strong> {meta.note}
            </p>
          ) : null}

          <div className="grid gap-2.5 sm:grid-cols-3">
            <div className="rounded-xl border border-line bg-card p-2.5">
              <p className="font-bold text-fg">{bt("변경된 컷", "Changed cuts")}</p>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {meta.changedCutIds.map((cutId) => (
                  <button
                    key={cutId}
                    type="button"
                    onClick={() => onSelectCut(cutId)}
                    className="rounded-lg border border-accent/45 bg-accent-soft px-2 py-0.5 text-[0.68rem] font-bold text-accent"
                  >
                    {cutId} · {bt("변경됨", "Changed")}
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-line bg-card p-2.5">
              <p className="font-bold text-fg">
                {bt(
                  `해결 ${resolvedCount}건 · 미해결 ${openCount}건`,
                  `${resolvedCount} resolved · ${openCount} open`,
                )}
              </p>
              <div className="mt-1.5 flex flex-wrap gap-2 text-[0.68rem]">
                <span className="inline-flex items-center gap-1 text-success">
                  <CheckCircle2 size={13} aria-hidden="true" />
                  {bt(`해결됨 ${resolvedCount}`, `Resolved ${resolvedCount}`)}
                </span>
                <span className="inline-flex items-center gap-1 text-warning">
                  <AlertCircle size={13} aria-hidden="true" />
                  {bt(`미해결 ${openCount}`, `Open ${openCount}`)}
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-line bg-card p-2.5">
              <p className="flex items-center gap-1 font-bold text-fg">
                <UserCheck size={13} className="text-accent" aria-hidden="true" />
                {bt("다음 검수 담당자", "Next reviewers")}
              </p>
              <ul className="mt-1.5 space-y-1 text-[0.68rem]">
                {meta.nextReviewerIds.map((id) => {
                  const approvedNow = session.decisions.some((d) => d.reviewerId === id && d.decision === "approved");
                  return (
                    <li key={id} className={approvedNow ? "font-bold text-success" : "font-semibold text-fg"}>
                      {personaName(id, bt)} · {approvedNow ? bt("승인 완료", "Approved") : bt("재검수 대기", "Awaiting")}
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        </section>
      ) : null}
    </div>
  );
}
