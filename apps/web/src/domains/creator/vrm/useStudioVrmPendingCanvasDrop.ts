import { useEffect, useEffectEvent, useRef } from "react";

import {
  consumeStudioCanvasPending3dDrop,
  type StudioCanvasPending3dDrop,
} from "../canvas/studio-canvas-drop-import";
import { createStudioFileChangeEvent } from "../studio-cuttoon-editor/studio-synthetic-file-change-event";

import { parseStudioVrmaFirstFramePose } from "./studio-vrm-vrma-drop-import";

import type { ChangeEvent } from "react";

import type { PoseBoneMap } from "./studio-vrm-poser-utils";
import type { StudioVrmPoserNotify } from "./useStudioVrmPoserNotice";

const VRM_DROP_FALLBACK_ERROR =
  "끌어 놓은 VRM 캐릭터 파일을 불러오지 못했어요. 파일 상태를 확인한 뒤 다시 시도해 주세요.";
const VRMA_DROP_FALLBACK_ERROR =
  "끌어 놓은 VRMA 모션 파일을 적용하지 못했어요. 정상적인 .vrma 파일인지 확인해 주세요.";

export interface StudioVrmPendingCanvasDropOptions {
  readonly open: boolean;
  readonly blocked: boolean;
  readonly handleFileChange: (event: ChangeEvent<HTMLInputElement>) => Promise<void>;
  readonly onApplyVrmaPose: (bones: PoseBoneMap, fileName: string, boneCount: number) => void;
  readonly setLibraryError: (message: string) => void;
  readonly notify?: StudioVrmPoserNotify;
}

/**
 * 2D 캔버스에 끌어 놓은 캐릭터(.vrm) 및 모션(.vrma) 파일을 VRM 포즈 작업대가 열리는 즉시
 * 소비해 기존 파일 업로드/포즈 적용 경로로 넘긴다.
 */
export function useStudioVrmPendingCanvasDrop({
  open,
  blocked,
  handleFileChange,
  onApplyVrmaPose,
  setLibraryError,
  notify,
}: StudioVrmPendingCanvasDropOptions): void {
  const pendingVrmRef = useRef<StudioCanvasPending3dDrop | null>(null);
  const pendingVrmaRef = useRef<StudioCanvasPending3dDrop | null>(null);

  const importVrm = useEffectEvent(handleFileChange);
  const applyVrma = useEffectEvent(onApplyVrmaPose);
  const reportLibraryError = useEffectEvent(setLibraryError);
  const announce = useEffectEvent((message: string, variant: "success" | "error" | "info") => {
    notify?.(message, variant);
  });

  useEffect(() => {
    if (!open) {
      pendingVrmRef.current = null;
      pendingVrmaRef.current = null;
      return;
    }
    if (blocked) return;

    const stagedVrm = pendingVrmRef.current ?? consumeStudioCanvasPending3dDrop("3d-character-vrm");
    const stagedVrma = pendingVrmaRef.current ?? consumeStudioCanvasPending3dDrop("3d-motion-vrma");
    if (!stagedVrm && !stagedVrma) return;

    if (stagedVrm) pendingVrmRef.current = stagedVrm;
    if (stagedVrma) pendingVrmaRef.current = stagedVrma;

    let cancelled = false;

    void (async () => {
      if (stagedVrm) {
        try {
          await importVrm(createStudioFileChangeEvent(stagedVrm.file));
          if (cancelled) return;
          pendingVrmRef.current = null;
        } catch (caught: unknown) {
          if (cancelled) return;
          pendingVrmRef.current = null;
          const message =
            caught instanceof Error && caught.message ? caught.message : VRM_DROP_FALLBACK_ERROR;
          reportLibraryError(message);
          announce(message, "error");
        }
      }

      if (stagedVrma && !cancelled) {
        try {
          const parsed = await parseStudioVrmaFirstFramePose(stagedVrma.file);
          if (cancelled) return;
          pendingVrmaRef.current = null;
          if (!parsed.ok) {
            reportLibraryError(parsed.errorMessage);
            announce(parsed.errorMessage, "error");
            return;
          }
          applyVrma(parsed.bones, stagedVrma.file.name, parsed.boneCount);
          announce(
            `끌어 놓은 모션(${stagedVrma.file.name})의 첫 프레임 관절 ${parsed.boneCount}개를 포즈에 적용했어요.`,
            "success",
          );
        } catch (caught: unknown) {
          if (cancelled) return;
          pendingVrmaRef.current = null;
          const message =
            caught instanceof Error && caught.message ? caught.message : VRMA_DROP_FALLBACK_ERROR;
          reportLibraryError(message);
          announce(message, "error");
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [blocked, open]);
}
