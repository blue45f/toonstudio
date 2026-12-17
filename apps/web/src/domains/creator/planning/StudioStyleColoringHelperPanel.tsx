/**
 * 화풍·채색·도우미 패널 — 커스텀 화풍 저장, 자동 채색 층 분리 표시,
 * 화면 맥락 제안.
 *
 * - 화풍 학습과 서버 채색 실행은 호출자 몫이다. 여기서는 계획·견적·
 *   승인만 받고, 층 분리는 실제 보장 상태 그대로 보여준다.
 */
import { useMemo, useState } from "react";

import { buildAutoColorLayerPlan } from "./studio-auto-color-layers";
import {
  buildContextHelperSuggestions,
  CONTEXT_HELPER_STAGE_LABELS,
  type ContextHelperStage,
  type ContextHelperSuggestion,
} from "./studio-context-helper";
import {
  CUSTOM_STYLE_LINE_LABELS,
  CUSTOM_STYLE_SHADING_LABELS,
  buildCustomStyleTrainingPlan,
  createCustomStyleProfile,
  planCustomStyleApplication,
  type CustomStyleLineWeight,
  type CustomStyleProfile,
  type CustomStyleShading,
  type CustomStyleTrainingPlan,
} from "./studio-custom-style";
import type { StructureSceneCard } from "./studio-structure-scene-cards";
import { StudioModelTrainingPlanSection } from "./StudioModelTrainingPlanSection";

export interface StudioStyleColoringHelperPanelProps {
  readonly sceneCards?: readonly StructureSceneCard[];
  readonly hasScript?: boolean;
  readonly stage?: ContextHelperStage;
  /** 화풍 학습 참조 1장당 크레딧. 없으면 견적 총액을 보여주지 않는다. */
  readonly trainingUnitCredit?: number | null;
  readonly onSaveCustomStyle?: (profile: CustomStyleProfile) => void;
  readonly onApproveTraining?: (plan: CustomStyleTrainingPlan) => void;
  readonly onSuggestion?: (suggestion: ContextHelperSuggestion) => void;
}

const buttonClass =
  "min-h-11 rounded-lg border border-line bg-panel px-3 text-sm text-fg disabled:opacity-45";
const inputClass =
  "min-h-11 w-full rounded-lg border border-line bg-panel px-3 text-base text-fg";

export function StudioStyleColoringHelperPanel(
  props: StudioStyleColoringHelperPanelProps,
) {
  const [name, setName] = useState("");
  const [referenceCount, setReferenceCount] = useState(1);
  const [lineWeight, setLineWeight] = useState<CustomStyleLineWeight>("medium");
  const [shading, setShading] = useState<CustomStyleShading>("cel");
  const [saved, setSaved] = useState<CustomStyleProfile | null>(null);
  const [approved, setApproved] = useState(false);
  const sceneIds = useMemo(
    () => (props.sceneCards ?? []).map((card) => card.id),
    [props.sceneCards],
  );
  const trainingPlan = saved
    ? buildCustomStyleTrainingPlan(saved, props.trainingUnitCredit ?? null)
    : null;
  const assignments = saved ? planCustomStyleApplication(saved, sceneIds) : [];
  const colorPlan = buildAutoColorLayerPlan({ source: "cloud-flat" });
  const suggestions = buildContextHelperSuggestions({
    stage: props.stage ?? "planning",
    hasScript: props.hasScript ?? false,
    sceneCount: sceneIds.length,
    cutCount: 0,
    hasSelection: false,
    pendingReviewCount: 0,
    hasCustomStyle: saved !== null,
  });

  const save = () => {
    const profile = createCustomStyleProfile({
      id: `custom-style-${Date.now()}`,
      nameKo: name.trim() || "내 화풍",
      references: Array.from({ length: referenceCount }, (_, index) => ({
        id: `reference-${index + 1}`,
        labelKo: `참조 ${index + 1}`,
      })),
      lineWeight,
      shading,
    });
    setSaved(profile);
    setApproved(false);
    props.onSaveCustomStyle?.(profile);
  };

  return (
    <section aria-label="화풍과 채색" className="space-y-4">
      <div className="space-y-3">
        <h3 className="text-sm font-semibold">커스텀 화풍</h3>
        <label className="block space-y-1 text-sm">
          <span>화풍 이름</span>
          <input
            className={inputClass}
            value={name}
            placeholder="내 화풍"
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <div className="grid grid-cols-3 gap-2">
          <label className="space-y-1 text-sm">
            <span>참조 장수</span>
            <input
              type="number"
              min={1}
              max={8}
              className={inputClass}
              value={referenceCount}
              onChange={(event) => setReferenceCount(
                Math.min(8, Math.max(1, Number(event.target.value) || 1)),
              )}
            />
          </label>
          <label className="space-y-1 text-sm">
            <span>선</span>
            <select
              className={inputClass}
              value={lineWeight}
              onChange={(event) => setLineWeight(event.target.value as CustomStyleLineWeight)}
            >
              {Object.entries(CUSTOM_STYLE_LINE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-sm">
            <span>명암</span>
            <select
              className={inputClass}
              value={shading}
              onChange={(event) => setShading(event.target.value as CustomStyleShading)}
            >
              {Object.entries(CUSTOM_STYLE_SHADING_LABELS).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </label>
        </div>
        <button type="button" className={buttonClass} onClick={save}>
          화풍 저장
        </button>
        {saved && trainingPlan ? (
          <div className="space-y-2 rounded-lg border border-line p-3">
            <p className="text-sm font-semibold">
              {saved.nameKo} · 참조 {saved.references.length}장 · 전 씬 자동 적용{" "}
              {assignments.length}개 장면
            </p>
            <p className="text-xs text-fg-2">{trainingPlan.summaryKo}</p>
            <p className="text-xs text-fg-2" role="status">
              {trainingPlan.estimatedCredits === null
                ? "단가가 정해지지 않아 견적 총액은 아직 보여주지 않아요."
                : `견적 ${trainingPlan.estimatedCredits}크레딧 · 실패하면 자동 환불돼요.`}
            </p>
            {props.onApproveTraining ? (
              approved ? (
                <p className="text-xs text-fg-2" role="status">
                  승인했어요. 서버 학습은 호출자가 이어서 진행해요.
                </p>
              ) : (
                <button
                  type="button"
                  className={buttonClass}
                  onClick={() => {
                    setApproved(true);
                    props.onApproveTraining?.(trainingPlan);
                  }}
                >
                  견적 확인하고 승인
                </button>
              )
            ) : null}
          </div>
        ) : null}
      </div>

      <StudioModelTrainingPlanSection referenceCount={referenceCount} />

      <div className="space-y-2">
        <h3 className="text-sm font-semibold">자동 채색 층</h3>
        <p className="text-xs text-fg-2">{colorPlan.summaryKo}</p>
        <ol className="space-y-1">
          {[...colorPlan.layers].reverse().map((layer) => (
            <li
              key={layer.kind}
              className="flex items-center justify-between rounded-lg border border-line px-3 py-2 text-sm"
            >
              <span>{layer.labelKo}</span>
              <span className="text-xs text-fg-2">
                {layer.editable ? "따로 편집 가능" : layer.noteKo}
              </span>
            </li>
          ))}
        </ol>
      </div>

      <div className="space-y-2">
        <h3 className="text-sm font-semibold">
          지금 화면 도우미 · {CONTEXT_HELPER_STAGE_LABELS[props.stage ?? "planning"]}
        </h3>
        <ul className="space-y-2">
          {suggestions.map((suggestion) => (
            <li key={suggestion.id} className="rounded-lg border border-line p-3">
              <p className="text-sm font-semibold">{suggestion.titleKo}</p>
              <p className="mt-1 text-xs text-fg-2">{suggestion.reasonKo}</p>
              {props.onSuggestion ? (
                <button
                  type="button"
                  className={`${buttonClass} mt-2`}
                  onClick={() => props.onSuggestion?.(suggestion)}
                >
                  {suggestion.actionLabelKo}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
