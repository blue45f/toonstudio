import { Copy, Sparkles, Users } from "lucide-react";
import { useMemo, useState } from "react";

import { copyText } from "@/shared/lib/copy-text";

import type {
  StageBackgroundSlot,
  StageCompositeState,
  StageLightingAndInkHarmony,
  WebtoonCompositeFramingPreset,
} from "./stage-3d-bg-character-compositor";
import {
  ACTION_FORESHORTENING_PRESETS,
  buildStage3dAutoTaggedPacket,
  COLLABORATIVE_PIPELINE_ROLES,
  type ActionForeshorteningPresetId,
  type ActionForeshorteningRig,
  type CollaborativePipelineRoleId,
  type CollaborativeRoleSignoffState,
} from "./stage-3d-action-foreshortening-autotag";

export interface Stage3dActionForeshorteningSectionProps {
  readonly state: StageCompositeState;
  readonly background: StageBackgroundSlot;
  readonly framing: WebtoonCompositeFramingPreset;
  readonly harmony: StageLightingAndInkHarmony;
}

const BTN_CLS =
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border border-line bg-panel px-3 py-2 text-xs font-medium text-fg hover:border-accent hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent";

/**
 * 3D 신체 부위별 연출적 원근 과장(주먹·다리 배율) · 자동 프롬프트 태깅 · 직군 협업 체크 섹션.
 */
export function Stage3dActionForeshorteningSection({
  state,
  background,
  framing,
  harmony,
}: Stage3dActionForeshorteningSectionProps) {
  const [rig, setRig] = useState<ActionForeshorteningRig>(
    ACTION_FORESHORTENING_PRESETS[0]!.rig,
  );
  const [signoff, setSignoff] = useState<CollaborativeRoleSignoffState>({
    "story-writer": true,
    "stage-3d-director": true,
    "line-color-artist": false,
    "editorial-pd": false,
  });
  const [notice, setNotice] = useState("");

  const packet = useMemo(
    () =>
      buildStage3dAutoTaggedPacket({
        state,
        background,
        framing,
        harmony,
        rig,
        signoff,
      }),
    [background, framing, harmony, rig, signoff, state],
  );

  const selectPreset = (presetId: ActionForeshorteningPresetId) => {
    const found =
      ACTION_FORESHORTENING_PRESETS.find((item) => item.id === presetId) ??
      ACTION_FORESHORTENING_PRESETS[0]!;
    setRig(found.rig);
    setNotice(`"${found.labelKo}" 원근 배율을 3D 포즈 태그에 반영했어요.`);
  };

  const toggleRole = (roleId: CollaborativePipelineRoleId) => {
    setSignoff((prev) => ({ ...prev, [roleId]: !prev[roleId] }));
  };

  const copyPromptPacket = async () => {
    const ok = await copyText(packet.structuredPromptKo);
    setNotice(
      ok
        ? "3D 자동 태깅 지시문을 복사했어요. 생성 실험실이나 작화 레이어에서 바로 붙여넣을 수 있어요."
        : "클립보드 복사에 실패했어요.",
    );
  };

  return (
    <details
      className="rounded-lg border border-line bg-card p-2.5 [word-break:keep-all]"
      data-testid="stage-3d-foreshortening-autotag-section"
    >
      <summary className="flex min-h-11 cursor-pointer flex-wrap items-center justify-between gap-2 py-1.5 text-xs font-semibold text-fg focus-visible:outline-2 focus-visible:outline-accent">
        <span className="inline-flex items-center gap-1.5">
          <Sparkles size={14} aria-hidden="true" />
          액션 신체 원근 과장 · 3D 자동 프롬프트 태깅 · 협업 사인오프
        </span>
        <span className="text-xs font-normal text-fg-2 tabular-nums">
          {packet.signoffProgressLabelKo}
        </span>
      </summary>

      <div className="mt-2.5 flex flex-col gap-3 border-t border-line pt-2.5 text-xs">
        <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="액션 신체 원근 과장 프리셋">
          {ACTION_FORESHORTENING_PRESETS.map((preset) => {
            const active = rig.presetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={active}
                data-testid={`foreshortening-preset-${preset.id}`}
                className={`${BTN_CLS} ${active ? "border-accent bg-raised font-semibold" : ""}`}
                onClick={() => selectPreset(preset.id)}
              >
                {preset.labelKo}
              </button>
            );
          })}
        </div>

        <div className="grid gap-2 sm:grid-cols-2">
          <label className="flex flex-col gap-1">
            <span className="flex justify-between">
              <span>전경 주먹·손 원근 배율</span>
              <strong className="tabular-nums">{rig.leadFistScale.toFixed(2)}x</strong>
            </span>
            <input
              type="range"
              min={0.85}
              max={2.4}
              step={0.05}
              value={rig.leadFistScale}
              aria-label="전경 주먹·손 원근 배율"
              className="min-h-11 w-full accent-accent"
              onChange={(event) =>
                setRig((prev) => ({ ...prev, leadFistScale: Number(event.target.value) }))
              }
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="flex justify-between">
              <span>전경 다리·발차기 원근 배율</span>
              <strong className="tabular-nums">{rig.kickLegScale.toFixed(2)}x</strong>
            </span>
            <input
              type="range"
              min={0.85}
              max={2.2}
              step={0.05}
              value={rig.kickLegScale}
              aria-label="전경 다리·발차기 원근 배율"
              className="min-h-11 w-full accent-accent"
              onChange={(event) =>
                setRig((prev) => ({ ...prev, kickLegScale: Number(event.target.value) }))
              }
            />
          </label>
        </div>

        <div className="rounded-lg border border-line bg-panel p-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className="text-fg">프롬프트 난이도를 낮춘 3D 자동 태깅</strong>
            <button
              type="button"
              data-testid="copy-stage-3d-autotag-btn"
              className={BTN_CLS}
              onClick={() => void copyPromptPacket()}
            >
              <Copy size={13} aria-hidden="true" />
              자동 태깅 복사
            </button>
          </div>
          <p className="mt-1.5 text-fg-2 tabular-nums" data-testid="stage-3d-foreshortening-summary">
            {packet.foreshorteningSummaryKo}
          </p>
          <div className="mt-2 flex flex-wrap gap-1" data-testid="stage-3d-autotag-chips">
            {packet.tagsKo.map((tag) => (
              <span
                key={tag}
                className="rounded-md border border-line bg-card px-2 py-0.5 text-xs text-fg-2"
              >
                {tag}
              </span>
            ))}
          </div>
        </div>

        <fieldset className="flex flex-col gap-1.5 rounded-lg border border-line bg-panel p-2.5">
          <legend className="inline-flex items-center gap-1.5 px-1 font-semibold text-fg">
            <Users size={13} aria-hidden="true" />
            작가 · 3D 연출 · 작화 · PD 실시간 공정 확인 ({packet.signoffProgressLabelKo})
          </legend>
          <div className="grid grid-cols-2 gap-1.5">
            {COLLABORATIVE_PIPELINE_ROLES.map((role) => (
              <label
                key={role.id}
                className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-line bg-card px-2.5 py-1.5"
              >
                <input
                  type="checkbox"
                  checked={signoff[role.id]}
                  onChange={() => toggleRole(role.id)}
                />
                <span>{role.labelKo}</span>
              </label>
            ))}
          </div>
          <p className="text-fg-2" data-testid="stage-3d-handoff-readiness">
            {packet.readyForEditorHandoff
              ? "스토리·3D 구도 승인 완료 — 에디터 컷 생성 및 말풍선 식자 단계로 바로 넘길 수 있어요."
              : "스토리 작가와 3D 구도 연출 확인을 먼저 체크하면 에디터 인계 준비가 완료돼요."}
          </p>
        </fieldset>

        {notice ? (
          <p role="status" aria-live="polite" className="text-fg-2">
            {notice}
          </p>
        ) : null}
      </div>
    </details>
  );
}
