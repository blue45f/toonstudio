import { ChevronDown, Layers } from "lucide-react";

import { frozenStatus4Text } from "../studio-media-poser-status-i18n";
import { cx } from "./studio-vrm-poser-helpers";
import { useSceneStagingText } from "./studio-vrm-scene-staging-i18n";
import { CONTROL_BUTTON } from "./StudioVrmPoserTypes";
import type { StudioVrmPoserHost } from "./StudioVrmPoserHost";

export function StudioVrmPhysicsSettingsSection({
  hidden,
  vrm,
  springJointCount,
  vrmPhysics,
  physicsPreview,
  setPhysicsPreview,
  updatePhysics,
  resettlePhysics,
  resetPhysics,
}: {
  readonly hidden: boolean;
  readonly vrm: StudioVrmPoserHost["vrm"];
  readonly springJointCount: StudioVrmPoserHost["springJointCount"];
  readonly vrmPhysics: StudioVrmPoserHost["vrmPhysics"];
  readonly physicsPreview: StudioVrmPoserHost["physicsPreview"];
  readonly setPhysicsPreview: StudioVrmPoserHost["setPhysicsPreview"];
  readonly updatePhysics: StudioVrmPoserHost["updatePhysics"];
  readonly resettlePhysics: StudioVrmPoserHost["resettlePhysics"];
  readonly resetPhysics: StudioVrmPoserHost["resetPhysics"];
}) {
  const text = useSceneStagingText();
  return (
    <details hidden={hidden} className="group mt-4 rounded-xl border border-line bg-card/45 p-3">
      <summary className="mb-2 flex cursor-pointer list-none items-center gap-1.5 text-sm font-bold text-fg [&::-webkit-details-marker]:hidden">
        <Layers size={15} className="text-accent" aria-hidden />
        {text("physics")}
        <ChevronDown size={14} className="ml-auto text-fg-3 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      {springJointCount === 0 ? (
        <p className="rounded-lg border border-dashed border-line/70 bg-card/40 px-2.5 py-2 text-xs text-fg-3">
          {vrm
            ? frozenStatus4Text("studio.frozenStatus4.vrmD.noSpringBones", "이 모델에는 흔들림 뼈 정보가 없어요.")
            : frozenStatus4Text("studio.frozenStatus4.vrmD.loadModelFirst", "모델을 먼저 불러오세요.")}
        </p>
      ) : (
        <>
          <p className="mb-2.5 text-xs leading-relaxed text-fg-3">
            {text("physicsHint", { count: springJointCount })}
          </p>
          <div className="space-y-2.5">
            <label className="block text-xs text-fg-2">
              <span className="flex justify-between"><span>{text("stiffness")}</span><span>{vrmPhysics.stiffnessScale.toFixed(2)}</span></span>
              <input
                type="range" min="0" max="2" step="0.05" aria-label={text("stiffness")}
                className="w-full accent-accent h-2"
                value={vrmPhysics.stiffnessScale}
                onChange={(e) => updatePhysics({ stiffnessScale: Number(e.target.value) })}
              />
            </label>
            <label className="block text-xs text-fg-2">
              <span className="flex justify-between"><span>{text("gravity")}</span><span>{vrmPhysics.gravityScale.toFixed(2)}</span></span>
              <input
                type="range" min="0" max="2" step="0.05" aria-label={text("gravity")}
                className="w-full accent-accent h-2"
                value={vrmPhysics.gravityScale}
                onChange={(e) => updatePhysics({ gravityScale: Number(e.target.value) })}
              />
            </label>
            <label className="block text-xs text-fg-2">
              <span className="flex justify-between"><span>{text("windDirection")}</span><span>{Math.round(vrmPhysics.windDirectionDeg)}°</span></span>
              <input
                type="range" min="-180" max="180" aria-label={text("windDirection")}
                className="w-full accent-accent h-2"
                value={vrmPhysics.windDirectionDeg}
                onChange={(e) => updatePhysics({ windDirectionDeg: Number(e.target.value) })}
              />
            </label>
            <label className="block text-xs text-fg-2">
              <span className="flex justify-between"><span>{text("windStrength")}</span><span>{vrmPhysics.windStrength.toFixed(2)}</span></span>
              <input
                type="range" min="0" max="2" step="0.05" aria-label={text("windStrength")}
                className="w-full accent-accent h-2"
                value={vrmPhysics.windStrength}
                onChange={(e) => updatePhysics({ windStrength: Number(e.target.value) })}
              />
            </label>
          </div>
          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              className={cx(
                CONTROL_BUTTON,
                "flex-1",
                physicsPreview
                  ? "border-accent/55 bg-accent-soft text-accent"
                  : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
              )}
              onClick={() => setPhysicsPreview((p: boolean) => !p)}
            >
              {text(physicsPreview ? "physicsPreviewOff" : "physicsPreview")}
            </button>
            <button
              type="button"
              className={cx(CONTROL_BUTTON, "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg")}
              onClick={resettlePhysics}
            >
              {text("settleAgain")}
            </button>
          </div>
          <button
            type="button"
            className="mt-2 w-full rounded-lg border border-line bg-card py-1.5 text-xs text-fg hover:bg-raised"
            onClick={resetPhysics}
          >
            {text("resetPhysics")}
          </button>
        </>
      )}
    </details>
  );
}
