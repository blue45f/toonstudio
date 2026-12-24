import {
  CheckCircle2,
  ChevronDown,
  PencilLine,
  RotateCcw,
  ShieldCheck,
  Compass,
  Wand2,
} from "lucide-react";
import { useCallback, useId, useMemo, useRef, useState } from "react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import {
  SMART_FORM_WORKFLOW_IDS,
  SMART_FORM_WORKFLOW_SCHEMAS,
  applySmartFormRecommendations,
  countAiFilledOptionalFields,
  createInitialSmartFormState,
  enhanceRecommendationsWithZeroBillAi,
  generateSmartFormRecommendations,
  restoreSingleFieldAiSuggestion,
  undoSmartFormAutofill,
  updateOptionalFieldValue,
  updateRequiredFieldValue,
  validateMinimalFormSubmission,
  type SmartFormFieldDefinition,
  type SmartFormNotice,
  type SmartFormRecommendationSource,
  type SmartFormState,
  type SmartFormWorkflowSchema,
  type SmartFormWorkflowId,
  type ZeroBillAssistRunner,
} from "./minimal-required-form-engine";

export interface SmartFormAppliedPayload {
  readonly workflowId: SmartFormWorkflowId;
  readonly requiredValues: Readonly<Record<string, string>>;
  readonly optionalValues: Readonly<Record<string, string>>;
  readonly genre: string | null;
  readonly targetPlatformSpec: string | null;
}

export interface StudioSmartAutofillAssistantCardProps {
  readonly initialWorkflowId?: SmartFormWorkflowId;
  /** 보여 줄 워크플로 탭. 새 작품 화면처럼 실제로 처리할 수 있는 동작만 넘긴다(기본은 전체). */
  readonly availableWorkflowIds?: readonly SmartFormWorkflowId[];
  readonly initialPrompt?: string;
  readonly assistRunner?: ZeroBillAssistRunner;
  readonly onApplyRecommendation?: (payload: SmartFormAppliedPayload) => void;
  readonly className?: string;
}

type Bilingual = (ko: string, en: string) => string;

/** 추천값 출처 배지. 실제 무료 클라우드 AI가 답한 칸만 "무료 AI 제안"이다(고정 신뢰도 %는 보이지 않는다). */
function sourceBadgeLabel(bt: Bilingual, source: SmartFormRecommendationSource | undefined): string {
  if (source === "ai-zero-bill-cascade") return bt("무료 AI 제안", "Free AI suggestion");
  if (source === "rule-coach") return bt("규칙 코치", "Rule coach");
  return bt("규칙 추천", "Rule-based");
}

function enhancementText(
  bt: Bilingual,
  notice: Extract<SmartFormNotice, { kind: "applied" }>,
  schema: SmartFormWorkflowSchema,
): string {
  const enhancement = notice.enhancement;
  if (!enhancement) return "";
  if (enhancement.kind === "cloud-free") {
    const field = schema.optionalFields.find((item) => item.id === enhancement.fieldId);
    return bt(
      `무료 AI가 ‘${field?.labelKo ?? ""}’ 칸에 제안 1줄을 더했어요. `,
      `Free AI added one suggestion to "${field?.labelEn ?? ""}". `,
    );
  }
  if (enhancement.kind === "rule-coach") {
    return bt(
      "무료 AI에 연결되지 않아 규칙 코치 제안 1줄을 더했어요. ",
      "Free AI was unavailable, so one rule coach suggestion was added. ",
    );
  }
  if (enhancement.kind === "turned-off") {
    return bt(
      "생성형 AI를 꺼 두어서 규칙 코치 제안 1줄을 더했어요. ",
      "Generative AI is turned off, so one rule coach suggestion was added. ",
    );
  }
  if (enhancement.kind === "unchanged") {
    return bt("더할 제안이 없어 그대로예요. ", "No suggestion to add. Nothing changed. ");
  }
  return bt(
    "무료 AI 보강을 하지 못해 키워드 규칙 추천만 채웠어요. 인터넷 연결을 확인하고 다시 시도해 주세요. ",
    "Free AI could not add a suggestion, so only keyword rules were used. Check your connection and try again. ",
  );
}

function noticeText(bt: Bilingual, notice: SmartFormNotice, schema: SmartFormWorkflowSchema): string {
  switch (notice.kind) {
    case "applied": {
      const kept =
        notice.preservedCount > 0
          ? bt(
              ` 직접 고친 ${notice.preservedCount}개 칸은 그대로 두었어요.`,
              ` Fields you edited were kept: ${notice.preservedCount}.`,
            )
          : "";
      return `${enhancementText(bt, notice, schema)}${bt(
        `추천값 ${notice.appliedCount}개를 채웠어요.`,
        `Suggestions filled: ${notice.appliedCount}.`,
      )}${kept}`;
    }
    case "not-enough":
      return bt(
        "필수 칸에 두 글자 이상 적으면 추천값을 채울 수 있어요.",
        "Write at least two characters in the required field to get suggestions.",
      );
    case "undone":
      return bt("자동 채우기 이전 상태로 되돌렸어요.", "Restored the fields from before the autofill.");
    case "nothing-to-undo":
      return bt("되돌릴 자동 채우기 기록이 없어요.", "There is no autofill to undo.");
    case "restored":
      return bt("선택한 칸에 추천값을 다시 넣었어요.", "Put the suggestion back in the selected field.");
  }
}

function buildInitialState(
  workflowId: SmartFormWorkflowId,
  initialPrompt?: string,
): SmartFormState {
  const base = createInitialSmartFormState(workflowId);
  const trimmed = initialPrompt?.trim();
  if (!trimmed) return base;
  const firstRequired = SMART_FORM_WORKFLOW_SCHEMAS[workflowId].requiredFields[0];
  if (!firstRequired) return base;
  return updateRequiredFieldValue(base, firstRequired.id, trimmed);
}

export function StudioSmartAutofillAssistantCard({
  initialWorkflowId = "project-create",
  availableWorkflowIds = SMART_FORM_WORKFLOW_IDS,
  initialPrompt,
  assistRunner,
  onApplyRecommendation,
  className,
}: StudioSmartAutofillAssistantCardProps) {
  const bt = useBilingual("StudioSmartAutofillAssistantCard");
  const baseId = useId();
  const [state, setState] = useState<SmartFormState>(() =>
    buildInitialState(initialWorkflowId, initialPrompt),
  );
  const [optionalOpen, setOptionalOpen] = useState(false);
  const [missingFieldIds, setMissingFieldIds] = useState<readonly string[]>([]);
  const [bannerMissingIds, setBannerMissingIds] = useState<readonly string[] | null>(null);
  const [enhancing, setEnhancing] = useState(false);

  const requiredInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const optionalInputRefs = useRef<
    Record<string, HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null>
  >({});

  const schema = SMART_FORM_WORKFLOW_SCHEMAS[state.workflowId];
  const aiFilledCount = useMemo(() => countAiFilledOptionalFields(state), [state]);
  const optionalTotalCount = schema.optionalFields.length;
  const bannerFields = schema.requiredFields.filter((field) => bannerMissingIds?.includes(field.id));
  const manualEditedCount = useMemo(
    () =>
      Object.values(state.fieldOrigins).filter((origin) => origin === "user-edited").length,
    [state.fieldOrigins],
  );

  const handleSelectWorkflow = useCallback((nextWorkflowId: SmartFormWorkflowId) => {
    setState(createInitialSmartFormState(nextWorkflowId));
    setOptionalOpen(false);
    setMissingFieldIds([]);
    setBannerMissingIds(null);
  }, []);

  const handleRequiredChange = useCallback((fieldId: string, value: string) => {
    setState((prev) => updateRequiredFieldValue(prev, fieldId, value));
    setMissingFieldIds((prev) => prev.filter((id) => id !== fieldId));
    setBannerMissingIds(null);
  }, []);

  const handleOptionalChange = useCallback((fieldId: string, value: string) => {
    setState((prev) => updateOptionalFieldValue(prev, fieldId, value));
  }, []);

  const handleApplySample = useCallback(
    (sampleText: string) => {
      setState((prev) => {
        const currentSchema = SMART_FORM_WORKFLOW_SCHEMAS[prev.workflowId];
        if (prev.workflowId === "team-division-invite") {
          let next = prev;
          if (!(next.requiredValues.inviteTarget?.trim())) {
            next = updateRequiredFieldValue(next, "inviteTarget", "김채색");
          }
          return updateRequiredFieldValue(next, "teamNeed", sampleText);
        }
        const firstField = currentSchema.requiredFields[0];
        return firstField ? updateRequiredFieldValue(prev, firstField.id, sampleText) : prev;
      });
      setMissingFieldIds([]);
      setBannerMissingIds(null);
    },
    [],
  );

  const focusFirstMissing = useCallback((ids: readonly string[]) => {
    const first = ids[0];
    if (first) {
      requiredInputRefs.current[first]?.focus();
    }
  }, []);

  const handleLocalAutofill = useCallback(() => {
    const validation = validateMinimalFormSubmission(state);
    if (!validation.valid) {
      setMissingFieldIds(validation.missingFieldIds);
      setBannerMissingIds(validation.missingFieldIds);
      focusFirstMissing(validation.missingFieldIds);
      return;
    }
    const result = generateSmartFormRecommendations({
      workflowId: state.workflowId,
      requiredValues: state.requiredValues,
    });
    setMissingFieldIds([]);
    setBannerMissingIds(null);
    setState((prev) => applySmartFormRecommendations(prev, result));
    if (result.hasEnoughContext) {
      setOptionalOpen(true);
    }
  }, [focusFirstMissing, state]);

  const handleZeroBillCascadeEnhance = useCallback(async () => {
    const validation = validateMinimalFormSubmission(state);
    if (!validation.valid) {
      setMissingFieldIds(validation.missingFieldIds);
      setBannerMissingIds(validation.missingFieldIds);
      focusFirstMissing(validation.missingFieldIds);
      return;
    }
    setEnhancing(true);
    setMissingFieldIds([]);
    setBannerMissingIds(null);
    try {
      const result = await enhanceRecommendationsWithZeroBillAi({
        workflowId: state.workflowId,
        requiredValues: state.requiredValues,
        assistRunner,
      });
      setState((prev) => applySmartFormRecommendations(prev, result));
      if (result.hasEnoughContext) {
        setOptionalOpen(true);
      }
    } finally {
      setEnhancing(false);
    }
  }, [assistRunner, focusFirstMissing, state]);

  const handleUndo = useCallback(() => {
    setState((prev) => undoSmartFormAutofill(prev));
  }, []);

  const handleKeepAiSuggestion = useCallback((fieldId: string) => {
    setState((prev) => restoreSingleFieldAiSuggestion(prev, fieldId));
  }, []);

  const handleManualEditFocus = useCallback((fieldId: string) => {
    setOptionalOpen(true);
    const control = optionalInputRefs.current[fieldId];
    if (control) {
      control.focus();
    }
  }, []);

  const handleApplyToHost = useCallback(() => {
    const validation = validateMinimalFormSubmission(state);
    if (!validation.valid) {
      setMissingFieldIds(validation.missingFieldIds);
      setBannerMissingIds(validation.missingFieldIds);
      focusFirstMissing(validation.missingFieldIds);
      return;
    }
    setMissingFieldIds([]);
    setBannerMissingIds(null);
    onApplyRecommendation?.({
      workflowId: state.workflowId,
      requiredValues: state.requiredValues,
      optionalValues: state.optionalValues,
      genre: state.optionalValues.genre || state.recommendations.genre?.value || null,
      targetPlatformSpec:
        state.optionalValues.targetPlatformSpec ||
        state.recommendations.targetPlatformSpec?.value ||
        null,
    });
  }, [focusFirstMissing, onApplyRecommendation, state]);

  const renderOptionalInput = (field: SmartFormFieldDefinition, inputId: string) => {
    const value = state.optionalValues[field.id] ?? "";
    const commonClassName =
      "mt-2 min-h-11 w-full rounded-xl border border-line bg-panel px-3 py-2 text-sm text-fg transition-colors duration-150 focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none";

    if (field.kind === "select" && field.options && field.options.length > 0) {
      return (
        <select
          id={inputId}
          ref={(node) => {
            optionalInputRefs.current[field.id] = node;
          }}
          value={value}
          onChange={(event) => handleOptionalChange(field.id, event.target.value)}
          className={commonClassName}
        >
          <option value="">{field.placeholderKo}</option>
          {field.options.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      );
    }

    if (field.kind === "textarea") {
      return (
        <textarea
          id={inputId}
          ref={(node) => {
            optionalInputRefs.current[field.id] = node;
          }}
          rows={3}
          value={value}
          placeholder={field.placeholderKo}
          onChange={(event) => handleOptionalChange(field.id, event.target.value)}
          className={cn(commonClassName, "leading-relaxed")}
        />
      );
    }

    return (
      <input
        id={inputId}
        ref={(node) => {
          optionalInputRefs.current[field.id] = node;
        }}
        type="text"
        value={value}
        placeholder={field.placeholderKo}
        onChange={(event) => handleOptionalChange(field.id, event.target.value)}
        className={commonClassName}
      />
    );
  };

  return (
    <section
      aria-label={bt("필수 칸 최소화 빠른 채우기 도우미", "Minimal required fields quick fill helper")}
      data-testid="smart-form-autofill-card"
      className={cn(
        "rounded-3xl border border-line-strong/70 bg-card p-4 text-fg shadow-sm sm:p-5",
        className,
      )}
    >
      {/* 초보자 친화 안내 배너 */}
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-accent/35 bg-accent-soft/65 p-3.5">
        <div className="min-w-0 flex-1">
          <p className="inline-flex items-center gap-1.5 text-xs font-extrabold text-accent [word-break:keep-all]">
            <Compass size={14} aria-hidden="true" />
            <span>
              {bt(
                "필수 칸만 적으면 나머지는 키워드 규칙으로 먼저 채워요",
                "Fill in the required field and the rest is pre-filled from keyword rules",
              )}
            </span>
          </p>
          <h3 className="mt-1 text-base font-bold text-fg [word-break:keep-all]">
            {bt(schema.headlineKo, schema.headlineEn)}
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
            {bt(schema.summaryKo, schema.summaryEn)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span
            data-testid="smart-form-zero-cost-badge"
            className="inline-flex items-center gap-1 rounded-full border border-good/40 bg-good-soft px-2.5 py-1 text-xs font-bold text-good tabular-nums"
          >
            <ShieldCheck size={13} aria-hidden="true" />
            {bt("외부 유료 과금 ₩0", "Zero Paid Billing ₩0")}
          </span>
          <span
            data-testid="smart-form-field-ratio-badge"
            className="inline-flex items-center rounded-full border border-line bg-panel px-2.5 py-1 text-xs font-bold text-fg-2 tabular-nums"
          >
            {bt(
              `필수 ${schema.requiredFields.length}개 · 선택 ${optionalTotalCount}개`,
              `Required ${schema.requiredFields.length} · Optional ${optionalTotalCount}`,
            )}
          </span>
        </div>
      </div>

      {/* 5대 핵심 워크플로 전환 탭 */}
      <div
        role="tablist"
        aria-label={bt("스마트 폼 워크플로 선택", "Select smart form workflow")}
        className="mt-4 flex flex-wrap gap-2"
      >
        {availableWorkflowIds.map((workflowId) => {
          const item = SMART_FORM_WORKFLOW_SCHEMAS[workflowId];
          const selected = state.workflowId === workflowId;
          return (
            <button
              key={workflowId}
              id={`${baseId}-tab-${workflowId}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`${baseId}-panel-${workflowId}`}
              data-testid={`smart-form-tab-${workflowId}`}
              onClick={() => handleSelectWorkflow(workflowId)}
              className={cn(
                "inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition-colors duration-150 [word-break:keep-all] motion-reduce:transition-none",
                "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                selected
                  ? "border-accent bg-accent-soft text-fg"
                  : "border-line bg-panel text-fg-2 hover:border-accent/50 hover:bg-raised hover:text-fg",
              )}
            >
              <span>{bt(item.tabLabelKo, item.tabLabelEn)}</span>
              <span className="rounded-md bg-card px-1.5 py-0.5 text-xs font-extrabold text-accent tabular-nums">
                {bt(`필수 ${item.requiredFields.length}`, `Req ${item.requiredFields.length}`)}
              </span>
            </button>
          );
        })}
      </div>

      {/* 활성 워크플로 본문 */}
      <div
        id={`${baseId}-panel-${state.workflowId}`}
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-${state.workflowId}`}
        className="mt-4 space-y-4"
      >
        {/* 필수 1~2칸 상단 집중 구역 */}
        <div
          data-testid="smart-form-required-zone"
          className="rounded-2xl border border-line bg-panel p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-fg [word-break:keep-all]">
              <span className="rounded-md bg-accent px-2 py-0.5 text-xs font-bold text-on-accent tabular-nums">
                {bt(`필수 ${schema.requiredFields.length}개`, `Required ${schema.requiredFields.length}`)}
              </span>
              <span>{bt("여기만 채우면 바로 시작할 수 있어요", "Only this section is required")}</span>
            </span>
          </div>

          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {schema.requiredFields.map((field) => {
              const inputId = `${baseId}-req-${field.id}`;
              const errorId = `${baseId}-req-err-${field.id}`;
              const isMissing = missingFieldIds.includes(field.id);
              return (
                <div
                  key={field.id}
                  className={cn(schema.requiredFields.length === 1 && "sm:col-span-2")}
                >
                  <label
                    htmlFor={inputId}
                    className="flex items-center gap-1.5 text-sm font-bold text-fg [word-break:keep-all]"
                  >
                    <span>{bt(field.labelKo, field.labelEn)}</span>
                    <span className="text-accent" aria-hidden="true">
                      *
                    </span>
                  </label>
                  <input
                    id={inputId}
                    ref={(node) => {
                      requiredInputRefs.current[field.id] = node;
                    }}
                    type="text"
                    aria-required="true"
                    aria-invalid={isMissing || undefined}
                    aria-describedby={isMissing ? errorId : undefined}
                    data-testid={`smart-form-required-input-${field.id}`}
                    value={state.requiredValues[field.id] ?? ""}
                    placeholder={field.placeholderKo}
                    onChange={(event) => handleRequiredChange(field.id, event.target.value)}
                    className={cn(
                      "mt-1.5 min-h-11 w-full rounded-xl border bg-card px-3.5 py-2 text-sm font-semibold text-fg transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none",
                      isMissing ? "border-danger" : "border-line-strong focus-visible:border-accent",
                    )}
                  />
                  <p className="mt-1.5 text-xs text-fg-3 [word-break:keep-all]">{field.helperKo}</p>
                  {isMissing ? (
                    <p
                      id={errorId}
                      role="alert"
                      className="mt-1 text-xs font-bold text-danger [word-break:keep-all]"
                    >
                      {bt(`${field.labelKo} 항목을 한 줄만 입력해 주세요.`, `Enter one line for ${field.labelEn}.`)}
                    </p>
                  ) : null}
                </div>
              );
            })}
          </div>

          {/* 1탭 예시 입력 칩 */}
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-semibold text-fg-3">
              {bt("예시 한 줄 넣어보기:", "Try an example:")}
            </span>
            {schema.sampleInputsKo.map((sample) => (
              <button
                key={sample}
                type="button"
                onClick={() => handleApplySample(sample)}
                className="inline-flex min-h-11 items-center rounded-xl border border-line bg-card px-3 py-1.5 text-xs font-semibold text-fg-2 transition-colors duration-150 hover:border-accent/60 hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all] motion-reduce:transition-none"
              >
                {sample}
              </button>
            ))}
          </div>
        </div>

        {/* 키워드 규칙 채우기 · 무료 AI 보강 · 되돌리기 컨트롤 바 */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="smart-form-autofill-btn"
            onClick={handleLocalAutofill}
            className={buttonClass({
              variant: "solid",
              className: "min-h-11 px-4 text-sm font-extrabold [word-break:keep-all]",
            })}
          >
            <Wand2 size={16} aria-hidden="true" />
            <span>{bt("키워드로 빠르게 채우기", "Quick fill from keywords")}</span>
          </button>

          <button
            type="button"
            disabled={enhancing}
            data-testid="smart-form-cascade-btn"
            onClick={() => {
              void handleZeroBillCascadeEnhance();
            }}
            className={buttonClass({
              variant: "outline",
              className: "min-h-11 px-3.5 text-xs font-bold [word-break:keep-all]",
            })}
          >
            <Compass size={15} aria-hidden="true" />
            <span>
              {enhancing
                ? bt("무료 AI 제안을 받는 중이에요…", "Getting a free AI suggestion…")
                : bt("무료 AI로 한 줄 보강하기 (로그인)", "Add one free AI suggestion (sign-in)")}
            </span>
          </button>

          <button
            type="button"
            disabled={state.undoStack.length === 0}
            data-testid="smart-form-undo-btn"
            onClick={handleUndo}
            className={buttonClass({
              variant: "outline",
              className: "min-h-11 px-3.5 text-xs font-bold tabular-nums [word-break:keep-all]",
            })}
          >
            <RotateCcw size={15} aria-hidden="true" />
            <span>
              {state.undoStack.length > 0
                ? bt(`이전으로 되돌리기 (${state.undoStack.length})`, `Undo autofill (${state.undoStack.length})`)
                : bt("이전으로 되돌리기", "Undo autofill")}
            </span>
          </button>

          {onApplyRecommendation ? (
            <button
              type="button"
              data-testid="smart-form-apply-host-btn"
              onClick={handleApplyToHost}
              className={buttonClass({
                variant: "ghost",
                className: "ml-auto min-h-11 border border-accent/40 px-3.5 text-xs font-bold text-accent [word-break:keep-all]",
              })}
            >
              <CheckCircle2 size={15} aria-hidden="true" />
              <span>{bt(schema.submitLabelKo, schema.submitLabelEn)}</span>
            </button>
          ) : null}
        </div>

        {onApplyRecommendation && state.workflowId === "project-create" ? (
          <p
            data-testid="smart-form-not-saved-notice"
            className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]"
          >
            {bt(
              "새 작품에는 제목과 장르·규격으로 고른 시작 구성만 들어가요. 태그·시놉시스 같은 나머지 칸은 저장되지 않으니 필요하면 복사해 두세요.",
              "Only the title and the starter picked from genre and format go into the new work. Tags, synopsis, and the other fields are not saved, so copy them if you need them.",
            )}
          </p>
        ) : null}

        {/* 라이브 상태 / 검증 안내 */}
        {bannerMissingIds && bannerMissingIds.length > 0 ? (
          <p
            role="alert"
            data-testid="smart-form-validation-banner"
            className="rounded-xl border border-danger/45 bg-danger-soft px-3.5 py-2.5 text-xs font-bold text-danger [word-break:keep-all]"
          >
            {bt(
              `필수 항목(${bannerFields.map((field) => field.labelKo).join(", ")})만 입력하면 바로 진행할 수 있어요.`,
              `Fill in only the required fields (${bannerFields.map((field) => field.labelEn).join(", ")}) to continue.`,
            )}
          </p>
        ) : null}

        {state.lastNotice ? (
          <p
            role="status"
            aria-live="polite"
            data-testid="smart-form-status-banner"
            className="rounded-xl border border-good/35 bg-good-soft px-3.5 py-2.5 text-xs font-semibold text-fg tabular-nums [word-break:keep-all]"
          >
            {`${noticeText(bt, state.lastNotice, schema)}${bt(" · 과금 ₩0", " · Cost ₩0")}`}
          </p>
        ) : null}

        {/* 점진적 공개 (<details>) 선택 항목 영역 */}
        <details
          data-testid="smart-form-optional-details"
          open={optionalOpen}
          onToggle={(event) => setOptionalOpen(event.currentTarget.open)}
          className="rounded-2xl border border-line bg-panel/75 p-3.5"
        >
          <summary
            data-testid="smart-form-optional-summary"
            className="flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-xl px-1 text-sm font-extrabold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent tabular-nums [word-break:keep-all]"
          >
            <span className="inline-flex items-center gap-2">
              <ChevronDown
                size={16}
                aria-hidden="true"
                className={cn(
                  "shrink-0 text-accent transition-transform duration-150 motion-reduce:transition-none",
                  optionalOpen && "rotate-180",
                )}
              />
              <span>
                {bt(
                  `선택 항목 ${optionalTotalCount}개 보기 (추천값 ${aiFilledCount}개)`,
                  `Show optional fields: ${optionalTotalCount} (suggested: ${aiFilledCount})`,
                )}
              </span>
            </span>
            <span className="shrink-0 rounded-full border border-line bg-card px-2.5 py-1 text-xs font-bold text-fg-2 tabular-nums">
              {manualEditedCount > 0
                ? bt(`직접 수정 ${manualEditedCount}개`, `Edited ${manualEditedCount}`)
                : bt("안 채워도 진행 가능", "All optional")}
            </span>
          </summary>

          <div className="mt-3 grid gap-3 md:grid-cols-2">
            {schema.optionalFields.map((field) => {
              const inputId = `${baseId}-opt-${field.id}`;
              const origin = state.fieldOrigins[field.id] ?? "empty";
              const rec = state.recommendations[field.id];
              const isAiFilled = origin === "ai-suggested";
              const isUserEdited = origin === "user-edited";

              return (
                <div
                  key={field.id}
                  data-testid={`smart-form-optional-field-${field.id}`}
                  className={cn(
                    "rounded-2xl border p-3.5 transition-colors duration-150 motion-reduce:transition-none",
                    isAiFilled
                      ? "border-good/40 bg-card"
                      : isUserEdited
                        ? "border-cool/45 bg-card"
                        : "border-line bg-card/85",
                    field.kind === "textarea" && "md:col-span-2",
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor={inputId}
                      className="inline-flex items-center gap-1.5 text-xs font-extrabold text-fg [word-break:keep-all]"
                    >
                      <span>{bt(field.labelKo, field.labelEn)}</span>
                      <span className="rounded-md border border-line bg-panel px-1.5 py-0.5 text-xs font-semibold text-fg-3">
                        {bt("선택", "Optional")}
                      </span>
                    </label>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {isAiFilled ? (
                        <span
                          data-testid={`smart-form-ai-badge-${field.id}`}
                          data-source={rec?.source ?? "ai-local"}
                          className="inline-flex items-center gap-1 rounded-full border border-good/40 bg-good-soft px-2 py-0.5 text-xs font-bold text-good"
                        >
                          <Compass size={12} aria-hidden="true" />
                          <span>{sourceBadgeLabel(bt, rec?.source)}</span>
                        </span>
                      ) : null}

                      {isUserEdited ? (
                        <span
                          data-testid={`smart-form-manual-badge-${field.id}`}
                          className="inline-flex items-center gap-1 rounded-full border border-cool/40 bg-info-soft px-2 py-0.5 text-xs font-bold text-cool"
                        >
                          {bt("직접 수정됨", "Edited")}
                        </span>
                      ) : null}
                    </div>
                  </div>

                  {renderOptionalInput(field, inputId)}

                  {rec ? (
                    <p
                      data-testid={`smart-form-reason-${field.id}`}
                      className="mt-2 text-xs leading-relaxed text-fg-2 [word-break:keep-all]"
                    >
                      {`${bt("추천 사유: ", "Why: ")}${rec.reasonKo}`}
                    </p>
                  ) : (
                    <p className="mt-2 text-xs text-fg-3 [word-break:keep-all]">{field.helperKo}</p>
                  )}

                  {rec?.tagsPreview && rec.tagsPreview.length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-1.5" aria-label={bt("추천 태그 미리보기", "Suggested tag preview")}>
                      {rec.tagsPreview.map((tag) => (
                        <span
                          key={tag}
                          className="rounded-full border border-accent/35 bg-accent-soft px-2 py-0.5 text-xs font-bold text-accent"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  ) : null}

                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={!rec}
                      data-testid={`smart-form-keep-ai-${field.id}`}
                      onClick={() => handleKeepAiSuggestion(field.id)}
                      className={cn(
                        "inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors duration-150 disabled:pointer-events-none disabled:opacity-45 [word-break:keep-all] motion-reduce:transition-none",
                        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                        isAiFilled
                          ? "border-good/50 bg-good-soft text-good"
                          : "border-line bg-panel text-fg-2 hover:border-accent/50 hover:text-fg",
                      )}
                    >
                      <CheckCircle2 size={13} aria-hidden="true" />
                      <span>
                        {isAiFilled
                          ? bt("추천값 쓰는 중", "Using suggestion")
                          : bt("추천값 다시 넣기", "Use suggestion again")}
                      </span>
                    </button>

                    <button
                      type="button"
                      data-testid={`smart-form-edit-manual-${field.id}`}
                      onClick={() => handleManualEditFocus(field.id)}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-1.5 text-xs font-bold text-fg-2 transition-colors duration-150 hover:border-accent/50 hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all] motion-reduce:transition-none"
                    >
                      <PencilLine size={13} aria-hidden="true" />
                      <span>{bt("직접 수정", "Edit directly")}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </details>
      </div>
    </section>
  );
}

export default StudioSmartAutofillAssistantCard;
