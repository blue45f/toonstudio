import { Pause, Play } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";

import { useMediaQuery } from "@/shared/hooks/use-media-query";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { sceneMedia } from "./scene-media";
import type { SceneId } from "./scene-media";
import type { SceneMedia, ScenePicture } from "./scene-types";
import { useScenePlayback } from "./use-scene-playback";
import type { ScenePlayback } from "./use-scene-playback";
import "./scene.css";

export type SceneRatio = "wide" | "photo" | "square" | "tall" | "fill";

export interface ScenePanelProps {
  readonly scene: SceneId;
  readonly ratio?: SceneRatio;
  readonly playback?: ScenePlayback;
  /** 첫 화면의 큰 그림이면 먼저 받는다. */
  readonly priority?: boolean;
  /** 곁의 이름표가 같은 뜻이면 true. 화면 읽기에서 건너뛴다. */
  readonly decorative?: boolean;
  readonly className?: string;
  readonly children?: ReactNode;
}

export const SCENE_NARROW = "(max-width: 47.99rem)";

function cropStyle(picture: ScenePicture): CSSProperties {
  return { "--scene-focus": picture.focus ?? "50% 50%" } as CSSProperties;
}

/** 자리 크기에 맞는 파일 하나만 받는다. */
function clipFile(media: SceneMedia, upright: boolean, compact: boolean): string | undefined {
  if (!media.clip) return undefined;
  if (upright && media.clip.tall) return media.clip.tall;
  return compact ? media.clip.small : media.clip.wide ?? media.clip.small;
}

/** 움직이는 원고 한 장. 영상이 없거나 움직임을 줄인 환경에서는 같은 그림이 그대로 보인다. */
export function ScenePanel({
  scene, ratio = "wide", playback = "view", priority = false, decorative = false, className, children,
}: ScenePanelProps) {
  const bt = useBilingual("ScenePanel");
  const media = sceneMedia(scene);
  const narrow = useMediaQuery(SCENE_NARROW);
  const upright = narrow && (ratio === "tall" || ratio === "fill");
  const picture = upright && media.tall ? media.tall : media.wide;
  const file = clipFile(media, upright, narrow || playback === "hover" || ratio === "square");
  // 이름도 멈춤 단추도 없는 장식 그림은 한 번(5초)만 움직이고 쉰다.
  const state = useScenePlayback(file !== undefined, playback, decorative ? 1 : undefined);

  return (
    <div className={cn("scene-panel", className)} data-ratio={ratio} data-running={state.running} style={cropStyle(picture)}>
      <div
        ref={state.hostRef}
        className="scene-panel__frame"
        {...(decorative ? { "aria-hidden": true } : { role: "img", "aria-label": bt(media.ko, media.en) })}
      >
        <img
          className="scene-panel__still"
          src={picture.src}
          {...(picture.small ? { srcSet: `${picture.small} ${picture.width / 2}w, ${picture.src} ${picture.width}w`, sizes: playback === "hover" || ratio === "square" ? "(max-width: 48rem) 45vw, 20rem" : "(max-width: 48rem) 100vw, 75rem" } : {})}
          alt=""
          width={picture.width}
          height={picture.height}
          loading={priority ? "eager" : "lazy"}
          decoding="async"
          {...(priority ? { fetchPriority: "high" as const } : {})}
        />
        {state.attached && file ? (
          <video
            key={file}
            ref={state.videoRef}
            className="scene-panel__clip"
            src={file}
            muted
            playsInline
            preload="auto"
            disablePictureInPicture
            tabIndex={-1}
            onEnded={state.onEnded}
            onError={state.onFail}
          />
        ) : null}
      </div>
      {children}
      {state.attached && playback === "view" && !decorative ? (
        <button
          type="button"
          className="scene-panel__toggle"
          onClick={state.toggle}
          aria-label={state.running ? bt("장면 멈춤", "Pause scene") : bt("장면 재생", "Play scene")}
        >
          {state.running ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
        </button>
      ) : null}
    </div>
  );
}
