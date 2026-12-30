"use no memo";
import { useId, useRef, useState } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { StudioStageHandOff } from "./StudioStageHandOff";
import { readStageGripTarget } from "./studio-stage-grip-occupancy";
import { gripStageHandProp } from "./studio-unified-scene-graph-controller";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

interface Props {
  readonly h: StudioUnifiedStageHostLike;
  readonly actorId: string;
  readonly propId: string;
  readonly assetId: string;
  readonly label: string;
  readonly busy: boolean;
  readonly gripSide?: "left" | "right";
  readonly onChooseHand?: (hand: "left" | "right") => void;
  readonly onNotice?: (message: string) => void;
}

export function StudioStageHandProp({ h, actorId, propId, assetId, label, busy, gripSide, onChooseHand, onNotice }: Props) {
  const bt = useBilingual("StudioStageHandProp");
  const field = useRef<HTMLFieldSetElement>(null);
  const poseHintId = useId();
  const [result, setResult] = useState<"left" | "right" | "released" | "failure" | null>(null);
  const { models, poseReady } = readStageGripTarget(h, actorId);
  const poseHint = poseReady ? undefined : poseHintId;
  const used = models.filter(model =>
    model.parentId === actorId && model.id !== propId && model.handGrip);
  const disabled = busy || !h.commitStageHandProp || h.frozenCut;
  return (
    <fieldset ref={field} className="min-w-0 rounded-lg border border-line bg-panel px-2 pb-2 text-xs text-fg [word-break:keep-all]"
      aria-describedby={poseHint} disabled={disabled}>
      <legend className="max-w-full px-1 py-1 font-semibold [overflow-wrap:anywhere]">{label}</legend>
      {poseHint && <p id={poseHint} className="pb-1.5 leading-relaxed text-fg-2">
        {bt("세부 → 비파괴 포즈 레이어에서 ‘레이어 적용’을 켜고 강도를 100%로 맞춰 주세요.",
          "Open Tools, turn on Apply layer and set pose strength to 100%.")}
      </p>}
      <div className="grid grid-cols-2 gap-1.5">
        {(["left", "right"] as const).map(hand => (
          <button type="button" key={hand} disabled={disabled || !poseReady || used.some(model => model.handGrip?.side === hand)}
            aria-pressed={hand === gripSide} aria-describedby={poseHint}
            className={"min-h-11 min-w-11 rounded-lg border border-line bg-accent-soft px-1 font-semibold hover:bg-raised disabled:opacity-55 " + STUDIO_FOCUS_RING}
            onClick={() => {
              if (!readStageGripTarget(h, actorId).poseReady) return;
              const applied = gripStageHandProp(h, actorId, propId, assetId, hand);
              if (applied) onChooseHand?.(hand);
              setResult(applied ? hand : "failure");
            }}>
            {gripSide === hand
              ? hand === "left" ? bt("왼손 다시 맞추기", "Refit left") : bt("오른손 다시 맞추기", "Refit right")
              : hand === "left" ? bt("왼손에 들기", "Hold in left hand") : bt("오른손에 들기", "Hold in right hand")}
          </button>
        ))}
      </div>
      {gripSide && <button type="button" className={"mt-1.5 min-h-11 w-full rounded-lg border border-line hover:bg-raised " + STUDIO_FOCUS_RING}
        onClick={() => setResult(gripStageHandProp(h, actorId, propId, assetId, gripSide, true) ? "released" : "failure")}>
        {bt("손에서 분리", "Detach from hand")}
      </button>}
      {gripSide && <StudioStageHandOff h={h} actorId={actorId} propId={propId} assetId={assetId}
        side={gripSide} disabled={!!disabled || !poseReady} onPassed={message => {
          // 상대에게 건네면 이 항목은 선택한 배역의 목록에서 사라진다.
          field.current?.closest("details")?.querySelector("summary")?.focus();
          onNotice?.(message);
        }} />}
      {result === "failure" && <p role="alert" className="pt-1.5 text-fg-2">
        {bt("소품을 들 수 없어요. 웹툰 인물을 선택하고 소품의 크기와 잠금을 확인하세요.",
          "Choose a webtoon character, then check the prop’s size and lock status.")}
      </p>}
      <span className="sr-only" role="status">
        {result === "released" && bt("소품은 제자리에 두고 팔을 원래 자세로 돌렸어요.", "Detached the prop in place and restored the arm.")}
        {result === "left" && bt("왼손에 소품을 들었어요.", "The character is holding the prop in their left hand.")}
        {result === "right" && bt("오른손에 소품을 들었어요.", "The character is holding the prop in their right hand.")}
      </span>
    </fieldset>
  );
}
