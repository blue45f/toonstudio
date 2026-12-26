"use no memo";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { useStageToolAnchor } from "./useStageToolAnchor";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { applyStageFaceWeights, resolveStageFaceSupport, type StageFaceHost } from "./studio-stage-character-controls";
import type { StageMorphTargetLike } from "./studio-unified-stage-inspector-types";

interface Props {
  readonly h: StageFaceHost;
  readonly hash?: string | null;
  readonly busy: boolean;
  readonly targets: readonly StageMorphTargetLike[];
  readonly onChange?: () => void;
  readonly onNotice?: (message: string) => void;
}

/** 표정과 좌우 부위의 값은 이 인물의 원고 상태에서 읽는다. 다른 인물을 선택하거나 되돌리면 함께 바뀐다. */
export function StudioStageFaceControls({ h, hash, busy, targets, onNotice, onChange }: Props) {
  const uid = useId();
  const anchor = useStageToolAnchor("face");
  const bt = useBilingual("StudioUnifiedStageInspector");
  const actor = h.selectedCustomModel;
  const actorId = actor?.id;
  const dragging = useRef(false);
  const completeGesture = useRef(h.finishStageFaceGesture);
  useEffect(() => { completeGesture.current = h.finishStageFaceGesture; }, [h.finishStageFaceGesture]);
  const [notice, setNotice] = useState<string | null>(null);
  const support = useMemo(() => resolveStageFaceSupport(targets, hash), [targets, hash]);
  useEffect(() => () => {
    if (dragging.current && actorId) completeGesture.current?.(actorId);
    dragging.current = false;
  }, [actorId]);
  if (!actor || !h.updateCustomModelMorph || !support.keys.size) return null;
  const active = new Map((actor.morph?.enabled && actor.morph.weight > 0 ? actor.morph.targets : [])
    .filter(item => support.keys.has(item.targetKey) && item.weightOffset !== 0)
    .map(item => [item.targetKey, item.weightOffset]));
  const finish = () => {
    if (!dragging.current) return;
    dragging.current = false;
    h.finishStageFaceGesture?.(actor.id);
  };
  const apply = (keys: ReadonlySet<string>, weights: readonly { key: string; weight: number }[], drag = false) => {
    if (busy || actor.modelId !== h.selectedCustomModel?.modelId || !applyStageFaceWeights(h, actor.id, keys, weights, drag)) {
      (onNotice ?? setNotice)(bt("표정이 바뀌지 않았어요. 현재 값과 잠금을 확인해 주세요.", "Expression unchanged. Check its current value and lock."));
    } else {
      setNotice(null);
      onChange?.();
    }
  };
  return (
    <div {...anchor} tabIndex={-1} className="space-y-2 border-t border-line pt-3" data-testid="unified-face-controls" role="group" aria-labelledby={uid}>
      <h4 className="text-xs font-semibold text-fg-2" id={uid}>{bt("얼굴 표정", "Facial expressions")}</h4>
      <div className="grid grid-cols-2 gap-1.5 @[420px]:grid-cols-3">
        {support.presets.map(({ preset, weights }) => (
          <button
            key={preset.id}
            type="button"
            disabled={busy}
            aria-pressed={active.size === weights.length && weights.every(({ key, weight }) => active.get(key) === weight)}
            onClick={() => apply(support.keys, weights)}
            className="min-h-11 min-w-11 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 hover:bg-raised aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-fg disabled:opacity-45 [word-break:keep-all]"
          >
            {bt(preset.labelKo, preset.labelEn)}
          </button>
        ))}
      </div>
      {support.fields.length > 0 ? (
        <details data-testid="unified-asymmetric-expression-details" className="rounded-lg border border-line bg-card">
          <summary className="flex min-h-11 cursor-pointer items-center px-2.5 text-xs font-semibold text-fg-2 hover:text-fg [word-break:keep-all]">
            {bt("부위별 표정 조절", "Adjust facial features")}
          </summary>
          <div className="space-y-2 border-t border-line p-2.5">
            {support.fields.map(({ field, ko, en, positive, negative }) => {
              const id = `${uid}-expr-${field}`;
              const corners = field === "mouth" && positive.length > 0 && negative.length > 0;
              const value = Math.max(0, ...positive.map(key => active.get(key) ?? 0))
                - Math.max(0, ...negative.map(key => active.get(key) ?? 0));
              return (
                <div key={field} className="text-xs text-fg-2">
                  <label htmlFor={id} className="flex justify-between">
                    <span>{bt(ko, en)}</span>
                    <span className="font-semibold tabular-nums">{Math.round(value * 100)}%</span>
                  </label>
                  <input
                    id={id}
                    type="range"
                    min={negative.length ? -1 : 0}
                    max={positive.length ? 1 : 0}
                    step={0.05}
                    data-testid={`unified-expr-slider-${field}`}
                    disabled={busy}
                    value={value}
                    aria-valuetext={Math.round(value * 100) + "%"}
                    onPointerDown={(event) => {
                      if (!h.finishStageFaceGesture || event.button !== 0) return;
                      event.currentTarget.setPointerCapture?.(event.pointerId);
                      dragging.current = true;
                    }}
                    onPointerUp={finish}
                    onPointerCancel={finish}
                    onLostPointerCapture={finish}
                    onBlur={finish}
                    onChange={(event) => {
                      const next = Number(event.currentTarget.value);
                      const keys = next === 0 ? [] : next > 0 ? positive : negative;
                      apply(new Set([...positive, ...negative]), keys.map(key => ({ key, weight: Math.abs(next) })), dragging.current);
                    }}
                    className="min-h-11 w-full accent-accent"
                  />
                  {corners || field === "innerBrow" ? <div aria-hidden="true" className="flex justify-between text-fg-2">
                    <span>{negative.length ? bt("내리기", "Lower") : bt("기본", "Rest")}</span>
                    <span>{positive.length ? bt("올리기", "Lift") : bt("기본", "Rest")}</span>
                  </div> : null}
                </div>
              );
            })}
          </div>
        </details>
      ) : null}
      {notice && <p role="status" className="text-xs text-fg-2 [word-break:keep-all]">{notice}</p>}
    </div>
  );
}
