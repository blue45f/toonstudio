"use no memo";
import { Check, ImagePlus } from "lucide-react";
import { lazy, Suspense, useId, useMemo, useRef, useState } from "react";

import { STAGE_FACE_CHANNELS } from "./studio-stage-face-binding";
import { WEBTOON_STAGE_FOLDER } from "./studio-stage-illustrated-models";
import { stageWebtoonActorForHash } from "./studio-stage-model-identity";
import { cn } from "@/shared/lib/utils";
import { useStageToolAnchor } from "./useStageToolAnchor";
import { useStageCharacterSlider } from "./useStageCharacterSlider";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { applyStageFaceWeights, resolveStageFaceSupport, type StageFaceHost } from "./studio-stage-character-controls";
import type { StageMorphTargetLike } from "./studio-unified-stage-inspector-types";

const StagePictureExpression = lazy(() => import("./StudioStagePictureExpression"));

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
  const slider = useStageCharacterSlider(actor?.id, h.finishStageFaceGesture, actor?.modelId);
  const [unavailable, setUnavailable] = useState<string>();
  const [opened, setOpened] = useState(false);
  const header = useRef<HTMLElement>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const support = useMemo(() => resolveStageFaceSupport(targets, hash), [targets, hash]);
  if (!actor || !h.updateCustomModelMorph || !support.keys.size) return null;
  const name = stageWebtoonActorForHash(hash);
  const count = support.presets.length;
  const sheet = name && `${WEBTOON_STAGE_FOLDER}/expressions/${name}.webp`;
  const illustrated = sheet && sheet !== unavailable && (count === 3 || count === 4)
    && targets.length === (count === 4 ? 4 : 2)
    && targets.every(({ key, name }, i) => key === "mesh-0:target-" + i && name === STAGE_FACE_CHANNELS[i]);
  const active = new Map((actor.morph?.enabled && actor.morph.weight > 0 ? actor.morph.targets : [])
    .filter(item => support.keys.has(item.targetKey) && item.weightOffset !== 0)
    .map(item => [item.targetKey, item.weightOffset]));
  const apply = (keys: ReadonlySet<string>, weights: readonly { key: string; weight: number }[], drag = false) => {
    if (busy || actor.modelId !== h.selectedCustomModel?.modelId || !applyStageFaceWeights(h, actor.id, keys, weights, drag)) {
      (onNotice ?? setNotice)(bt("표정이 바뀌지 않았어요. 현재 값과 잠금을 확인해 주세요.", "Expression unchanged. Check its current value and lock."));
      return false;
    }
    setNotice(null);
    onChange?.();
    return true;
  };
  return (
    <div {...anchor} tabIndex={-1} className="space-y-2 border-t border-line pt-3" data-testid="unified-face-controls" role="group" aria-labelledby={uid}>
      <h4 className="text-xs font-semibold text-fg-2" id={uid}>{bt("얼굴 표정", "Facial expressions")}</h4>
      <div className={cn("grid gap-1.5", illustrated
        ? count === 4 ? "grid-cols-4" : "grid-cols-3"
        : "grid-cols-2 @[420px]:grid-cols-3")}>
        {support.presets.map(({ preset, weights }, slot) => {
          const selected = active.size === weights.length && weights.every(({ key, weight }) => active.get(key) === weight);
          return (
            <button
              key={preset.id}
              type="button"
              disabled={busy}
              aria-pressed={selected}
              onClick={() => apply(support.keys, weights)}
              className={cn("min-h-11 min-w-11 rounded-lg border border-line bg-card text-xs font-semibold text-fg-2 hover:bg-raised aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-fg disabled:opacity-45 [word-break:keep-all]",
                illustrated ? "flex flex-col items-center justify-center gap-1 p-1 pb-1.5" : "px-2.5")}
            >
              {illustrated && (
                <span aria-hidden className="relative block aspect-square w-full max-w-[88px] overflow-hidden rounded-md bg-raised">
                  <img src={sheet} alt="" width={count * 160} height={160} loading="lazy" decoding="async" draggable={false}
                    className="pointer-events-none absolute top-0 h-full max-w-none"
                    style={{ width: `${count * 100}%`, left: `${-100 * slot}%` }} onError={() => setUnavailable(sheet)} />
                  {selected && (
                    <span className="absolute bottom-0.5 right-0.5 grid size-4 place-items-center rounded-full bg-accent text-on-accent">
                      <Check size={12} strokeWidth={3} />
                    </span>
                  )}
                </span>
              )}
              {bt(preset.labelKo, preset.labelEn)}
            </button>
          );
        })}
      </div>
      {support.fields.length > 0 && <details data-testid="stage-picture-expression" data-studio-shortcut-boundary="true"
        data-studio-escape-scope={opened ? "true" : undefined}
        className="min-w-0 rounded-lg border border-line bg-card text-xs text-fg [word-break:keep-all]"
        onToggle={event => {
          if (event.target === event.currentTarget) setOpened(event.currentTarget.open);
        }}
        onKeyDown={event => {
          if (!opened || event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing) return;
          event.preventDefault();
          event.stopPropagation();
          event.currentTarget.open = false;
          setOpened(false);
          header.current?.focus();
        }}>
        <summary ref={header} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-2.5 font-bold hover:bg-raised focus-visible:outline-accent">
          <ImagePlus size={15} aria-hidden className="text-accent" />
          {bt("그림에서 표정만 가져오기", "Get just the expression from artwork")}
        </summary>
        {opened && <Suspense fallback={<p role="status" className="px-3 pb-3">{bt("그림 도구 여는 중…", "Opening image tools…")}</p>}>
          <StagePictureExpression h={h} busy={busy} hash={hash} fields={support.fields} apply={apply}
            done={() => {
              const disclosure = header.current?.closest("details");
              if (disclosure) disclosure.open = false;
              setOpened(false);
              header.current?.focus({ preventScroll: true });
              (onNotice ?? setNotice)(bt("선택한 부위에만 표정을 적용했어요.", "Applied the expression to the chosen features."));
            }} />
        </Suspense>}
      </details>}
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
                    step={0.01}
                    data-testid={`unified-expr-slider-${field}`}
                    disabled={busy}
                    value={value}
                    aria-valuetext={Math.round(value * 100) + "%"}
                    {...slider((next, dragging) => {
                      const keys = next === 0 ? [] : next > 0 ? positive : negative;
                      apply(new Set([...positive, ...negative]), keys.map(key => ({ key, weight: Math.abs(next) })), dragging);
                    })}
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
