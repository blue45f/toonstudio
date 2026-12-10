import { OrthographicCamera, PerspectiveCamera, Raycaster, Vector2, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { beginStudioBg3dPlacementNormalDrag, resolveStudioBg3dPlacementNormalDrag } from "./studio-bg3d-placement-normal-drag";
import type { StudioBg3dPlacementPose } from "./studio-bg3d-placement-session";

const placement: StudioBg3dPlacementPose = { targetKind: "surface", worldPosition: [1, 2, 3], worldNormal: [1, 0, 0], yawDegrees: 0, scaleFactor: 1, axisLock: "none" };
function ray(camera: PerspectiveCamera | OrthographicCamera, x: number, y: number) {
  const caster = new Raycaster(); caster.setFromCamera(new Vector2(x, y), camera); return caster.ray.clone();
}

describe("접촉면 법선을 따르는 Shift 배치", () => {
  it.each([new PerspectiveCamera(60, 1, 0.1, 100), new OrthographicCamera(-5, 5, 5, -5, 0.1, 100)])("실제 $type 광선에서 시작 점프 없이 법선 축만 움직인다", camera => {
    camera.position.set(1, 2, 13); camera.lookAt(1, 2, 3); camera.updateMatrixWorld(true); camera.updateProjectionMatrix();
    const initialRay = ray(camera, 0.1, 0.2);
    const drag = beginStudioBg3dPlacementNormalDrag({ placement, ray: initialRay, camera, clientY: 40, viewportHeight: 100 });
    if (!drag) throw new Error("법선 드래그 누락");
    expect(resolveStudioBg3dPlacementNormalDrag(drag, initialRay, 40)?.surfaceHit?.point).toEqual([1, 2, 3]);
    const moved = resolveStudioBg3dPlacementNormalDrag(drag, ray(camera, 0.5, 0.2), 40)?.surfaceHit;
    expect(moved?.point[0]).toBeGreaterThan(1); expect(moved?.point.slice(1)).toEqual([2, 3]); expect(moved?.normal).toEqual([1, 0, 0]);
  });

  it("카메라와 법선이 평행해도 화면의 수직 이동을 현재 투영 배율로 변환한다", () => {
    const camera = new OrthographicCamera(-5, 5, 5, -5, 0.1, 100); camera.position.set(11, 2, 3); camera.lookAt(1, 2, 3); camera.updateMatrixWorld(true);
    const initialRay = ray(camera, 0, 0), drag = beginStudioBg3dPlacementNormalDrag({ placement, ray: initialRay, camera, clientY: 50, viewportHeight: 100 });
    if (!drag) throw new Error("평행 드래그 누락");
    expect(drag.initialParameter).toBeNull();
    expect(resolveStudioBg3dPlacementNormalDrag(drag, initialRay, 40)?.surfaceHit?.point).toEqual([2, 2, 3]);
    expect(resolveStudioBg3dPlacementNormalDrag(drag, initialRay, NaN)).toBeNull();
    expect(resolveStudioBg3dPlacementNormalDrag(drag, initialRay, -200_000)).toBeNull();
    expect(placement.worldPosition).toEqual([1, 2, 3]); expect(drag.anchor).toEqual(new Vector3(1, 2, 3));
  });
});
