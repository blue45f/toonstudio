import { createContext, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";

import type { GeneratedModelPlacement } from "./StudioAi3dModelPlacement";
import { isModelTurn, MAX_MODEL_HEIGHT_CM, modelHeightFloorCm } from "./studio-model-placement-values";

export type StudioGeneratedModelInput = {
  readonly placement: GeneratedModelPlacement;
} & ({ readonly blob: Blob; readonly revisionId: string } | { readonly file: File });

type StudioGeneratedModelRequest = StudioGeneratedModelInput & { readonly ownerId: string | null };

export interface StudioGeneratedModel {
  readonly placement: GeneratedModelPlacement;
  readonly scope: string;
  readonly ownerId: string | null;
  readonly file: File;
  readonly origin: "studio-generated" | "user-file";
  readonly controller: AbortController;
}
export interface StudioGeneratedModelBridge {
  readonly scope: string;
  readonly incoming: StudioGeneratedModel | null;
  readonly begin: (request: StudioGeneratedModelRequest) => boolean;
  readonly finish: (model: StudioGeneratedModel) => void;
}

/** 툴 팝오버가 닫혀도 해당 원고의 현재 페이지만 모델을 인수할 수 있다. */
export const StudioGeneratedModelContext = createContext<StudioGeneratedModelBridge | null>(null);

export function useStudioGenerated3dHostBridge(
  scope: string, ownerId: string | null, stageOpen: boolean, enabled: boolean,
): StudioGeneratedModelBridge {
  const [request, setRequest] = useState<StudioGeneratedModel | null>(null);
  const current = useRef<StudioGeneratedModel | null>(null);
  const live = useRef(false);
  // 요청을 내려받는 동안 다른 원고를 열었다가 돌아온 경우도 구분한다.
  const session = useMemo(() => ({ scope, ownerId, enabled }), [scope, ownerId, enabled]);
  const active = useRef(session);

  const finish = useCallback((model: StudioGeneratedModel) => {
    if (current.current !== model) return;
    current.current = null;
    model.controller.abort();
    setRequest(null);
  }, []);
  useLayoutEffect(() => {
    live.current = true;
    active.current = session;
    return () => {
      live.current = false;
      current.current?.controller.abort();
    };
  }, [session]);

  const incoming = enabled && stageOpen && request?.scope === scope && request.ownerId === ownerId
    && !request.controller.signal.aborted ? request : null;
  useLayoutEffect(() => {
    if (request && !incoming) finish(request);
  }, [finish, request, incoming]);

  const begin = useCallback((input: StudioGeneratedModelRequest) => {
    const { placement, ownerId: sender } = input;
    if (!live.current || session !== active.current || !session.enabled || sender !== session.ownerId || current.current
      || (placement.classification !== "character" && placement.classification !== "prop" && placement.classification !== "set")
      || (placement.yawOffsetDegrees !== undefined && !isModelTurn(placement.yawOffsetDegrees))
      || !Number.isFinite(placement.heightMeters) || placement.heightMeters < modelHeightFloorCm(placement.classification) / 100
      || placement.heightMeters > MAX_MODEL_HEIGHT_CM / 100) return false;
    let file: File;
    if ("file" in input) {
      if (!(input.file instanceof File) || !/\.glb$/iu.test(input.file.name) || input.file.size < 20) return false;
      file = input.file;
    } else {
      const { blob, revisionId } = input;
      if (!sender || !(blob instanceof Blob) || blob.size < 20 || blob.size > 100 * 1024 * 1024
        || !/^3drev_[a-f0-9]{16,64}$/u.test(revisionId)) return false;
      file = new File([blob], `${revisionId}.glb`, { type: "model/gltf-binary" });
    }
    const model: StudioGeneratedModel = {
      scope: session.scope, ownerId: sender,
      origin: "file" in input ? "user-file" : "studio-generated",
      placement: { classification: placement.classification, heightMeters: placement.heightMeters,
        ...(placement.yawOffsetDegrees && { yawOffsetDegrees: placement.yawOffsetDegrees }),
        ...(placement.classification === "character" && placement.keepRigPose && { keepRigPose: true as const }) },
      file,
      controller: new AbortController(),
    };
    current.current = model;
    setRequest(model);
    return true;
  }, [session]);
  return useMemo(() => ({ scope, incoming, begin, finish }), [begin, finish, incoming, scope]);
}
