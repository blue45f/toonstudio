import {
  ArrowRight,
  BookOpen,
  Check,
  Compass,
  ExternalLink,
  HelpCircle,
  Lightbulb,
  X,
} from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  MANUAL_THREE_SUBSTAGES,
  loadManualPipelineChecklist,
  resolveManualPipelineStageByEditorKey,
  saveManualPipelineChecklist,
  subscribeManualPipelineChecklist,
  type ManualPipelineCheckState,
} from "../manual/manual-pipeline-compass";
import { manualArticleHref } from "../manual/studio-manual-search";
import { openStudioHelpCenter } from "../studio-help-center-channel";
import { STUDIO_Z_CLASS } from "../studio-z-index";

export type StudioHeaderWorkflowStageKey =
  | "story"
  | "bg3d"
  | "draw"
  | "lettering"
  | "export";

const STAGE_ORDER: readonly StudioHeaderWorkflowStageKey[] = [
  "story",
  "bg3d",
  "draw",
  "lettering",
  "export",
];

type SpectrumDomainKey = "character" | "3d" | "draw" | "market" | "collab";

const STAGE_SPECTRUM_DOMAIN: Readonly<Record<StudioHeaderWorkflowStageKey, SpectrumDomainKey>> = {
  story: "character",
  bg3d: "3d",
  draw: "draw",
  lettering: "market",
  export: "collab",
};

export interface StudioWorkflowStageCompassPopoverProps {
  readonly activeStageKey: StudioHeaderWorkflowStageKey;
  readonly activeToolCommandId?: string | null;
  readonly onActivateStage: (
    stageKey: StudioHeaderWorkflowStageKey,
    trigger: HTMLElement,
  ) => void;
}

/**
 * 스튜디오 44px 상단바의 5단계 제작 공정 스위처 옆에 붙는 비차단 문맥형 공정 가이드 팝오버.
 * - 카드 내부 중첩 테두리를 배제하고 1px 헤어라인 구획과 탭 간 실시간 체크리스트 동기화를 제공한다.
 */
export function StudioWorkflowStageCompassPopover({
  activeStageKey,
  activeToolCommandId,
  onActivateStage,
}: StudioWorkflowStageCompassPopoverProps) {
  const bt = useBilingual("studio.workflowStageCompass");
  const [open, setOpen] = useState(false);
  const [checkedMap, setCheckedMap] = useState<ManualPipelineCheckState>(() =>
    loadManualPipelineChecklist(),
  );
  const [anchorRect, setAnchorRect] = useState<{ top: number; left: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  const stage = resolveManualPipelineStageByEditorKey(activeStageKey);
  const stageDomain = STAGE_SPECTRUM_DOMAIN[activeStageKey];
  const currentIndex = STAGE_ORDER.indexOf(activeStageKey);
  const nextStageKey =
    currentIndex >= 0 && currentIndex < STAGE_ORDER.length - 1
      ? STAGE_ORDER[currentIndex + 1]
      : undefined;
  const nextStage = nextStageKey
    ? resolveManualPipelineStageByEditorKey(nextStageKey)
    : undefined;
  const nextStageDomain = nextStageKey ? STAGE_SPECTRUM_DOMAIN[nextStageKey] : undefined;
  const doneCount = stage.checks.filter((item) => checkedMap[item.id]).length;

  useEffect(() => subscribeManualPipelineChecklist(setCheckedMap), []);

  useEffect(() => {
    if (!open) return;
    setCheckedMap(loadManualPipelineChecklist());
    const updatePosition = () => {
      const trigger = triggerRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const panelWidth = Math.min(392, window.innerWidth - 16);
      const clampedLeft = Math.max(
        8,
        Math.min(rect.left, window.innerWidth - panelWidth - 8),
      );
      setAnchorRect({
        top: Math.max(48, Math.round(rect.bottom + 6)),
        left: Math.round(clampedLeft),
      });
    };
    updatePosition();

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus({ preventScroll: true });
    };
    window.addEventListener("resize", updatePosition);
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open]);

  function toggleCheck(checkId: string) {
    setCheckedMap((prev) => {
      const next = { ...prev, [checkId]: !prev[checkId] };
      if (!next[checkId]) delete next[checkId];
      saveManualPipelineChecklist(next);
      return next;
    });
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        data-studio-workflow-compass-trigger="true"
        data-studio-workflow-stage={activeStageKey}
        data-spectrum-domain={stageDomain}
        data-studio-allow-press-feedback="true"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={bt(
          `현재 공정 가이드 열기 (${stage.shortLabel.ko})`,
          `Open current stage guide (${stage.shortLabel.en})`,
        )}
        data-tooltip={bt("공정 가이드", "Stage guide")}
        data-tooltip-description={bt(
          "지금 단계에서 할 일 3가지와 단축키·다음 공정 이동을 확인해요.",
          "See 3 key tasks, shortcuts, and jump to the next step.",
        )}
        onClick={() => setOpen((prev) => !prev)}
        className="studio-drawing-workflow-step inline-flex items-center gap-1 px-2"
        style={{ color: "var(--spectrum-domain-pigment, var(--color-accent))" }}
      >
        <Compass size={13} aria-hidden="true" />
        <span className="hidden xl:inline">{bt("가이드", "Guide")}</span>
      </button>

      {open && anchorRect && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={popoverRef}
              role="dialog"
              aria-modal="false"
              aria-labelledby={titleId}
              data-testid="studio-workflow-compass-popover"
              data-studio-workflow-stage={activeStageKey}
              data-spectrum-domain={stageDomain}
              style={{
                top: `${anchorRect.top}px`,
                left: `${anchorRect.left}px`,
                boxShadow:
                  "inset 0 2px 0 var(--spectrum-domain-pigment, var(--color-accent)), var(--atelier-elevation-floating, 0 20px 44px -16px color-mix(in oklch, var(--color-fg) 26%, transparent))",
              }}
              className={`fixed ${STUDIO_Z_CLASS.toolPopover} w-[min(24.5rem,calc(100vw-1rem))] overflow-hidden rounded-2xl border border-line-strong bg-panel p-3.5 text-fg [word-break:keep-all]`}
            >
              <div className="flex items-start justify-between gap-2 border-b border-line pb-2.5">
                <div className="min-w-0">
                  <span
                    className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-bold tabular-nums"
                    style={{
                      borderColor: "var(--spectrum-domain-pigment-border, var(--color-line-strong))",
                      backgroundColor: "var(--spectrum-domain-pigment-soft, var(--color-accent-soft))",
                      color: "var(--spectrum-domain-pigment, var(--color-accent))",
                    }}
                  >
                    <Compass size={12} aria-hidden="true" />
                    {bt(
                      `${stage.stepNumber}단계 · ${stage.shortLabel.ko} (${doneCount}/${stage.checks.length})`,
                      `Stage ${stage.stepNumber} · ${stage.shortLabel.en} (${doneCount}/${stage.checks.length})`,
                    )}
                  </span>
                  <h2 id={titleId} className="mt-1.5 text-sm font-bold leading-snug text-fg">
                    {bt(stage.title.ko, stage.title.en)}
                  </h2>
                </div>
                <button
                  type="button"
                  aria-label={bt("공정 가이드 닫기", "Close stage guide")}
                  onClick={() => {
                    setOpen(false);
                    triggerRef.current?.focus({ preventScroll: true });
                  }}
                  className="grid size-11 shrink-0 place-items-center rounded-xl text-fg-3 transition-colors hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </div>

              <p className="mt-2.5 text-xs leading-relaxed text-fg-2">
                <strong className="font-semibold text-fg">{bt("인계 목표", "Target")}:</strong>{" "}
                {bt(stage.deliverableState.ko, stage.deliverableState.en)}
              </p>

              <div
                className="mt-2 flex flex-wrap items-center gap-1.5 border-y border-line/70 py-2 text-xs"
                aria-label={bt("단계 핵심 단축키", "Stage shortcuts")}
              >
                {stage.shortcuts.map((sc) => (
                  <span
                    key={`${stage.id}-${sc.keys}`}
                    className="inline-flex items-center gap-1 rounded-md bg-raised px-1.5 py-0.5 text-fg-2"
                  >
                    <kbd className="font-mono text-xs font-bold text-fg">{sc.keys}</kbd>
                    <span>{bt(sc.label.ko, sc.label.en)}</span>
                  </span>
                ))}
              </div>

              {activeStageKey === "bg3d" ? (
                <ol
                  aria-label={bt("3D 작업 4단계 순서", "4-step 3D stage sequence")}
                  className="mt-2.5 grid grid-cols-2 gap-1.5 border-b border-line/70 pb-2.5"
                >
                  {MANUAL_THREE_SUBSTAGES.map((sub) => (
                    <li
                      key={sub.badge}
                      className="rounded-lg bg-raised/70 px-2.5 py-1.5 text-xs"
                    >
                      <strong
                        className="block font-bold"
                        style={{ color: "var(--spectrum-domain-pigment, var(--color-cool))" }}
                      >
                        {bt(sub.title.ko, sub.title.en)}
                      </strong>
                      <span className="mt-0.5 line-clamp-2 block leading-snug text-fg-3">
                        {bt(sub.detail.ko, sub.detail.en)}
                      </span>
                    </li>
                  ))}
                </ol>
              ) : null}

              <ul
                className="mt-2 divide-y divide-line/60"
                aria-label={bt("단계 완료 체크리스트", "Stage checklist")}
              >
                {stage.checks.map((item) => {
                  const checked = Boolean(checkedMap[item.id]);
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        aria-pressed={checked}
                        onClick={() => toggleCheck(item.id)}
                        className="flex min-h-11 w-full items-start gap-2.5 rounded-lg px-1.5 py-2 text-left text-xs leading-snug text-fg transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                      >
                        <span
                          aria-hidden="true"
                          className={`mt-0.5 grid size-4 shrink-0 place-items-center rounded border ${
                            checked ? "" : "border-line-strong bg-panel"
                          }`}
                          style={
                            checked
                              ? {
                                  borderColor: "var(--spectrum-domain-pigment, var(--color-accent))",
                                  backgroundColor: "var(--spectrum-domain-pigment, var(--color-accent))",
                                  color: "var(--spectrum-domain-pigment-on, var(--color-on-accent))",
                                }
                              : undefined
                          }
                        >
                          {checked ? <Check size={11} /> : null}
                        </span>
                        <span className={checked ? "text-fg-3 line-through" : "text-fg"}>
                          {bt(item.label.ko, item.label.en)}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>

              <div
                className="mt-2 flex items-start gap-2 border-t border-line/60 pt-2.5 text-xs leading-relaxed text-fg-2"
              >
                <Lightbulb
                  size={14}
                  className="mt-0.5 shrink-0"
                  style={{ color: "var(--spectrum-domain-pigment, var(--color-accent))" }}
                  aria-hidden="true"
                />
                <span>{bt(stage.blockerTip.ko, stage.blockerTip.en)}</span>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-1.5 border-t border-line pt-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      openStudioHelpCenter({
                        section: "current-tool",
                        toolCommandId: activeToolCommandId ?? undefined,
                      });
                    }}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-raised px-2.5 text-xs font-semibold text-fg-2 transition-colors hover:bg-card hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                  >
                    <HelpCircle size={13} aria-hidden="true" />
                    {bt("도구 30초 가이드", "30s tool guide")}
                  </button>
                  <a
                    href={manualArticleHref(stage.primaryArticleId)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-raised px-2.5 text-xs font-semibold text-fg-2 transition-colors hover:bg-card hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                  >
                    <BookOpen size={13} aria-hidden="true" />
                    {bt("매뉴얼", "Manual")}
                    <ExternalLink size={11} aria-hidden="true" />
                  </a>
                </div>

                {nextStageKey && nextStage ? (
                  <button
                    type="button"
                    data-spectrum-domain={nextStageDomain}
                    onClick={() => {
                      const origin = triggerRef.current;
                      setOpen(false);
                      if (origin) onActivateStage(nextStageKey, origin);
                    }}
                    style={{
                      backgroundColor: "var(--spectrum-domain-pigment, var(--color-accent))",
                      color: "var(--spectrum-domain-pigment-on, var(--color-on-accent))",
                    }}
                    className="inline-flex min-h-11 items-center gap-1 rounded-xl px-3 text-xs font-bold transition-opacity hover:opacity-90 active:scale-[0.97] motion-reduce:active:scale-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  >
                    {bt(`다음: ${nextStage.shortLabel.ko}`, `Next: ${nextStage.shortLabel.en}`)}
                    <ArrowRight size={13} aria-hidden="true" />
                  </button>
                ) : null}
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
