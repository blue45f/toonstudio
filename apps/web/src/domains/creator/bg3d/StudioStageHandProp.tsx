"use no memo";
import { useState } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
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
}

export function StudioStageHandProp({ h, actorId, propId, assetId, label, busy }: Props) {
  const bt = useBilingual("StudioStageHandProp");
  const [result, setResult] = useState<"left" | "right" | "failure" | null>(null);
  const disabled = busy || !h.commitStageHandProp || h.frozenCut;
  return (
    <fieldset className="min-w-0 rounded-lg border border-line bg-panel px-2 pb-2 text-xs text-fg [word-break:keep-all]" disabled={disabled}>
      <legend className="max-w-full px-1 py-1 font-semibold [overflow-wrap:anywhere]">{label}</legend>
      <div className="grid grid-cols-2 gap-1.5">
        {(["left", "right"] as const).map(hand => (
          <button type="button" key={hand} disabled={disabled}
            className={"min-h-11 min-w-11 rounded-lg border border-line bg-accent-soft px-1 font-semibold hover:bg-raised disabled:opacity-55 " + STUDIO_FOCUS_RING}
            onClick={() => setResult(gripStageHandProp(h, actorId, propId, assetId, hand) ? hand : "failure")}>
            {hand === "left" ? bt("왼손에 들기", "Hold in left hand") : bt("오른손에 들기", "Hold in right hand")}
          </button>
        ))}
      </div>
      {result === "failure" && <p role="alert" className="pt-1.5 text-fg-2">
        {bt("소품을 들 수 없어요. 웹툰 인물을 선택하고 소품의 크기와 잠금을 확인하세요.",
          "Choose a webtoon character, then check the prop’s size and lock status.")}
      </p>}
      <span className="sr-only" role="status">
        {result === "left" && bt("왼손에 소품을 들었어요.", "The character is holding the prop in their left hand.")}
        {result === "right" && bt("오른손에 소품을 들었어요.", "The character is holding the prop in their right hand.")}
      </span>
    </fieldset>
  );
}
