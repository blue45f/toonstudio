import { useEffect, useEffectEvent, useRef } from "react";

import {
  consumeStudioCanvasPending3dDrop,
  type StudioCanvasPending3dDrop,
} from "../canvas/studio-canvas-drop-import";

import type { Dispatch, SetStateAction } from "react";

import type { Bg3dModelImportItem } from "./bg3d-model-library";
import type { StudioBg3dModelImportActions } from "./studio-bg3d-editor-model-import-actions";

const DROPPED_3D_SCENE_DEFAULT_RIGHTS: NonNullable<Bg3dModelImportItem["rights"]> = Object.freeze({
  status: "unknown",
  commercialUse: false,
  attributionRequired: false,
});

const DROPPED_3D_SCENE_FALLBACK_ERROR =
  "끌어 놓은 3D 배경 파일을 불러오지 못했어요. 파일 형식을 확인한 뒤 다시 시도해 주세요.";

export interface StudioBg3dPendingCanvasDropOptions {
  readonly open: boolean;
  readonly ready: boolean;
  readonly importModelFiles: StudioBg3dModelImportActions["importModelFiles"];
  readonly setError: Dispatch<SetStateAction<string | null>>;
}

/**
 * 2D 캔버스에 끌어 놓은 3D 배경 파일(.glb·.gltf·.obj·.skp)을 3D 작업대가 준비되는 즉시
 * 소비해 기존 verified import 경로(`importModelFiles`)로 넘긴다.
 */
export function useStudioBg3dPendingCanvasDrop({
  open,
  ready,
  importModelFiles,
  setError,
}: StudioBg3dPendingCanvasDropOptions): void {
  const activePendingRef = useRef<StudioCanvasPending3dDrop | null>(null);
  const runImport = useEffectEvent(importModelFiles);
  const reportError = useEffectEvent(setError);

  useEffect(() => {
    if (!open) {
      activePendingRef.current = null;
      return;
    }
    if (!ready) return;

    const pending = activePendingRef.current ?? consumeStudioCanvasPending3dDrop("3d-scene");
    if (!pending) return;
    activePendingRef.current = pending;

    const controller = new AbortController();
    const { signal } = controller;

    void (async () => {
      try {
        const placed = await runImport([pending.file], DROPPED_3D_SCENE_DEFAULT_RIGHTS, signal);
        if (signal.aborted) return;
        activePendingRef.current = null;
        if (!placed) {
          reportError((previous) => previous ?? DROPPED_3D_SCENE_FALLBACK_ERROR);
        }
      } catch (caught: unknown) {
        if (signal.aborted) return;
        activePendingRef.current = null;
        reportError(
          caught instanceof Error && caught.message ? caught.message : DROPPED_3D_SCENE_FALLBACK_ERROR,
        );
      }
    })();

    return () => {
      controller.abort();
    };
  }, [open, ready]);
}
