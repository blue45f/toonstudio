"use no memo";

import { useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useApp } from "@/shared/lib/store";
import type { StagePictureFace, StagePictureFaceValues } from "../reverse-kit/stage-picture-faces";
import { editableStageCharacter, type StageFaceHost } from "./studio-stage-character-controls";
import { planStagePictureExpression, type StageExpressionPart, type StageFaceFields } from "./studio-stage-picture-expression";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";
import { useStagePictureReference } from "./useStagePictureReference";

type Host = StageFaceHost & Pick<StudioUnifiedStageHostLike,
  "open" | "cutWorkId" | "cutDocumentKey" | "frozenCut" | "placementActive" | "isTransforming" | "renderingThumbnail" | "immersiveSceneActive"
>;
interface Props {
  readonly h: Host;
  readonly busy: boolean;
  readonly hash?: string | null;
  readonly fields: StageFaceFields;
  readonly apply: (keys: ReadonlySet<string>, weights: readonly { key: string; weight: number }[]) => boolean;
  readonly done: () => void;
}

const button = "inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg hover:bg-raised focus-visible:outline-accent disabled:opacity-60";
const features = [
  { id: "mouth", ko: "입", en: "Mouth" },
  { id: "brows", ko: "눈썹", en: "Brows" },
  { id: "eyes", ko: "눈", en: "Eyes" },
] as const;
const all = new Set<StageExpressionPart>(features.map(part => part.id));

function subject(h: Host, hash: Props["hash"], fields: StageFaceFields) {
  const actor = editableStageCharacter(h);
  if (!actor || h.open === false || !h.updateCustomModelMorph) return null;
  const current = h.getSelectedCustomModel?.() ?? actor;
  const liveMorph = current && "morph" in current ? current.morph : actor.morph;
  return JSON.stringify([h.cutWorkId, h.cutDocumentKey, actor.id, actor.modelId, actor.linkedSourceId, hash,
    actor.name, liveMorph, fields.map(item => [item.field, item.positive, item.negative])]);
}

function ExpressionSketch({ values }: { readonly values: StagePictureFaceValues }) {
  // 캐릭터의 왼눈은 정면에서 보는 작가의 오른쪽에 그린다.
  const { jaw = 0, mouth = 0, innerBrow = 0 } = values;
  const lift = 68 - mouth * 9;
  const arch = 69 + mouth * 7;
  return <svg viewBox="0 0 100 100" className="size-20 shrink-0 text-fg" fill="none" stroke="currentColor" strokeWidth="3"
    strokeLinecap="round" aria-hidden>
    <path d="M 10 42 Q 10 6 50 6 Q 90 6 90 42 C 90 69 68 92 50 94 C 32 92 10 69 10 42Z" strokeWidth="2" opacity=".42" />
    {[true, false].map(left => {
      const eye = (left ? values.leftEye : values.rightEye) ?? 0;
      const brow = (left ? values.leftEyebrow : values.rightEyebrow) ?? innerBrow;
      return <g key={left ? "l" : "r"} transform={left ? "translate(100,0) scale(-1,1)" : undefined}>
        <path d={`M 22 ${33 - brow * 6} Q 31 ${28 - brow * 8} 41 ${34 - innerBrow * 10}`} />
        <path d={`M 22 48 Q 32 ${34 + 20 * eye} 42 48`} />
        <ellipse cx="32" cy="47" rx="4" ry={6 * (1 - eye)} fill="currentColor" stroke="none" />
      </g>;
    })}
    <path d={`M 34 ${lift} Q 50 ${arch - jaw * 11} 66 ${lift} Q 50 ${arch + jaw * 17} 34 ${lift}Z`} />
  </svg>;
}

export default function StudioStagePictureExpression(props: Props) {
  const owner = useApp(state => state.userId);
  const generation = useApp(state => state.authGeneration);
  const target = subject(props.h, props.hash, props.fields);
  const bt = useBilingual("StudioStagePicturePose");
  if (!target) return <p className="px-3 pb-3" role="status">
    {bt("잠기지 않은 인물 한 명을 골라 주세요.", "Choose one unlocked actor.")}
  </p>;
  return <FaceSession {...props} key={JSON.stringify([owner, generation, target])}
    validTarget={() => owner === useApp.getState().userId && generation === useApp.getState().authGeneration
      && target === subject(props.h, props.hash, props.fields)} />;
}

function FaceSession({ h, fields, busy, apply, done, validTarget }: Props & { readonly validTarget: () => boolean }) {
  const bt = useBilingual("StudioStagePicturePose");
  const [parts, setParts] = useState(all);
  const [strength, setStrength] = useState(100);
  const id = h.selectedCustomModel?.id;
  const disabled = Boolean(!id || busy || h.frozenCut || h.isCapturing || h.captureInFlightRef?.current
    || h.isTransforming || h.renderingThumbnail || h.placementActive || h.immersiveSceneActive
    || h.isRestoringScene || h.isBatchRenderingShots || h.isUploadingModel || h.applyingTemplateId || h.deletingModelId
    || h.physicsInteractionLocked || h.dollyZoom?.isActive()
    || id && (h.failedCloneIds?.has(id) || h.readyCloneIds?.has(id) === false));
  const picture = useStagePictureReference<StagePictureFace>({
    mode: "face", disabled, button, validTarget: () => !disabled && validTarget(),
    resetPreview: () => { setStrength(100); setParts(all); },
    usable: item => planStagePictureExpression(fields, item.values, all, 1).available.size > 0,
    analyze: async (source, image, confirmed, signal) => {
      const { readStagePictureFaces } = await import("../reverse-kit/stage-picture-faces");
      signal.throwIfAborted();
      return readStagePictureFaces(source, image, confirmed, signal);
    },
  });
  const plan = picture.take && planStagePictureExpression(fields, picture.take.values, parts, strength / 100);
  function commit() {
    if (disabled || !plan || !plan.keys.size) return;
    if (!picture.current()) return picture.clear("changed");
    if (apply(plan.keys, plan.weights)) {
      picture.clear();
      done();
    }
  }
  return <div className="space-y-2 px-2.5 pb-2.5 leading-5">
    {!picture.source && <p className="text-fg-2">
      {bt("얼굴만 그린 컷도 괜찮아요. 시선과 몸, 손은 그대로 둡니다.", "A close-up is enough. Gaze, body and hands stay in place.")}
    </p>}
    {picture.controls}
    {plan && <>
      <div className="flex items-center gap-2 rounded-lg bg-raised p-2">
        <ExpressionSketch values={plan.preview} />
        <div className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
          <span ref={picture.preview} tabIndex={-1} className="block font-bold focus-visible:outline-accent">
            {picture.sourceNumber && bt(`${picture.sourceNumber}번 표정 · `, `Face #${picture.sourceNumber} · `)}
            {h.selectedCustomModel?.name || id}
          </span>
          <p className="text-fg-2">{!plan.weights.length && plan.keys.size
            ? bt("고른 부위가 기본 표정으로 돌아가요.", "The chosen features will return to rest.")
            : bt("표정 예시예요. 이 인물이 표현할 수 있는 부위만 골라요.", "Expression sketch. Only supported features are available.")}</p>
        </div>
      </div>
      <div role="group" aria-label={bt("표정을 옮길 부위", "Expression features")} className="flex flex-wrap gap-1">
        {features.filter(part => plan.available.has(part.id)).map(part => (
          <button key={part.id} type="button" aria-pressed={parts.has(part.id)} disabled={disabled}
            className={button + " flex-1 aria-pressed:border-accent aria-pressed:bg-accent-soft"}
            onClick={() => setParts(previous => {
              const next = new Set(previous);
              if (next.has(part.id)) next.delete(part.id);
              else next.add(part.id);
              return next;
            })}>{bt(part.ko, part.en)}</button>
        ))}
      </div>
      <label className="block">
        <span className="flex justify-between"><span>{bt("표정 강도", "Expression intensity")}</span><span>{strength}%</span></span>
        <input type="range" aria-label={bt("표정 강도", "Expression intensity")} aria-valuetext={strength + "%"}
          className="min-h-11 w-full accent-accent" disabled={disabled || !plan.keys.size}
          value={strength} min={25} max={150} step={5} onChange={event => setStrength(event.currentTarget.valueAsNumber)} />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={button} onClick={picture.dismiss}>{bt("취소", "Cancel")}</button>
        <button type="button" disabled={!plan.keys.size || disabled} onClick={commit}
          className={button + " flex-1 border-accent bg-accent-soft"}>{bt("이 표정 적용", "Apply expression")}</button>
      </div>
    </>}
  </div>;
}
