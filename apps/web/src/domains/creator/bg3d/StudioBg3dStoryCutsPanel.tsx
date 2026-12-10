import { useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useApp } from "@/shared/lib/store";
import { STORY_PROMPT_MAX_CUTS } from "../scene-3d/story-scene-prompts";
import {
  TD_CAMERA_ANGLE_SPECS,
  TD_CAMERA_LENS_SPECS,
  TD_CAMERA_POSITION_SPECS,
  TD_SHOT_SIZE_SPECS,
} from "../scene-3d/studio-3d-character-studio-suite";
import type { StorySceneCue } from "../scene-3d/story-scene-cues";
import type {
  StudioBg3dCameraSettings,
  StudioBg3dLightingSettings,
} from "./studio-bg3d-scene-document-types";
import {
  buildStoryBackdrop,
  buildStoryCamera,
  buildStoryCast,
  buildStoryLighting,
} from "./studio-bg3d-story-cues";
import type { StudioBg3dInsertScenePrimitives } from "./studio-bg3d-workbench-insertion";
import { StudioBg3dStoryImagePrompts } from "./StudioBg3dStoryImagePrompts";

export interface StudioBg3dStoryCutsPanelProps {
  readonly cuts: readonly StorySceneCue[];
  readonly disabled: boolean;
  readonly onInsertScenePrimitives?: StudioBg3dInsertScenePrimitives;
  readonly onApplyCamera: (camera: StudioBg3dCameraSettings) => boolean;
  readonly onApplyLighting: (patch: Partial<StudioBg3dLightingSettings>) => void;
}

type Action = "camera" | "cast" | "backdrop" | "lighting";
const buttonClass = "min-h-11 min-w-0 rounded-lg border border-line bg-card px-2 py-1.5 font-semibold text-fg enabled:hover:bg-raised disabled:cursor-not-allowed disabled:opacity-55 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

function compositionLabel(
  bt: ReturnType<typeof useBilingual>,
  specs: readonly { readonly id: string; readonly labelKo: string }[],
  id: string,
): string {
  const label = specs.find((item) => item.id === id)?.labelKo ?? id;
  const english = id === "BirdEyesAngle" ? "Bird’s-eye view"
    : id === "WormsEyeAngle" ? "Worm’s-eye view"
      : id.replace(/([a-z])([A-Z])/gu, "$1 $2");
  return bt(label.split(" (")[0] ?? label, english);
}

export function StudioBg3dStoryCutsPanel(props: StudioBg3dStoryCutsPanelProps) {
  const generation = useApp((state) => state.authGeneration);
  const userId = useApp((state) => state.userId);
  if (!props.cuts.length || props.cuts.length > STORY_PROMPT_MAX_CUTS) return null;
  // 새 컷 목록이나 인증 세대에 이전 프롬프트와 생성 결과를 노출하지 않는다.
  return <StoryCutControls key={JSON.stringify([generation, userId, props.cuts])} {...props} signedIn={Boolean(userId)} />;
}

function StoryCutControls({
  cuts,
  disabled,
  onInsertScenePrimitives,
  onApplyCamera,
  onApplyLighting,
  signedIn,
}: StudioBg3dStoryCutsPanelProps & { readonly signedIn: boolean }) {
  const bt = useBilingual("StudioBg3dStoryCutsPanel");
  const [index, setIndex] = useState(0);
  const [generating, setGenerating] = useState(false);
  const [outcome, setOutcome] = useState<Action | "failed" | null>(null);
  const cue = cuts[index];
  if (!cue) return null;

  const composition = [
    compositionLabel(bt, TD_SHOT_SIZE_SPECS, cue.shotSize),
    compositionLabel(bt, TD_CAMERA_ANGLE_SPECS, cue.angle),
    compositionLabel(bt, TD_CAMERA_POSITION_SPECS, cue.position),
    compositionLabel(bt, TD_CAMERA_LENS_SPECS, cue.lens),
  ].join(" · ");
  const light = {
    Spot: bt("야간 강조광", "Night lighting"),
    Directional: bt("방향광", "Directional light"),
    Ambient: bt("환경광", "Ambient light"),
  }[cue.light];
  const backdrop = cue.backdrop === "urban" ? bt("도심", "City") : bt("실내", "Interior");
  const cast = bt(`인물 ${cue.cast}명`, cue.cast === 1 ? "1 character" : `${cue.cast} characters`);
  const feedback = {
    camera: bt("카메라 구도를 적용했어요.", "Camera framing applied."),
    cast: bt("인물을 배치했어요.", "Characters placed."),
    backdrop: bt("배경을 배치했어요.", "Backdrop placed."),
    lighting: bt("조명 적용을 요청했어요.", "Lighting change requested."),
    failed: bt("요청을 처리하지 못했어요. 장면 상태를 확인하고 다시 시도해 주세요.", "Could not process the request. Check the scene and try again."),
  };

  function apply(action: Action) {
    if (disabled || !cue) return;
    try {
      if (action === "lighting") {
        // 조명 명령은 완료 여부를 반환하지 않으므로 요청 사실만 안내해요.
        onApplyLighting(buildStoryLighting(cue));
        setOutcome("lighting");
        return;
      }
      if (action === "camera") {
        setOutcome(onApplyCamera(buildStoryCamera(cue)) === true ? "camera" : "failed");
        return;
      }
      if (!onInsertScenePrimitives) return;
      const items = action === "cast" ? buildStoryCast(cue) : buildStoryBackdrop(cue);
      const labelKo = `스토리 ${index + 1}컷 ${action === "cast" ? "인물" : "배경"} 배치`;
      const added = items.length > 0 && onInsertScenePrimitives(items, labelKo) === true;
      setOutcome(added ? action : "failed");
    } catch {
      setOutcome("failed");
    }
  }

  return (
    <section
      aria-label={bt("스토리 컷", "Story cuts")}
      data-testid="bg3d-story-cuts-panel"
      className="min-w-0 space-y-2 rounded-xl border border-line bg-card p-3 text-xs leading-relaxed text-fg [overflow-wrap:anywhere] [word-break:keep-all]"
    >
      <label className="flex min-w-0 items-center justify-between gap-2">
        <span className="font-semibold">{bt("스토리 컷", "Story cut")}</span>
        <select
          data-testid="bg3d-story-cut-select"
          className="min-h-11 min-w-11 max-w-[60%] rounded-lg border border-line bg-field px-2 text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          value={index}
          disabled={disabled || generating}
          onChange={(event) => {
            const next = event.currentTarget.selectedIndex;
            if (disabled || generating || !cuts[next]) return;
            setIndex(next);
            setOutcome(null);
          }}
        >
          {cuts.map((_, number) => (
            <option key={number} value={number}>
              {bt(`${number + 1}컷`, `Cut ${number + 1}`)}
            </option>
          ))}
        </select>
      </label>
      <div aria-live="polite" aria-atomic="true">
        <p>{composition}</p>
        <p>{cast} · {backdrop} · {light}</p>
      </div>
      <div className="grid min-w-0 grid-cols-2 gap-1.5">
        <button type="button" data-testid="bg3d-story-apply-camera" className={buttonClass}
          disabled={disabled} onClick={() => apply("camera")}>
          {bt("카메라 적용", "Apply camera")}
        </button>
        <button type="button" data-testid="bg3d-story-insert-cast" className={buttonClass}
          disabled={disabled || !onInsertScenePrimitives} onClick={() => apply("cast")}>
          {bt("인물 배치", "Place cast")}
        </button>
        <button type="button" data-testid="bg3d-story-insert-backdrop" className={buttonClass}
          disabled={disabled || !onInsertScenePrimitives} onClick={() => apply("backdrop")}>
          {bt("배경 배치", "Place backdrop")}
        </button>
        <button type="button" data-testid="bg3d-story-apply-lighting" className={buttonClass}
          disabled={disabled} onClick={() => apply("lighting")}>
          {bt("조명 적용", "Apply lighting")}
        </button>
      </div>
      {disabled ? (
        <p role="status">{bt("장면 편집이 잠겨 있어요.", "Scene editing is locked.")}</p>
      ) : outcome ? (
        <p role={outcome === "failed" ? "alert" : "status"}>{feedback[outcome]}</p>
      ) : !onInsertScenePrimitives ? (
        <p>{bt("지금은 인물과 배경을 배치할 수 없어요.", "Cast and backdrop placement is unavailable.")}</p>
      ) : null}
      <StudioBg3dStoryImagePrompts
        cuts={cuts}
        index={index}
        disabled={disabled}
        signedIn={signedIn}
        busy={generating}
        onBusyChange={setGenerating}
      />
    </section>
  );
}
