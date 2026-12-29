import { useId, useState, type ReactNode } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { CustomModelPoseUpdateInput } from "./studio-bg3d-custom-model-updaters";
import type { StudioBg3dPoseLayer } from "./studio-bg3d-scene-document";
import type { stageProtectedPoseReset } from "./studio-stage-grip-occupancy";

interface Props {
  readonly pose?: StudioBg3dPoseLayer;
  readonly initial: StudioBg3dPoseLayer;
  readonly gripping: boolean;
  readonly protectedReset?: ReturnType<typeof stageProtectedPoseReset>;
  readonly jointCount: number;
  readonly onChange: (next: CustomModelPoseUpdateInput) => boolean;
  readonly children: ReactNode;
}

/** 손 소품에는 활성화된 포즈가 필요하다. 반대편 손과 몸의 관절은 계속 편집할 수 있다. */
export function StudioStagePoseLayer({ pose, initial, gripping, protectedReset, jointCount, onChange, children }: Props) {
  const bt = useBilingual("StudioStagePoseLayer");
  const hint = useId();
  const resetHint = useId();
  const [rejected, setRejected] = useState<{ pose: StudioBg3dPoseLayer; limited: boolean }>();
  const failed = rejected && rejected.pose === pose && rejected.limited === Boolean(protectedReset);
  const resetUnavailable = protectedReset && !protectedReset.canReset;
  const resetLabel = () => {
    if (!protectedReset) return gripping ? bt("쥔 손 외 자세 초기화", "Reset pose except grip") : bt("전체 포즈 초기화", "Reset entire pose");
    if (protectedReset.freeSide === "left") return bt("고개와 왼팔 초기화", "Reset head and left arm");
    if (protectedReset.freeSide === "right") return bt("고개와 오른팔 초기화", "Reset head and right arm");
    return bt("고개 초기화", "Reset head");
  };
  const describedBy = gripping ? hint : undefined;
  const label = "inline-flex min-h-11 items-center gap-2 text-xs font-semibold text-fg";
  return (
    <section className="space-y-2 rounded-xl border border-line bg-card/55 p-2.5 [word-break:keep-all]">
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <label className={label}>
          <input type="checkbox" disabled={gripping || !jointCount} aria-describedby={describedBy}
            checked={Boolean(pose)} onChange={event => onChange(event.currentTarget.checked ? { ...initial } : null)} />
          {bt("비파괴 포즈 레이어", "Non-destructive pose layer")}
        </label>
        <span className="text-xs tabular-nums text-fg-2">{bt(`${jointCount}개 조인트`, `${jointCount} joints`)}</span>
      </div>
      {gripping && (
        <p id={hint} className="text-xs leading-relaxed text-fg-2">
          {bt("쥔 손을 유지하면서 다른 관절을 조절할 수 있어요. 레이어를 끄거나 강도를 바꾸려면 손에 든 소품을 모두 분리하세요.",
            "Edit other joints while keeping the grip. Detach all handheld props to turn off the layer or change its strength.")}
        </p>
      )}
      {pose && jointCount > 0 ? (
        <div className="space-y-2 border-t border-line/70 pt-2">
          {children}
          <label className="grid min-h-11 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 text-xs text-fg-2">
            {bt("강도", "Strength")}
            <input type="range" min="0" max="1" step="0.01" value={pose.weight}
              aria-label={bt("포즈 강도", "Pose strength")} aria-describedby={describedBy} disabled={gripping}
              className="h-11 min-w-0 w-full accent-accent disabled:opacity-60"
              onChange={event => {
                const weight = event.currentTarget.valueAsNumber;
                onChange(current => ({ ...current, weight }));
              }} />
            <span className="min-w-9 text-right tabular-nums">{Math.round(pose.weight * 100)}%</span>
          </label>
          <div className="flex flex-wrap items-center justify-between gap-x-2">
            <label className={label}>
              <input type="checkbox" checked={pose.enabled} disabled={gripping} aria-describedby={describedBy}
                onChange={event => {
                  const enabled = event.currentTarget.checked;
                  onChange(current => ({ ...current, enabled }));
                }} />
              {bt("레이어 적용", "Apply layer")}
            </label>
            <button type="button" className="min-h-11 rounded-lg border border-line bg-panel px-2 text-xs font-semibold text-fg hover:bg-raised disabled:opacity-60"
              disabled={resetUnavailable} aria-describedby={protectedReset || failed ? resetHint : undefined}
              onClick={() => {
                const applied = onChange(protectedReset?.update ?? { ...initial });
                setRejected(applied === false ? { pose, limited: Boolean(protectedReset) } : undefined);
              }}>
              {resetLabel()}
            </button>
          </div>
          {(protectedReset || failed) && (
            <p id={resetHint} role="status" className="text-xs leading-relaxed text-fg-2">
              {failed ? bt("자세를 초기화하지 못했어요. 배역과 소품 상태를 확인한 뒤 다시 시도하세요.",
                "Couldn’t reset the pose. Check the character and props, then try again.")
                : bt("잠그거나 숨긴 소품이 있어요. 다른 관절도 초기화하려면 소품의 잠금을 풀고 표시하세요.",
                  "A held prop is locked or hidden. Unlock and show it to reset the other joints.")}
              {resetUnavailable && <span className="block">{bt("지금 초기화할 관절이 없어요.", "No joints are available to reset.")}</span>}
            </p>
          )}
          {!gripping && <p className="text-xs leading-relaxed text-fg-2">
            {bt("기본 자세나 애니메이션에 관절 회전을 더해요. 원본 골격과 동작은 유지돼요.",
              "Joint rotations are added to the base pose or animation. The original rig and motion stay intact.")}
          </p>}
        </div>
      ) : (
        <p className="text-xs leading-relaxed text-fg-2">
          {jointCount ? bt("켜면 관절 회전과 강도를 이 배역에 저장해요.", "Enable to save rotations and strength for this actor.")
            : bt("이 모델에는 편집할 수 있는 관절이 없어요.", "This model has no editable joints.")}
        </p>
      )}
    </section>
  );
}
