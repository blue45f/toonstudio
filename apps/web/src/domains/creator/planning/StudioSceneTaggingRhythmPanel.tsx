/**
 * 씬 태깅·리듬 패널 — 장면별 감정·분위기·샷 태그와 리듬 그래프.
 *
 * - 판정은 순수 모델(studio-scene-tagging, studio-scene-rhythm)이 맡고
 *   이 표면은 표시와 수동 수정만 한다.
 * - 대본이 있으면 대본 장면(컷 수 실측)을, 없으면 장면 카드를 쓴다.
 * - 작가가 고친 태그는 대본이 바뀌어 자동 태깅이 다시 돌아도 남는다.
 * - 일괄 생성은 단위 집계까지만 보여준다. 단가는 props로 받을 때만
 *   총액을 계산하고, 승인·생성은 호출자 몫이다.
 */
import { useMemo, useState } from "react";
import {
  analyzeScriptForEditing,
  type ScriptCharacterRef,
} from "./studio-script-edit-assist";
import type { StructureSceneCard } from "./studio-structure-scene-cards";
import {
  SCENE_EMOTIONS,
  SCENE_EMOTION_LABELS,
  SCENE_MOODS,
  SCENE_MOOD_LABELS,
  SCENE_SHOT_LABELS,
  SCENE_SHOT_TYPES,
  buildBatchGenerationPlan,
  mergeTagOverrides,
  overrideSceneTag,
  tagSceneCards,
  tagScriptScenes,
  type BatchGenerationPlan,
  type SceneEmotion,
  type SceneMood,
  type SceneShotType,
  type TaggedScene,
} from "./studio-scene-tagging";
import {
  rhythmFromSceneCards,
  rhythmFromScript,
  summarizeSceneRhythm,
} from "./studio-scene-rhythm";

export interface StudioSceneTaggingRhythmPanelProps {
  readonly script?: string;
  readonly sceneCards?: readonly StructureSceneCard[];
  readonly characters?: readonly ScriptCharacterRef[];
  /** 일괄 생성 단위당 크레딧. 없으면 컷 수만 집계한다. */
  readonly batchUnitCredit?: number | null;
  readonly onTagsChange?: (tagged: readonly TaggedScene[]) => void;
  readonly onBatchPlanChange?: (plan: BatchGenerationPlan) => void;
}

const selectClass =
  "min-h-11 rounded-lg border border-line bg-panel px-2 text-sm text-fg";
const buttonClass =
  "min-h-11 rounded-lg border border-line bg-panel px-3 text-sm text-fg";

/** 상대 강도 구간 색. 낮음은 회색, 강조점은 붉은색으로 읽힌다. */
function intensityBarClass(intensity: number): string {
  if (intensity >= 0.75) return "bg-bad";
  if (intensity >= 0.45) return "bg-warn";
  if (intensity >= 0.2) return "bg-cool";
  return "bg-line";
}

export function StudioSceneTaggingRhythmPanel(
  props: StudioSceneTaggingRhythmPanelProps,
) {
  const [edited, setEdited] = useState<readonly TaggedScene[]>([]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const report = useMemo(
    () =>
      analyzeScriptForEditing({
        script: props.script ?? "",
        characters: props.characters ?? [],
      }),
    [props.script, props.characters],
  );
  const useScript = report.cuts.length > 0;
  const auto = useMemo(
    () =>
      useScript
        ? tagScriptScenes(report)
        : tagSceneCards(props.sceneCards ?? []),
    [useScript, report, props.sceneCards],
  );
  const tagged = useMemo(
    () => mergeTagOverrides(auto, edited),
    [auto, edited],
  );
  const rhythm = useMemo(
    () =>
      useScript
        ? rhythmFromScript(report)
        : rhythmFromSceneCards(props.sceneCards ?? []),
    [useScript, report, props.sceneCards],
  );
  const summary = useMemo(() => summarizeSceneRhythm(rhythm), [rhythm]);
  const plan = useMemo(
    () =>
      buildBatchGenerationPlan(tagged, {
        unitCredit: props.batchUnitCredit ?? null,
      }),
    [tagged, props.batchUnitCredit],
  );
  const rhythmByKey = useMemo(
    () => new Map(rhythm.map((point) => [point.key, point] as const)),
    [rhythm],
  );
  const manualCount = tagged.filter(
    (scene) => scene.tags.source === "manual",
  ).length;

  const applyTags = (next: readonly TaggedScene[]) => {
    setEdited(next);
    props.onTagsChange?.(next);
    props.onBatchPlanChange?.(
      buildBatchGenerationPlan(next, {
        unitCredit: props.batchUnitCredit ?? null,
      }),
    );
  };

  if (tagged.length === 0) {
    return (
      <div className="space-y-2">
        <h3 className="text-sm font-semibold">씬 태그·리듬</h3>
        <p className="text-xs text-fg-2">
          대본을 적거나 장면 카드를 만들면 장면마다 감정·분위기·샷 태그와
          리듬 그래프가 나와요.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h3 className="text-sm font-semibold">씬 태그·리듬</h3>
        <p className="text-xs text-fg-2">
          {useScript ? "대본 장면 기준" : "장면 카드 기준"} · 직접 고친 태그{" "}
          {manualCount}개
        </p>
      </div>

      <dl className="flex flex-wrap gap-4 text-center">
        {(
          [
            ["장면", summary.sceneCount],
            ["컷", summary.totalCuts ?? "—"],
            ["대사", summary.totalDialogues],
            [
              "강조점",
              summary.peakSceneNumber === null
                ? "—"
                : `${summary.peakSceneNumber}번`,
            ],
            ["일괄 단위", plan.totalUnits],
          ] as const
        ).map(([label, value]) => (
          <div key={label}>
            <dd className="text-2xl font-bold">{value}</dd>
            <dt className="text-xs text-fg-2">{label}</dt>
          </div>
        ))}
      </dl>

      {/* 리듬 그래프: 막대 높이 = 상대 감정 강도, 색 = 강도 구간 */}
      <div>
        <div
          className="flex h-28 items-end gap-1 overflow-x-auto"
          role="group"
          aria-label="장면별 감정 강도 그래프"
        >
          {rhythm.map((point) => (
            <button
              key={point.key}
              type="button"
              className="flex min-h-11 min-w-8 flex-1 flex-col items-center justify-end gap-1"
              aria-pressed={selectedKey === point.key}
              aria-label={`S#${point.sceneNumber} ${point.title} 강도 ${Math.round(point.intensity * 100)}%${point.isPeak ? " 강조점" : ""}`}
              onClick={() =>
                setSelectedKey(selectedKey === point.key ? null : point.key)
              }
            >
              <span
                aria-hidden="true"
                className={`w-full rounded-t ${intensityBarClass(point.intensity)} ${point.isPeak ? "outline outline-2 outline-fg" : ""}`}
                style={{
                  height: `${Math.max(6, Math.round(point.intensity * 72))}px`,
                }}
              />
              <span aria-hidden="true" className="text-[11px] text-fg-2">
                {point.sceneNumber}
              </span>
            </button>
          ))}
        </div>
        <p className="mt-1 text-xs text-fg-2">
          막대 높이와 색은 장면 사이 상대 감정 강도예요.
          {summary.flatStretches.length > 0
            ? ` 늘어지는 구간: ${summary.flatStretches
                .map(
                  (stretch) =>
                    `S#${stretch.fromSceneNumber}–S#${stretch.toSceneNumber}`,
                )
                .join(", ")}`
            : ""}
        </p>
      </div>

      <ul className="space-y-2">
        {tagged.map((scene) => {
          const point = rhythmByKey.get(scene.key);
          const selected = selectedKey === scene.key;
          return (
            <li
              key={scene.key}
              className={`rounded-lg border bg-panel px-3 py-2 ${selected ? "border-fg" : "border-line"}`}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold">
                  {`S#${scene.sceneNumber} ${scene.title}`}
                </span>
                <span className="text-xs text-fg-2">
                  {scene.cutCount === null
                    ? "컷 수 미정"
                    : `컷 ${scene.cutCount}`}
                  {point
                    ? ` · ${point.charCount}자 · 대사 ${point.dialogueCount}줄 · 강도 ${Math.round(point.intensity * 100)}%`
                    : ""}
                </span>
                <span className="rounded-full border border-line px-2 py-0.5 text-xs text-fg-2">
                  {scene.tags.source === "manual"
                    ? "직접 고침"
                    : scene.confidence === "high"
                      ? "자동"
                      : "자동 · 근거 약함"}
                </span>
                {scene.tags.source === "manual" ? (
                  <button
                    type="button"
                    className={buttonClass}
                    onClick={() =>
                      applyTags(
                        tagged.map((entry) =>
                          entry.key === scene.key
                            ? (auto.find(
                                (candidate) => candidate.key === scene.key,
                              ) ?? entry)
                            : entry,
                        ),
                      )
                    }
                  >
                    자동으로 되돌리기
                  </button>
                ) : null}
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <label className="flex items-center gap-1 text-xs text-fg-2">
                  감정
                  <select
                    className={selectClass}
                    aria-label={`S#${scene.sceneNumber} 감정 태그`}
                    value={scene.tags.emotion}
                    onChange={(event) =>
                      applyTags(
                        overrideSceneTag(tagged, scene.key, {
                          emotion: event.target.value as SceneEmotion,
                        }),
                      )
                    }
                  >
                    {SCENE_EMOTIONS.map((emotion) => (
                      <option key={emotion} value={emotion}>
                        {SCENE_EMOTION_LABELS[emotion]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex items-center gap-1 text-xs text-fg-2">
                  분위기
                  <select
                    className={selectClass}
                    aria-label={`S#${scene.sceneNumber} 분위기 태그`}
                    value={scene.tags.mood}
                    onChange={(event) =>
                      applyTags(
                        overrideSceneTag(tagged, scene.key, {
                          mood: event.target.value as SceneMood,
                        }),
                      )
                    }
                  >
                    {SCENE_MOODS.map((mood) => (
                      <option key={mood} value={mood}>
                        {SCENE_MOOD_LABELS[mood]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex items-center gap-1 text-xs text-fg-2">
                  샷
                  <select
                    className={selectClass}
                    aria-label={`S#${scene.sceneNumber} 샷 태그`}
                    value={scene.tags.shot}
                    onChange={(event) =>
                      applyTags(
                        overrideSceneTag(tagged, scene.key, {
                          shot: event.target.value as SceneShotType,
                        }),
                      )
                    }
                  >
                    {SCENE_SHOT_TYPES.map((shot) => (
                      <option key={shot} value={shot}>
                        {SCENE_SHOT_LABELS[shot]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {scene.signals.length > 0 ? (
                <p className="mt-1 text-xs text-fg-2">
                  근거: {scene.signals.join(" · ")}
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>

      <div className="space-y-1.5">
        <h4 className="text-xs font-semibold text-fg-2">일괄 생성 집계</h4>
        <div className="flex flex-wrap gap-1.5">
          {SCENE_SHOT_TYPES.filter((shot) => (plan.byShot[shot] ?? 0) > 0).map(
            (shot) => (
              <span
                key={shot}
                className="rounded-full border border-line bg-panel px-3 py-2 text-sm"
              >
                {SCENE_SHOT_LABELS[shot]} · {plan.byShot[shot]}단위
              </span>
            ),
          )}
        </div>
        <p className="text-xs text-fg-2">
          {plan.totalCredit === null
            ? `총 ${plan.totalUnits}단위 · 단가가 연결되면 견적이 계산돼요.`
            : `총 ${plan.totalUnits}단위 × ${plan.unitCredit}크레딧 = ${plan.totalCredit}크레딧`}
        </p>
      </div>
    </div>
  );
}
