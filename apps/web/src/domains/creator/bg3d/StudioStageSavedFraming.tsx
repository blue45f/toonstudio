"use no memo";
// 편집기는 같은 호스트에서 컷 목록과 카메라를 교체한다.
import { BookmarkPlus, Camera } from "lucide-react";
import { useId, useState } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import { STUDIO_BG3D_SCENE_DOCUMENT_MAX_SHOTS as MAX_SHOTS, type StudioBg3dShot } from "./studio-bg3d-scene-document";
import type { StageActorFraming } from "./StudioStageDialogueShots";
import { resolveStageCast, type StageDialogueHost } from "./studio-stage-dialogue-pair";
import type { StageDialoguePair } from "./useStageDialoguePair";
import { stageFramingPreviewKey } from "./useStudioStageFramingPreviews";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

type Props = {
  readonly h: StageDialogueHost & Pick<StudioBg3dSceneAssistantHost, "savedShots" | "captureCurrentFraming" | "updateCameraLens"
    | "immersiveSceneActive" | "framingPreviews" | "shotThumbnails">;
  readonly busy: boolean;
  readonly dialoguePair?: StageDialoguePair;
  readonly onApplied: (framing?: StageActorFraming) => void;
};

/** 왼쪽은 위에서 본 촬영 방향, 오른쪽은 피사체에 대한 카메라의 높이다. */
function CameraDiagram({ camera }: { readonly camera: StudioBg3dShot["camera"] }) {
  if (!camera?.position || !camera.target) return <Camera size={20} aria-hidden />;
  const [x, y, z] = camera.position, [tx, ty, tz] = camera.target;
  const azimuth = Math.atan2(tx - x, z - tz) * 180 / Math.PI;
  const elevation = Math.atan2(y - ty, Math.hypot(tx - x, tz - z));
  const cx = 71 - 23 * Math.cos(elevation), cy = 20 - 15 * Math.sin(elevation);
  return (
    <svg viewBox="0 0 80 40" aria-hidden="true" className="h-full w-full max-w-24 text-accent" fill="none" stroke="currentColor" strokeWidth="1.8">
      <circle cx="20" cy="20" r="16" opacity=".5" />
      <path d="M20 4v4M4 20h4M32 20h4M20 32v4M43 20h34" opacity=".6" />
      <path transform={`rotate(${azimuth} 20 20)`} d="M20 9l6 17-6-3-6 3z" fill="currentColor" />
      <path d={`M${cx} ${cy}L71 20`} />
      <circle cx={cx} cy={cy} r="3.5" fill="currentColor" />
      <circle cx="71" cy="20" r="2" />
    </svg>
  );
}

/** 정밀 편집의 컷 목록에 카메라만 저장한다. 구도를 다시 쓸 때는 진행 중인 작화와 조명을 유지한다. */
export function StudioStageSavedFraming({ h, dialoguePair, busy, onApplied }: Props) {
  const bt = useBilingual("StudioStageSavedFraming");
  const title = useId();
  const [error, setError] = useState<string | null>(null);
  if (!h.captureCurrentFraming || !h.updateCameraLens) return null;
  const shots = h.savedShots ?? [];
  const locked = busy || Boolean(h.immersiveSceneActive);
  const full = shots.length >= MAX_SHOTS;
  const save = () => {
    if (locked || h.immersiveSceneActive || (h.savedShots?.length ?? 0) >= MAX_SHOTS) return;
    setError(null);
    h.captureCurrentFraming?.();
  };
  const recall = (id: string) => {
    if (locked || h.immersiveSceneActive || !h.updateCameraLens) return;
    const shot = h.savedShots?.find(item => item.id === id);
    const camera = shot?.camera;
    if (!camera || !Object.keys(camera).length) {
      setError(bt("이 컷에 저장된 구도가 없어요.", "No camera is saved for this shot."));
      return;
    }
    if (h.updateCameraLens(live => ({ ...live, ...camera })) === false) {
      setError(bt("카메라 작업이 끝나면 다시 시도해 주세요.", "Try again once the camera is ready."));
      return;
    }
    setError(null);
    if (shot?.dialogue && dialoguePair) {
      const { actorKeys, subject } = shot.dialogue;
      const { pair } = resolveStageCast(h, actorKeys);
      if (pair.length === 2 && pair.every(actor => actorKeys.includes(actor.key))) {
        const speakerKey = actorKeys[subject === "first" ? 0 : 1];
        dialoguePair.choose(actorKeys);
        onApplied({
          choice: subject === "both" ? "dialogue" : speakerKey === pair[0].key ? "speakerA" : "speakerB",
          actorKeys: pair.map(actor => actor.key),
          aspectRatio: shot.output?.exportAspectRatio ?? null,
        });
        return;
      }
      setError(bt("저장한 두 인물을 찾을 수 없어 카메라만 불러왔어요.", "The original pair is unavailable. Only the camera was restored."));
    }
    onApplied();
  };

  return (
    <section data-testid="stage-saved-framing" aria-labelledby={title} className="grid min-w-0 gap-1.5">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <h4 id={title} className="text-sm font-semibold text-fg">
          {bt("저장한 구도", "Saved framing")} <span className="text-xs tabular-nums text-fg-2" aria-live="polite">{shots.length}</span>
        </h4>
        <button type="button" onClick={save} disabled={locked || full}
          className={cn("inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg hover:bg-raised", STUDIO_FOCUS_RING)}>
          <BookmarkPlus size={16} aria-hidden />
          {bt("현재 구도 저장", "Save framing")}
        </button>
      </div>
      {shots.length > 0 && (
        <>
          <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
            {bt("인물과 조명은 그대로 두고 카메라만 불러와요.", "Recall just the camera. Keep the current cast and lighting.")}
          </p>
          <div className="grid max-h-48 min-w-0 grid-cols-3 gap-1.5 overflow-y-auto overscroll-contain p-0.5">
            {shots.map((shot, index) => {
              const { id, name, camera } = shot;
              const manual = h.shotThumbnails?.images.find(image => image.shotId === id);
              const key = stageFramingPreviewKey(shot);
              const local = h.framingPreviews?.images.find(image => image.shotId === key);
              const image = manual && !manual.stale ? manual : local;
              const label = name || bt("컷 " + (index + 1), "Shot " + (index + 1));
              const angle = camera?.projection === "orthographic" ? bt("평행", "Ortho")
                : typeof camera?.fovDegrees === "number" ? Math.round(camera.fovDegrees) + "°" : "";
              const available = Boolean(camera && Object.keys(camera).length);
              return (
                <button key={id} type="button" title={label} aria-label={bt(label + " 구도 불러오기", "Recall framing for " + label)}
                  disabled={locked || !available} onClick={() => recall(id)}
                  className={cn("grid min-h-14 min-w-0 grid-cols-1 content-center justify-items-center gap-0.5 rounded-lg border border-line bg-card p-1 text-xs font-semibold text-fg hover:bg-raised disabled:opacity-60", STUDIO_FOCUS_RING)}>
                  <span className="grid h-11 w-full min-w-0 place-items-center overflow-hidden rounded bg-raised text-fg-2">
                    {image ? <img key={image.url} src={image.url} alt="" className="h-11 w-full min-w-0 object-contain"
                      onError={() => (image === manual ? h.shotThumbnails : h.framingPreviews)?.remove(image.shotId, image.url)} />
                      : <CameraDiagram camera={camera} />}
                  </span>
                  <span className="max-w-full truncate">{label}</span>
                  <span className="max-w-full truncate font-normal tabular-nums text-fg-2">{available ? angle : bt("없음", "None")}</span>
                </button>
              );
            })}
          </div>
        </>
      )}
      {(error || full) && <p role="status" className="text-xs text-fg-2 [word-break:keep-all]">
        {error ?? bt("저장 공간이 찼어요. 정밀 편집에서 컷을 정리해 주세요.", "Manage saved shots in Precision to make room.")}
      </p>}
    </section>
  );
}
