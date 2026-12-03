import { useCallback, useLayoutEffect, useRef } from "react";

import { getAuthSession, getAuthSessionRevision } from "@/domains/auth/public/session/auth-session-state";

import type { StudioVirtualStageKind } from "./office2d/studio-virtual-space-stage-mode";
import { captureStudioVirtualPhoto } from "./studio-virtual-space-photo-mode";

export function useStudioVirtualPhotoDownload({ stageKind, actorId, ready, worldScope, bt, notify }: {
  readonly stageKind: StudioVirtualStageKind;
  readonly actorId: string | null;
  readonly ready: boolean;
  readonly worldScope: string;
  readonly bt: (ko: string, en: string) => string;
  readonly notify: (message: string, tone: "success" | "error") => void;
}) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const ownerRef = useRef<object | null>(null);

  useLayoutEffect(() => {
    ownerRef.current = ready ? {} : null;
    return () => { ownerRef.current = null; };
  }, [actorId, ready, stageKind, worldScope]);

  const capture = useCallback(() => {
    const stage = stageRef.current;
    const owner = ownerRef.current;
    if (!stage || !owner || (getAuthSession()?.user.id ?? null) !== actorId) return;
    const authRevision = getAuthSessionRevision();
    const isCurrent = () => stageRef.current === stage && ownerRef.current === owner
      && getAuthSessionRevision() === authRevision;
    void captureStudioVirtualPhoto(stage, stageKind, isCurrent).then(
      ({ bytes }) => {
        if (isCurrent()) {
          notify(bt(`월드 사진 다운로드를 시작했어요 · ${Math.max(1, Math.round(bytes / 1024))}KB`, "World photo download started"), "success");
        }
      },
      () => {
        if (isCurrent()) notify(bt("사진을 저장하지 못했어요.", "Photo failed."), "error");
      },
    );
  }, [actorId, bt, notify, stageKind]);

  return { stageRef, capture };
}
