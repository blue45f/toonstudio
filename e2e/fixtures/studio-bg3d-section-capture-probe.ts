import * as THREE from "three";

import { registerStudioBg3dOutputObject, registerStudioBg3dOutputObjectScope } from "../../apps/web/src/domains/creator/bg3d/studio-bg3d-output-object-scope";
import { mountStudioBg3dSectionRuntime } from "../../apps/web/src/domains/creator/bg3d/studio-bg3d-section-runtime";
import { createStudioBg3dThreeWebglCaptureAdapter } from "../../apps/web/src/domains/creator/bg3d/studio-bg3d-three-webgl-capture";
import { createStudioBg3dSectionPlane } from "../../apps/web/src/domains/creator/contracts/studio-bg3d-section-planes";

import type { StudioBg3dCapturedRaster } from "../../apps/web/src/domains/creator/bg3d/studio-bg3d-capture-adapter";

function check(value: boolean, message: string): void { if (!value) throw new Error(message); }
function pixel(raster: StudioBg3dCapturedRaster, x: number, y: number): number[] {
  return Array.from(raster.rgba.slice((y * raster.width + x) * 4, (y * raster.width + x) * 4 + 4));
}
/** 속이 빈 실제 형상의 채움·구멍·선택 범위·3평면·패스·타일을 같은 GPU에서 비교한다. */
export async function runStudioBg3dSectionCaptureProbe(renderer: THREE.WebGLRenderer) {
  const shape = new THREE.Shape(); shape.moveTo(-0.75, -0.75); shape.lineTo(0.75, -0.75);
  shape.lineTo(0.75, 0.75); shape.lineTo(-0.75, 0.75); shape.closePath();
  const hole = new THREE.Path(); hole.moveTo(-0.25, -0.25); hole.lineTo(-0.25, 0.25);
  hole.lineTo(0.25, 0.25); hole.lineTo(0.25, -0.25); hole.closePath(); shape.holes.push(hole);
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false }); geometry.translate(0, 0, -0.5);
  const material = new THREE.MeshStandardMaterial({ color: "#888888", side: THREE.DoubleSide });
  const ring = new THREE.Mesh(geometry, material), otherGeometry = new THREE.BoxGeometry(0.4, 0.4, 1);
  const otherMaterial = new THREE.MeshStandardMaterial({ color: "#dd4422" }), other = new THREE.Mesh(otherGeometry, otherMaterial);
  const group = new THREE.Group(), outside = new THREE.Group(); group.add(ring); outside.add(other);
  const scene = new THREE.Scene(); scene.add(group, outside, new THREE.AmbientLight("#ffffff", 3));
  registerStudioBg3dOutputObject(group, "ring"); registerStudioBg3dOutputObject(outside, "other");
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10); camera.position.set(0, 0, 3); camera.lookAt(0, 0, 0); camera.updateMatrixWorld(true);
  const adapter = createStudioBg3dThreeWebglCaptureAdapter({ renderer, scene, camera });
  const plane = { ...createStudioBg3dSectionPlane("z", "앞면", [0, 0, 0], [0, 0, -1]), color: "#2244cc" };
  const originalClipping = renderer.clippingPlanes, originalLocalClipping = renderer.localClippingEnabled;
  let runtime = mountStudioBg3dSectionRuntime(scene, renderer, [plane], () => {});
  const request = { width: 64, height: 64, includeDepth: true, includeNormals: true,
    includeSixPass: true, background: { color: "#000000", alpha: 0 } };
  try {
    renderer.render(scene, camera);
    const full = await adapter.capture(request); check(pixel(full, 32, 32)[3] === 255, "선택 전 중앙 솔리드가 표시되지 않았어요.");
    registerStudioBg3dOutputObjectScope(scene, { mode: "selected", nodeIds: ["ring"] });
    const selected = await adapter.capture(request), cap = pixel(selected, 48, 32), opening = pixel(selected, 32, 32);
    const holeIndex = 32 * 64 + 32, capIndex = 32 * 64 + 48;
    check(cap[3] === 255 && cap[2] > cap[0] + 40, `절단면의 실제 채움 색이 없어요: ${cap}`);
    check(opening[3] === 0 && selected.depth?.[holeIndex] === 1 && selected.normalRgba?.[holeIndex * 4 + 3] === 0
      && selected.flatColorRgba?.[holeIndex * 4 + 3] === 0, "단면의 구멍 또는 제외한 모델이 beauty·기하·6패스에서 채워졌어요.");
    check((selected.depth?.[capIndex] ?? 1) < 1 && selected.normalRgba?.[capIndex * 4 + 3] === 255,
      "실제 단면이 깊이와 노멀 패스에 포함되지 않았어요.");
    const tiled = adapter.createTiledCapture?.(); if (!tiled) throw new Error("단면 타일 출력 연결 없음");
    let tileDifference = 0;
    try {
      for (const y of [0, 32]) {
        const tile = await tiled.capture({ ...request, height: 32 }, { fullWidth: 64, fullHeight: 64, x: 0, y, width: 64, height: 32 });
        for (let index = 0; index < tile.rgba.length; index += 1) tileDifference = Math.max(tileDifference, Math.abs(tile.rgba[index] - selected.rgba[y * 64 * 4 + index]));
      }
    } finally { tiled.dispose(); }
    check(tileDifference <= 1, `단면 타일과 일반 프레임이 달라요: ${tileDifference}`);
    runtime.dispose();
    runtime = mountStudioBg3dSectionRuntime(scene, renderer, [plane,
      createStudioBg3dSectionPlane("x", "오른쪽", [0, 0, 0], [1, 0, 0]),
      createStudioBg3dSectionPlane("y", "위쪽", [0, 0, 0], [0, 1, 0])], () => {});
    const threePlanes = await adapter.capture(request);
    const retained = pixel(threePlanes, 48, 16), removedX = pixel(threePlanes, 16, 16), removedY = pixel(threePlanes, 48, 48);
    check(retained[3] === 255 && removedX[3] === 0 && removedY[3] === 0, "세 절단면이 같은 컷에서 함께 작동하지 않았어요.");
    check(renderer.clippingPlanes === originalClipping && renderer.localClippingEnabled === originalLocalClipping && ring.visible && other.visible,
      "단면 출력이 뷰포트의 clipping 또는 선택 범위를 복원하지 않았어요.");
    return { cap, opening, depthHole: selected.depth?.[holeIndex], sixPassHoleAlpha: selected.flatColorRgba?.[holeIndex * 4 + 3],
      tileDifference, threePlanes: { retained, removedX, removedY }, viewportRestored: true };
  } finally {
    runtime.dispose(); registerStudioBg3dOutputObjectScope(scene, null);
    geometry.dispose(); otherGeometry.dispose(); material.dispose(); otherMaterial.dispose(); scene.clear();
  }
}
