import type { CSSProperties, ReactNode } from "react";

import { useMediaQuery } from "@/shared/hooks/use-media-query";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { SCENE_NARROW } from "./scene-breakpoint";
import { sceneMedia } from "./scene-media";
import type { SceneId } from "./scene-media";
import type { SceneMedia, ScenePicture } from "./scene-types";
import { useScenePlayback } from "./use-scene-playback";
import type { ScenePlayback } from "./use-scene-playback";
import "./scene.css";

export type SceneRatio = "wide" | "photo" | "square" | "tall" | "fill" | "banner";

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

/** 작은 영상(이름-small.mp4)의 가로 화소. */
const SMALL_CLIP_WIDTH = 640;

function cropStyle(picture: ScenePicture): CSSProperties {
  return { "--scene-focus": picture.focus ?? "50% 50%" } as CSSProperties;
}

/** 화면 화소까지 따져 작은 영상으로 충분한 자리인가. 고해상도 화면의 중간 크기 자리는 큰 영상을 쓴다. */
function fitsSmallClip(slotWidth: number): boolean {
  return slotWidth > 0 && slotWidth * (window.devicePixelRatio || 1) <= SMALL_CLIP_WIDTH;
}

/**
 * 가로로 넓은 자리는 브라우저가 잰 너비로 그림을 고른다(sizes=auto, 늦게 받는 그림만 가능).
 * 모르는 브라우저와 세로로 잘리는 자리는 화면 폭 기준을 쓴다.
 */
function stillSizes(ratio: SceneRatio, tile: boolean, priority: boolean): string {
  if (ratio === "banner") return priority ? "(max-width: 48rem) 100vw, 38vw" : "auto, (max-width: 48rem) 100vw, 38vw";
  const measured = !priority && (ratio === "wide" || ratio === "photo");
  const fallback = tile ? "(max-width: 48rem) 45vw, 20rem" : "(max-width: 48rem) 100vw, 75rem";
  return measured ? `auto, ${fallback}` : fallback;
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
  const tile = playback === "hover" || ratio === "square";
  const state = useScenePlayback(media.clip !== undefined, playback);
  const file = clipFile(media, upright, narrow || tile || fitsSmallClip(state.slotWidth));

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
          {...(picture.small ? { srcSet: `${picture.small} ${picture.width / 2}w, ${picture.src} ${picture.width}w`, sizes: stillSizes(ratio, tile, priority) } : {})}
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
    </div>
  );
}
