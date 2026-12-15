/**
 * 셰이퍼 뷰포트 뒤에 까는 원고 백플레이트의 상태 소유자.
 *
 * 원천은 셋이다: 연결 컷 평탄화(컷에서 열었을 때 자동), 사용자가 넣은 이미지(드롭 · 붙여넣기 · 파일),
 * 사용자가 고른 실시간 창. 모두 화면 DOM 에만 그려지고 WebGL 장면 · 캡처 · 내보내기 · 저장 문서에는
 * 들어가지 않는다. 창 공유는 셰이퍼를 닫으면(이 훅이 해제되면) 모든 트랙을 멈춘다.
 */
import { useCallback, useContext, useEffect, useRef, useState } from "react";

import { StudioCutBackplateStageContext } from "../../studio-cuttoon-editor/studio-cut-backplate-stage-port";
import { readEditableCutFrame } from "../../vrm/studio-vrm-linked-cut-frame";
import { BACKPLATE_WINDOW_ERROR_TEXT, createBackplateWindowCapture } from "./backplate-window-capture";

import type { BackplateWindowCapture } from "./backplate-window-capture";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";
import type { StudioVrmCameraSettings, StudioVrmSceneDocument } from "../../vrm/studio-vrm-scene-document";
import type { Vector3 } from "three";
import type { StudioLocalScreenShareStatus } from "../../virtual-space/studio-virtual-space-screen-share";

export type CharacterBackplateSource =
  | { readonly kind: "cut"; readonly canvas: HTMLCanvasElement; readonly width: number; readonly height: number }
  | { readonly kind: "image"; readonly canvas: HTMLCanvasElement; readonly width: number; readonly height: number; readonly name: string }
  | { readonly kind: "window"; readonly stream: MediaStream };

export interface CharacterBackplateHostView {
  /** 연결 컷에서 열었을 때의 저장 장면. 새로 만들기면 undefined. */
  readonly initialScene: StudioVrmSceneDocument | undefined;
  readonly initialDataUrl?: string;
}

/** 투시 맞춤 · 발 위치가 쓰는 포저 호스트의 좁은 면. 카메라는 뷰포트 API 로만 바꾼다. */
export interface CharacterBackplateCameraHost {
  readonly status: unknown;
  readonly isCapturing?: unknown;
  readonly isSharingPose?: unknown;
  readonly isThumbnailCapturing?: unknown;
  readonly viewportApiRef?: { readonly current: {
    readCamera(): StudioVrmCameraSettings | null;
    restoreCamera(settings: StudioVrmCameraSettings): void;
  } | null };
  readonly vrm?: { readonly scene?: { getWorldPosition(target: Vector3): Vector3 } } | null;
}

/** 열린 호스트 묶음에서 백플레이트가 읽는 값만 고른다. */
export function backplateHostView(h: StudioVrmPoserHost): CharacterBackplateHostView {
  return { initialScene: h.initialScene, initialDataUrl: h.initialDataUrl };
}

export function backplateCameraHost(h: StudioVrmPoserHost): CharacterBackplateCameraHost {
  return {
    status: h.status, isCapturing: h.isCapturing, isSharingPose: h.isSharingPose,
    isThumbnailCapturing: h.isThumbnailCapturing, viewportApiRef: h.viewportApiRef, vrm: h.vrm,
  };
}

const MAX_IMAGE_BYTES = 50 * 1024 * 1024;
const MAX_IMAGE_EDGE = 4096;

/** 이미지 파일을 기기 안에서 디코드해 캔버스로 만든다(긴 변 4096 px 상한). 업로드하지 않는다. */
export async function decodeBackplateImage(file: Blob): Promise<{ canvas: HTMLCanvasElement; width: number; height: number }> {
  if (!file.type.startsWith("image/")) throw new Error("이미지 파일만 배경으로 쓸 수 있어요.");
  if (file.size > MAX_IMAGE_BYTES) throw new Error("50 MB 보다 큰 이미지는 배경으로 쓸 수 없어요.");
  if (typeof createImageBitmap !== "function" || typeof document === "undefined") {
    throw new Error("이 브라우저에서는 이미지를 읽을 수 없어요.");
  }
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("이미지를 그릴 캔버스를 만들지 못했어요.");
    context.drawImage(bitmap, 0, 0, width, height);
    return { canvas, width, height };
  } finally {
    bitmap.close();
  }
}

export function useCharacterBackplate(h: CharacterBackplateHostView) {
  const port = useContext(StudioCutBackplateStageContext);
  const cutFrame = readEditableCutFrame(h.initialScene, h.initialDataUrl);
  const cutAspect = cutFrame ? cutFrame.source.render.width / cutFrame.source.render.height : null;
  const cutAvailable = Boolean(port && cutFrame && port.targetElement());
  const [source, setSource] = useState<CharacterBackplateSource | null>(null);
  const [visible, setVisible] = useState(true);
  const [opacity, setOpacity] = useState(0.7);
  const [outline, setOutline] = useState(false);
  const [notice, setNotice] = useState<{ readonly tone: "info" | "bad"; readonly text: string } | null>(null);
  const [windowStatus, setWindowStatus] = useState<StudioLocalScreenShareStatus>("idle");
  /** 창 영상의 픽셀 크기. 영상 요소가 메타데이터를 읽으면 레이어가 채운다. */
  const [windowSize, setWindowSize] = useState<{ readonly width: number; readonly height: number } | null>(null);
  /** 프레임 안에 비율을 지켜 담을 원천 크기(레이어와 투시선이 함께 쓴다). 컷은 컷 프레임을 그대로 채운다. */
  const sourceSize = source?.kind === "image" ? { width: source.width, height: source.height }
    : source?.kind === "window" ? windowSize : null;
  const [panelOpen, setPanelOpen] = useState(false);
  /** 셰이퍼의 Esc 처리기가 먼저 부른다: 패널이 열려 있으면 패널만 닫고 true. */
  const closePanel = () => {
    if (!panelOpen) return false;
    setPanelOpen(false);
    return true;
  };
  const captureRef = useRef<BackplateWindowCapture | null>(null);
  const sourceIntent = useRef(0);
  const manualChoice = useRef(false);
  const autoLoadedRef = useRef(false);

  // Invalidate slow decode/import results and stop every capture track when closing.
  // Reset the auto-load latch so React StrictMode can replay a cancelled initial load.
  useEffect(() => () => {
    sourceIntent.current += 1;
    autoLoadedRef.current = false;
    const capture = captureRef.current;
    captureRef.current = null;
    capture?.stop();
  }, []);

  const stopWindow = useCallback(() => { captureRef.current?.stop(); }, []);

  const beginStaticSource = useCallback((isManual: boolean) => {
    if (isManual) manualChoice.current = true;
    const intent = ++sourceIntent.current;
    // A picker is not a selected source. Cancel it immediately so a late
    // stream cannot replace the newer choice while its decode is pending.
    if (captureRef.current?.state().status === "requesting") stopWindow();
    return intent;
  }, [stopWindow]);

  const loadCutSource = useCallback(async (isManual: boolean) => {
    if (!port) return false;
    const intent = beginStaticSource(isManual);
    try {
      const { flattenCutBackplate } = await import("./backplate-cut-flatten");
      if (sourceIntent.current !== intent) return false;
      const result = flattenCutBackplate(port);
      if (!result.ok) {
        setNotice({ tone: "bad", text: result.message });
        return false;
      }
      stopWindow();
      setSource({ kind: "cut", canvas: result.canvas, width: result.width, height: result.height });
      setVisible(true);
      setNotice(result.characterExcluded ? null : { tone: "info", text: "원고에서 캐릭터 레이어를 찾지 못해 컷 자리 전체를 깔았어요." });
      return true;
    } catch {
      if (sourceIntent.current === intent) {
        setNotice({ tone: "bad", text: "연결 컷 배경을 읽지 못했어요." });
      }
      return false;
    }
  }, [beginStaticSource, port, stopWindow]);
  const loadCut = useCallback(() => loadCutSource(true), [loadCutSource]);

  // A late-hydrated cut may provide the default, but never override an explicit choice.
  useEffect(() => {
    if (!cutAvailable || autoLoadedRef.current || manualChoice.current) return;
    autoLoadedRef.current = true;
    void loadCutSource(false);
  }, [cutAvailable, loadCutSource]);

  const loadImage = useCallback(async (file: Blob, name = "이미지") => {
    const intent = beginStaticSource(true);
    try {
      const decoded = await decodeBackplateImage(file);
      if (sourceIntent.current !== intent) return;
      stopWindow();
      setSource({ kind: "image", ...decoded, name });
      setVisible(true);
      setNotice(null);
    } catch (error) {
      if (sourceIntent.current !== intent) return;
      setNotice({ tone: "bad", text: error instanceof Error ? error.message : "이미지를 읽지 못했어요." });
    }
  }, [beginStaticSource, stopWindow]);

  /** 사용자 클릭 처리기에서만 부른다. */
  const startWindow = useCallback(async () => {
    manualChoice.current = true;
    sourceIntent.current += 1;
    captureRef.current ??= createBackplateWindowCapture((state, stream) => {
      if (!captureRef.current) return;
      setWindowStatus(state.status);
      if (state.status === "previewing" && stream) {
        setSource({ kind: "window", stream });
        setVisible(true);
        setNotice(null);
      } else if (state.status === "failed" && state.error) {
        setNotice({ tone: "bad", text: BACKPLATE_WINDOW_ERROR_TEXT[state.error] });
      }
      if (state.status !== "previewing") {
        setSource((current) => current?.kind === "window" ? null : current);
      }
    });
    await captureRef.current.start();
  }, []);

  const clear = useCallback(() => {
    manualChoice.current = true;
    sourceIntent.current += 1;
    stopWindow();
    setSource(null);
    setNotice(null);
  }, [stopWindow]);

  return {
    source, visible, setVisible, opacity, setOpacity, outline, setOutline, notice, setNotice,
    cutAspect, cutAvailable, windowStatus, sourceSize, setWindowSize, loadCut, loadImage, startWindow, stopWindow, clear,
    panelOpen, setPanelOpen, closePanel,
  };
}

export type CharacterBackplateController = ReturnType<typeof useCharacterBackplate>;
