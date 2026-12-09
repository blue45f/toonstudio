import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";

import { buildStudioMannequinSpec, STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS, type StudioMannequinJointId } from "../studio-mannequin-model";
import { createStudioMannequinOpenPoseCapture, readStudioMannequinOpenPoseSnapshot } from "./studio-mannequin-openpose-capture";
import { visibleStudioOpenPosePoint } from "./studio-mannequin-openpose";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==";
function figure() {
  const spec = buildStudioMannequinSpec(STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS);
  const root = new THREE.Group();
  const joints = new Map<StudioMannequinJointId, THREE.Group>();
  for (const joint of spec.joints) {
    const node = new THREE.Group();
    node.position.fromArray(joint.offset);
    const parent = joint.parentId ? joints.get(joint.parentId) : root;
    if (!parent) throw new Error("Missing parent in model fixture");
    parent.add(node);
    joints.set(joint.id, node);
  }
  return { root, spec: () => spec, joints: () => joints };
}
function setup() {
  const lead = figure();
  const partner = figure();
  partner.root.position.set(0.8, 0.1, -0.2);
  partner.root.rotation.y = Math.PI / 3;
  const camera = new THREE.PerspectiveCamera(45, 1.5, 0.05, 60);
  camera.position.set(0, 0.9, 3.5);
  camera.lookAt(0, 0.9, 0);
  const encode = vi.fn(async (_rgba: Uint8ClampedArray) => PNG);
  const input = { getFigures: () => [lead, partner], getCamera: () => camera, getDimensions: () => ({ width: 120, height: 80 }), unavailable: () => false, timeoutMs: 15000, maxPixels: 10000 };
  return { lead, partner, camera, encode, input, capture: createStudioMannequinOpenPoseCapture(input, encode) };
}

describe("실제 관절·머리 형상·인물 배치를 읽는 OpenPose 캡처", () => {
  it("COCO 18의 어깨를 쇄골 루트가 아닌 상완 원점에 매핑한다", () => {
    const s = setup();
    const snapshot = readStudioMannequinOpenPoseSnapshot(s.input.getFigures(), s.camera, s.input.getDimensions());
    expect(snapshot.people.map((p) => p.length)).toEqual([18, 18]);
    expect(snapshot.people[0]).not.toEqual(snapshot.people[1]);
    const shoulder = s.lead.joints().get("rightUpperArm");
    if (!shoulder) throw new Error("Missing shoulder fixture");
    const p = shoulder.getWorldPosition(new THREE.Vector3()).project(s.camera);
    const actual = snapshot.people[0]?.[2];
    if (!actual) throw new Error("Missing projected shoulder");
    expect(actual[0] / actual[3]).toBeCloseTo(p.x, 10);
    expect(actual[1] / actual[3]).toBeCloseTo(p.y, 10);
    const left = snapshot.people[0]?.[5];
    const neck = snapshot.people[0]?.[1];
    expect(left).toBeDefined();
    expect(neck).toBeDefined();
  });

  it("팔·골반·머리 회전과 상대 인물의 배치가 캡처에 반영된다", () => {
    const s = setup();
    const read = () => readStudioMannequinOpenPoseSnapshot(s.input.getFigures(), s.camera, s.input.getDimensions());
    const before = read();
    const arm = s.lead.joints().get("leftUpperArm");
    const head = s.lead.joints().get("head");
    const pelvis = s.lead.joints().get("pelvis");
    if (!arm || !head || !pelvis) throw new Error("Missing pose fixture");
    arm.rotation.z = 1.1;
    head.rotation.y = 0.8;
    pelvis.position.y += 0.15;
    s.partner.root.position.x += 0.3;
    const after = read();
    expect(after.people[0]?.[7]).not.toEqual(before.people[0]?.[7]);
    expect(after.people[0]?.[0]).not.toEqual(before.people[0]?.[0]);
    expect(after.people[0]?.[8]).not.toEqual(before.people[0]?.[8]);
    expect(after.people[1]).not.toEqual(before.people[1]);
    const landmarks = s.lead.spec().primitives.filter((p) => p.kind === "sphere" && p.landmarkId);
    expect(landmarks).toHaveLength(5);
    expect(after.people[0]?.every(visibleStudioOpenPosePoint)).toBe(true);
  });

  it("프레임 비율·픽셀·옵션을 정본 PNG 인코더에 전달하고 AI 출처를 만들지 않는다", async () => {
    const s = setup();
    const signal = new AbortController().signal;
    const result = await s.capture(2, { signal });
    expect(result).toEqual({ pngDataUrl: PNG, width: 120, height: 80 });
    expect(s.encode).toHaveBeenCalledOnce();
    expect(s.encode).toHaveBeenCalledWith(expect.any(Uint8ClampedArray), expect.objectContaining({ width: 120, height: 80 }), { signal, timeoutMs: 15000, shareStartupBudget: true });
    const rgba = s.encode.mock.calls[0]?.[0];
    expect(rgba?.length).toBe(120 * 80 * 4);
    expect(rgba?.every((v, i) => i % 4 !== 3 || v === 255)).toBe(true);
    expect(rgba?.some((v, i) => i % 4 !== 3 && v > 0)).toBe(true);
  });

  it.each(["camera", "pose", "partner", "size", "dispose", "abort"])("인코딩 중 %s 변경 뒤 늦은 PNG는 반환하지 않는다", async (change) => {
    const s = setup();
    let complete: ((value: string) => void) | undefined;
    const encoder = vi.fn(() => new Promise<string>((resolve) => { complete = resolve; }));
    const controller = new AbortController();
    const capture = createStudioMannequinOpenPoseCapture(s.input, encoder);
    const pending = capture(2, { signal: controller.signal });
    if (change === "camera") s.camera.position.x += 1;
    if (change === "pose") {
      const arm = s.lead.joints().get("leftUpperArm");
      if (!arm) throw new Error("Missing arm");
      arm.rotation.z += 1;
    }
    if (change === "partner") s.partner.root.position.x += 1;
    if (change === "size") s.input.getDimensions = () => ({ width: 80, height: 120 });
    if (change === "dispose") s.input.unavailable = () => true;
    if (change === "abort") controller.abort();
    if (!complete) throw new Error("Encoder was not called");
    complete(PNG);
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });

  it("이미 취소됨·모든 인물 카메라 뒤·유효하지 않은 배율은 인코더를 호출하지 않는다", async () => {
    const s = setup();
    const controller = new AbortController();
    controller.abort();
    await expect(s.capture(2, { signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
    await expect(s.capture(NaN)).rejects.toThrow();
    s.camera.lookAt(0, 0.9, 10);
    await expect(s.capture(2)).rejects.toThrow("No pose is visible");
    expect(s.encode).not.toHaveBeenCalled();
  });
});
