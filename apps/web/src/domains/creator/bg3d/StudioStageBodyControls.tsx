"use no memo";
import { useId, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import {
  DEFAULT_STAGE_BODY_PROPORTIONS, STAGE_BODY_PROPORTION_LIMITS, type StageBodyProportions,
} from "../contracts/studio-stage-body-proportions";
import { stageBodyTransformIssue } from "./studio-stage-body-rig";
import { editableStageCharacter, type StageCharacterPoseHost } from "./studio-stage-character-controls";
import { isStagePoseTarget } from "./studio-stage-grip-occupancy";
import { createStageModelResolver, stageWebtoonActorForHash } from "./studio-stage-model-identity";
import { evaluateBodyProportionPlan, STUDIO_STAGE_PROPORTION_PRESETS } from "./studio-stage-proportion-ik-rig";
import { StudioStageBodyPreview } from "./StudioStageBodyPreview";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";

interface Props {
  readonly h: StageCharacterPoseHost & Pick<StudioUnifiedStageHostLike,
    "open" | "effectivelyVisibleLayerIds" | "commitStageBodyProportions" | "frozenCut" | "isTransforming"
    | "renderingThumbnail" | "updateCustomModelTransform">;
  readonly busy: boolean;
  readonly onNotice?: (message: string) => void;
}

const fields = ["headScale", "shoulderRatio", "torsoRatio", "armRatio", "legRatio"] as const;
type Field = keyof StageBodyProportions;

function limit(field: Field, value: number) {
  const [min, max] = STAGE_BODY_PROPORTION_LIMITS[field];
  return Math.max(min, Math.min(max, value));
}

const presets = STUDIO_STAGE_PROPORTION_PRESETS.map(({ id, labelKo, labelEn, spec }) => ({
  id, labelKo, labelEn, heightCm: spec.heightCm,
  proportions: {
    headScale: limit("headScale", evaluateBodyProportionPlan(spec).headLocalScale),
    shoulderRatio: limit("shoulderRatio", spec.shoulderRatio),
    torsoRatio: limit("torsoRatio", spec.torsoRatio),
    armRatio: limit("armRatio", spec.armRatio),
    legRatio: limit("legRatio", spec.legRatio),
  },
}));

function readBodyTarget(h: Props["h"]) {
  if (h.open === false) return null;
  const selected = editableStageCharacter(h);
  if (!selected || !isStagePoseTarget(h, selected) || h.effectivelyVisibleLayerIds?.has(selected.id) === false) return null;
  const actor = h.getSelectedCustomModel?.() ?? selected;
  if (!actor.modelId) return null;
  const { contentHash } = createStageModelResolver(h)(actor);
  const issue = stageBodyTransformIssue(actor);
  const saved = actor.bodyProportions;
  // 같은 배치의 배역 교체·키 변경·되돌리기도 이전 조절값과 섞이지 않게 한다.
  const key = JSON.stringify([actor.id, actor.modelId, contentHash, issue, actor.scale, saved && fields.map(field => saved[field])]);
  const cache = h.selectedModelCacheEntry;
  const scale = actor.scale;
  const preview = cache && cache.record.id === actor.modelId && cache.record.contentHash === contentHash
    && cache.record.byteSize > 0 && !issue && scale
    ? { root: cache.root, hash: cache.record.contentHash, scale: scale[1] } : null;
  return { key, actorId: actor.id, actorModelId: actor.modelId, saved, contentHash, preview, issue };
}

function locked(h: Props["h"]) {
  return Boolean(h.frozenCut || h.physicsInteractionLocked || h.isTransforming
    || h.isCapturing || h.captureInFlightRef?.current || h.isRestoringScene || h.isBatchRenderingShots
    || h.isUploadingModel || h.renderingThumbnail || h.applyingTemplateId || h.deletingModelId || h.dollyZoom?.isActive());
}

export function StudioStageBodyControls(props: Props) {
  const bt = useBilingual("StudioUnifiedStageInspector");
  const id = useId();
  const panel = useRef<HTMLFieldSetElement>(null);
  const target = readBodyTarget(props.h);
  if (!target) return null;
  if (!props.h.commitStageBodyProportions || !stageWebtoonActorForHash(target.contentHash)) {
    return (
      <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
        {props.h.updateCustomModelTransform
          ? bt("이 인물의 키는 ‘신장·배치’에서 조절하세요.", "Use Height & Place to adjust this character’s height.")
          : bt("이 인물은 부위별 체형 조절을 지원하지 않아요.", "Proportion controls are unavailable for this character.")}
      </p>
    );
  }
  if (target.issue) {
    const reason = {
      parent: bt("인물을 그룹에서 꺼낸 뒤 체형을 조절하세요.", "Ungroup this character before changing proportions."),
      linked: bt("연결된 배역은 원본 인물에서 체형을 조절하세요.", "Adjust proportions on the original character."),
      tilted: bt("인물의 앞뒤·좌우 기울기를 0°로 맞춰 주세요. 바라보는 방향은 유지해도 돼요.", "Reset pitch and roll to 0°. You can keep the facing direction."),
      scale: bt("가로·세로·깊이 배율을 같은 값으로 맞춰 주세요.", "Use the same scale on all three axes."),
    }[target.issue];
    return <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">{reason}</p>;
  }
  const keepFocus = () => {
    // 적용 후 입력부가 교체되거나 취소 버튼이 비활성화돼도 장면 삭제 단축키가 바로 켜지지 않게 한다.
    if (panel.current?.contains(document.activeElement)) panel.current.focus({ preventScroll: true });
  };
  return (
    <fieldset ref={panel} tabIndex={-1} disabled={props.busy || locked(props.h)}
      className="min-w-0 space-y-2 text-xs text-fg [word-break:keep-all] focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
      aria-describedby={id + "-hint"} data-testid="stage-body-controls" data-studio-shortcut-boundary="true">
      <legend className="font-bold">{bt("체형 조절", "Body proportions")}</legend>
      <BodyEditor key={target.key} {...props} target={target} id={id} keepFocus={keepFocus} />
    </fieldset>
  );
}

interface Draft {
  readonly proportions: StageBodyProportions | null;
  readonly preset?: (typeof presets)[number];
}

/** 슬라이더는 패널 안의 값만 바꾼다. 골격 갱신과 실행 취소 기록은 적용할 때 한 번만 만든다. */
function BodyEditor({ h, busy, onNotice, target, id, keepFocus }: Props & {
  target: NonNullable<ReturnType<typeof readBodyTarget>>;
  id: string;
  keepFocus: () => void;
}) {
  const bt = useBilingual("StudioUnifiedStageInspector");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [failed, setFailed] = useState(false);
  const initial = target.saved ?? DEFAULT_STAGE_BODY_PROPORTIONS;
  const values = draft ? draft.proportions ?? DEFAULT_STAGE_BODY_PROPORTIONS : initial;
  const names = {
    headScale: bt("머리 크기", "Head size"), shoulderRatio: bt("어깨 너비", "Shoulder width"),
    torsoRatio: bt("상체 길이", "Torso length"), armRatio: bt("팔 길이", "Arm length"),
    legRatio: bt("다리 길이", "Leg length"),
  };
  const update = (next: Draft | null) => {
    setDraft(next);
    setFailed(false);
  };
  const change = (field: Field, percent: number) => {
    if (!Number.isFinite(percent)) return;
    const proportions = { ...values, [field]: limit(field, Math.round(percent * 10) / 1000) };
    // 직접 수정하면 프리셋의 목표 키는 빼고 다른 부위의 정밀한 저장값은 유지한다.
    update(fields.every(key => proportions[key] === initial[key]) ? null : { proportions });
  };
  const apply = () => {
    if (!draft || busy) return;
    if (locked(h) || readBodyTarget(h)?.key !== target.key || !h.commitStageBodyProportions?.({
      actorId: target.actorId, actorModelId: target.actorModelId, proportions: draft.proportions,
      ...(draft.preset ? { heightMeters: draft.preset.heightCm / 100 } : {}),
    })) {
      setFailed(true);
      return;
    }
    keepFocus();
    update(null);
    onNotice?.(draft.proportions ? bt("체형을 적용했어요.", "Body changes applied.") : bt("기본 체형으로 되돌렸어요.", "Original proportions restored."));
  };
  const button = "min-h-11 min-w-11 rounded-lg border border-line bg-card px-1.5 font-semibold text-fg hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50";
  return (
    <>
      <div className="grid grid-cols-2 gap-1.5">
        {presets.map(preset => (
          <button key={preset.id} type="button" data-testid={`unified-proportion-preset-${preset.id}`}
            aria-pressed={draft?.preset === preset} onClick={() => update({ preset, proportions: preset.proportions })}
            className={button + " flex flex-wrap items-center justify-between gap-x-1 py-1 aria-pressed:border-accent aria-pressed:bg-accent-soft"}>
            <span>{bt(preset.labelKo, preset.labelEn)}</span>
            <span className="whitespace-nowrap font-medium tabular-nums text-fg-2">{preset.heightCm} cm</span>
          </button>
        ))}
      </div>
      <p id={id + "-hint"} className="leading-relaxed text-fg-2">
        {bt("프리셋은 키도 바꿔요. 직접 조절하면 현재 키를 유지해요.", "Presets include height. Sliders keep your current height.")}
      </p>
      {target.preview && <StudioStageBodyPreview {...target.preview} current={initial}
        draft={draft ? values : undefined} heightCm={draft?.preset?.heightCm} />}
      <div className="divide-y divide-line">
        {fields.map(field => {
          const [min, max] = STAGE_BODY_PROPORTION_LIMITS[field];
          const value = Math.round(values[field] * 1000) / 10;
          const control = id + "-" + field;
          return (
            <div key={field} className="grid grid-cols-[minmax(0,6rem)_minmax(2.75rem,1fr)_3.5rem] items-center gap-x-1">
              <label className="flex min-h-11 items-center font-medium" htmlFor={control}>{names[field]}</label>
              <input id={control} type="range" min={Math.round(min * 100)} max={Math.round(max * 100)} step={0.1}
                className="min-h-11 w-full min-w-0 accent-accent focus-visible:outline-accent"
                value={value} aria-valuetext={value + "%"} onChange={e => change(field, e.currentTarget.valueAsNumber)} />
              <span className="text-right font-semibold tabular-nums" aria-hidden>{value}%</span>
            </div>
          );
        })}
      </div>
      <div className="grid grid-cols-[1.3fr_1fr_1fr] gap-1.5">
        <button type="button" className={button} disabled={!target.saved && !draft} aria-pressed={draft?.proportions === null}
          onClick={() => {
            if (!target.saved) keepFocus();
            update(target.saved ? { proportions: null } : null);
          }}>{bt("기본 체형", "Original")}</button>
        <button type="button" className={button} disabled={!draft} onClick={() => { keepFocus(); update(null); }}>{bt("취소", "Cancel")}</button>
        <button type="button" className={cn(button, "border-accent bg-accent-soft")} disabled={!draft}
          data-testid="stage-body-apply" onClick={apply}>{bt("체형 적용", "Apply")}</button>
      </div>
      {failed && <p role="alert" className="leading-relaxed text-fg">
        {bt("적용하지 못했어요. 배역과 소품의 잠금을 확인하세요. 앉아 있거나 손을 맞댄 경우 먼저 자세를 바꿔 보세요.", "Check the character and prop locks. If seated or touching hands, try another pose first.")}
      </p>}
    </>
  );
}
