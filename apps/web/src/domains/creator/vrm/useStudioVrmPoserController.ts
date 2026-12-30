/**
 * Studio VRM poser controller — wires extracted state/runtime slices.
 */
import { useLayoutEffect, useRef } from "react";

import { StudioVrmPngWorkerSession } from "./studio-vrm-png-worker-session";
import { useStudioVrmPoserBroadcast } from "./useStudioVrmPoserBroadcast";
import { useStudioVrmPoserIk } from "./useStudioVrmPoserIk";
import { useStudioVrmPoserInstall } from "./useStudioVrmPoserInstall";
import { useStudioVrmPoserNotice } from "./useStudioVrmPoserNotice";
import { useStudioVrmPoserPoseEdit } from "./useStudioVrmPoserPoseEdit";
import { useStudioVrmPoserPoseLibrary } from "./useStudioVrmPoserPoseLibrary";
import { useStudioVrmPoserRuntimeA } from "./useStudioVrmPoserRuntimeA";
import { useStudioVrmPoserRuntimeB } from "./useStudioVrmPoserRuntimeB";
import { useStudioVrmPoserRuntimeC } from "./useStudioVrmPoserRuntimeC";
import { useStudioVrmPoserRuntimeD } from "./useStudioVrmPoserRuntimeD";
import { useStudioVrmPoserRuntimeE } from "./useStudioVrmPoserRuntimeE";
import { useStudioVrmPoserShare } from "./useStudioVrmPoserShare";
import { useStudioVrmPoserState } from "./useStudioVrmPoserState";
import { useStudioVrmContextRecovery } from "./useStudioVrmContextRecovery";
import { useStudioVrmPendingCanvasDrop } from "./useStudioVrmPendingCanvasDrop";

import type { StudioVrmPoserHost, StudioVrmPoserImpl } from "./StudioVrmPoserHost";
import type { StudioVrmPoserProps } from "./StudioVrmPoserTypes";

function forwardImpl<K extends keyof StudioVrmPoserImpl>(
  impl: Partial<StudioVrmPoserImpl>,
  key: K,
) {
  return (...args: Parameters<StudioVrmPoserImpl[K]>): ReturnType<StudioVrmPoserImpl[K]> => {
    const fn = impl[key] as
      | ((...params: Parameters<StudioVrmPoserImpl[K]>) => ReturnType<StudioVrmPoserImpl[K]>)
      | undefined;
    if (!fn) throw new Error(`StudioVrmPoserImpl.${String(key)} accessed before initialization`);
    return fn(...args);
  };
}

export function useStudioVrmPoserController(props: StudioVrmPoserProps, onEscapeClose?: () => void): StudioVrmPoserHost {
  const state = useStudioVrmPoserState(props);
  const pngSessionRef = useRef<StudioVrmPngWorkerSession | null>(null);
  useLayoutEffect(() => {
    if (!props.open) return;
    const session = new StudioVrmPngWorkerSession();
    pngSessionRef.current = session;
    return () => {
      pngSessionRef.current = null;
      session.dispose();
    };
  }, [props.open, state.activeModelId]);
  const impl: Partial<StudioVrmPoserImpl> = {};
  const initial = Object.assign(state, {
    pngSessionRef,
    __impl: impl,
    commitFullStateRestore: forwardImpl(impl, "commitFullStateRestore"),
    applyProportionRigState: forwardImpl(impl, "applyProportionRigState"),
    rememberCharacterSelection: forwardImpl(impl, "rememberCharacterSelection"),
    clearCurrentVrm: forwardImpl(impl, "clearCurrentVrm"),
    installVrm: forwardImpl(impl, "installVrm"),
  });
  const notice = useStudioVrmPoserNotice(initial);
  const runtimeA = useStudioVrmPoserRuntimeA(notice);
  const ik = useStudioVrmPoserIk(runtimeA);
  const runtimeB = useStudioVrmPoserRuntimeB(ik);
  const broadcast = useStudioVrmPoserBroadcast(runtimeB, onEscapeClose);
  const runtimeC = useStudioVrmPoserRuntimeC(broadcast);
  const poseLibrary = useStudioVrmPoserPoseLibrary(runtimeC);
  const share = useStudioVrmPoserShare(poseLibrary);
  const runtimeD = useStudioVrmPoserRuntimeD(share);
  const install = useStudioVrmPoserInstall(runtimeD);
  const h = useStudioVrmPoserPoseEdit(install);
  const captureHost = useStudioVrmPoserRuntimeE(h);
  useStudioVrmPendingCanvasDrop({
    open: props.open,
    blocked: Boolean(captureHost.broadcastPreviewActive || captureHost.cutPaintSession),
    handleFileChange: captureHost.handleFileChange,
    onApplyVrmaPose: (bones) => {
      captureHost.setActivePoseId?.("custom");
      captureHost.setCustomBones?.(bones);
    },
    setLibraryError: captureHost.setLibraryError,
    notify: captureHost.notify,
  });
  return useStudioVrmContextRecovery(captureHost);
}
