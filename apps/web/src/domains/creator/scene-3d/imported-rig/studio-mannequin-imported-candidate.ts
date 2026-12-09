import type { Object3D } from "three";

import { listStudioMannequinImportedBones, resolveStudioMannequinImportedMapping } from "./studio-mannequin-imported-mapping";
import { parseStudioMannequinImportedJointPaths } from "./studio-mannequin-imported-paths";
import type { StudioMannequinImportedRig } from "./studio-mannequin-imported-rig-map";
import type { StudioMannequinImportedActorState } from "./studio-mannequin-imported-state";

/** 후보와 장면 사이에서 GPU/geometry/texture 해제 책임을 정확히 한 번 넘긴다. */
export function createStudioMannequinImportedCandidate(input: {
  readonly root: Object3D;
  readonly model: StudioMannequinImportedActorState["model"];
  readonly maximumModelBytes: number;
  readonly dispose: () => unknown;
}) {
  let state: "pending" | "attached" | "disposed" = "pending";
  const wasDisposed = () => state === "disposed";
  function disposeAsset() {
    if (state === "disposed") return;
    state = "disposed"; input.dispose();
  }
  try {
    if (!Number.isSafeInteger(input.maximumModelBytes) || input.maximumModelBytes <= 0
      || input.model.byteSize > input.maximumModelBytes) throw new Error("Invalid mannequin model budget.");
    const choices = listStudioMannequinImportedBones(input.root);
    return {
      model: input.model, choices, maximumModelBytes: input.maximumModelBytes,
      get available() { return state === "pending"; },
      attach<T>(value: unknown, accept: (rig: StudioMannequinImportedRig, descriptor: StudioMannequinImportedActorState, dispose: () => void) => T): T {
        if (state !== "pending") throw new Error("Imported model candidate is no longer available.");
        const joints = parseStudioMannequinImportedJointPaths(value);
        if (!joints) throw new Error("Imported model requires a valid joint mapping.");
        const rig = resolveStudioMannequinImportedMapping(input.root, joints);
        const descriptor: StudioMannequinImportedActorState = { version: 1, model: input.model, joints, calibration: "canonical-rest-v1" };
        const result = accept(rig, descriptor, disposeAsset);
        if (wasDisposed()) throw new Error("Imported model was disposed while applying.");
        state = "attached";
        return result;
      },
      // 적용된 뒤 UI가 닫혀도 장면 소유 모델을 해제하지 않는다.
      dispose() { if (state === "pending") disposeAsset(); },
    };
  } catch (cause) { disposeAsset(); throw cause; }
}

export type StudioMannequinImportedCandidate = ReturnType<typeof createStudioMannequinImportedCandidate>;
