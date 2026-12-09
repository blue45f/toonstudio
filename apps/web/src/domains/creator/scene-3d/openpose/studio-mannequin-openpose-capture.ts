import type { Camera } from "three";

import type { StudioMannequinCaptureResult } from "../studio-mannequin-capture-result";
import type { StudioMannequinJointId, StudioMannequinVec3 } from "../studio-mannequin-model";
import type { StudioMannequinSceneFigure } from "../studio-mannequin-scene-figure";
import { STUDIO_OPENPOSE_JOINTS, STUDIO_OPENPOSE_LIMBS, clipStudioOpenPoseLimb, projectStudioOpenPosePoint, renderStudioOpenPoseRgba, visibleStudioOpenPosePoint, type StudioOpenPoseJoint, type StudioOpenPoseSnapshot } from "./studio-mannequin-openpose";

type Figure = Pick<StudioMannequinSceneFigure, "root" | "joints" | "spec">;
const JOINTS: Partial<Record<StudioOpenPoseJoint, StudioMannequinJointId>> = {
  rightShoulder: "rightUpperArm", rightElbow: "rightLowerArm", rightWrist: "rightHand",
  leftShoulder: "leftUpperArm", leftElbow: "leftLowerArm", leftWrist: "leftHand",
  rightHip: "rightUpperLeg", rightKnee: "rightLowerLeg", rightAnkle: "rightFoot",
  leftHip: "leftUpperLeg", leftKnee: "leftLowerLeg", leftAnkle: "leftFoot",
};

/** 프리셋 이름이나 별도 운동학 복제본 대신 실제 렌더 관절 트리를 읽는다. */
export function readStudioMannequinOpenPoseSnapshot(
  figures: readonly Figure[], camera: Camera, dimensions: { width: number; height: number },
): StudioOpenPoseSnapshot {
  camera.updateMatrixWorld(true);
  const projection = camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse).elements;
  const people = figures.map((figure) => {
    figure.root.updateWorldMatrix(true, true);
    const joints = figure.joints();
    const readJoint = (id: StudioMannequinJointId): StudioMannequinVec3 => {
      const joint = joints.get(id);
      if (!joint) throw new Error("OpenPose joint is missing: " + id);
      const p = joint.getWorldPosition(figure.root.position.clone());
      return [p.x, p.y, p.z];
    };
    const left = readJoint("leftUpperArm");
    const right = readJoint("rightUpperArm");
    return STUDIO_OPENPOSE_JOINTS.map((id) => {
      const jointId = JOINTS[id];
      let world: StudioMannequinVec3;
      if (jointId) world = readJoint(jointId);
      else if (id === "neck") world = [(left[0] + right[0]) / 2, (left[1] + right[1]) / 2, (left[2] + right[2]) / 2];
      else {
        const primitive = figure.spec().primitives.find((part) => part.kind === "sphere" && part.landmarkId === id);
        const head = joints.get("head");
        if (!head || !primitive || primitive.kind !== "sphere") throw new Error("OpenPose head landmark is missing: " + id);
        const p = head.localToWorld(head.position.clone().fromArray(primitive.center));
        world = [p.x, p.y, p.z];
      }
      return projectStudioOpenPosePoint(world, projection);
    });
  });
  return { ...dimensions, people };
}

interface CaptureInput {
  readonly getFigures: () => readonly Figure[];
  readonly getCamera: () => Camera;
  readonly getDimensions: (scale: number) => { width: number; height: number };
  readonly unavailable: () => boolean;
  readonly timeoutMs: number;
  readonly maxPixels: number;
}
type Encoder = (rgba: Uint8ClampedArray, dimensions: { width: number; height: number }, options: { signal?: AbortSignal; timeoutMs: number; shareStartupBudget: boolean }) => Promise<string>;

/** 장면과 카메라를 첫 await 이전에 동결하고 인코딩 뒤에도 같은 범위인지 확인한다. */
export function createStudioMannequinOpenPoseCapture(input: CaptureInput, encoder: Encoder) {
  return async (scale: number, options: { signal?: AbortSignal } = {}): Promise<StudioMannequinCaptureResult> => {
    const assertAvailable = () => {
      if (options.signal?.aborted || input.unavailable()) throw new DOMException("OpenPose capture is no longer current", "AbortError");
    };
    const snapshot = () => {
      assertAvailable();
      return readStudioMannequinOpenPoseSnapshot(input.getFigures(), input.getCamera(), input.getDimensions(scale));
    };
    if (!Number.isFinite(scale) || scale <= 0) throw new RangeError("Invalid OpenPose capture scale");
    const captured = snapshot();
    const signature = JSON.stringify(captured);
    const visible = captured.people.some((points) => points.some(visibleStudioOpenPosePoint) || STUDIO_OPENPOSE_LIMBS.some(([from, to]) => {
      const a = points[from];
      const b = points[to];
      return a && b && clipStudioOpenPoseLimb(a, b) !== null;
    }));
    if (!visible) throw new Error("No pose is visible in the current camera");
    const rgba = renderStudioOpenPoseRgba(captured, input.maxPixels);
    const pngDataUrl = await encoder(rgba, captured, { signal: options.signal, timeoutMs: input.timeoutMs, shareStartupBudget: true });
    assertAvailable();
    if (signature !== JSON.stringify(snapshot())) throw new DOMException("The pose or camera changed during capture", "AbortError");
    return { pngDataUrl, width: captured.width, height: captured.height };
  };
}
