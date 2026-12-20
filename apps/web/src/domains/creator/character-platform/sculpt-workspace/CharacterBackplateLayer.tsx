/**
 * 원고 백플레이트 레이어 — 셰이퍼 무대에서 WebGL 캔버스 "뒤"(DOM 순서상 앞)에 깔리는 화면 전용 그림.
 *
 * 구도 가이드와 같은 규칙: WebGL 장면 밖의 DOM 이라 캡처 · PNG · PSD · 컷 갱신에 절대 들어가지 않는다.
 * 레이어가 켜져 있는 동안만 뷰포트 바탕색과 투명 격자를 걷어 알파를 비운 캔버스 뒤로 비친다
 * (`character-backplate.css`). 위치는 출력 프레임(연결 컷이면 컷 프레임)에 맞춘다.
 */
import { useCallback, useEffect, useRef, useState } from "react";

import "./character-backplate.css";
import { extractBackplateOutline, resolveBackplateDisplayRect } from "./backplate-frame";
import { useBackplateSurface } from "./backplate-surface";

import type { CharacterFrameRect, CharacterOutputFraming } from "./character-sculpt-framing";
import type { CharacterBackplateController, CharacterBackplateSource } from "./useCharacterBackplate";
import type { CSSProperties } from "react";

const OUTLINE_VIDEO_EDGE = 960;
const OUTLINE_VIDEO_INTERVAL_MS = 120;

type StillView = { readonly url: string } | { readonly canvas: HTMLCanvasElement } | null;

/** 윤곽 캔버스를 만든다. 다른 출처 그림이 섞여 픽셀을 읽을 수 없으면(SecurityError) null. */
function outlineCanvas(source: { canvas: HTMLCanvasElement; width: number; height: number }): HTMLCanvasElement | null {
  try {
    const pixels = source.canvas.getContext("2d")?.getImageData(0, 0, source.width, source.height);
    const out = document.createElement("canvas");
    out.width = source.width;
    out.height = source.height;
    const context = out.getContext("2d");
    if (!pixels || !context) return null;
    context.putImageData(new ImageData(extractBackplateOutline(pixels), source.width, source.height), 0, 0);
    return out;
  } catch {
    return null;
  }
}

/**
 * 정지 그림(컷 · 이미지)을 원본 또는 윤곽 PNG 객체 URL 로 만든다. 캔버스를 PNG 로 읽을 수 없으면(다른 출처 그림이
 * 섞인 컷) 캔버스 자체를 그대로 보여 준다.
 */
function useStillView(source: CharacterBackplateSource | null, outline: boolean): StillView {
  const [view, setView] = useState<StillView>(null);
  useEffect(() => {
    if (!source || source.kind === "window" || typeof document === "undefined") { setView(null); return; }
    const canvas = (outline ? outlineCanvas(source) : null) ?? source.canvas;
    let alive = true;
    let created: string | null = null;
    try {
      if (typeof canvas.toBlob !== "function" || typeof URL.createObjectURL !== "function") throw new Error("no blob");
      canvas.toBlob((blob) => {
        if (!alive) return;
        if (!blob) { canvas.dataset.characterBackplateCanvas = "true"; setView({ canvas }); return; }
        created = URL.createObjectURL(blob);
        setView({ url: created });
      }, "image/png");
    } catch {
      canvas.dataset.characterBackplateCanvas = "true";
      setView({ canvas });
    }
    return () => {
      alive = false;
      if (created) URL.revokeObjectURL(created);
    };
  }, [source, outline]);
  return view;
}

/** 영상 한 장을 줄여 그린 뒤 소벨 선만 남긴다. 표면 크기는 호출자가 정한다. */
function drawVideoOutline(video: HTMLVideoElement, context: CanvasRenderingContext2D, width: number, height: number) {
  context.drawImage(video, 0, 0, width, height);
  const outline = extractBackplateOutline(context.getImageData(0, 0, width, height));
  context.putImageData(new ImageData(outline, width, height), 0, 0);
}

function percentBox(rect: CharacterFrameRect): CSSProperties {
  return {
    position: "absolute",
    left: `${rect.x * 100}%`,
    top: `${rect.y * 100}%`,
    width: `${rect.width * 100}%`,
    height: `${rect.height * 100}%`,
  };
}

export function CharacterBackplateLayer({ backplate, framing, suspended = false }: {
  readonly backplate: CharacterBackplateController;
  readonly framing: CharacterOutputFraming;
  /** 부위 확대 중에는 원고를 가리되 사용자의 표시 설정과 정지 그림은 그대로 둔다. */
  readonly suspended?: boolean;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const surface = useBackplateSurface(rootRef);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const outlineRef = useRef<HTMLCanvasElement>(null);
  const { source, visible, opacity, outline, cutAspect, sourceSize, setWindowSize } = backplate;
  const shown = Boolean(source && visible);
  const still = useStillView(shown ? source : null, outline);
  const stream = source?.kind === "window" ? source.stream : null;
  // 영상 요소는 「배경 보이기」를 끄고 켜거나 프레임이 다시 잡힐 때마다 새로 만들어진다. 스트림이 그대로여도
  // 새 요소에 붙여야 하므로 콜백 ref 로 붙인다(떼어 낸 요소는 스트림을 놓는다). 윤곽 보기도 이 요소에서 프레임을 읽는다.
  const attachVideo = useCallback((video: HTMLVideoElement | null) => {
    const previous = videoRef.current;
    if (previous && previous !== video) previous.srcObject = null;
    videoRef.current = video;
    if (!video || !stream) return;
    video.srcObject = stream;
    void video.play().catch(() => undefined);
  }, [stream]);
  // 실시간 창의 윤곽 보기: 영상 프레임을 긴 변 960 px 로 줄여 초당 약 8장 선만 남긴다.
  const outlineActive = Boolean(outline && shown);
  useEffect(() => {
    if (!outlineActive || !stream) return;
    let timer = 0;
    const draw = () => {
      const video = videoRef.current;
      const canvas = outlineRef.current;
      if (video && canvas && video.videoWidth > 0) {
        const scale = Math.min(1, OUTLINE_VIDEO_EDGE / Math.max(video.videoWidth, video.videoHeight));
        const width = Math.max(3, Math.round(video.videoWidth * scale));
        const height = Math.max(3, Math.round(video.videoHeight * scale));
        if (canvas.width !== width) canvas.width = width;
        if (canvas.height !== height) canvas.height = height;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (context) drawVideoOutline(video, context, width, height);
      }
      timer = window.setTimeout(draw, OUTLINE_VIDEO_INTERVAL_MS);
    };
    draw();
    return () => window.clearTimeout(timer);
  }, [outlineActive, stream]);

  // 투시선도 같은 함수로 이 사각형에 기댄다(CharacterBackplateControls).
  const rect = surface && source ? resolveBackplateDisplayRect({
    surfaceWidth: surface.width, surfaceHeight: surface.height, cutAspect, aspect: framing.aspect, pixels: framing.pixels, sourceSize,
  }) : null;

  return (
    <div
      ref={rootRef}
      aria-hidden="true"
      hidden={suspended}
      data-character-backplate-layer={shown && !suspended ? "on" : "off"}
      data-character-backplate-source={source?.kind ?? "none"}
      className="pointer-events-none absolute overflow-hidden"
      style={surface ? { left: surface.x, top: surface.y, width: surface.width, height: surface.height, opacity } : undefined}
    >
      {shown && rect ? (
        <div style={percentBox(rect)} className="bg-[oklch(0.97_0.005_85)]" data-character-backplate-frame="true">
          {still && "url" in still ? <img src={still.url} alt="" draggable={false} className="block size-full select-none object-fill" /> : null}
          {still && "canvas" in still ? (
            <div className="size-full [&>canvas]:block [&>canvas]:size-full" ref={(node) => {
              if (node && node.firstChild !== still.canvas) node.replaceChildren(still.canvas);
            }} />
          ) : null}
          {stream ? (
            <>
              <video
                ref={attachVideo}
                muted
                playsInline
                autoPlay
                onLoadedMetadata={(event) => setWindowSize({ width: event.currentTarget.videoWidth, height: event.currentTarget.videoHeight })}
                className={outline ? "sr-only" : "block size-full object-fill"}
              />
              {outline ? <canvas ref={outlineRef} data-character-backplate-canvas="true" className="block size-full" /> : null}
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
