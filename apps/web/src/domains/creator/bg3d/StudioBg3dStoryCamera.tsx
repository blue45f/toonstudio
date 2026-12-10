import { useState } from "react";
import { useInRouterContext, useLocation, useNavigate } from "react-router-dom";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { projectStudioBg3dStoryCamera, readStudioBg3dStoryCamera } from "./studio-bg3d-story-camera";

import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document-types";

interface Props {
  readonly disabled: boolean;
  readonly updateCameraLens: ((
    patch: (view: StudioBg3dCameraSettings) => Partial<StudioBg3dCameraSettings>,
  ) => boolean) | undefined;
}

export function StudioBg3dStoryCamera(props: Props) {
  const inRouter = useInRouterContext();
  if (inRouter) return <RoutedStoryCamera {...props} />;
  const search = typeof window === "undefined" ? "" : window.location.search;
  return <StoryCameraPrompt key={search} {...props} search={search} />;
}

function RoutedStoryCamera(props: Props) {
  const { pathname, search, hash, state } = useLocation();
  const navigate = useNavigate();
  function dismiss() {
    // 2D와 3D 작업실이 쿼리를 공유하므로 닫은 제안을 다음 진입에 되살리지 않는다.
    const params = new URLSearchParams(search);
    for (const key of ["focalMm", "azimuth", "elevation"]) params.delete(key);
    void navigate({ pathname, search: params.toString(), hash }, { replace: true, state, preventScrollReset: true });
  }
  return <StoryCameraPrompt key={search} {...props} search={search} onDismiss={dismiss} />;
}

function StoryCameraPrompt({ search, disabled, updateCameraLens, onDismiss }: Props & {
  readonly search: string;
  readonly onDismiss?: () => void;
}) {
  const copy = useBilingual("scene3d-story-camera");
  const [status, setStatus] = useState<"ready" | "applied" | "orthographic" | "failed" | "dismissed">("ready");
  const story = readStudioBg3dStoryCamera(search);
  if (!story || status === "dismissed" || !updateCameraLens) return null;

  const apply = () => {
    if (disabled) return;
    let projected = false;
    let orthographic = false;
    const committed = updateCameraLens((live) => {
      orthographic = live.projection === "orthographic";
      const camera = projectStudioBg3dStoryCamera(live, story);
      projected = camera !== null;
      return camera ?? {};
    });
    setStatus(orthographic ? "orthographic" : committed && projected ? "applied" : "failed");
  };

  return (
    <section
      aria-label={copy("콘티 카메라", "Storyboard camera")}
      className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-panel px-2 py-1 text-xs break-keep text-fg"
    >
      <div className="min-w-0 flex-1 basis-52 leading-relaxed tabular-nums">
        <p>
          {story.focalMm} mm · {copy("방위각", "Azimuth")} {story.azimuth}° · {copy("고도", "Elevation")} {story.elevation}°
        </p>
        {status === "ready" && <p>{copy("현재 주시점과 거리를 유지해요.", "Keeps the current target and distance.")}</p>}
        {status === "applied" && <p role="status">{copy("콘티 카메라를 적용했어요.", "Storyboard camera applied.")}</p>}
        {status === "orthographic" && <p role="alert">{copy("원근 투시로 전환한 뒤 적용하세요.", "Switch to perspective before applying.")}</p>}
        {status === "failed" && <p role="alert">{copy("카메라를 적용하지 못했어요. 시점과 거리를 확인하세요.", "Could not apply the camera. Check the view and distance.")}</p>}
      </div>
      <button
        type="button"
        disabled={disabled}
        onClick={apply}
        className="min-h-11 min-w-11 rounded-lg bg-accent px-3 font-medium text-on-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-60"
      >
        {copy("콘티 카메라 적용", "Apply storyboard camera")}
      </button>
      <button
        type="button"
        aria-label={copy("콘티 카메라 안내 닫기", "Dismiss storyboard camera")}
        className="min-h-11 min-w-11 rounded-lg border border-line bg-card px-2 hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
        onClick={() => { setStatus("dismissed"); onDismiss?.(); }}
      >
        {copy("닫기", "Close")}
      </button>
    </section>
  );
}
