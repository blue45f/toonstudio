import type { WebGLRenderer } from "three";

import { buildStudioMannequinSpec, type StudioMannequinJointId, type StudioMannequinSpec, type StudioMannequinVec3 } from "../studio-mannequin-model";
import { createStudioMannequinRestPose, type StudioMannequinPose } from "../studio-mannequin-poses";
import type { StudioMannequinFigureId, StudioMannequinFigureMaterials, StudioMannequinSceneFigure } from "../studio-mannequin-scene-figure";
import type { StudioMannequinImportedCandidate } from "./studio-mannequin-imported-candidate";
import { createStudioMannequinImportedSceneFigure } from "./studio-mannequin-imported-figure";
import type { StudioMannequinImportedActorState, StudioMannequinImportedState } from "./studio-mannequin-imported-state";

export interface StudioMannequinImportedRestoreFigure {
  readonly spec: StudioMannequinSpec;
  readonly pose: StudioMannequinPose;
  readonly offset?: StudioMannequinVec3;
  readonly yawRad?: number;
  readonly candidate?: StudioMannequinImportedCandidate;
  readonly joints?: StudioMannequinImportedActorState["joints"];
}
export interface StudioMannequinImportedSceneApi {
  getState(): StudioMannequinImportedState | undefined;
  hasFigure(id: StudioMannequinFigureId): boolean;
  canEditJoint(id: StudioMannequinFigureId, joint: StudioMannequinJointId): boolean;
  loadContext(): { host: HTMLElement; renderer?: WebGLRenderer };
  apply(id: StudioMannequinFigureId, candidate: StudioMannequinImportedCandidate, joints: unknown): StudioMannequinImportedActorState;
  remove(id: StudioMannequinFigureId): void;
  restore(input: { lead: StudioMannequinImportedRestoreFigure; partner: StudioMannequinImportedRestoreFigure | null }, beforeCommit?: () => void): void;
}

/** 모델 후보를 모두 준비한 뒤 같은 동기 구간에서 실제 figure 소유권을 교체한다. */
export function createStudioMannequinImportedScene(input: {
  readonly getFigure: (id: StudioMannequinFigureId) => StudioMannequinSceneFigure | null;
  readonly replaceFigure: (id: StudioMannequinFigureId, next: StudioMannequinSceneFigure | null) => void;
  readonly createFigure: (id: StudioMannequinFigureId, spec: StudioMannequinSpec, pose: StudioMannequinPose) => StudioMannequinSceneFigure;
  readonly materials: StudioMannequinFigureMaterials;
  readonly onChanged: (notifyPose: boolean) => void;
  readonly assertAvailable: () => void;
  readonly loadContext: () => { host: HTMLElement; renderer?: WebGLRenderer };
}): StudioMannequinImportedSceneApi {
  const records = new Map<StudioMannequinFigureId, { figure: StudioMannequinSceneFigure; state: StudioMannequinImportedActorState }>();
  function state() {
    const result: Partial<Record<StudioMannequinFigureId, StudioMannequinImportedActorState>> = {};
    for (const [id, entry] of records) {
      if (input.getFigure(id) === entry.figure) result[id] = entry.state;
      else records.delete(id);
    }
    return Object.keys(result).length ? Object.freeze(result) : undefined;
  }
  function requireFigure(id: StudioMannequinFigureId) {
    input.assertAvailable();
    const figure = input.getFigure(id);
    if (!figure) throw new Error("The selected mannequin figure is unavailable.");
    return figure;
  }
  function prepare(id: StudioMannequinFigureId, request: StudioMannequinImportedRestoreFigure) {
    let descriptor: StudioMannequinImportedActorState | undefined;
    const figure = request.candidate
      ? request.candidate.attach(request.joints, (rig, currentDescriptor, disposeAsset) => {
          const candidate = createStudioMannequinImportedSceneFigure({ id, rig, spec: request.spec, pose: request.pose,
            materials: input.materials, disposeAsset });
          descriptor = currentDescriptor;
          return candidate;
        })
      : input.createFigure(id, request.spec, request.pose);
    try {
      figure.setPlacement(request.offset ?? [0, 0, 0], request.yawRad ?? 0);
      return { figure, descriptor };
    } catch (cause) { figure.dispose(); throw cause; }
  }
  function record(id: StudioMannequinFigureId, prepared: ReturnType<typeof prepare> | null) {
    if (prepared?.descriptor) records.set(id, { figure: prepared.figure, state: prepared.descriptor });
    else records.delete(id);
  }
  return {
    getState: state,
    hasFigure: id => input.getFigure(id) !== null,
    canEditJoint(id, joint) { return !state()?.[id] || Boolean(records.get(id)?.state.joints[joint]); },
    loadContext() { input.assertAvailable(); return input.loadContext(); },
    apply(id, candidate, joints) {
      const previous = requireFigure(id);
      const existing = state(), otherId = id === "lead" ? "partner" : "lead";
      if ((existing?.[otherId]?.model.byteSize ?? 0) + candidate.model.byteSize > candidate.maximumModelBytes) {
        throw new Error("The mannequin models exceed this device's scene model budget.");
      }
      let descriptor: StudioMannequinImportedActorState | undefined;
      const figure = candidate.attach(joints, (rig, currentDescriptor, disposeAsset) => {
        const next = createStudioMannequinImportedSceneFigure({ id, rig,
          spec: buildStudioMannequinSpec(previous.spec().params), pose: createStudioMannequinRestPose(), materials: input.materials, disposeAsset });
        descriptor = currentDescriptor;
        return next;
      });
      try {
        figure.setPlacement([previous.root.position.x, previous.root.position.y, previous.root.position.z], previous.root.rotation.y);
        input.assertAvailable();
      } catch (cause) { figure.dispose(); throw cause; }
      if (!descriptor) { figure.dispose(); throw new Error("Imported model descriptor is missing."); }
      input.replaceFigure(id, figure); records.set(id, { figure, state: descriptor }); previous.dispose();
      input.onChanged(true);
      return descriptor;
    },
    remove(id) {
      const previous = requireFigure(id);
      if (!state()?.[id]) return;
      const next = input.createFigure(id, buildStudioMannequinSpec(previous.spec().params), previous.readPose());
      next.setPlacement([previous.root.position.x, previous.root.position.y, previous.root.position.z], previous.root.rotation.y);
      input.replaceFigure(id, next); records.delete(id); previous.dispose(); input.onChanged(true);
    },
    restore(request, beforeCommit) {
      input.assertAvailable();
      const candidates = [request.lead.candidate, request.partner?.candidate].filter((candidate): candidate is StudioMannequinImportedCandidate => Boolean(candidate));
      const totalBytes = candidates.reduce((total, candidate) => total + candidate.model.byteSize, 0);
      if (candidates.some(candidate => totalBytes > candidate.maximumModelBytes)) {
        throw new Error("The mannequin models exceed this device's scene model budget.");
      }
      let lead: ReturnType<typeof prepare> | undefined, partner: ReturnType<typeof prepare> | null = null;
      try {
        lead = prepare("lead", request.lead);
        partner = request.partner ? prepare("partner", request.partner) : null;
        input.assertAvailable();
        beforeCommit?.();
      } catch (cause) { lead?.figure.dispose(); partner?.figure.dispose(); throw cause; }
      const oldLead = input.getFigure("lead"), oldPartner = input.getFigure("partner");
      input.replaceFigure("lead", lead.figure); input.replaceFigure("partner", partner?.figure ?? null);
      record("lead", lead); record("partner", partner); oldLead?.dispose(); oldPartner?.dispose(); input.onChanged(false);
    },
  };
}
