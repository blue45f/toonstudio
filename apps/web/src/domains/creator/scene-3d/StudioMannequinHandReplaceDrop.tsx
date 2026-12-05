import { useState } from "react";

import { replaceFigureHandsPlan } from "./studio-mannequin-multi-hand";
import {
  getStudioMannequinHandPreset,
  STUDIO_MANNEQUIN_HAND_PRESETS,
} from "./studio-mannequin-hand-presets";

import type { StudioMannequinJointId, StudioMannequinVec3 } from "./studio-mannequin-model";
import type { StudioMannequinHandPreset } from "./studio-mannequin-hand-presets";

export interface StudioMannequinHandReplaceScene {
  readonly setJointRotation: (jointId: StudioMannequinJointId, rotation: StudioMannequinVec3) => void;
  readonly setFingerSpread?: (side: "left" | "right", spread: StudioMannequinHandPreset["splayDeg"]) => void;
  readonly setFingerCurls?: (
    side: "left" | "right",
    curls: StudioMannequinHandPreset["curl"],
  ) => void;
}

const HAND_DRAG_TYPE = "application/x-mannequin-hand";

function applyHandModel(scene: StudioMannequinHandReplaceScene, preset: StudioMannequinHandPreset): void {
  for (const entry of replaceFigureHandsPlan(preset, "lead", false)) {
    scene.setFingerCurls?.(entry.side, entry.curl);
    scene.setFingerSpread?.(entry.side, entry.splayDeg);
    for (const [jointId, rotation] of Object.entries(entry.angles)) {
      if (rotation) scene.setJointRotation(jointId as StudioMannequinJointId, rotation);
    }
  }
}

export function StudioMannequinHandReplaceDrop({
  scene,
}: {
  scene: StudioMannequinHandReplaceScene | null;
}) {
  const [presetId, setPresetId] = useState(STUDIO_MANNEQUIN_HAND_PRESETS[0]?.id ?? "");

  function replaceWith(id: string) {
    const preset = getStudioMannequinHandPreset(id);
    if (!preset || !scene) return;
    applyHandModel(scene, preset);
  }

  return (
    <section
      data-testid="mannequin-hand-replace-drop"
      aria-label="손 모델로 양손 교체"
      className="mt-2 rounded-xl border border-dashed border-line bg-card/60 p-2 [word-break:keep-all]"
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes(HAND_DRAG_TYPE)) event.preventDefault();
      }}
      onDrop={(event) => {
        const id = event.dataTransfer.getData(HAND_DRAG_TYPE);
        if (!id) return;
        event.preventDefault();
        replaceWith(id);
      }}
    >
      <p className="px-1 text-xs font-semibold text-fg">손 모델을 놓으면 양손이 바뀝니다</p>
      <div className="mt-1 flex gap-1">
        <select
          aria-label="바꿀 손 모델"
          className="min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-card px-2 text-xs text-fg"
          value={presetId}
          onChange={(event) => setPresetId(event.target.value)}
        >
          {STUDIO_MANNEQUIN_HAND_PRESETS.map((preset) => (
            <option key={preset.id} value={preset.id}>{preset.name}</option>
          ))}
        </select>
        <button
          type="button"
          draggable
          className="min-h-11 shrink-0 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg disabled:opacity-50"
          disabled={!scene}
          onDragStart={(event) => event.dataTransfer.setData(HAND_DRAG_TYPE, presetId)}
          onClick={() => replaceWith(presetId)}
        >
          양손 교체
        </button>
      </div>
    </section>
  );
}
