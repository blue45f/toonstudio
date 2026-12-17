import { r3c07StatusText } from "./studio-panel-extended-status-i18n";
import { r4CreatorStatusText } from "./r4-cat1-status-i18n";
import { Check, Images, ShieldCheck, Compass, AlertTriangle } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import {
  DEFAULT_STUDIO_SCENARIO_IMAGE_QUALITY_PROFILE,
  DEFAULT_STUDIO_SCENARIO_IMAGE_VARIATION_STRATEGY,
  inspectStudioScenarioImageGeneration,
  isScenarioImageCandidateStale,
  scenarioCandidateReviewStatus,
  scenarioImageCandidates,
  STUDIO_SCENARIO_IMAGE_MAX_REQUESTS_PER_BATCH,
  STUDIO_SCENARIO_IMAGE_QUALITY_PROFILES,
  STUDIO_SCENARIO_IMAGE_VARIATION_STRATEGIES,
  summarizeStudioScenarioCandidateReadiness,
  type StudioScenarioImageGenerationRequest,
  type StudioScenarioImageQualityProfile,
  type StudioScenarioImageVariantCount,
  type StudioScenarioImageVariationStrategy,
} from "./ai/studio-scenario-candidate-workflow";

import { StudioGenerationApprovalGate } from "./ai/generation-approval/StudioGenerationApprovalGate";
import {
  createGenerationCutPlan,
  type GenerationCutPlan,
} from "./ai/generation-approval/studio-generation-approval";

import type { ScenarioImageQualityProfile, ScenarioPreviewItem } from "./workspace/scenario-layout";

export interface StudioScenarioCandidateDeskProps {
  readonly items: readonly ScenarioPreviewItem[];
  readonly referenceSignature: string;
  readonly busy: boolean;
  readonly imageGenerationReady: boolean;
  readonly disabledReason?: string;
  readonly generationActionLabel?: string;
  readonly onGenerate: (request: StudioScenarioImageGenerationRequest) => void;
  readonly onSelectCandidate: (index: number, candidateId: string) => void;
  readonly onApproveCandidate: (index: number, candidateId: string) => void;
}

const VARIANT_OPTIONS = [1, 2, 4] as const;

function preferredVariantCount(
  items: readonly ScenarioPreviewItem[],
): StudioScenarioImageVariantCount {
  return items.find((item) => item.preferredVariantCount)?.preferredVariantCount ?? 1;
}

function preferredQualityProfile(
  items: readonly ScenarioPreviewItem[],
): StudioScenarioImageQualityProfile {
  return items.find((item) => item.preferredQualityProfile)?.preferredQualityProfile
    ?? DEFAULT_STUDIO_SCENARIO_IMAGE_QUALITY_PROFILE;
}

function preferredVariationStrategy(
  items: readonly ScenarioPreviewItem[],
): StudioScenarioImageVariationStrategy {
  return items.find((item) => item.preferredVariationStrategy)?.preferredVariationStrategy
    ?? DEFAULT_STUDIO_SCENARIO_IMAGE_VARIATION_STRATEGY;
}

function qualityShortLabel(profile: ScenarioImageQualityProfile | undefined): string {
  return STUDIO_SCENARIO_IMAGE_QUALITY_PROFILES.find((option) => option.id === profile)?.shortLabel
    ?? "이전";
}

export function StudioScenarioCandidateDesk({
  items,
  referenceSignature,
  busy,
  imageGenerationReady,
  disabledReason,
  generationActionLabel,
  onGenerate,
  onSelectCandidate,
  onApproveCandidate,
}: StudioScenarioCandidateDeskProps) {
  const [manualIndexes, setSelectedIndexes] = useState<number[] | null>(null);
  const selectedIndexes = useMemo(() => manualIndexes?.filter(index => index < items.length)
    ?? inspectStudioScenarioImageGeneration(items).indexes, [items, manualIndexes]);
  const [variants, setVariants] = useState<StudioScenarioImageVariantCount>(() =>
    preferredVariantCount(items),
  );
  const [qualityProfile, setQualityProfile] = useState<StudioScenarioImageQualityProfile>(() =>
    preferredQualityProfile(items),
  );
  const [variationStrategy, setVariationStrategy] =
    useState<StudioScenarioImageVariationStrategy>(() =>
      preferredVariationStrategy(items),
    );

  const importedVariantPreference = preferredVariantCount(items);
  const importedQualityPreference = preferredQualityProfile(items);
  const importedVariationPreference = preferredVariationStrategy(items);
  useEffect(() => {
    setVariants(importedVariantPreference);
    setQualityProfile(importedQualityPreference);
    setVariationStrategy(importedVariationPreference);
  }, [
    importedQualityPreference,
    importedVariantPreference,
    importedVariationPreference,
  ]);

  const selected = useMemo(() => new Set(selectedIndexes), [selectedIndexes]);
  const readiness = useMemo(
    () => summarizeStudioScenarioCandidateReadiness(items, referenceSignature),
    [items, referenceSignature],
  );
  const generationRequest = useMemo<StudioScenarioImageGenerationRequest>(
    () => ({
      indexes: [...selected].sort((left, right) => left - right),
      variants,
      qualityProfile,
      variationStrategy,
    }),
    [qualityProfile, selected, variants, variationStrategy],
  );
  const preflight = useMemo(
    () => inspectStudioScenarioImageGeneration(items, generationRequest),
    [generationRequest, items],
  );
  const ignoredEmptyPromptCount = selected.size - preflight.indexes.length;
  const canGenerate =
    imageGenerationReady
    && !busy
    && preflight.requestedCount > 0
    && preflight.withinLimit;
  const generationDisabledReason = !preflight.withinLimit
    ? `한 번에 최대 ${STUDIO_SCENARIO_IMAGE_MAX_REQUESTS_PER_BATCH}개까지 생성할 수 있어요. 컷을 나눠 실행하세요.`
    : preflight.requestedCount === 0
      ? "그림 프롬프트가 있는 컷을 하나 이상 선택하세요."
      : disabledReason;

  const [cutPlan, setCutPlan] = useState<GenerationCutPlan | null>(null);

  // 일괄 생성 진입점: 바로 보내지 않고 컷 계획·견적을 먼저 제시한다.
  // 작은 작업은 게이트에서 바로 생성, 큰 작업은 승인 뒤에만 시작한다.
  const openCutPlan = () => {
    const indexes = preflight.indexes;
    if (indexes.length === 0) return;
    setCutPlan(createGenerationCutPlan({
      id: `cut-plan-${indexes.join("-")}-${variants}`,
      kind: "image-fill",
      creditsPerCut: 2 * variants,
      items: indexes.map((index) => ({
        id: String(index),
        summary: items[index]?.summary.trim() || `${index + 1}컷`,
      })),
    }));
  };

  const startCutPlan = (plan: GenerationCutPlan) => {
    const indexes = plan.items.filter((item) => item.included).map((item) => Number(item.id));
    setCutPlan(null);
    if (indexes.length > 0) onGenerate({ ...generationRequest, indexes });
  };

  const toggleIndex = (index: number) => {
    setSelectedIndexes(selected.has(index)
      ? selectedIndexes.filter(candidate => candidate !== index)
      : [...selectedIndexes, index].sort((left, right) => left - right));
  };

  return (
    <section
      aria-labelledby="scenario-candidate-desk-title"
      className="mb-3 rounded-xl border border-accent/25 bg-accent/5 p-3"
    >
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">
          <h3
            id="scenario-candidate-desk-title"
            className="flex items-center gap-1.5 text-xs font-bold text-fg"
          >
            <Images size={14} className="text-accent" aria-hidden />
            컷 후보 보드
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-fg-3">
            품질 단계와 연출 변화 폭을 정하고 필요한 컷만 생성하세요. 새 결과는 기존 후보와
            승인을 덮어쓰지 않아요.
          </p>
          <p className="mt-1 text-xs font-semibold text-fg-2" role="status" aria-live="polite">
            승인 {readiness.approved}/{readiness.total}
            {" · "}승인 필요 {readiness.unapproved + readiness.stale}
            {" · "}{r4CreatorStatusText("r4cat1.creator.scenarioDesk.missingOrFailed", "미생성·실패")} {readiness.missing + readiness.failed}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-1">
          <button
            type="button"
            onClick={() => setSelectedIndexes([...readiness.missingIndexes])}
            disabled={busy || readiness.missingIndexes.length === 0}
            className="min-h-11 rounded-md border border-line bg-panel px-2 text-xs font-semibold text-fg-2 hover:bg-raised disabled:opacity-45 sm:min-h-7"
          >
            {r4CreatorStatusText("r4cat1.creator.scenarioDesk.missingOrFailed", "미생성·실패")}
          </button>
          <button
            type="button"
            onClick={() => setSelectedIndexes([...readiness.reviewIndexes])}
            disabled={busy || readiness.reviewIndexes.length === 0}
            className="min-h-11 rounded-md border border-line bg-panel px-2 text-xs font-semibold text-fg-2 hover:bg-raised disabled:opacity-45 sm:min-h-7"
          >
            승인 필요
          </button>
          <button
            type="button"
            onClick={() => setSelectedIndexes(items.map((_, index) => index))}
            disabled={busy || items.length === 0}
            className="min-h-11 rounded-md border border-line bg-panel px-2 text-xs font-semibold text-fg-2 hover:bg-raised disabled:opacity-45 sm:min-h-7"
          >
            전체 선택
          </button>
          <button
            type="button"
            onClick={() => setSelectedIndexes([])}
            disabled={busy || selected.size === 0}
            className="min-h-11 rounded-md border border-line bg-panel px-2 text-xs font-semibold text-fg-2 hover:bg-raised disabled:opacity-45 sm:min-h-7"
          >
            선택 해제
          </button>
        </div>
      </div>

      <div className="mt-2 grid gap-2 rounded-lg border border-line bg-panel/70 p-2 lg:grid-cols-2">
        <fieldset className="min-w-0">
          <legend className="text-xs font-semibold text-fg-2">품질 단계</legend>
          <div
            role="radiogroup"
            aria-label="AI 이미지 품질 단계"
            className="mt-1 flex flex-wrap gap-1"
          >
            {STUDIO_SCENARIO_IMAGE_QUALITY_PROFILES.map((profile) => (
              <button
                key={profile.id}
                type="button"
                role="radio"
                aria-checked={qualityProfile === profile.id}
                aria-label={profile.label}
                title={profile.description}
                onClick={() => setQualityProfile(profile.id)}
                disabled={busy}
                className={`min-h-11 rounded-md border px-2 text-xs font-bold transition-colors pointer-coarse:min-h-11 sm:min-h-7 ${
                  qualityProfile === profile.id
                    ? "border-accent bg-accent text-on-accent"
                    : "border-line bg-card text-fg-3 hover:bg-raised"
                }`}
              >
                {profile.shortLabel}
              </button>
            ))}
          </div>
          <p className="mt-1 text-xs leading-relaxed text-fg-3">
            {STUDIO_SCENARIO_IMAGE_QUALITY_PROFILES.find(
              (profile) => profile.id === qualityProfile,
            )?.description}
          </p>
        </fieldset>

        <fieldset className="min-w-0">
          <legend className="text-xs font-semibold text-fg-2">후보 다양성</legend>
          <div
            role="radiogroup"
            aria-label="AI 이미지 후보 다양성"
            className="mt-1 flex flex-wrap gap-1"
          >
            {STUDIO_SCENARIO_IMAGE_VARIATION_STRATEGIES.map((strategy) => (
              <button
                key={strategy.id}
                type="button"
                role="radio"
                aria-checked={variationStrategy === strategy.id}
                aria-label={strategy.label}
                title={strategy.description}
                onClick={() => setVariationStrategy(strategy.id)}
                disabled={busy}
                className={`min-h-11 rounded-md border px-2 text-xs font-bold transition-colors pointer-coarse:min-h-11 sm:min-h-7 ${
                  variationStrategy === strategy.id
                    ? "border-accent bg-accent text-on-accent"
                    : "border-line bg-card text-fg-3 hover:bg-raised"
                }`}
              >
                {strategy.label}
              </button>
            ))}
          </div>
          <p className="mt-1 text-xs leading-relaxed text-fg-3">
            {STUDIO_SCENARIO_IMAGE_VARIATION_STRATEGIES.find(
              (strategy) => strategy.id === variationStrategy,
            )?.description}
          </p>
        </fieldset>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-line bg-panel/70 p-2">
        <span className="text-xs font-semibold text-fg-2">컷당 후보</span>
        <div
          role="radiogroup"
          aria-label="컷당 생성 후보 수"
          className="flex rounded-lg border border-line bg-card p-0.5"
        >
          {VARIANT_OPTIONS.map((count) => (
            <button
              key={count}
              type="button"
              role="radio"
              aria-checked={variants === count}
              onClick={() => setVariants(count)}
              disabled={busy}
              className={`min-h-11 min-w-11 rounded-md px-2 text-xs font-bold transition-colors pointer-coarse:min-h-11 pointer-coarse:min-w-11 sm:min-h-7 sm:min-w-7 ${
                variants === count
                  ? "bg-accent text-on-accent"
                  : "text-fg-3 hover:bg-raised"
              }`}
            >
              {count}
            </button>
          ))}
        </div>
        <span className="text-xs text-fg-3" aria-live="polite">
          {preflight.indexes.length}컷 × {preflight.variants}개 = 상대 작업량 {preflight.requestedCount}
        </span>
        <button
          type="button"
          onClick={openCutPlan}
          disabled={!canGenerate}
          title={generationDisabledReason}
          className="ml-auto inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-semibold text-on-accent transition-colors hover:bg-accent/90 disabled:cursor-not-allowed disabled:opacity-45 sm:min-h-8"
        >
          <Compass size={13} aria-hidden />
          {generationActionLabel ?? `선택 컷 후보 ${preflight.requestedCount}개 생성`}
        </button>
      </div>
      <p className="mt-1.5 text-xs leading-relaxed text-fg-3">
        작업량은 모델이나 요금과 상관없는 실제 요청 개수예요. 뜻하지 않은 과금을 줄이려고 한 번에 최대
        {" "}{STUDIO_SCENARIO_IMAGE_MAX_REQUESTS_PER_BATCH}개로 제한하며 실제 비용과 처리 시간은 연결한
        이미지 제공자에서 확인하세요.
      </p>
      {cutPlan ? (
        <StudioGenerationApprovalGate
          plan={cutPlan}
          onChange={(next) => setCutPlan(next.status === "rejected" ? null : next)}
          onStart={startCutPlan}
          className="mt-2"
        />
      ) : null}
      {!preflight.withinLimit ? (
        <p
          className="mt-1.5 flex items-start gap-1 rounded-md border border-warn/35 bg-warn/10 px-2 py-1.5 text-xs leading-relaxed text-warn"
          role="alert"
        >
          <AlertTriangle size={11} className="mt-0.5 shrink-0" aria-hidden />
          선택한 요청 {preflight.requestedCount}개가 한 번에 보낼 수 있는 상한을 넘어요. 선택한 컷이나 후보 수를 줄여
          나눠 생성하세요.
        </p>
      ) : null}
      {ignoredEmptyPromptCount > 0 ? (
        <p className="mt-1 text-xs text-fg-3">
          그림 프롬프트가 빈 컷 {ignoredEmptyPromptCount}개는 작업량과 생성 요청에서 빠져요.
        </p>
      ) : null}

      <div className="mt-3 grid gap-2 lg:grid-cols-2">
        {items.map((item, index) => {
          const candidates = scenarioImageCandidates(item);
          const selectedCandidateId =
            item.selectedImageCandidateId
            ?? candidates.find((candidate) => candidate.imageDataUrl === item.imageDataUrl)?.id
            ?? candidates.at(-1)?.id;
          const selectedCandidate = candidates.find(
            (candidate) => candidate.id === selectedCandidateId,
          );
          const selectedCandidateStale = selectedCandidate
            ? isScenarioImageCandidateStale(selectedCandidate, item, referenceSignature)
            : false;
          const reviewStatus = scenarioCandidateReviewStatus(item, referenceSignature);
          return (
            <article
              key={index}
              className="min-w-0 rounded-lg border border-line bg-card/75 p-2"
            >
              <div className="flex items-center gap-2">
                <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-xs font-semibold text-fg-2 sm:min-h-7">
                  <input
                    type="checkbox"
                    checked={selected.has(index)}
                    onChange={() => toggleIndex(index)}
                    disabled={busy}
                    aria-label={`${index + 1}번 컷 후보 생성 선택`}
                    className="size-4 accent-accent"
                  />
                  컷 {index + 1}
                </label>
                <span
                  className="min-w-0 flex-1 truncate text-xs text-fg-3"
                  title={item.summary}
                >
                  {item.summary}
                </span>
                {reviewStatus === "approved" ? (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-good/35 bg-good/10 px-2 py-0.5 text-xs font-semibold text-good">
                    <ShieldCheck size={10} aria-hidden /> 승인됨
                  </span>
                ) : reviewStatus === "stale" ? (
                  <span className="shrink-0 rounded-full border border-warn/35 bg-warn/10 px-2 py-0.5 text-xs font-semibold text-warn">
                    재검토
                  </span>
                ) : null}
              </div>

              {candidates.length > 0 ? (
                <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
                  {candidates.map((candidate, candidateIndex) => {
                    const active = candidate.id === selectedCandidateId;
                    const approved = candidate.id === item.approvedImageCandidateId;
                    const stale = isScenarioImageCandidateStale(
                      candidate,
                      item,
                      referenceSignature,
                    );
                    const candidateLabel = candidate.variationLabel ?? `후보 ${candidateIndex + 1}`;
                    return (
                      <button
                        key={candidate.id}
                        type="button"
                        onClick={() => onSelectCandidate(index, candidate.id)}
                        disabled={busy}
                        aria-pressed={active}
                        aria-label={`${index + 1}번 컷 후보 ${candidateIndex + 1} 사용`}
                        title={`${candidateLabel} · ${qualityShortLabel(candidate.qualityProfile)}`}
                        className={`relative w-28 shrink-0 overflow-hidden rounded-lg border-2 bg-raised text-left transition-colors disabled:opacity-55 ${
                          active ? "border-accent" : "border-transparent hover:border-line"
                        }`}
                      >
                        <img
                          src={candidate.imageDataUrl}
                          alt=""
                          className="aspect-[4/3] w-full object-cover"
                        />
                        <span className="flex items-center justify-between gap-1 px-1.5 py-1 text-xs text-fg-3">
                          <span className="min-w-0 truncate">{candidateLabel}</span>
                          <span className="shrink-0">{qualityShortLabel(candidate.qualityProfile)}</span>
                          {active ? (
                            <Check size={10} className="shrink-0 text-accent" aria-hidden />
                          ) : null}
                        </span>
                        {approved ? (
                          <span className="absolute left-1 top-1 rounded bg-good/90 px-1 py-0.5 text-xs font-bold text-on-scrim">
                            승인
                          </span>
                        ) : stale ? (
                          <span className="absolute left-1 top-1 rounded bg-warn/90 px-1 py-0.5 text-xs font-bold text-scrim">
                            검토 필요
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="mt-2 rounded-md border border-dashed border-line px-2 py-2 text-xs text-fg-3">
                  {r3c07StatusText("studio.panelStatus.r3c07.scenarioDesk.candidatesEmpty", "아직 후보가 없어요. 이 컷을 선택해 생성하거나 기존 단일 생성 버튼을 사용하세요.")}
                </p>
              )}

              {selectedCandidate ? (
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className="min-w-0 flex-1 truncate text-xs text-fg-3">
                    {selectedCandidate.imageProvenance
                      ? `${selectedCandidate.imageProvenance.provider} / ${selectedCandidate.imageProvenance.model}`
                      : "이전 생성 결과"}
                    {selectedCandidate.qualityProfile
                      ? ` · ${qualityShortLabel(selectedCandidate.qualityProfile)} · ${selectedCandidate.variationLabel ?? "기본 연출"}`
                      : ""}
                  </span>
                  {selectedCandidateStale ? (
                    <span className="text-xs font-semibold text-warn">
                      현재 프롬프트·참조와 다름
                    </span>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => onApproveCandidate(index, selectedCandidate.id)}
                    disabled={
                      busy
                      || selectedCandidateStale
                      || item.approvedImageCandidateId === selectedCandidate.id
                    }
                    className="inline-flex min-h-10 items-center gap-1 rounded-md border border-good/35 bg-good/10 px-2 text-xs font-semibold text-good hover:bg-good/15 disabled:cursor-not-allowed disabled:opacity-45 sm:min-h-7"
                  >
                    <ShieldCheck size={11} aria-hidden />
                    {item.approvedImageCandidateId === selectedCandidate.id
                      ? "승인 완료"
                      : "이 후보 승인"}
                  </button>
                </div>
              ) : null}
            </article>
          );
        })}
      </div>
    </section>
  );
}
