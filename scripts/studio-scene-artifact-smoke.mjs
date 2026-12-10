/** 실제 Three 캡처와 기존 Worker 출력의 파일 왕복 검사. 제품 UI 검증과 구분한다. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";
import { createServer } from "vite";

const root = path.resolve(fileURLToPath(new URL("../", import.meta.url)));
const { WEB_VITE_ALIASES } = await import(pathToFileURL(path.join(root, "scripts/lib/repo-paths.mjs")).href);
const fixture = await mkdtemp(path.join(root, ".studio-scene-artifact-smoke-"));
const relative = path.basename(fixture);
const evidence = path.join(root, "artifacts/studio-scene-artifacts");
await mkdir(evidence, { recursive: true });
const scope = "실제 Three WebGL2 캡처·LT/PNG/PSD Worker·브라우저 PNG/PSD 재열기. 제품 화면·계정 저장·원본 서비스 동등성은 범위 밖.";
await writeFile(path.join(fixture, "index.html"), `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><title>장면 출력 검사</title></head><body style="margin:0;font:14px sans-serif;background:#eff2f6;color:#101828"><main style="margin:12px;max-width:640px"><h1>장면 출력 검사</h1><p>실제 렌더러와 출력 Worker를 확인합니다.</p><canvas id="stage" style="width:100%;max-width:640px;aspect-ratio:16/9"></canvas><output id="status">준비 중</output></main><script type="module" src="/${relative}/entry.ts"></script></body></html>`);
await writeFile(path.join(fixture, "entry.ts"), String.raw`
import * as THREE from 'three';
import { initializeCanvas, readPsd } from 'ag-psd';
import { makeGeometry } from '../apps/web/src/domains/creator/studio-background-3d-primitives';
import { createStudioCharacterCompositionDraft, buildStudioCharacterComposition, parseStudioCharacterCompositionDraft, resolveStudioCharacterCamera } from '../apps/web/src/domains/creator/bg3d/studio-bg3d-character-composition';
import { computeTdCameraCompositionTransform } from '../apps/web/src/domains/creator/scene-3d/studio-3d-character-studio-suite';
import { createStudioCameraBookmark, applyStudioCameraBookmark } from '../apps/web/src/domains/creator/scene-3d/studio-camera-bookmarks';
import { createStudioBg3dThreeWebglCaptureAdapter } from '../apps/web/src/domains/creator/bg3d/studio-bg3d-three-webgl-capture';
import { captureStudioBg3dRaster } from '../apps/web/src/domains/creator/bg3d/studio-bg3d-capture-adapter';
import { registerStudioBg3dCaptureEnvironmentAdapter } from '../apps/web/src/domains/creator/bg3d/studio-bg3d-capture-environment-adapter';
import { publishStudioBg3dCaptureEnvironment, acquireStudioBg3dCaptureEnvironmentReceipt } from '../apps/web/src/domains/creator/bg3d/studio-bg3d-capture-environment-receipt';
import { renderStudioBg3dLtLayersInWorker } from '../apps/web/src/domains/creator/bg3d/studio-bg3d-lt-render-worker-client';
import { buildStudioBg3dShotArtifacts } from '../apps/web/src/domains/creator/bg3d/studio-bg3d-shot-artifact-pipeline';
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from '../apps/web/src/domains/creator/bg3d/studio-bg3d-scene-document';
const check = (truth, message) => { if (!truth) throw new Error(message); };
const status = document.getElementById('status');
const width = 320, height = 180;
const byteDifference = (a, b) => {
  check(a.length === b.length, '픽셀 배열 크기가 다릅니다.');
  let changed = 0, max = 0;
  for (let i = 0; i < a.length; i++) { const delta = Math.abs(a[i] - b[i]); if (delta) changed++; max = Math.max(max, delta); }
  return { changed, max };
};
async function base64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = ''; for (let start = 0; start < bytes.length; start += 16384) text += String.fromCharCode(...bytes.subarray(start, start + 16384));
  return btoa(text);
}
async function decodedPng(blob) {
  const bitmap = await createImageBitmap(blob);
  try {
    check(bitmap.width === width && bitmap.height === height, 'PNG 출력 크기가 달라졌습니다.');
    const canvas = new OffscreenCanvas(width, height), context = canvas.getContext('2d');
    check(context, '2D 디코드 캔버스를 만들지 못했습니다.');
    context.drawImage(bitmap, 0, 0);
    return context.getImageData(0, 0, width, height).data;
  } finally { bitmap.close(); }
}
async function run() {
  const canvas = document.getElementById('stage');
  check(canvas instanceof HTMLCanvasElement, '3D 캔버스가 없습니다.');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false });
  renderer.setSize(width, height, false); renderer.setPixelRatio(1);
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.NoToneMapping;
  const scene = new THREE.Scene(); scene.background = new THREE.Color('#e8edf2');
  const ambient = new THREE.HemisphereLight('#ffffff', '#5c6574', 2); scene.add(ambient);
  const sun = new THREE.DirectionalLight('#ffffff', 2); sun.position.set(3, 5, 4); scene.add(sun);
  const actor = new THREE.Group(); scene.add(actor);
  function clearActor() { for (const child of [...actor.children]) { actor.remove(child); child.geometry.dispose(); child.material.dispose(); } }
  function setPrimitives(primitives) {
    clearActor();
    for (const primitive of primitives) {
      const mesh = new THREE.Mesh(makeGeometry(primitive.kind), new THREE.MeshStandardMaterial({ color: primitive.color, roughness: 0.8, metalness: 0 }));
      mesh.position.fromArray(primitive.position); mesh.rotation.set(...primitive.rotation); mesh.scale.fromArray(primitive.scale);
      mesh.name = primitive.name ?? primitive.id; actor.add(mesh);
    }
    scene.updateMatrixWorld(true);
  }
  const draft = createStudioCharacterCompositionDraft();
  const restoredDraft = parseStudioCharacterCompositionDraft(JSON.parse(JSON.stringify(draft)));
  check(restoredDraft, '캐릭터 설정 JSON을 복원하지 못했습니다.');
  const originalPrimitives = buildStudioCharacterComposition(restoredDraft);
  setPrimitives(originalPrimitives);
  const cameraSettings = resolveStudioCharacterCamera(computeTdCameraCompositionTransform({ shotSize: 'FullShot', angle: 'EyeLevelAngle', position: 'Front', lens: 'Standard' }));
  const camera = new THREE.PerspectiveCamera(cameraSettings.fovDegrees, width / height, cameraSettings.nearClip ?? 0.01, 100);
  camera.position.fromArray(cameraSettings.position); camera.lookAt(...cameraSettings.target); camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
  const bookmark = createStudioCameraBookmark({ name: '검증 구도', position: cameraSettings.position, target: cameraSettings.target, fov: cameraSettings.fovDegrees });
  const adapter = createStudioBg3dThreeWebglCaptureAdapter({ renderer, scene, camera });
  const environmentOwner = publishStudioBg3dCaptureEnvironment(scene, renderer, {
    fingerprint: 'scene-artifact-smoke-static', ready: Promise.resolve(true),
    isApplied: () => scene.background instanceof THREE.Color && scene.background.getHexString() === 'e8edf2',
  });
  registerStudioBg3dCaptureEnvironmentAdapter(adapter, (options) => acquireStudioBg3dCaptureEnvironmentReceipt(scene, renderer, options));
  const request = { width, height, background: { color: '#e8edf2', alpha: 1 }, includeDepth: true };
  const capture = async () => { renderer.render(scene, camera); return await captureStudioBg3dRaster(adapter, request); };
  try {
    status.textContent = '포즈·구도 복원 검사 중';
    const baseline = await capture();
    const coverage = baseline.depth?.reduce((count, depth) => count + (depth < 0.999999 ? 1 : 0), 0) ?? 0;
    check(coverage > 100, '3D 물체가 화면에 충분히 보이지 않습니다.');
    const posed = buildStudioCharacterComposition({ ...draft, model: { ...draft.model, pose: 'sword-guard', handProp: 'rune-greatsword' } });
    setPrimitives(posed); const poseCapture = await capture();
    const poseDifference = byteDifference(baseline.rgba, poseCapture.rgba);
    check(poseDifference.changed > 100, '포즈 변경이 실제 렌더 픽셀에 반영되지 않았습니다.');
    setPrimitives(originalPrimitives); const poseRestored = await capture();
    const poseRestoreDifference = byteDifference(baseline.rgba, poseRestored.rgba);
    check(poseRestoreDifference.max <= 1, '포즈 복원 픽셀이 허용 오차를 넘었습니다.');
    camera.fov = 65; camera.position.x += 1; camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
    const moved = await capture();
    const cameraDifference = byteDifference(baseline.rgba, moved.rgba);
    check(cameraDifference.changed > 100, '카메라 변경이 실제 렌더 픽셀에 반영되지 않았습니다.');
    const savedCamera = applyStudioCameraBookmark(JSON.parse(JSON.stringify(bookmark)));
    camera.position.fromArray(savedCamera.position); camera.fov = savedCamera.fov; camera.lookAt(...savedCamera.target);
    camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
    const captured = await capture();
    const cameraRestoreDifference = byteDifference(baseline.rgba, captured.rgba);
    check(cameraRestoreDifference.max <= 1, '카메라 북마크 복원 픽셀이 허용 오차를 넘었습니다.');
    status.textContent = '실제 LT·PNG·PSD Worker 실행 중';
    const settings = { line: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output.line, tone: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output.tone };
    const expected = await renderStudioBg3dLtLayersInWorker({ width, height, rgba: captured.rgba, depth: captured.depth }, settings);
    const passes = ['beauty', 'lt-composite', 'color', 'main-line', 'depth'];
    const result = await buildStudioBg3dShotArtifacts({
      shot: { shotId: 'scene-smoke', shotName: '장면 출력 검사', shotIndex: 0, capture: { ...request, requestedHeight: height, wasReduced: false, shadows: false, shadowMapSize: 0 }, files: [] },
      captured, settings, passes, includeLayeredPsd: true, committedArtifactBytes: 0,
    });
    check(result.images.length === passes.length, '요청한 PNG 패스를 모두 만들지 못했습니다.');
    check(result.skippedArtifacts.length === 0 && result.psdFallbacks.length === 0, '출력이 생략되거나 PSD가 대체됐습니다.');
    check(result.layeredPsds.length === 1, '실제 PSD 파일을 만들지 못했습니다.');
    const pngs = [];
    for (const image of result.images) {
      const pixels = await decodedPng(image.png);
      const difference = image.pass === 'beauty' ? byteDifference(captured.rgba, pixels) : null;
      if (difference) check(difference.max <= 1, 'beauty PNG 재열기 픽셀이 원본 캡처와 다릅니다.');
      pngs.push({ pass: image.pass, bytes: image.png.size, difference });
    }
    initializeCanvas((w, h) => { const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h; return canvas; }, (w, h) => new ImageData(w, h));
    const psdBlob = result.layeredPsds[0].psd;
    const psd = readPsd(new Uint8Array(await psdBlob.arrayBuffer()), { useImageData: true, skipCompositeImageData: true, skipThumbnail: true });
    check(psd.width === width && psd.height === height, 'PSD 문서 크기가 달라졌습니다.');
    check(psd.children?.length === expected.layers.length && expected.layers.length >= 2, 'PSD 레이어 개수가 LT 출력과 다릅니다.');
    const layers = expected.layers.map((layer, index) => {
      const reopened = psd.children[index]; check(reopened.imageData, 'PSD 레이어 픽셀이 없습니다.');
      const difference = byteDifference(layer.data, reopened.imageData.data);
      check(difference.changed === 0, 'PSD 재열기 레이어 픽셀이 원본 LT 출력과 다릅니다.');
      check(!reopened.hidden && reopened.opacity === 1 && reopened.blendMode === 'normal', 'PSD 레이어 표시·혼합 상태가 달라졌습니다.');
      return { role: layer.role, name: reopened.name, difference };
    });
    const files = await Promise.all([
      ...result.images.map(async (image) => ({ name: image.pass + '.png', data: await base64(image.png) })),
      { name: 'scene.psd', data: await base64(psdBlob) },
    ]);
    status.textContent = '실제 출력과 파일 재열기 검사 통과';
    return { ok: true, dimensions: [width, height], backend: adapter.backend, implementationRevision: adapter.implementationRevision,
      primitiveCount: originalPrimitives.length, coverage, poseDifference, poseRestoreDifference, cameraDifference, cameraRestoreDifference,
      pngs, psd: { bytes: psdBlob.size, layers }, files };
  } finally { environmentOwner.dispose(); adapter.dispose?.(); clearActor(); renderer.dispose(); }
}
window.sceneArtifactSmoke = run;
status.textContent = '실행 준비 완료';
`);
const pageErrors = [];
const networkErrors = [];
let server;
let browser;
let result;
try {
  server = await createServer({ configFile: false, root, resolve: { alias: [...WEB_VITE_ALIASES] },
    publicDir: path.join(root, "apps/web/public"), server: { host: "127.0.0.1", port: 0 },
    optimizeDeps: { entries: [path.join(fixture, "index.html")] } });
  await server.listen();
  const address = server.httpServer.address();
  assert.ok(address && typeof address === "object");
  browser = await chromium.launch({ ...(process.env.STUDIO_CHROME_PATH ? { executablePath: process.env.STUDIO_CHROME_PATH } : {}) });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, reducedMotion: "reduce" });
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("response", (response) => { if (response.status() >= 400) networkErrors.push({ status: response.status(), path: new URL(response.url()).pathname }); });
  await page.goto(`http://127.0.0.1:${address.port}/${relative}/index.html`);
  await page.waitForFunction(() => typeof window.sceneArtifactSmoke === "function", null, { timeout: 60000 });
  result = await page.evaluate(async () => await window.sceneArtifactSmoke());
  const artifacts = [];
  for (const file of result.files) {
    assert.match(file.name, /^(?:beauty|lt-composite|color|main-line|depth)\.png$|^scene\.psd$/u);
    const bytes = Buffer.from(file.data, "base64");
    await writeFile(path.join(evidence, file.name), bytes);
    artifacts.push({ name: file.name, bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") });
  }
  delete result.files;
  await page.screenshot({ path: path.join(evidence, "scene-artifacts-desktop.png"), fullPage: true });
  await page.setViewportSize({ width: 375, height: 812 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await page.screenshot({ path: path.join(evidence, "scene-artifacts-mobile.png"), fullPage: true });
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(networkErrors, []);
  await writeFile(path.join(evidence, "scene-artifacts.json"), JSON.stringify({ ...result, scope, artifacts, pageErrors, networkErrors }, null, 2));
  console.log(JSON.stringify({ ...result, scope, artifacts, pageErrors, networkErrors }));
} catch (error) {
  await writeFile(path.join(evidence, "scene-artifacts.json"), JSON.stringify({ ok: false, scope, result: result ? { ...result, files: undefined } : null, pageErrors, networkErrors, error: String(error) }, null, 2));
  throw error;
} finally {
  await browser?.close();
  await server?.close();
  await rm(fixture, { recursive: true, force: true });
}
