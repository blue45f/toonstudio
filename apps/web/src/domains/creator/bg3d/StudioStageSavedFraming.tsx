"use no memo";
// 편집기는 같은 호스트에서 컷 목록과 카메라를 교체한다.
import { BookmarkPlus, Camera } from "lucide-react";
import { useId, useState } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import { STUDIO_BG3D_SCENE_DOCUMENT_MAX_SHOTS as MAX_SHOTS } from "./studio-bg3d-scene-document";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

type Props = {
  readonly h: Pick<StudioBg3dSceneAssistantHost, "savedShots" | "captureCurrentFraming" | "updateCameraLens" | "immersiveSceneActive">;
  readonly busy: boolean;
  readonly onApplied: () => void;
};

/** 정밀 편집의 컷 목록에 카메라만 저장한다. 구도를 다시 쓸 때는 진행 중인 작화와 조명을 유지한다. */
export function StudioStageSavedFraming({ h, busy, onApplied }: Props) {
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
    const camera = h.savedShots?.find(shot => shot.id === id)?.camera;
    if (!camera || !Object.keys(camera).length) {
      setError(bt("이 컷에 저장된 구도가 없어요.", "No camera is saved for this shot."));
      return;
    }
    if (h.updateCameraLens(live => ({ ...live, ...camera })) === false) {
      setError(bt("카메라 작업이 끝나면 다시 시도해 주세요.", "Try again once the camera is ready."));
      return;
    }
    setError(null);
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
          <div className="grid max-h-40 min-w-0 grid-cols-3 gap-1.5 overflow-y-auto overscroll-contain p-0.5">
            {shots.map(({ id, name, camera }, index) => {
              const label = name || bt("컷 " + (index + 1), "Shot " + (index + 1));
              const angle = camera?.projection === "orthographic" ? bt("평행", "Ortho")
                : typeof camera?.fovDegrees === "number" ? Math.round(camera.fovDegrees) + "°" : "";
              const available = Boolean(camera && Object.keys(camera).length);
              return (
                <button key={id} type="button" title={label} aria-label={bt(label + " 구도 불러오기", "Recall framing for " + label)}
                  disabled={locked || !available} onClick={() => recall(id)}
                  className={cn("grid min-h-14 min-w-0 content-center justify-items-center gap-0.5 rounded-lg border border-line bg-card px-1 py-1.5 text-xs font-semibold text-fg hover:bg-raised disabled:opacity-60", STUDIO_FOCUS_RING)}>
                  <span className="flex items-center gap-1 text-fg-2"><Camera size={14} aria-hidden />{available ? angle : bt("없음", "None")}</span>
                  <span className="max-w-full truncate">{label}</span>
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
