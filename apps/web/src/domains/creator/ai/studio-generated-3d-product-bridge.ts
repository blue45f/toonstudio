import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState } from "react";

import { StudioArtworkSelectionContext } from "../cuttoon-editor/studio-artwork-selection";
import type { GeneratedModelPlacement } from "./StudioAi3dModelPlacement";
import { useStudio3dHandoffAccount } from "./studio-3d-handoff-account";
import type { StudioAi3dSeedInbox } from "./studio-ai-3d-seed-handoff";
import { isModelTurn, MAX_MODEL_HEIGHT_CM, modelHeightFloorCm } from "./studio-model-placement-values";

export type StudioGeneratedModelInput = {
  readonly placement: GeneratedModelPlacement;
} & ({ readonly blob: Blob; readonly revisionId: string } | { readonly file: File });

type ModelRequest = StudioGeneratedModelInput & { readonly ownerId: string | null };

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
  readonly artwork?: StudioAi3dSeedInbox;
  readonly incoming: StudioGeneratedModel | null;
  readonly begin: (request: ModelRequest) => boolean;
  readonly finish: (model: StudioGeneratedModel) => void;
}

/** 툴 팝오버가 닫혀도 해당 원고의 현재 페이지만 모델을 인수할 수 있다. */
export const StudioGeneratedModelContext = createContext<StudioGeneratedModelBridge | null>(null);

export function useStudioGenerated3dHostBridge(
  scope: string, ownerId: string | null, stageOpen: boolean, enabled: boolean, aiOpen = false,
): StudioGeneratedModelBridge {
  const [request, setRequest] = useState<StudioGeneratedModel | null>(null);
  const current = useRef<typeof request>(null);
  // 같은 원고를 다시 열어도 이전 요청은 받지 않는다.
  const account = useStudio3dHandoffAccount();
  // 원화 선택 창을 닫은 뒤에도 전송 직전에 같은 선택인지 확인한다.
  const selection = useContext(StudioArtworkSelectionContext);
  const latestSelection = useRef(selection);
  useLayoutEffect(() => { latestSelection.current = selection; }, [selection]);
  const session = useMemo<StudioAi3dSeedInbox>(() => ({
    scope, ownerId, account, enabled: enabled && ownerId === account.userId && account.isCurrent(),
    readSelection: () => latestSelection.current,
  }), [scope, ownerId, enabled, account]);
  const active = useRef<typeof session | null>(null);

  const finish = useCallback((model: StudioGeneratedModel) => {
    if (current.current !== model) return;
    current.current = null;
    model.controller.abort();
    setRequest(null);
  }, []);
  useLayoutEffect(() => {
    active.current = session;
    const discard = () => {
      active.current = null;
      session.discard?.();
      current.current?.controller.abort();
    };
    // React가 다음 원고를 그리기 전이라도 진행 중인 가져오기는 즉시 중단한다.
    const unsubscribe = account.onChange(discard);
    return () => { unsubscribe(); discard(); };
  }, [session, account]);

  const incoming = session.enabled && stageOpen && request?.scope === scope && request.ownerId === ownerId
    && !request.controller.signal.aborted ? request : null;
  useLayoutEffect(() => {
    if (!aiOpen) session.discard?.();
    if (request && !incoming) finish(request);
  }, [aiOpen, session, finish, request, incoming]);

  const begin = useCallback((input: ModelRequest) => {
    const { classification, heightMeters, yawOffsetDegrees, keepRigPose } = input.placement;
    const { scope, ownerId, enabled } = session;
    if (session !== active.current || !enabled || !account.isCurrent() || input.ownerId !== ownerId || current.current
      || (classification !== "character" && classification !== "prop" && classification !== "set")
      || (yawOffsetDegrees !== undefined && !isModelTurn(yawOffsetDegrees))
      || !Number.isFinite(heightMeters) || heightMeters < modelHeightFloorCm(classification) / 100
      || heightMeters > MAX_MODEL_HEIGHT_CM / 100) return false;
    let file: File;
    if ("file" in input) {
      if (!(input.file instanceof File) || !/\.glb$/iu.test(input.file.name) || input.file.size < 20) return false;
      file = input.file;
    } else {
      const { blob, revisionId } = input;
      if (!ownerId || !(blob instanceof Blob) || blob.size < 20 || blob.size > 100 * 1024 * 1024
        || !/^3drev_[a-f0-9]{16,64}$/u.test(revisionId)) return false;
      file = new File([blob], `${revisionId}.glb`, { type: "model/gltf-binary" });
    }
    const model: StudioGeneratedModel = {
      scope, ownerId,
      origin: "file" in input ? "user-file" : "studio-generated",
      placement: { classification, heightMeters, ...(yawOffsetDegrees && { yawOffsetDegrees }),
        ...(classification === "character" && keepRigPose && { keepRigPose }) },
      file,
      controller: new AbortController(),
    };
    current.current = model;
    setRequest(model);
    return true;
  }, [session, account]);
  return useMemo(() => ({ scope, incoming, begin, finish, artwork: session }), [begin, finish, incoming, scope, session]);
}
