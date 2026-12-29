import { CheckCircle2, ChevronDown, Languages, Plus, RotateCcw, Save, Compass, Trash2 } from "lucide-react";
import { Suspense, useEffect, useMemo, useState } from "react";

import { createStudioLocalizationUnit, evaluateStudioLocalizationQa, summarizeStudioLocalization, transitionStudioLocalizationUnit, type StudioLocalizationStatus, type StudioLocalizationUnit, type StudioLocalizationUnitKind } from "../localization/localization-workflow";
import { projectLocalizationDiagnostics, readStudioLocalizationProject, STUDIO_LOCALIZATION_PROJECT_UPDATED_EVENT, writeStudioLocalizationProject, type StudioLocalizationProjectDocument } from "../localization/localization-project-store";
import { StudioMultilingualBalloonFitCard } from "../lettering/StudioMultilingualBalloonFitCard";
import { StudioSfxTypoStampPanel } from "../lettering/sfx-typography-stamps/StudioSfxTypoStampPanel";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingualLocalizer, type BilingualText } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { cn } from "@/shared/lib/utils";

import { useStudioProjectWorkspace } from "./useStudioProjectWorkspace";

const StudioLocalizationAiSyncPanel = lazyRetry(
  () => import("../localization-model-sync/StudioLocalizationAiSyncPanel"),
  "StudioLocalizationAiSyncPanel",
);

const StudioLocalizationDialogueSuite = lazyRetry(async () => {
  const [{ default: DialogueChecks }, { default: DictationMic }] = await Promise.all([
    import("./StudioLocalizationDialogueChecks"),
    import("../lettering/StudioDictationMicButton"),
  ]);
  return {
    default: function LocalizationDialogueSuite(props: {
      readonly units: readonly StudioLocalizationUnit[];
      readonly sourceText: string;
      readonly onSourceTextChange: (next: string) => void;
      readonly onSelectUnit: (unitId: string) => void;
    }) {
      return (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-card p-3">
            <span className="text-xs font-semibold text-fg-2">원문 음성 받아쓰기 입력</span>
            <DictationMic
              getTarget={() => ({ value: props.sourceText, selectionStart: props.sourceText.length, selectionEnd: props.sourceText.length })}
              applyValue={(val) => props.onSourceTextChange(val)}
            />
          </div>
          <DialogueChecks units={props.units} onSelectUnit={props.onSelectUnit} />
        </div>
      );
    },
  };
}, "StudioLocalizationDialogueSuite");

interface LayoutDraft {
  sourceRemoved: boolean;
  backgroundRestored: boolean;
  letteringApplied: boolean;
  readingOrderAssigned: boolean;
  fontAvailable: boolean;
  availableWidth: number;
  availableHeight: number;
  renderedWidth: number;
  renderedHeight: number;
  minimumFontSize: number;
  actualFontSize: number;
  lineCount: number;
  maxLineCount: number;
}

const STATUS_LABELS: Readonly<Record<StudioLocalizationStatus, BilingualText>> = {
  untranslated: { ko: "번역 전", en: "Not translated" },
  "ai-draft": { ko: "초안", en: "Draft" },
  translating: { ko: "번역 중", en: "Translating" },
  "review-required": { ko: "검토 필요", en: "Needs review" },
  approved: { ko: "번역 승인", en: "Translation approved" },
  "layout-check": { ko: "원고 배치 확인", en: "Layout check" },
  complete: { ko: "완료", en: "Complete" },
};

const KIND_LABELS: Readonly<Record<StudioLocalizationUnitKind, BilingualText>> = {
  dialogue: { ko: "대사", en: "Dialogue" },
  narration: { ko: "내레이션", en: "Narration" },
  sfx: { ko: "효과음", en: "SFX" },
  title: { ko: "제목", en: "Title" },
  caption: { ko: "설명", en: "Caption" },
};

function emptyProject(projectId: string): StudioLocalizationProjectDocument {
  return Object.freeze({
    schemaVersion: 1,
    projectId,
    units: Object.freeze([]),
    updatedAt: new Date(0).toISOString(),
  });
}

function createUnitId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `loc-${crypto.randomUUID()}`;
  }
  return `loc-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function statusTone(status: StudioLocalizationStatus): string {
  if (status === "complete") return "border-success/30 bg-success-soft/20 text-success";
  if (status === "review-required" || status === "layout-check") {
    return "border-warning/35 bg-warning-soft/20 text-warning";
  }
  return "border-line bg-panel text-fg-2";
}

const NEXT_ACTION_LABELS: Readonly<Record<StudioLocalizationStatus, BilingualText>> = {
  untranslated: { ko: "번역 시작", en: "Start translation" },
  "ai-draft": { ko: "번역문 저장", en: "Save translation" },
  translating: { ko: "검토 요청", en: "Request review" },
  "review-required": { ko: "번역 승인", en: "Approve translation" },
  approved: { ko: "원고 배치 확인 시작", en: "Start layout check" },
  "layout-check": { ko: "검사하고 완료", en: "Validate and complete" },
  complete: { ko: "다시 열기", en: "Reopen" },
};

function nextActionLabel(
  status: StudioLocalizationStatus,
  localize: (ko: string, en: string) => string,
): string {
  const label = NEXT_ACTION_LABELS[status];
  return localize(label.ko, label.en);
}

function numberValue(value: string, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function layoutDraftFor(unit: StudioLocalizationUnit | null): LayoutDraft {
  return {
    sourceRemoved: unit?.sourceRemoved ?? false,
    backgroundRestored: unit?.backgroundRestored ?? false,
    letteringApplied: unit?.letteringApplied ?? false,
    readingOrderAssigned: unit?.readingOrderAssigned ?? false,
    fontAvailable: unit?.fontAvailable ?? false,
    availableWidth: unit?.balloonFit?.availableWidth ?? 320,
    availableHeight: unit?.balloonFit?.availableHeight ?? 180,
    renderedWidth: unit?.balloonFit?.renderedWidth ?? 320,
    renderedHeight: unit?.balloonFit?.renderedHeight ?? 180,
    minimumFontSize: unit?.balloonFit?.minimumFontSize ?? 14,
    actualFontSize: unit?.balloonFit?.actualFontSize ?? 14,
    lineCount: unit?.balloonFit?.lineCount ?? 1,
    maxLineCount: unit?.balloonFit?.maxLineCount ?? 5,
  };
}

/** Full localization workflow: translate, review, clean, letter and project readiness. */
export function StudioLocalizationPanel({
  projectId,
  locale: _locale,
}: {
  readonly projectId: string;
  readonly locale?: string;
}) {
  const bt = useBilingual("StudioLocalizationPanel");
  const l = useBilingualLocalizer("studioLocalization");
  const language = useI18n((state) => state.lang);
  const locale = language.toLowerCase().split(/[-_]/u)[0] === "ko" ? "ko" : "en";
  const workspace = useStudioProjectWorkspace(projectId, locale);
  const [document, setDocument] = useState<StudioLocalizationProjectDocument>(() => emptyProject(projectId));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [qaFilter, setQaFilter] = useState<"all" | "error" | "warning">("all");
  const [sourceLocale, setSourceLocale] = useState("ko-KR");
  const [targetLocale, setTargetLocale] = useState("en-US");
  const [kind, setKind] = useState<StudioLocalizationUnitKind>("dialogue");
  const [sourceText, setSourceText] = useState("");
  const [translationDraft, setTranslationDraft] = useState("");
  const [layoutDraft, setLayoutDraft] = useState<LayoutDraft>(() => layoutDraftFor(null));
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [proSuiteOpen, setProSuiteOpen] = useState(false);
  const [sfxTypoOpen, setSfxTypoOpen] = useState(false);
  const [dialogueSuiteOpen, setDialogueSuiteOpen] = useState(false);

  useEffect(() => {
    const load = () => {
      try {
        const next = readStudioLocalizationProject(window.localStorage, projectId);
        setDocument(next);
        setSelectedId((current) => current && next.units.some((unit) => unit.id === current)
          ? current
          : next.units[0]?.id ?? null);
        setError(null);
      } catch {
        setError(bt("이 기기에서 현지화 작업을 불러오지 못했어요.", "Localization work could not be loaded on this device."));
      }
    };
    load();
    const handleUpdate = (event: Event) => {
      const detail = (event as CustomEvent<StudioLocalizationProjectDocument>).detail;
      if (detail?.projectId === projectId) setDocument(detail);
    };
    window.addEventListener(STUDIO_LOCALIZATION_PROJECT_UPDATED_EVENT, handleUpdate);
    return () => window.removeEventListener(STUDIO_LOCALIZATION_PROJECT_UPDATED_EVENT, handleUpdate);
  }, [bt, l, projectId]);

  const selected = document.units.find((unit) => unit.id === selectedId) ?? null;
  useEffect(() => {
    setTranslationDraft(selected?.translatedText ?? "");
    setLayoutDraft(layoutDraftFor(selected));
  }, [selected]);

  const summary = useMemo(() => summarizeStudioLocalization(document.units), [document.units]);
  const qaById = useMemo(() => new Map(document.units.map((unit) =>
    [unit.id, evaluateStudioLocalizationQa(unit)] as const)), [document.units]);
  const qa = qaById.get(selectedId ?? "") ?? [];
  const visibleUnits = document.units.filter((unit) =>
    qaFilter === "all" || qaById.get(unit.id)?.some((item) => item.severity === qaFilter),
  );

  const persist = (units: readonly StudioLocalizationUnit[], successMessage?: string): boolean => {
    const updatedAt = new Date().toISOString();
    try {
      const next = writeStudioLocalizationProject(window.localStorage, {
        schemaVersion: 1,
        projectId,
        units,
        updatedAt,
      }, window);
      setDocument(next);
      workspace.update((current) => ({
        ...current,
        localization: projectLocalizationDiagnostics(units),
      }));
      setMessage(successMessage ?? null);
      setError(null);
      return true;
    } catch (cause) {
      setError(cause instanceof Error
        ? cause.message
        : (bt("현지화 작업을 저장하지 못했어요.", "Localization work could not be saved.")));
      return false;
    }
  };

  const replaceUnit = (nextUnit: StudioLocalizationUnit, successMessage?: string): boolean => {
    return persist(
      document.units.map((unit) => unit.id === nextUnit.id ? nextUnit : unit),
      successMessage,
    );
  };

  const addUnit = () => {
    if (!sourceText.trim()) {
      setError(bt("원문을 입력해 주세요.", "Enter the source text."));
      return;
    }
    try {
      const unit = createStudioLocalizationUnit({
        id: createUnitId(),
        sourceLocale: sourceLocale.trim(),
        targetLocale: targetLocale.trim(),
        kind,
        sourceText,
        glossary: [],
        sourceRemoved: false,
        backgroundRestored: false,
        letteringApplied: false,
        readingOrderAssigned: false,
        fontAvailable: false,
        updatedAt: new Date().toISOString(),
      });
      if (persist(
        [...document.units, unit],
        bt("번역할 대사를 추가했어요.", "Added a localization unit."),
      )) {
        setSelectedId(unit.id);
        setSourceText("");
      }
    } catch {
      setError(bt("언어 코드와 원문을 확인해 주세요. 예: ko-KR → en-US", "Check the locales and source text. Example: ko-KR → en-US"));
    }
  };

  const translatedUnit = (unit: StudioLocalizationUnit): StudioLocalizationUnit | null => {
    if (!translationDraft.trim()) {
      setError(bt("번역문을 입력해 주세요.", "Enter the translated text."));
      return null;
    }
    try {
      let next = unit;
      if (next.status === "untranslated") {
        next = transitionStudioLocalizationUnit(next, {
          type: "start-translation",
          at: new Date().toISOString(),
        });
      }
      if (["ai-draft", "translating", "review-required"].includes(next.status)) {
        next = transitionStudioLocalizationUnit(next, {
          type: "update-translation",
          at: new Date().toISOString(),
          translatedText: translationDraft,
        });
      }
      return next;
    } catch {
      setError(bt("현재 단계에서는 번역문을 수정할 수 없어요.", "Translation cannot be edited at this stage."));
      return null;
    }
  };

  const prepareLayout = (unit: StudioLocalizationUnit): StudioLocalizationUnit => {
    return transitionStudioLocalizationUnit(unit, {
      type: "prepare-layout",
      at: new Date().toISOString(),
      sourceRemoved: unit.kind === "title" ? false : layoutDraft.sourceRemoved,
      backgroundRestored: unit.kind === "title" ? true : layoutDraft.backgroundRestored,
      letteringApplied: layoutDraft.letteringApplied,
      readingOrderAssigned: layoutDraft.readingOrderAssigned,
      fontAvailable: layoutDraft.fontAvailable,
      balloonFit: unit.kind === "dialogue" ? {
        availableWidth: layoutDraft.availableWidth,
        availableHeight: layoutDraft.availableHeight,
        renderedWidth: layoutDraft.renderedWidth,
        renderedHeight: layoutDraft.renderedHeight,
        minimumFontSize: layoutDraft.minimumFontSize,
        actualFontSize: layoutDraft.actualFontSize,
        lineCount: layoutDraft.lineCount,
        maxLineCount: layoutDraft.maxLineCount,
      } : undefined,
    });
  };

  const runNextAction = () => {
    if (!selected) return;
    try {
      const at = new Date().toISOString();
      let next = selected;
      switch (selected.status) {
        case "untranslated": {
          if (translationDraft.trim()) {
            const saved = translatedUnit(selected);
            if (!saved) return;
            next = saved;
          } else {
            next = transitionStudioLocalizationUnit(selected, { type: "start-translation", at });
          }
          break;
        }
        case "ai-draft": {
          const saved = translatedUnit(selected);
          if (!saved) return;
          next = saved;
          break;
        }
        case "translating": {
          const saved = translatedUnit(selected);
          if (!saved) return;
          next = transitionStudioLocalizationUnit(saved, { type: "request-review", at });
          break;
        }
        case "review-required":
          next = transitionStudioLocalizationUnit(selected, {
            type: "approve",
            at,
            reviewerId: "project-owner",
          });
          break;
        case "approved":
          next = prepareLayout(selected);
          break;
        case "layout-check": {
          const prepared = prepareLayout(selected);
          const blocking = evaluateStudioLocalizationQa(prepared).filter(
            (finding) => finding.severity === "error",
          );
          if (blocking.length > 0) {
            replaceUnit(
              prepared,
              bt("확인한 원고 상태를 저장했어요.", "Saved the verified layout state."),
            );
            setError(bt(`완료하려면 오류 ${blocking.length}개를 해결해 주세요.`, `Resolve ${blocking.length} blocking issues before completion.`));
            return;
          }
          next = transitionStudioLocalizationUnit(prepared, { type: "complete", at });
          break;
        }
        case "complete":
          next = transitionStudioLocalizationUnit(selected, { type: "reopen", at });
          break;
      }
      replaceUnit(
        next,
        bt("현지화 단계를 업데이트했어요.", "Localization status updated."),
      );
    } catch (cause) {
      setError(cause instanceof Error
        ? cause.message
        : (bt("다음 단계로 이동할 수 없어요.", "Cannot move to the next step.")));
    }
  };

  const removeSelected = () => {
    if (!selected) return;
    const remaining = document.units.filter((unit) => unit.id !== selected.id);
    if (persist(
      remaining,
      bt("현지화 대사를 삭제했어요.", "Localization unit removed."),
    )) {
      setSelectedId(remaining[0]?.id ?? null);
    }
  };

  const canEditTranslation = Boolean(
    selected && ["untranslated", "ai-draft", "translating", "review-required"].includes(selected.status),
  );
  const showLayout = Boolean(selected && ["approved", "layout-check", "complete"].includes(selected.status));

  return (
    <section
      className="rounded-3xl border border-line bg-card p-4 shadow-sm sm:p-6"
      aria-labelledby="localization-title"
    >
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-accent">
            <Languages size={14} aria-hidden="true" /> LOCALIZATION
          </p>
          <h2 id="localization-title" className="mt-2 text-2xl font-bold tracking-tight text-fg">
            {bt("번역부터 레터링 QA까지 한 흐름으로", "From translation to lettering QA in one flow")}
          </h2>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-fg-2">
            {bt("번역 승인만으로 완료되지 않아요. 실제 원문 제거·배경 복원·레터링·글꼴·읽기 순서와 말풍선 결과를 확인해야 해요.", "Translation approval is not completion. Verify actual cleanup, restoration, lettering, fonts, reading order and balloon fit.")}
          </p>
        </div>
        <div className="grid grid-cols-3 gap-2 text-center text-xs">
          <span className="rounded-xl border border-line bg-panel px-3 py-2"><b className="block text-base text-fg">{summary.total}</b>{bt("전체", "Total")}</span>
          <span className="rounded-xl border border-success/30 bg-success-soft/15 px-3 py-2 text-success"><b className="block text-base">{summary.completed}</b>{bt("완료", "Done")}</span>
          <span className="rounded-xl border border-danger/30 bg-danger-soft/15 px-3 py-2 text-danger"><b className="block text-base">{summary.blocking}</b>{bt("확인", "Issues")}</span>
        </div>
      </div>

      {workspace.error || error ? (
        <p role="alert" className="mt-4 rounded-xl border border-danger/35 bg-danger-soft/20 px-3 py-2 text-xs font-semibold text-danger">
          {error ?? workspace.error}
        </p>
      ) : null}
      {message ? (
        <p role="status" className="mt-4 rounded-xl border border-success/30 bg-success-soft/20 px-3 py-2 text-xs font-semibold text-success">
          {message}
        </p>
      ) : null}

      <div className="mt-5 grid gap-4 xl:grid-cols-[18rem_1fr]">
        <aside className="rounded-2xl border border-line bg-panel/55 p-3">
          <h3 className="text-sm font-bold text-fg">{bt("대사·문구", "Lines")}</h3>
          <select
            aria-label={bt("검수 문제 필터", "Review issue filter")}
            className="mt-2 min-h-11 w-full rounded-lg border border-line bg-card px-2 text-sm text-fg"
            value={qaFilter}
            onChange={(event) => {
              const value = event.target.value;
              if (value === "all" || value === "error" || value === "warning") setQaFilter(value);
            }}
          >
            <option value="all">{bt("모든 문구", "All lines")}</option>
            <option value="error">{bt("차단 문제", "Blocking issues")}</option>
            <option value="warning">{bt("경고", "Warnings")}</option>
          </select>
          <div className="mt-3 max-h-[30rem] space-y-2 overflow-y-auto">
            {document.units.length === 0 ? (
              <p className="rounded-xl border border-dashed border-line p-4 text-xs leading-5 text-fg-3">
                {bt("아래에서 첫 원문을 추가하세요.", "Add the first source line below.")}
              </p>
            ) : null}
            {document.units.length > 0 && visibleUnits.length === 0 ? (
              <p role="status" className="py-2 text-xs text-fg-3">{bt("필터에 맞는 문구가 없어요.", "No lines match this filter.")}</p>
            ) : null}
            {visibleUnits.map((unit) => {
              const findings = qaById.get(unit.id) ?? [];
              const blockers = findings.filter((item) => item.severity === "error").length;
              const warnings = findings.filter((item) => item.severity === "warning").length;
              return (
                <button
                  key={unit.id}
                  type="button"
                  onClick={() => setSelectedId(unit.id)}
                  aria-pressed={selectedId === unit.id}
                  className={cn(
                    "w-full rounded-xl border p-3 text-left transition-colors [contain-intrinsic-block-size:auto_4.5rem] [content-visibility:auto]",
                    selectedId === unit.id
                      ? "border-accent bg-accent-soft/25"
                      : "border-line bg-card hover:border-accent/35",
                  )}
                >
                  <span className="flex items-center justify-between gap-2">
                    <b className="truncate text-xs text-fg">{unit.sourceText}</b>
                    <span className={cn(
                      "shrink-0 rounded-full border px-2 py-0.5 text-xs font-bold",
                      statusTone(unit.status),
                    )}>
                      {bt(STATUS_LABELS[unit.status].ko, STATUS_LABELS[unit.status].en)}
                    </span>
                  </span>
                  <span className="mt-1 block truncate text-xs text-fg-3">
                    {unit.translatedText || `${unit.sourceLocale} → ${unit.targetLocale}`}
                  </span>
                  {blockers > 0 || warnings > 0 ? (
                    <span className="mt-1 block text-xs text-fg-2">
                      {bt(`차단 ${blockers} · 경고 ${warnings}`, `Blocking: ${blockers} · Warnings: ${warnings}`)}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          <div className="mt-4 border-t border-line pt-4">
            <div className="grid grid-cols-2 gap-2">
              <input aria-label={bt("원문 언어", "Source locale")} value={sourceLocale} onChange={(event) => setSourceLocale(event.target.value)} className="min-h-10 rounded-lg border border-line bg-card px-2 text-xs text-fg" />
              <input aria-label={bt("번역 언어", "Target locale")} value={targetLocale} onChange={(event) => setTargetLocale(event.target.value)} className="min-h-10 rounded-lg border border-line bg-card px-2 text-xs text-fg" />
            </div>
            <select aria-label={bt("문구 종류", "Unit kind")} value={kind} onChange={(event) => setKind(event.target.value as StudioLocalizationUnitKind)} className="mt-2 min-h-10 w-full rounded-lg border border-line bg-card px-2 text-xs text-fg">
              {Object.entries(KIND_LABELS).map(([value, label]) => <option key={value} value={value}>{bt(label.ko, label.en)}</option>)}
            </select>
            <textarea aria-label={bt("새 원문", "New source text")} value={sourceText} onChange={(event) => setSourceText(event.target.value)} rows={3} className="mt-2 w-full rounded-xl border border-line bg-card px-3 py-2 text-xs leading-5 text-fg" placeholder={bt("번역할 대사나 문구", "Source dialogue or text")} />
            <button type="button" onClick={addUnit} className={buttonClass({ size: "sm", className: "mt-2 w-full gap-1.5" })}>
              <Plus size={14} aria-hidden="true" />{bt("추가", "Add")}
            </button>
          </div>
        </aside>

        <div className="rounded-2xl border border-line bg-panel/55 p-4">
          {!selected ? (
            <div className="grid min-h-64 place-items-center text-sm text-fg-3">
              {bt("대사를 선택하거나 새로 추가하세요.", "Select or add a line.")}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-bold text-accent">
                    {bt(KIND_LABELS[selected.kind].ko, KIND_LABELS[selected.kind].en)} · {selected.sourceLocale} → {selected.targetLocale}
                  </p>
                  <h3 className="mt-1 text-lg font-bold text-fg">{selected.sourceText}</h3>
                </div>
                <span className={cn("rounded-full border px-3 py-1 text-xs font-bold", statusTone(selected.status))}>
                  {bt(STATUS_LABELS[selected.status].ko, STATUS_LABELS[selected.status].en)}
                </span>
              </div>

              <label className="mt-5 block text-xs font-bold text-fg-2" htmlFor="localization-translation">
                {bt("번역문", "Translation")}
              </label>
              <textarea
                id="localization-translation"
                value={translationDraft}
                disabled={!canEditTranslation}
                onChange={(event) => {
                  setTranslationDraft(event.target.value);
                  setError(null);
                }}
                rows={5}
                className="mt-2 w-full rounded-2xl border border-line bg-card px-4 py-3 text-sm leading-6 text-fg disabled:opacity-60"
              />

              {selected.kind === "dialogue" || selected.kind === "narration" || selected.kind === "caption" ? (
                <StudioMultilingualBalloonFitCard
                  sourceText={selected.sourceText}
                  boxWidthPx={layoutDraft.availableWidth}
                  boxHeightPx={layoutDraft.availableHeight}
                  fontSizePx={layoutDraft.actualFontSize}
                  activeTargetLocale={selected.targetLocale}
                  onApplyRecommendation={
                    selected.status === "complete"
                      ? undefined
                      : (patch) => {
                          setLayoutDraft((current) => ({
                            ...current,
                            ...(patch.availableWidth ? { availableWidth: patch.availableWidth } : {}),
                            availableHeight: patch.availableHeight,
                            actualFontSize: patch.actualFontSize,
                          }));
                          setMessage(
                            bt(
                              `권장 말풍선 높이(${patch.availableHeight}px)와 폰트(${patch.actualFontSize}px)를 배치 초안에 반영했어요.`,
                              `Applied recommended height (${patch.availableHeight}px) and font size (${patch.actualFontSize}px) to the layout draft.`,
                            ),
                          );
                        }
                  }
                />
              ) : null}

              {showLayout ? (
                <fieldset className="mt-5 rounded-2xl border border-line bg-card p-4">
                  <legend className="px-1 text-sm font-bold text-fg">
                    {bt("실제 원고 처리 결과", "Verified artwork results")}
                  </legend>
                  <p className="mt-1 text-xs leading-5 text-fg-3">
                    {bt("실제 편집기나 현지화 처리기가 완료한 항목만 선택하세요. 체크 자체는 이미지 처리를 수행하지 않아요.", "Select only work completed by the editor or localization processor. These checks do not alter artwork.")}
                  </p>
                  <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {([
                      ["sourceRemoved", bt("원문 제거 완료", "Source removed")],
                      ["backgroundRestored", bt("배경 복원 확인", "Background restored")],
                      ["letteringApplied", bt("번역문 레터링 완료", "Lettering applied")],
                      ["readingOrderAssigned", bt("읽기 순서 지정", "Reading order assigned")],
                      ["fontAvailable", bt("대상 언어 글꼴 확인", "Target font available")],
                    ] as const).map(([key, label]) => (
                      <label key={key} className="flex min-h-11 items-center gap-2 rounded-xl border border-line bg-panel px-3 text-xs font-bold text-fg-2">
                        <input
                          type="checkbox"
                          checked={layoutDraft[key]}
                          disabled={selected.status === "complete" || (selected.kind === "title" && key === "sourceRemoved")}
                          onChange={(event) => setLayoutDraft((current) => ({ ...current, [key]: event.target.checked }))}
                        />
                        {label}
                      </label>
                    ))}
                  </div>
                  {selected.kind === "dialogue" ? (
                    <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                      {([
                        ["availableWidth", bt("말풍선 폭", "Balloon width")],
                        ["availableHeight", bt("말풍선 높이", "Balloon height")],
                        ["renderedWidth", bt("글자 사용 폭", "Text width")],
                        ["renderedHeight", bt("글자 사용 높이", "Text height")],
                        ["minimumFontSize", bt("최소 글자", "Minimum font")],
                        ["actualFontSize", bt("실제 글자", "Actual font")],
                        ["lineCount", bt("줄 수", "Line count")],
                        ["maxLineCount", bt("허용 줄 수", "Maximum lines")],
                      ] as const).map(([key, label]) => (
                        <label key={key} className="text-xs font-bold text-fg-3">
                          {label}
                          <input
                            type="number"
                            min={1}
                            value={layoutDraft[key]}
                            disabled={selected.status === "complete"}
                            onChange={(event) => setLayoutDraft((current) => ({
                              ...current,
                              [key]: numberValue(event.target.value, current[key]),
                            }))}
                            className="mt-1 min-h-10 w-full rounded-lg border border-line bg-panel px-2 text-xs text-fg"
                          />
                        </label>
                      ))}
                    </div>
                  ) : null}
                </fieldset>
              ) : null}

              <div className="mt-4 flex flex-wrap gap-2">
                {["ai-draft", "translating", "review-required"].includes(selected.status) ? (
                  <button
                    type="button"
                    onClick={() => {
                      const next = translatedUnit(selected);
                      if (next) replaceUnit(next, bt("번역문을 저장했어요.", "Translation saved."));
                    }}
                    className={buttonClass({ variant: "outline", size: "sm", className: "gap-1.5" })}
                  >
                    <Save size={14} aria-hidden="true" />
                    {bt("번역문 저장", "Save translation")}
                  </button>
                ) : null}
                <button type="button" onClick={runNextAction} className={buttonClass({ size: "sm", className: "gap-1.5" })}>
                  <CheckCircle2 size={14} aria-hidden="true" />
                  {nextActionLabel(selected.status, l)}
                </button>
                {["review-required", "approved", "layout-check"].includes(selected.status) ? (
                  <button
                    type="button"
                    onClick={() => {
                      try {
                        replaceUnit(
                          transitionStudioLocalizationUnit(selected, {
                            type: "request-changes",
                            at: new Date().toISOString(),
                          }),
                          bt("번역 수정 단계로 되돌렸어요.", "Returned to translation edits."),
                        );
                      } catch {
                        setError(bt("현재 단계에서는 수정 요청을 만들 수 없어요.", "Changes cannot be requested at this stage."));
                      }
                    }}
                    className={buttonClass({ variant: "outline", size: "sm", className: "gap-1.5" })}
                  >
                    <RotateCcw size={14} aria-hidden="true" />
                    {bt("수정 요청", "Request changes")}
                  </button>
                ) : null}
                <button type="button" onClick={removeSelected} className={buttonClass({ variant: "quiet", size: "sm", className: "gap-1.5 text-danger" })}>
                  <Trash2 size={14} aria-hidden="true" />
                  {bt("삭제", "Remove")}
                </button>
              </div>

              <div className={cn(
                "mt-5 rounded-2xl border p-4",
                qa.some((item) => item.severity === "error")
                  ? "border-danger/35 bg-danger-soft/15"
                  : "border-success/30 bg-success-soft/15",
              )}>
                <h4 className="text-sm font-bold text-fg">{bt("현재 QA", "Current QA")}</h4>
                {qa.length === 0 ? (
                  <p className="mt-2 text-xs font-semibold text-success">
                    {bt("차단 문제가 없어요.", "No blocking issues.")}
                  </p>
                ) : (
                  <ul className="mt-2 space-y-1.5 text-xs leading-5 text-fg-2">
                    {qa.map((finding) => (
                      <li key={finding.code}>• {bt(finding.messageKo, finding.messageEn)}</li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      <details
        data-testid="localization-ai-sync-pro-disclosure"
        className="group/loc-pro mt-5 rounded-2xl border border-line bg-panel"
        aria-label={bt("글로벌 현지화·인쇄·로컬 AI 프로", "Global Localization · Print · Local AI Pro")}
        onToggle={(event) => setProSuiteOpen(event.currentTarget.open)}
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm font-bold text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
          <span className="flex min-w-0 items-center gap-2.5">
            <Compass className="size-4 shrink-0 text-accent" aria-hidden="true" />
            <span className="min-w-0 [word-break:keep-all]">
              {bt("글로벌 현지화·인쇄·로컬 AI 프로", "Global Localization · Print · Local AI Pro")}
            </span>
          </span>
          <ChevronDown className="size-4 shrink-0 text-fg-3 transition-transform group-open/loc-pro:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
        </summary>
        {proSuiteOpen ? (
          <div className="border-t border-line p-3 sm:p-4">
            <Suspense
              fallback={
                <div className="grid min-h-32 place-items-center rounded-xl border border-line bg-card p-4 text-xs font-semibold text-fg-3">
                  {bt("글로벌 현지화·인쇄·로컬 AI 프로 작업대를 불러오는 중...", "Loading Global Localization · Print · Local AI Pro...")}
                </div>
              }
            >
              <StudioLocalizationAiSyncPanel
                projectId={projectId}
                sourceLines={document.units.map((unit) => ({ id: unit.id, sourceText: unit.sourceText }))}
              />
            </Suspense>
          </div>
        ) : null}
      </details>

      <details
        data-testid="sfx-typo-pro-disclosure"
        className="group/sfx-pro mt-3 rounded-2xl border border-line bg-panel"
        aria-label={bt("컷별 자동 효과음(SFX) 타이포 & 원근 스탬프", "Cut SFX Typography & Perspective Vector Stamps")}
        onToggle={(event) => setSfxTypoOpen(event.currentTarget.open)}
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm font-bold text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
          <span className="flex min-w-0 items-center gap-2.5">
            <Compass className="size-4 shrink-0 text-accent" aria-hidden="true" />
            <span className="min-w-0 [word-break:keep-all]">
              {bt("효과음(SFX) 자동 타이포 · 번역 스탬프", "Auto SFX Typography · Localized Stamp")}
            </span>
          </span>
          <ChevronDown className="size-4 shrink-0 text-fg-3 transition-transform group-open/sfx-pro:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
        </summary>
        {sfxTypoOpen ? (
          <div className="border-t border-line p-3 sm:p-4">
            <StudioSfxTypoStampPanel
              projectId={projectId}
              initialText={selected?.kind === "sfx" && selected.sourceText.trim() ? selected.sourceText : "쾅!"}
              initialCutId={selected?.id ?? "cut-01"}
            />
          </div>
        ) : null}
      </details>

      <details
        className="mt-3 rounded-2xl border border-line bg-panel"
        onToggle={(event) => setDialogueSuiteOpen(event.currentTarget.open)}
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm font-bold text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
          <span className="[word-break:keep-all]">
            {bt("대사 말풍선 핏 · 번역 길이 예산 · 말투 점검 · 음성 받아쓰기", "Dialogue fit, translation length budget, voice & dictation")}
          </span>
          <ChevronDown className="size-4 shrink-0 text-fg-3" aria-hidden="true" />
        </summary>
        {dialogueSuiteOpen ? (
          <div className="border-t border-line p-3 sm:p-4">
            <Suspense fallback={<p className="text-xs text-fg-3">{bt("대사 식자 점검 도구를 불러오는 중...", "Loading dialogue checks...")}</p>}>
              <StudioLocalizationDialogueSuite
                units={document.units}
                sourceText={sourceText}
                onSourceTextChange={setSourceText}
                onSelectUnit={setSelectedId}
              />
            </Suspense>
          </div>
        ) : null}
      </details>
    </section>
  );
}
