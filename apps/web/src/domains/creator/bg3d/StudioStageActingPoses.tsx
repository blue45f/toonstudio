import { Check } from "lucide-react";
import { useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import { stageWebtoonActorForHash } from "./studio-stage-model-identity";
import { STAGE_POSE_TILES as tiles, type useStageActingPoses } from "./useStageActingPoses";
import type { StudioStageActingPosePreset } from "./studio-stage-pose-presets";
import { WEBTOON_STAGE_FOLDER } from "./studio-stage-illustrated-models";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";

type Actor = NonNullable<StudioUnifiedStageHostLike["selectedCustomModel"]>;
type Overrides = Props["choices"][number]["overrides"];
interface Props {
  readonly actor: Actor;
  readonly hash?: string | null;
  readonly models: StudioUnifiedStageHostLike["customModels"];
  readonly choices: ReturnType<typeof useStageActingPoses>;
  readonly disabled: boolean;
  readonly onApply: (preset: StudioStageActingPosePreset, overrides: Overrides) => void;
}

function readBodyRotations(actor: Actor, models: Props["models"]) {
  if (!actor.pose?.enabled || actor.pose.weight <= 0) return null;
  const offsets = new Map(actor.pose.joints.map(joint => [joint.jointKey, joint.rotationOffset]));
  // 소품을 잡은 팔은 현재 회전 대신 손을 놓았을 때로 남겨 둔 기본 자세를 비교한다.
  for (const node of models ?? []) {
    if (node.parentId !== actor.id || !node.handGrip?.before) continue;
    for (const joint of node.handGrip.before) offsets.set(joint.jointKey, joint.rotationOffset);
  }
  return offsets;
}

export function StudioStageActingPoses({ actor, hash, models, choices, disabled, onApply }: Props) {
  const bt = useBilingual("StudioUnifiedStageInspector");
  const [failed, setFailed] = useState<string>();
  const name = stageWebtoonActorForHash(hash);
  const sheet = name && failed !== name && choices.every(({ index }) => index >= 0)
    ? `${WEBTOON_STAGE_FOLDER}/poses/${name}.webp` : null;
  const offsets = readBodyRotations(actor, models);
  return (
    <div className={cn("grid gap-1.5", sheet ? "grid-cols-4" : "grid-cols-2")}>
      {choices.map(({ preset, overrides, index }) => {
        const pressed = !!offsets && overrides.every(({ jointKey, rotation }) => {
          const actual = offsets.get(jointKey);
          // q와 -q는 같은 회전이다.
          return actual && (actual.every((v, axis) => Math.abs(v - rotation[axis]) < 1e-5)
            || actual.every((v, axis) => Math.abs(v + rotation[axis]) < 1e-5));
        });
        const label = bt(preset.labelKo, preset.labelEn);
        const short = sheet ? bt(tiles[index][1], tiles[index][2]) : label;
        return (
          <button
            key={preset.id}
            type="button"
            disabled={disabled}
            aria-pressed={pressed}
            aria-label={label.includes(short) ? label : short + " · " + label}
            title={bt(preset.summaryKo, preset.summaryEn)}
            data-testid={`unified-pose-preset-${preset.id}`}
            onClick={() => onApply(preset, overrides)}
            className={cn(
              "relative min-h-11 min-w-0 rounded-lg border text-xs font-semibold text-fg transition-colors [word-break:keep-all] disabled:opacity-60",
              sheet ? "space-y-0.5 px-1 py-0.5 text-center sm:space-y-1 sm:py-1" : "px-2.5 py-1.5 text-left",
              pressed ? "border-accent bg-accent-soft ring-1 ring-inset ring-accent" : "border-line bg-card hover:border-accent/60 hover:bg-raised",
            )}
          >
            {sheet ? <span aria-hidden className="block rounded-md bg-accent-soft bg-gradient-to-b from-on-scrim to-on-scrim/70">
              <span className="relative mx-auto block aspect-[20/27] w-full max-w-[34px] overflow-hidden sm:max-w-[52px]">
                <img
                  alt="" src={sheet} width={960} height={162} draggable={false}
                  className="pointer-events-none absolute top-0 h-full max-w-none"
                  style={{ width: `${tiles.length * 100}%`, left: `${-100 * index}%` }}
                  onError={() => setFailed(name)}
                />
              </span>
              {pressed && <Check size={16} strokeWidth={3} className="absolute right-1 top-1 rounded-full bg-card p-0.5 text-fg" />}
            </span> : null}
            <span className="block">{short}</span>
          </button>
        );
      })}
    </div>
  );
}
