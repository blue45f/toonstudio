import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

import { installStudioBg3dAlphaShadows } from "../../apps/web/src/domains/creator/bg3d/studio-bg3d-alpha-shadows";
import { registerStudioBg3dBillboard, updateStudioBg3dBillboard } from "../../apps/web/src/domains/creator/bg3d/studio-bg3d-billboard";
import { encodeStudioBg3dImageCharacterPng } from "../../apps/web/src/domains/creator/bg3d/studio-bg3d-image-character-asset";
import { decodeStudioBg3dImageCharacter, prepareStudioBg3dImageCharacter } from "../../apps/web/src/domains/creator/bg3d/studio-bg3d-image-character-import";
import { readStudioBg3dImageCharacterSource } from "../../apps/web/src/domains/creator/bg3d/studio-bg3d-image-character-source";
import { registerStudioBg3dOutputObject, registerStudioBg3dOutputObjectScope } from "../../apps/web/src/domains/creator/bg3d/studio-bg3d-output-object-scope";
import { createStudioBg3dThreeWebglCaptureAdapter } from "../../apps/web/src/domains/creator/bg3d/studio-bg3d-three-webgl-capture";

import { runStudioBg3dSectionCaptureProbe } from "./studio-bg3d-section-capture-probe";

import type { StudioBg3dCapturedRaster } from "../../apps/web/src/domains/creator/bg3d/studio-bg3d-capture-adapter";

function check(value: boolean, message: string): void { if (!value) throw new Error(message); }
function pixel(raster: StudioBg3dCapturedRaster, x: number, y: number): number[] { return Array.from(raster.rgba.slice((y * raster.width + x) * 4, (y * raster.width + x) * 4 + 4)); }
function sourcePixels() {
  const data = new Uint8Array(10 * 10 * 4);
  for (let y = 1; y <= 8; y += 1) for (let x = 1; x <= 8; x += 1)
    data.set(y < 5 ? (x < 5 ? [37, 149, 229, 1] : [230, 30, 10, 128]) : (x < 5 ? [30, 240, 70, 255] : [0, 0, 0, 0]), (y * 10 + x) * 4);
  return { width: 10, height: 10, data };
}

/** 실제 GLB 이미지 디코드·GPU shader·readback을 검증한다. CPU mock이나 앱 전체 빌드가 아니다. */
export async function runStudioBg3dImageCharacterProbe(options: { readonly requireNativeGpu?: boolean } = {}) {
  const original = sourcePixels(), png = encodeStudioBg3dImageCharacterPng(original), file = new File([png], "character.png", { type: "image/png" });
  const signal = new AbortController().signal, decoded = await decodeStudioBg3dImageCharacter(file, signal);
  check(decoded.width === 10 && decoded.height === 10 && decoded.data.every((value, index) => value === original.data[index]), "이미지 디코딩이 방향 또는 straight-alpha RGBA를 변경했어요.");
  const codecCanvas = new OffscreenCanvas(3, 2), codecContext = codecCanvas.getContext("2d");
  if (!codecContext) throw new Error("코덱 fixture 캔버스 없음");
  codecContext.fillStyle = "#bc5940"; codecContext.fillRect(0, 0, 3, 2);
  const decodedFormats: string[] = [];
  for (const type of ["image/jpeg", "image/webp"]) {
    const blob = await codecCanvas.convertToBlob({ type, quality: 1 }), result = await decodeStudioBg3dImageCharacter(blob, signal);
    check(blob.type === type && result.width === 3 && result.height === 2 && result.data.every((value, index) => index % 4 !== 3 || value === 255), `${type} 디코딩 불일치`);
    decodedFormats.push(type);
  }
  const glb = await prepareStudioBg3dImageCharacter(file, { trim: true, heightMetres: 1.6, facing: "upright" }, signal);
  const gltf = await new GLTFLoader().parseAsync(await glb.arrayBuffer(), ""), image = readStudioBg3dImageCharacterSource(gltf.scene);
  if (!image || !(image.mesh.material instanceof THREE.MeshBasicMaterial)) throw new Error("실제 GLB 이미지 재질이 없어요.");
  const source = image.mesh.material, scene = new THREE.Scene(), display = new THREE.Group(); scene.add(display); display.add(gltf.scene);
  image.mesh.castShadow = true;
  const release = installStudioBg3dAlphaShadows(gltf.scene);
  const canvas = document.createElement("canvas"), renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false, premultipliedAlpha: false });
  renderer.setSize(64, 64, false); renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.NoToneMapping;
  const gl = renderer.getContext(), debug = gl.getExtension("WEBGL_debug_renderer_info");
  const rawName: unknown = debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  const gpu = typeof rawName === "string" ? rawName : "unknown", software = /swiftshader|llvmpipe|software|lavapipe/iu.test(gpu);
  const camera = new THREE.OrthographicCamera(-0.8, 0.8, 0.8, -0.8, 0.1, 10); camera.position.set(0, 0.8, 3); camera.lookAt(0, 0.8, 0); camera.updateMatrixWorld(true);
  const viewportCamera = new THREE.PerspectiveCamera(); viewportCamera.position.set(3, 0.8, 4); viewportCamera.lookAt(0, 0.8, 0); viewportCamera.updateMatrixWorld(true);
  const releaseFacing = registerStudioBg3dBillboard(display, "camera"); updateStudioBg3dBillboard(display, viewportCamera);
  const viewportMatrix = display.matrix.clone();
  const adapter = createStudioBg3dThreeWebglCaptureAdapter({ renderer, scene, camera });
  const materialState = { transparent: source.transparent, alphaTest: source.alphaTest, depthWrite: source.depthWrite, opacity: source.opacity };
  const receiverGeometry = new THREE.PlaneGeometry(1.6, 1.6), receiverMaterial = new THREE.MeshStandardMaterial({ color: "white", roughness: 1 });
  const receiver = new THREE.Mesh(receiverGeometry, receiverMaterial); receiver.position.set(0, 0.8, -0.5); receiver.receiveShadow = true;
  const light = new THREE.DirectionalLight("white", 2); light.position.set(0, 0.8, 4); light.target.position.set(0, 0.8, 0); light.castShadow = true;
  light.shadow.camera.left = -1; light.shadow.camera.right = 1; light.shadow.camera.top = 1; light.shadow.camera.bottom = -1;
  light.shadow.camera.near = 0.1; light.shadow.camera.far = 10; light.shadow.mapSize.set(128, 128); light.shadow.bias = 0;
  try {
    if (options.requireNativeGpu && (software || gpu === "unknown")) throw new Error(`확인된 하드웨어 GPU가 필요해요: ${gpu}`);
    const request = { width: 64, height: 64, includeDepth: true, includeNormals: true, background: { color: "#000000", alpha: 0 } };
    const raster = await adapter.capture(request), holeIndex = 48 * 64 + 48, solidIndex = 48 * 64 + 16;
    check(display.matrix.equals(viewportMatrix), "캡처가 뷰포트의 이미지 방향을 복원하지 않았어요.");
    const low = pixel(raster, 16, 16), blend = pixel(raster, 48, 16), solid = pixel(raster, 16, 48), hole = pixel(raster, 48, 48);
    check(low[3] === 1 && Math.abs(low[0] - 37) <= 3 && Math.abs(low[1] - 149) <= 3 && Math.abs(low[2] - 229) <= 3, `낮은 alpha 색 손실: ${low}`);
    check(Math.abs(blend[3] - 128) <= 1 && Math.abs(blend[0] - 230) <= 2, `반투명 색 손실: ${blend}`);
    check(solid[3] === 255 && Math.abs(solid[1] - 240) <= 2 && hole[3] === 0, `이미지 UV·피복 불일치: ${solid}/${hole}`);
    check(raster.depth !== undefined && raster.depth[holeIndex] === 1 && raster.depth[solidIndex] < 1, "깊이 출력에 투명 구멍이 남지 않았어요.");
    check(raster.normalRgba !== undefined && raster.normalRgba[holeIndex * 4 + 3] === 0 && raster.normalRgba[solidIndex * 4 + 2] >= 254, "노멀 출력에 투명 구멍이 남지 않았어요.");
    const six = await adapter.capture({ ...request, includeSixPass: true });
    check(display.matrix.equals(viewportMatrix), "중첩 6패스가 뷰포트의 이미지 방향을 복원하지 않았어요.");
    check(six.flatColorRgba !== undefined && six.flatColorRgba[holeIndex * 4 + 3] === 0 && six.flatColorRgba[solidIndex * 4 + 3] === 255, "6패스 밑색이 이미지 피복을 바꿨어요.");
    check(JSON.stringify(materialState) === JSON.stringify({ transparent: source.transparent, alphaTest: source.alphaTest, depthWrite: source.depthWrite, opacity: source.opacity }), "기하 출력이 원본 표시 재질을 바꿨어요.");
    scene.add(receiver, light, light.target, new THREE.AmbientLight("white", 0.2)); source.colorWrite = false;
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
    const shadow = await adapter.capture({ ...request, includeDepth: false, includeNormals: false }); source.colorWrite = true;
    const shaded = pixel(shadow, 16, 48), litHole = pixel(shadow, 48, 48);
    check(litHole[0] > shaded[0] + 40, `그림자 투명 구멍이 막혔어요: ${shaded}/${litHole}`);
    const originalShadow = light.shadow.map; let originalShadowDisposed = false;
    if (!originalShadow) throw new Error("뷰포트 그림자 캐시가 생성되지 않았어요.");
    originalShadow.addEventListener("dispose", () => { originalShadowDisposed = true; });
    renderer.shadowMap.autoUpdate = false; light.shadow.autoUpdate = false;
    registerStudioBg3dOutputObject(display, "character"); registerStudioBg3dOutputObject(receiver, "receiver");
    registerStudioBg3dOutputObjectScope(scene, { mode: "selected", nodeIds: ["character"] });
    const selected = await adapter.capture({ ...request, includeSixPass: true });
    check(pixel(selected, 48, 48)[3] === 0 && selected.depth?.[holeIndex] === 1 && selected.flatColorRgba?.[holeIndex * 4 + 3] === 0,
      "선택 출력에서 제외한 바닥이 beauty·깊이·6패스에 남았어요.");
    check(receiver.visible && image.mesh.visible && display.matrix.equals(viewportMatrix), "선택 출력이 장면 표시나 이미지 방향을 복원하지 않았어요.");
    registerStudioBg3dOutputObjectScope(scene, { mode: "excluded", nodeIds: ["character"] });
    const excluded = await adapter.capture({ ...request, includeSixPass: true }), withoutShadow = pixel(excluded, 16, 48);
    check(withoutShadow[0] > shaded[0] + 40 && withoutShadow[3] === 255, `제외한 이미지의 그림자가 출력에 남았어요: ${withoutShadow}/${shaded}`);
    const tiled = adapter.createTiledCapture?.(); if (!tiled) throw new Error("선택 범위 타일 출력 연결 없음");
    let tileDifference = 0;
    try {
      for (const y of [0, 32]) {
        const tile = await tiled.capture({ ...request, height: 32, includeSixPass: true }, { fullWidth: 64, fullHeight: 64, x: 0, y, width: 64, height: 32 });
        for (let index = 0; index < tile.rgba.length; index += 1) tileDifference = Math.max(tileDifference, Math.abs(tile.rgba[index] - excluded.rgba[y * 64 * 4 + index]));
      }
    } finally { tiled.dispose(); }
    check(tileDifference <= 1, `선택 범위 타일 출력이 일반 프레임과 달라요: ${tileDifference}`);
    check(light.shadow.map === originalShadow && !originalShadowDisposed && renderer.shadowMap.autoUpdate === false && light.shadow.autoUpdate === false,
      "선택 출력이 뷰포트의 원본 그림자 캐시 또는 갱신 플래그를 바꿨어요.");
    registerStudioBg3dOutputObjectScope(scene, null);
    const sections = await runStudioBg3dSectionCaptureProbe(renderer);
    return { gpu, software, sections, decodedFormats, decodedPixelError: 0, captureFacingRestored: true, lowAlpha: low, blended: blend, opaque: solid, transparent: hole,
      depthHole: raster.depth?.[holeIndex], normalHoleAlpha: raster.normalRgba?.[holeIndex * 4 + 3], sixPassHoleAlpha: six.flatColorRgba?.[holeIndex * 4 + 3],
      shadow: { shaded, litHole }, objectScope: { selectedHoleAlpha: pixel(selected, 48, 48)[3], excludedShadow: withoutShadow, tileDifference, viewportShadowPreserved: true } };
  } finally {
    adapter.dispose?.(); releaseFacing(); release(); receiverGeometry.dispose(); receiverMaterial.dispose(); light.shadow.map?.dispose();
    gltf.scene.traverse((object) => { if (object instanceof THREE.Mesh) { object.geometry.dispose(); for (const material of Array.isArray(object.material) ? object.material : [object.material]) material.dispose(); } });
    const texture = source.map; if (texture) { const imageData: unknown = texture.image; if (typeof ImageBitmap !== "undefined" && imageData instanceof ImageBitmap) imageData.close(); texture.dispose(); }
    renderer.dispose(); renderer.forceContextLoss();
  }
}
