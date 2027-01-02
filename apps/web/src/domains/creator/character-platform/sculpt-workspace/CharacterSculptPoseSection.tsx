/** 원고에 기록할 포즈를 다듬고 새 장면에 함께 설 상대역을 고른다. */
import { ChevronRight, RotateCcw } from "lucide-react";
import { Suspense, useEffect, useId, useRef, useState } from "react";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";

import { CharacterSavedPoses } from "./CharacterSavedPoses";
import { CharacterPrecisionRange } from "./CharacterPrecisionRange";
import { CharacterPoseIntensityControl } from "./CharacterPoseIntensityControl";
import { computeCharacterBodyMetrics } from "./character-camera-optics-metrics";
import { CharacterCastSetup } from "./CharacterCastSetup";
import { InspectorSection as Section } from "./CharacterSculptInspectorParts";
import { pushCharacterShaperKeyLayer } from "./character-sculpt-ui-model";

import type { CharacterShaperInspectorProps } from "./character-sculpt-ui-contract";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { cn } from "@/shared/lib/utils";

const ROW_BUTTON = cn(
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-card px-3 text-xs font-semibold text-fg-2 [word-break:keep-all]",
  "transition-colors duration-150 hover:bg-raised hover:text-fg disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none",
  STUDIO_FOCUS_RING,
);

const FurniturePlacement = lazyRetry(() => import("./CharacterFurniturePlacement"), "CharacterFurniturePlacement");

/** 원고에서 현재 주연 한 명만 배치할 때 연다. 다른 원고와 모델에 선택을 넘기지 않는다. */
export function CharacterFurnitureSection({ h, binding, locked }: {
  readonly h: CharacterShaperInspectorProps["h"];
  readonly binding: Pick<CharacterShaperInspectorProps["binding"], "busyReason" | "compareActive" | "previewEntryId">;
  readonly locked: boolean;
}) {
  const bt = useBilingual("CharacterFurniturePlacement");
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const section = useRef<HTMLElement>(null);
  const [open, setOpen] = useState<{ owner?: object; model: string } | null>(null);
  const setup = h.castSetup;
  const model = h.activeModelId;
  const onPlace = h.onPlaceWithProp;
  const enabled = setup && model && onPlace && !setup.state.enabled && !h.returningToStage && h.status === "ready"
    && !h.vrmCreativeReadOnly && !h.isCapturing && !locked && !binding.busyReason
    && !binding.compareActive && !binding.previewEntryId && h.vrm?.scene && setup.state.leadModelId === model;
  const expanded = Boolean(enabled && open && open.owner === setup.owner && open.model === model);
  if (open && !expanded) setOpen(null);

  useEffect(() => {
    if (!expanded) return;
    return pushCharacterShaperKeyLayer(event => {
      if (event.key !== "Escape" || !(event.target instanceof Node) || !section.current?.contains(event.target)) return false;
      event.stopImmediatePropagation();
      if (!event.isComposing) {
        event.preventDefault();
        setOpen(null);
        trigger.current?.focus();
      }
      return true;
    }, window);
  }, [expanded]);

  if (!enabled) return null;
  const title = bt("가구와 함께 배치", "Place with furniture");
  return (
    <section ref={section} aria-labelledby={id} data-character-inspector-section={title}
      className="min-w-0 border-t border-line/60 px-3 py-2 text-xs text-fg [word-break:keep-all] [overflow-wrap:anywhere]">
      <h3>
        <button type="button" id={id} ref={trigger} aria-expanded={expanded} aria-controls={id + "-options"}
          className={cn("flex min-h-11 min-w-11 w-full items-center gap-1.5 rounded-lg text-left text-sm font-bold", STUDIO_FOCUS_RING)}
          onClick={() => setOpen(expanded ? null : { owner: setup.owner, model })}>
          <ChevronRight size={14} aria-hidden className={cn("shrink-0", expanded && "rotate-90")} />
          {title}
        </button>
      </h3>
      <div id={id + "-options"} hidden={!expanded}>
        {expanded && <Suspense fallback={<p role="status">{bt("가구 목록을 여는 중…", "Loading furniture…")}</p>}>
          <FurniturePlacement items={h.vrmPropItems} onPlace={entryId => {
            setOpen(null);
            trigger.current?.focus({ preventScroll: true });
            onPlace(entryId);
          }} />
        </Suspense>}
      </div>
    </section>
  );
}

export function CharacterShaperPoseSection({
  h,
  binding,
  locked: unavailable,
  onOpenCast,
}: Pick<CharacterShaperInspectorProps, "h" | "binding" | "onOpenCast"> & { readonly locked: boolean }) {
  const bt = useBilingual("CharacterPoseIntensity");
  const locked = unavailable || binding.compareActive || Boolean(binding.previewEntryId);
  const turnLabel = bt("몸 방향", "Body rotation");
  const bodyRotation = typeof h.bodyRotation === "number" ? h.bodyRotation : 0;
  const degrees = Math.round(Math.atan2(Math.sin(bodyRotation), Math.cos(bodyRotation)) * 180 / Math.PI);
  const bodyMetrics = computeCharacterBodyMetrics(
    (h.avatarForgeState as { readonly proportions?: Parameters<typeof computeCharacterBodyMetrics>[0] } | null | undefined)?.proportions,
  );

  const applyBindPose = (mode: "t-pose" | "a-pose") => {
    if (binding.poseEditor) {
      binding.poseEditor.commit(mode, mode === "a-pose" ? "A-포즈 맞추기" : "T-포즈 맞추기");
      return;
    }
    if (typeof h.setCustomBones !== "function") {
      h.handleResetActivePose();
      return;
    }
    if (mode === "t-pose") {
      h.setCustomBones({});
    } else {
      // A-포즈(양 팔 36° 자연 하강) — 의상 피팅·실루엣 검수용 표준 바인드 포즈
      h.setCustomBones({
        leftUpperArm: { rotation: [0, 0, -0.63] },
        rightUpperArm: { rotation: [0, 0, 0.63] },
      });
    }
    if (typeof h.invalidateViewport === "function") h.invalidateViewport();
  };

  return (
    <>
      <Section title={bt("포즈 다듬기", "Refine pose")}
        hint={bt("자세를 조절하고 저장한 포즈를 전신이나 한 부위에 적용하세요.", "Adjust the pose or reuse a saved pose on the whole body or one area.")}>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            className={ROW_BUTTON}
            disabled={locked}
            onClick={() => {
              if (binding.mirrorGradePose) binding.mirrorGradePose();
              else h.handleMirrorPose("all");
            }}
          >
            좌우 반전
          </button>
          <button
            type="button"
            className={ROW_BUTTON}
            disabled={locked}
            onClick={() => {
              if (binding.poseEditor) binding.poseEditor.commit("reset", "포즈 초기화");
              else h.handleResetActivePose();
            }}
          >
            <RotateCcw size={13} aria-hidden />
            포즈 초기화
          </button>
          <button
            type="button"
            className={ROW_BUTTON}
            disabled={locked}
            onClick={() => {
              if (binding.mirrorGradePoseArms) binding.mirrorGradePoseArms();
              else h.handleMirrorPose("arms");
            }}
          >
            팔만 반전
          </button>
          <button type="button" className={ROW_BUTTON} disabled={locked} onClick={() => {
            if (binding.poseEditor) binding.poseEditor.commit("mirror-legs", "다리만 반전");
            else h.handleMirrorPose("legs");
          }}>
            다리만 반전
          </button>
          <button
            type="button"
            data-testid="shaper-pose-bind-a"
            aria-label="A-포즈 바인드 자세로 맞추기"
            className={ROW_BUTTON}
            disabled={locked || binding.poseEditor?.available === false}
            onClick={() => applyBindPose("a-pose")}
          >
            A-포즈 맞추기
          </button>
          <button
            type="button"
            data-testid="shaper-pose-bind-t"
            aria-label="T-포즈 바인드 자세로 맞추기"
            className={ROW_BUTTON}
            disabled={locked || binding.poseEditor?.available === false}
            onClick={() => applyBindPose("t-pose")}
          >
            T-포즈 맞추기
          </button>
        </div>
        <p data-testid="shaper-pose-body-height" className="rounded-lg bg-raised/70 px-2.5 py-1.5 text-xs font-semibold tabular-nums text-fg-2">
          현재 체격 기준: {bodyMetrics.summaryKo}
        </p>

        {binding.poseEditor ? <CharacterPrecisionRange binding={binding}
          label={turnLabel} editLabel={turnLabel} unit="°" min={-180} max={180} step={1} defaultValue={0} value={degrees}
          hint={binding.poseEditor.pinned ? bt("접점을 고정한 동안 몸 방향을 유지해요.", "Unpin the pose to rotate the body.") : undefined}
          disabled={locked || !binding.poseEditor.canTurn || binding.compareActive || Boolean(binding.previewEntryId)}
          stepForValue={value => ({ kind: "pose-turn", degrees: value })}
          onCommit={value => binding.poseEditor?.commit({ degrees: value }, turnLabel)} />
        : <label className="flex items-center gap-2 rounded-xl border border-line/80 bg-card/70 p-2.5 text-xs font-bold text-fg-2">
          <span className="w-16 shrink-0">몸 방향</span>
          <input
            type="range"
            min="-180"
            max="180"
            step="1"
            value={degrees}
            disabled={locked}
            aria-label="몸 방향"
            aria-valuetext={`${degrees}도`}
            className="h-11 min-w-0 flex-1 accent-accent disabled:cursor-not-allowed disabled:opacity-45"
            onChange={h.handleBodyRotationChange}
          />
          <span className="w-10 shrink-0 text-right tabular-nums text-fg-3">{degrees}°</span>
        </label>}

        <div data-testid="shaper-motion-scrubber">
          <CharacterPoseIntensityControl h={h} binding={binding} locked={locked} />
        </div>

        <CharacterSavedPoses h={h} locked={locked} />
      </Section>

      {onOpenCast ? (
        <Section title={bt("함께 연기하기", "Stage a scene")}>
          <button type="button" className={cn(ROW_BUTTON, "w-full")} disabled={locked} aria-haspopup="dialog"
            onClick={event => onOpenCast(event.currentTarget)}>
            {h.castSetup?.state.enabled
              ? bt(h.castSetup.state.actorCount + "인 배치 편집", "Edit cast of " + h.castSetup.state.actorCount)
              : bt("상대역 추가", "Add a partner")}
          </button>
        </Section>
      ) : <CharacterCastSetup h={h} binding={binding} locked={locked} />}
      <CharacterFurnitureSection h={h} binding={binding} locked={unavailable} />
    </>
  );
}
