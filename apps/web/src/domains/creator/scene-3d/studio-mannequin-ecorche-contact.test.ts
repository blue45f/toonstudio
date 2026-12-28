import * as THREE from "three";
import { describe, expect, it } from "vitest";

import {
  buildStudioMannequinEcorchePrimitives,
  buildStudioMannequinLoftTubes,
  type StudioMannequinLoftTubeSpec,
} from "./studio-mannequin-ecorche-anatomy";
import { buildStudioMannequinPalmLoft } from "./studio-mannequin-hand-geometry";
import {
  STUDIO_MANNEQUIN_ARCHETYPE_PRESETS,
  STUDIO_MANNEQUIN_BODY_PRESETS,
  buildStudioMannequinSpec,
} from "./studio-mannequin-model";
import { buildStudioMannequinLoftGeometry } from "./studio-mannequin-overlays";

const bodies = Object.values({ ...STUDIO_MANNEQUIN_BODY_PRESETS, ...STUDIO_MANNEQUIN_ARCHETYPE_PRESETS });

/** 손목 쪽 단면의 정점을 관절구 중심에서 잰다. 다면체는 삼각형마다 정점이 중복된다. */
function endRadius(tube: StudioMannequinLoftTubeSpec, length: number): number {
  const geometry = buildStudioMannequinLoftGeometry(tube);
  const vertices = geometry.getAttribute("position");
  let maxRadius = 0;
  for (let i = 0; i < vertices.count; i++) {
    const y = vertices.getY(i) + length;
    if (y < length * 0.1) {
      maxRadius = Math.max(maxRadius, Math.hypot(vertices.getX(i), y, vertices.getZ(i)));
    }
  }
  geometry.dispose();
  return maxRadius;
}

/** 실제 단면을 잇는 삼각형과 닿는 위치를 바깥쪽에서 찾는다. */
function surfacePoint(tube: StudioMannequinLoftTubeSpec, center: THREE.Vector3, outward: THREE.Vector3) {
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(buildStudioMannequinLoftGeometry(tube), material);
  const ray = new THREE.Raycaster(center.clone().add(outward), outward.clone().negate());
  const hit = ray.intersectObject(mesh)[0];
  mesh.geometry.dispose();
  material.dispose();
  if (!hit) throw new Error(`${tube.id} 표면을 찾지 못했습니다.`);
  return hit.point;
}

describe.each(["ecorche", "planar"] as const)("%s 손목·손바닥 밀착", surfaceMode => {
  it.each(bodies)("$label 양쪽 아래팔이 손목까지 완만하게 이어지고 엄지두덩은 하이파이브 접촉면 안에 남는다", ({ params }) => {
    const spec = buildStudioMannequinSpec(params);
    const tubes = buildStudioMannequinLoftTubes(spec, { surfaceMode });
    const muscles = buildStudioMannequinEcorchePrimitives(spec, { surfaceMode });
    for (const arm of [spec.chains.leftArm, spec.chains.rightArm]) {
      const hand = arm.effectorJointId;
      const wrist = spec.primitives.find(p => p.jointId === hand && p.materialRole === "joint" && !p.handPart);
      const palm = spec.primitives.find(p => p.jointId === hand && p.handPart === "palm");
      const tube = tubes.find(t => t.jointId === arm.midJointId);
      const ulna = muscles.find(p => p.jointId === arm.midJointId && p.materialRole === "landmark");
      const thenar = muscles.find(p => p.jointId === hand && p.materialRole === "body");
      if (!tube || wrist?.kind !== "sphere" || palm?.kind !== "sphere" || ulna?.kind !== "sphere" || thenar?.kind !== "sphere") {
        throw new Error(`${arm.id} 아래팔 또는 손의 표면 정보가 없습니다.`);
      }

      // 손목이 돌아가도 단면이 드러나지 않도록 관절구의 안쪽에 충분한 굵기로 들어간다.
      const radius = endRadius(tube, arm.lowerLength);
      expect(radius).toBeLessThan(wrist.radius);
      expect(radius).toBeGreaterThan(wrist.radius * 0.85);
      const bone = new THREE.Vector3(...ulna.center);
      const axis = new THREE.Vector3(bone.x, 0, bone.z).normalize();
      const depth = surfacePoint(tube, bone, axis).sub(bone).dot(axis);
      expect(depth).toBeGreaterThan(0);
      expect(ulna.radius - depth).toBeGreaterThan(0);
      expect(ulna.radius - depth).toBeLessThan(wrist.radius * 0.2);

      const handLength = palm.radius / 0.34;
      const palmTube = buildStudioMannequinPalmLoft(hand, handLength);
      const pad = new THREE.Vector3(...thenar.center);
      const surface = surfacePoint(palmTube, pad, new THREE.Vector3(0, 0, 1));
      const tip = pad.z + thenar.radius * (thenar.scale?.[2] ?? 1);
      expect(pad.z).toBeLessThan(surface.z);
      expect(tip).toBeGreaterThan(surface.z);
      expect(tip).toBeLessThan(0.116 * handLength);
    }
  });
});
