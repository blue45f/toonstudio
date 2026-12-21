import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";

import { resolveStudioVrmAdaptiveFaceSourceGeometry } from "./studio-vrm-adaptive-face-deformer";
import { createStudioVrmFacePreview } from "./studio-vrm-face-preview";
import { applyStudioVrmSemanticFaceMorphs } from "./studio-vrm-semantic-face-morph";

const first = { eyeSize: 0.75, mouthWidth: 0.45, noseWidth: 0.5 };
const second = { eyeSize: -0.8, mouthWidth: -0.6, noseWidth: 0.25 };

function avatar() {
  const scene = new THREE.Group();
  const source = new THREE.BufferGeometry().copy(new THREE.SphereGeometry(0.3, 22, 14));
  const blink = new THREE.Float32BufferAttribute(source.getAttribute("position").count * 3, 3);
  blink.name = "Fcl_EYE_Blink";
  const nose = blink.clone();
  nose.name = "noseWidthWide";
  source.morphAttributes.position = [blink, nose];
  source.morphTargetsRelative = true;
  const face = new THREE.Mesh(source);
  face.name = "FaceSkin";
  face.morphTargetInfluences = [0.37, 0.2];
  scene.add(face);
  return { scene, face, source, blink };
}

function buffer(geometry: THREE.BufferGeometry) {
  const attribute = geometry.getAttribute("position");
  if (!(attribute instanceof THREE.BufferAttribute)) throw new Error("조형 위치 버퍼가 없습니다.");
  return attribute;
}

describe("캐릭터 편집 화면의 연속 얼굴 조형", () => {
  it("위치만 갱신하고 표정과 원본을 보존하며, 초기화할 때 즉시 해제한다", () => {
    const vrm = avatar();
    const { source, face, blink } = vrm;
    const original = buffer(source).array.slice();
    const release = applyStudioVrmSemanticFaceMorphs(vrm, second);
    const expected = buffer(face.geometry).array.slice();
    release();
    const preview = createStudioVrmFacePreview(vrm);
    preview.update(first);
    const copy = face.geometry;
    const dispose = vi.fn();
    copy.addEventListener("dispose", dispose);
    expect(copy).not.toBe(source);
    expect(copy.morphAttributes.position).not.toBe(source.morphAttributes.position);
    expect(copy.morphAttributes.position?.[0]).toBe(blink);
    expect(copy.index).not.toBe(source.index);
    expect(copy.getAttribute("normal")).not.toBe(source.getAttribute("normal"));
    expect(resolveStudioVrmAdaptiveFaceSourceGeometry(copy)).toBe(source);
    const position = buffer(copy);
    const { array, version } = position;
    expect(array).not.toEqual(expected);
    expect(face.morphTargetInfluences?.[1]).toBeCloseTo(0.6);
    if (!face.morphTargetInfluences) throw new Error("표정 가중치가 없습니다.");
    face.morphTargetInfluences[0] = 0.72;
    copy.computeBoundingSphere();
    copy.computeBoundingBox();
    position.addUpdateRange(2, 3);
    preview.update(second);
    expect(face.geometry).toBe(copy);
    expect(copy.boundingBox).toBeNull();
    expect(copy.boundingSphere).toBeNull();
    expect(buffer(copy)).toBe(position);
    expect(position.array).toBe(array);
    expect(position.updateRanges).toEqual([]);
    expect(position.version).toBe(version + 1);
    expect(array).toEqual(expected);
    expect(face.morphTargetInfluences).toEqual([0.72, 0.4]);
    expect(dispose).not.toHaveBeenCalled();
    face.visible = false;
    preview.update(undefined);
    expect(face.visible).toBe(false);
    expect(face.geometry).toBe(source);
    expect(face.morphTargetInfluences).toEqual([0.72, 0.2]);
    expect(buffer(source).array).toEqual(original);
    expect(resolveStudioVrmAdaptiveFaceSourceGeometry(copy)).toBe(copy);
    expect(dispose).toHaveBeenCalledOnce();
    preview.dispose();
    expect(dispose).toHaveBeenCalledOnce();
  });

  it("같은 위치 버퍼를 한 번만 쓰고 포즈에 따라 분리·합류할 때 묶음 전체를 교체한다", () => {
    const vrm = avatar();
    const { scene, face, source } = vrm;
    const siblingSource = source.clone().setAttribute("position", buffer(source));
    const sibling = new THREE.Mesh(siblingSource);
    sibling.name = "FaceSkin";
    scene.add(sibling);
    const preview = createStudioVrmFacePreview(vrm);
    preview.update(first);
    const shared = buffer(face.geometry);
    const version = shared.version;
    const dispose = vi.fn();
    face.geometry.addEventListener("dispose", dispose);
    sibling.geometry.addEventListener("dispose", dispose);
    preview.update(second);
    expect(buffer(face.geometry)).toBe(shared);
    expect(buffer(sibling.geometry)).toBe(shared);
    expect(shared.version).toBe(version + 1);
    sibling.position.x = 0.002;
    preview.update(first);
    expect(dispose).toHaveBeenCalledTimes(2);
    expect(buffer(face.geometry)).not.toBe(buffer(sibling.geometry));
    sibling.position.x = 0;
    preview.update(second);
    expect(buffer(face.geometry)).toBe(buffer(sibling.geometry));
    sibling.removeFromParent();
    preview.update(first);
    expect(sibling.geometry).toBe(siblingSource);
    preview.dispose();
    expect(face.geometry).toBe(source);
  });

  it("원본 속성·인덱스·표정 변경, 버퍼 교체, 기기 해제 후의 임시 지오메트리를 재사용하지 않는다", () => {
    const vrm = avatar();
    const { source, face, blink } = vrm;
    const preview = createStudioVrmFacePreview(vrm);
    preview.update(first);
    const check = (change: () => void) => {
      const copy = face.geometry;
      const dispose = vi.fn();
      copy.addEventListener("dispose", dispose);
      change();
      preview.update(second);
      expect(face.geometry).not.toBe(copy);
      expect(dispose).toHaveBeenCalledOnce();
    };
    check(() => { source.setAttribute("position", buffer(source).clone()); });
    const index = source.index;
    if (!index) throw new Error("얼굴 삼각형 인덱스가 없습니다.");
    check(() => { index.setX(0, index.getX(0) + 1); });
    check(() => { source.getAttribute("uv").setX(3, 0.67); });
    check(() => { source.setDrawRange(3, 60); });
    check(() => { blink.needsUpdate = true; });
    const morph = source.morphAttributes.position;
    if (!morph) throw new Error("표정의 위치 버퍼가 없습니다.");
    check(() => { morph[0] = blink.clone(); });
    check(() => { source.dispose(); });
    check(() => { face.geometry.dispose(); });
    const replaced = face.geometry;
    const owned = buffer(replaced);
    check(() => { replaced.setAttribute("position", buffer(source)); });
    expect(buffer(replaced)).toBe(owned);
    const next = source.clone();
    const weights = face.morphTargetInfluences;
    face.geometry = next;
    face.morphTargetInfluences = [0.5, 0.7];
    preview.update(first);
    expect(weights).toEqual([0.37, 0.2]);
    expect(face.morphTargetInfluences?.[1]).toBeCloseTo(0.85);
    preview.dispose();
    expect(face.geometry).toBe(next);
    expect(face.morphTargetInfluences).toEqual([0.5, 0.7]);
  });

  it("같은 모델의 제어권이 바뀌어도 조형이 누적되지 않고 다른 장면은 독립적으로 유지된다", () => {
    const vrm = avatar(), other = avatar();
    const a = createStudioVrmFacePreview(vrm);
    const b = createStudioVrmFacePreview(vrm);
    const c = createStudioVrmFacePreview(other);
    a.update(first);
    const dispose = vi.fn();
    vrm.face.geometry.addEventListener("dispose", dispose);
    c.update(first);
    expect(dispose).not.toHaveBeenCalled();
    b.update(second);
    expect(dispose).toHaveBeenCalledOnce();
    expect(resolveStudioVrmAdaptiveFaceSourceGeometry(vrm.face.geometry)).toBe(vrm.source);
    expect(vrm.face.morphTargetInfluences?.[1]).toBeCloseTo(0.4);
    a.dispose();
    expect(vrm.face.geometry).not.toBe(vrm.source);
    b.dispose();
    expect(vrm.face.geometry).toBe(vrm.source);
    expect(other.face.geometry).not.toBe(other.source);
    c.dispose();
    expect(other.face.geometry).toBe(other.source);
    a.update(first);
    const originalScene = vrm.scene;
    vrm.scene = other.scene;
    a.update(second);
    expect(vrm.face.geometry).toBe(vrm.source);
    expect(other.face.geometry).not.toBe(other.source);
    a.dispose();
    expect(other.face.geometry).toBe(other.source);
    vrm.scene = originalScene;
  });

  it("도중에 메시 복제나 고유 표정 적용이 실패하면 이미 적용한 부분도 원복한다", () => {
    const vrm = avatar(), sibling = avatar();
    const { scene, face, source } = vrm;
    const preview = createStudioVrmFacePreview(vrm);
    preview.update(first);
    const dispose = vi.fn();
    face.geometry.addEventListener("dispose", dispose);
    scene.add(sibling.face);
    if (!sibling.source.index) throw new Error("두 번째 얼굴 인덱스가 없습니다.");
    vi.spyOn(sibling.source.index, "clone").mockImplementationOnce(() => { throw new Error("인덱스 복제 실패"); });
    expect(() => preview.update(second)).toThrow("인덱스 복제 실패");
    expect(dispose).toHaveBeenCalledOnce();
    expect(face.geometry).toBe(source);
    expect(face.morphTargetInfluences).toEqual([0.37, 0.2]);
    const weights = sibling.face.morphTargetInfluences;
    if (!weights) throw new Error("두 번째 얼굴의 표정 가중치가 없습니다.");
    Object.defineProperty(weights, "1", { writable: false });
    expect(() => preview.update(first)).toThrow(TypeError);
    expect(face.geometry).toBe(source);
    expect(sibling.face.geometry).toBe(sibling.source);
    expect(face.morphTargetInfluences).toEqual([0.37, 0.2]);
    Object.defineProperty(weights, "1", { writable: true });
    preview.update(first);
    expect(face.geometry).not.toBe(source);
    preview.dispose();
    expect(face.geometry).toBe(source);
    expect(sibling.face.geometry).toBe(sibling.source);
  });

  it("일반 세션과 공동 장면의 검증은 편집용 재사용을 거치지 않고 즉시 해제한다", () => {
    const vrm = avatar();
    const ref: { current: (() => boolean) | null } = { current: null };
    const acquire = vi.fn();
    for (const projection of [undefined, ref]) {
      const release = applyStudioVrmSemanticFaceMorphs(vrm, first, projection, projection && acquire);
      if (projection) expect(projection.current?.()).toBe(true);
      const dispose = vi.fn();
      vrm.face.geometry.addEventListener("dispose", dispose);
      release();
      expect(vrm.face.geometry).toBe(vrm.source);
      expect(dispose).toHaveBeenCalledOnce();
      expect(ref.current).toBeNull();
    }
    expect(acquire).not.toHaveBeenCalled();
  });
});
