/**
 * ToonStudio 마스터 아틀라스 Tab 2 UI 섹션:
 * - 앵커드 어댑티비티 고정 7도구 도크 + 단 1줄 4액션 맥락 슬롯
 * - 7단계 워크플로 지도 초성·평문 검색
 * - 3지선다 라이브 시각 프리뷰 + 30초 즉시 실습 샌드박스
 * - 2분 마이크로 챌린지 스킬트리 (8종 순수 인메모리 원장)
 */

import { Search, SlidersHorizontal } from "lucide-react";
import { useMemo, useState } from "react";

import {
  ALL_PROFICIENCY_LEVELS,
  ALL_SELECTION_TARGETS,
  WORKFLOW_SEVEN_STAGE_ATLAS,
  recommendNextAtlasStage,
  resolveAnchoredWorkspaceSnapshot,
  searchMasterAtlas,
  type AtlasProficiencyLevel,
  type CanvasSelectionTarget,
  type WorkflowStageId,
} from "./anchored-adaptivity-and-atlas-engine";
import {
  INSTANT_PRACTICE_SANDBOXES,
  MICRO_CHALLENGE_SKILL_TREE,
  THREE_CHOICE_VISUAL_PRESETS,
  createSkillTreeLedger,
  isChallengeRecommendedReady,
  resolveThreeChoiceVisualRecognition,
  summarizeSkillTreeLedger,
  updateMicroChallengeStatus,
  type SkillTreeLedger,
  type ThreeChoiceCategoryId,
  type ThreeChoiceOptionId,
} from "./interactive-onboarding-and-skill-tree";

export interface StudioMasterAtlasTabSectionProps {
  readonly completedStages: readonly WorkflowStageId[];
  readonly proficiency: AtlasProficiencyLevel;
  readonly selectionTarget: CanvasSelectionTarget;
  readonly onChangeProficiency: (level: AtlasProficiencyLevel) => void;
  readonly onChangeSelectionTarget: (target: CanvasSelectionTarget) => void;
}

const PROFICIENCY_LABELS: Readonly<Record<AtlasProficiencyLevel, string>> = Object.freeze({
  beginner: "입문",
  intermediate: "중급",
  pro: "프로",
});

const TARGET_CHIP_LABELS: Readonly<Record<CanvasSelectionTarget, string>> = Object.freeze({
  stroke: "선화",
  balloon: "말풍선",
  panel: "컷 프레임",
  bg3d: "3D 배경",
  sfx: "효과음",
  empty: "빈 캔버스",
});

const FOCUS_BUTTON_CLASS =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold [word-break:keep-all] transition-[background-color,border-color,color,transform] duration-150 motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent forced-colors:focus-visible:outline-2 forced-colors:focus-visible:outline-offset-2 forced-colors:focus-visible:outline-[Highlight]";

export function StudioMasterAtlasTabSection({
  completedStages,
  proficiency,
  selectionTarget,
  onChangeProficiency,
  onChangeSelectionTarget,
}: StudioMasterAtlasTabSectionProps) {
  const [atlasQuery, setAtlasQuery] = useState<string>("");
  const [selectedSandboxId, setSelectedSandboxId] = useState<string>("sb-ink-stabilizer");
  const [sandboxValues, setSandboxValues] = useState<Readonly<Record<string, number>>>(() =>
    Object.fromEntries(INSTANT_PRACTICE_SANDBOXES.map((sb) => [sb.id, sb.defaultValue])),
  );
  const [choiceCategory, setChoiceCategory] = useState<ThreeChoiceCategoryId>("ink-finish");
  const [choiceOption, setChoiceOption] = useState<ThreeChoiceOptionId>("crisp");
  const [skillLedger, setSkillLedger] = useState<SkillTreeLedger>(() => createSkillTreeLedger());

  const anchoredSnapshot = useMemo(
    () => resolveAnchoredWorkspaceSnapshot({ proficiency, selectionTarget }),
    [proficiency, selectionTarget],
  );
  const atlasHits = useMemo(() => searchMasterAtlas(atlasQuery), [atlasQuery]);
  const recommendedStage = useMemo(
    () => recommendNextAtlasStage(completedStages, selectionTarget),
    [completedStages, selectionTarget],
  );
  const activeSandbox = useMemo(
    () =>
      INSTANT_PRACTICE_SANDBOXES.find((sb) => sb.id === selectedSandboxId) ??
      INSTANT_PRACTICE_SANDBOXES[0],
    [selectedSandboxId],
  );
  const activeSandboxValue = activeSandbox
    ? (sandboxValues[activeSandbox.id] ?? activeSandbox.defaultValue)
    : 0;
  const resolvedChoice = useMemo(
    () => resolveThreeChoiceVisualRecognition(choiceCategory, choiceOption),
    [choiceCategory, choiceOption],
  );
  const skillSummary = useMemo(() => summarizeSkillTreeLedger(skillLedger), [skillLedger]);

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-line bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-fg [word-break:keep-all]">
              앵커드 어댑티비티 — 고정 7도구 도크 &amp; 단 1줄 맥락 슬롯
            </h3>
            <p className="mt-1 text-xs text-fg-2 [word-break:keep-all]">
              숙련도나 선택 객체가 바뀌어도 좌측 7개 도구 좌표는 0px 이동하며, 선택 대상 옆 4개 이내 액션만 교체됩니다.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="숙련도 전환">
            {ALL_PROFICIENCY_LEVELS.map((level) => (
              <button
                key={level}
                type="button"
                aria-pressed={proficiency === level}
                onClick={() => {
                  onChangeProficiency(level);
                }}
                className={`${FOCUS_BUTTON_CLASS} ${
                  proficiency === level
                    ? "border-accent bg-accent text-on-accent"
                    : "border-line bg-panel text-fg-2"
                }`}
              >
                {PROFICIENCY_LABELS[level]}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="선택 객체 전환">
          {ALL_SELECTION_TARGETS.map((target) => (
            <button
              key={target}
              type="button"
              aria-pressed={selectionTarget === target}
              onClick={() => {
                onChangeSelectionTarget(target);
              }}
              className={`${FOCUS_BUTTON_CLASS} ${
                selectionTarget === target
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-line bg-panel text-fg-2"
              }`}
            >
              {TARGET_CHIP_LABELS[target]}
            </button>
          ))}
        </div>

        <div className="mt-3 grid gap-3 lg:grid-cols-[1fr_1.4fr]">
          <ul
            aria-label="고정 7도구 앵커 도크"
            className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-1"
          >
            {anchoredSnapshot.anchoredTools.map((slot) => (
              <li
                key={slot.id}
                className={`flex items-center justify-between rounded-xl border px-3 py-2 text-xs ${
                  slot.emphasizedForTarget
                    ? "border-accent bg-accent-soft text-fg"
                    : "border-line bg-panel text-fg-2"
                }`}
              >
                <span className="font-semibold [word-break:keep-all]">
                  #{slot.slotIndex} {slot.labelKo} ({slot.shortcut})
                </span>
                <span className="font-mono text-fg-3 tabular-nums">
                  ({slot.dockXpx},{slot.dockYpx})
                </span>
              </li>
            ))}
          </ul>

          <div className="space-y-3 rounded-2xl border border-line bg-panel p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-fg [word-break:keep-all]">
                {anchoredSnapshot.contextSlotRow.targetLabelKo} · 맥락 액션 (
                {anchoredSnapshot.contextSlotRow.actions.length}/4)
              </span>
              <span className="rounded-full border border-good bg-good-soft px-2.5 py-0.5 font-semibold text-good">
                {anchoredSnapshot.invariantReport.valid ? "불변식 0px 검증됨" : "위반 감지"}
              </span>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {anchoredSnapshot.contextSlotRow.actions.map((action) => (
                <div
                  key={action.id}
                  className="rounded-xl border border-line bg-card p-2.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-1 font-semibold text-fg">
                    <span className="[word-break:keep-all]">{action.labelKo}</span>
                    <span className="font-mono text-fg-3">{action.shortcutHint}</span>
                  </div>
                  <p className="mt-1 text-fg-2 [word-break:keep-all]">{action.plainTipKo}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border border-line bg-card p-4">
          <h3 className="flex items-center gap-2 text-sm font-bold text-fg [word-break:keep-all]">
            <Search className="size-4 text-accent" aria-hidden="true" />
            7단계 기능 지도 · 초성·평문 검색
          </h3>
          <p className="mt-1 text-xs text-fg-2 [word-break:keep-all]">
            추천 다음 단계: <strong className="text-fg">{recommendedStage.stage.titleKo}</strong> —{" "}
            {recommendedStage.reasonKo}
          </p>
          <div className="mt-3">
            <input
              type="search"
              aria-label="기능 지도 초성 또는 평문 검색"
              value={atlasQuery}
              onChange={(event) => {
                setAtlasQuery(event.target.value);
              }}
              placeholder="예: ㅁㅍㅅ, ㅅㅎ, 배경, 마감"
              className="min-h-11 w-full rounded-xl border border-line bg-panel px-3.5 text-xs text-fg placeholder:text-fg-3 focus-visible:outline-2 focus-visible:outline-accent"
            />
          </div>
          <div className="mt-3 max-h-56 space-y-2 overflow-y-auto overscroll-contain pr-1">
            {atlasHits.slice(0, 6).map((hit) => (
              <article
                key={hit.capability.id}
                className="rounded-xl border border-line bg-panel p-2.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-fg [word-break:keep-all]">
                    {hit.capability.nameKo}
                  </span>
                  <span className="rounded-full border border-line bg-card px-2 py-0.5 text-fg-3">
                    {hit.stage.titleKo}
                  </span>
                </div>
                <p className="mt-1 text-fg-2 [word-break:keep-all]">
                  {hit.capability.plainSummaryKo}
                </p>
              </article>
            ))}
            {atlasHits.length === 0 ? (
              <p className="rounded-xl border border-line bg-panel p-3 text-xs text-fg-2">
                일치하는 기능이 없습니다. 초성(ㅁㅍㅅ, ㅅㅎ, ㅂㄱ)이나 단계 이름으로 다시 찾아보세요.
              </p>
            ) : null}
          </div>
        </section>

        <section className="space-y-4 rounded-2xl border border-line bg-card p-4">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-fg [word-break:keep-all]">
              <SlidersHorizontal className="size-4 text-accent" aria-hidden="true" />
              3지선다 라이브 프리뷰 · 30초 즉시 실습
            </h3>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {THREE_CHOICE_VISUAL_PRESETS.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  aria-pressed={choiceCategory === cat.id}
                  onClick={() => {
                    setChoiceCategory(cat.id);
                  }}
                  className={`${FOCUS_BUTTON_CLASS} ${
                    choiceCategory === cat.id
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-panel text-fg-2"
                  }`}
                >
                  {cat.titleKo}
                </button>
              ))}
            </div>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {resolvedChoice.category.options.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={choiceOption === opt.id}
                  onClick={() => {
                    setChoiceOption(opt.id);
                  }}
                  className={`${FOCUS_BUTTON_CLASS} flex-col items-start text-left ${
                    choiceOption === opt.id
                      ? "border-accent bg-accent text-on-accent"
                      : "border-line bg-panel text-fg"
                  }`}
                >
                  <span>{opt.labelKo}</span>
                  <span className="text-xs opacity-85 tabular-nums">
                    대비 {opt.internalParams.contrastRatio.toFixed(2)}×
                  </span>
                </button>
              ))}
            </div>
            <p className="mt-2 rounded-xl border border-line bg-raised px-3 py-2 text-xs text-fg [word-break:keep-all]">
              {resolvedChoice.appliedSummaryKo}
            </p>
          </div>

          {activeSandbox ? (
            <div className="rounded-xl border border-line bg-panel p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-fg [word-break:keep-all]">
                  {activeSandbox.titleKo} ({activeSandbox.durationSeconds}초)
                </span>
                <select
                  aria-label="30초 샌드박스 선택"
                  value={activeSandbox.id}
                  onChange={(event) => {
                    setSelectedSandboxId(event.target.value);
                  }}
                  className="min-h-9 rounded-lg border border-line bg-card px-2 text-xs text-fg"
                >
                  {WORKFLOW_SEVEN_STAGE_ATLAS.map((stage) => (
                    <option key={stage.sandboxId} value={stage.sandboxId}>
                      {stage.titleKo}
                    </option>
                  ))}
                </select>
              </div>
              <label className="mt-2 block space-y-1.5">
                <span className="flex justify-between text-fg-2 tabular-nums">
                  <span>{activeSandbox.controlLabelKo}</span>
                  <strong>
                    {activeSandboxValue}
                    {activeSandbox.unitLabelKo}
                  </strong>
                </span>
                <input
                  type="range"
                  aria-label={activeSandbox.controlLabelKo}
                  min={activeSandbox.minValue}
                  max={activeSandbox.maxValue}
                  value={activeSandboxValue}
                  onChange={(event) => {
                    const nextValue = Number(event.target.value);
                    setSandboxValues((prev) => ({ ...prev, [activeSandbox.id]: nextValue }));
                  }}
                  className="h-11 w-full cursor-pointer accent-current"
                />
              </label>
              <p className="text-fg [word-break:keep-all]">
                {activeSandbox.liveFeedbackKo(activeSandboxValue)}
              </p>
            </div>
          ) : null}
        </section>
      </div>

      <section className="rounded-2xl border border-line bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-fg [word-break:keep-all]">
              2분 마이크로 챌린지 스킬트리 (8종 · 건너뛰기/중단 자유)
            </h3>
            <p className="mt-0.5 text-xs text-fg-2 [word-break:keep-all]">
              모든 진척은 브라우저 저장소 없이 순수 세션 메모리에서만 가볍게 유지됩니다.
            </p>
          </div>
          <span className="rounded-full border border-line bg-panel px-3 py-1 text-xs font-semibold tabular-nums text-fg">
            완료 {skillSummary.completedCount}/{skillSummary.total} ({skillSummary.completionPercent}
            %)
          </span>
        </div>
        <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {MICRO_CHALLENGE_SKILL_TREE.map((node) => {
            const entry = skillLedger[node.id];
            const ready = isChallengeRecommendedReady(skillLedger, node);
            return (
              <article
                key={node.id}
                className="flex flex-col justify-between rounded-xl border border-line bg-panel p-3 text-xs"
              >
                <div>
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-bold text-fg [word-break:keep-all]">{node.titleKo}</span>
                    <span className="rounded-full border border-line bg-card px-2 py-0.5 text-fg-3">
                      {entry?.status === "completed"
                        ? "완료"
                        : entry?.status === "skipped"
                          ? "건너뜀"
                          : ready
                            ? "추천"
                            : "선행 권장"}
                    </span>
                  </div>
                  <p className="mt-1 text-fg-2 [word-break:keep-all]">{node.goalKo}</p>
                </div>
                <div className="mt-3 flex gap-1.5">
                  <button
                    type="button"
                    disabled={!ready || entry?.status === "completed"}
                    onClick={() => {
                      setSkillLedger((prev) =>
                        updateMicroChallengeStatus(prev, node.id, "complete", 95),
                      );
                    }}
                    className={`${FOCUS_BUTTON_CLASS} flex-1 border-accent bg-card text-fg hover:bg-accent-soft disabled:opacity-50`}
                  >
                    완료
                  </button>
                  <button
                    type="button"
                    disabled={entry?.status === "completed"}
                    onClick={() => {
                      setSkillLedger((prev) => updateMicroChallengeStatus(prev, node.id, "skip"));
                    }}
                    className={`${FOCUS_BUTTON_CLASS} border-line bg-raised text-fg-2 disabled:opacity-50`}
                  >
                    건너뛰기
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}
