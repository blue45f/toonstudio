/** Controlled real WebGL rendering: fractional toon outline, eye and pen overlap. No fake pixel producer. */
import * as THREE from "three";

import { CHARACTER_EYE_HIGHLIGHT_MARKER } from "../../src/domains/creator/character-platform/runtime/character-eye-highlight-surfaces";
import { assembleCharacterPsdInWorker } from "../../src/domains/creator/character-platform/sculpt-workspace/character-sculpt-psd-worker-client";
import { captureCharacterSemanticPasses } from "../../src/domains/creator/character-platform/sculpt-workspace/character-sculpt-semantic-psd";
import { captureStudioVrmRgba } from "../../src/domains/creator/vrm/studio-vrm-raster-capture";

import type { VRM } from "@pixiv/three-vrm";

const dimensions = { width: 256, height: 144 };
function invariant(value: boolean, message: string): void { if (!value) throw new Error(message); }
function base64(array: Uint8Array | Uint8ClampedArray): string {
  let binary = "";
  for (let i = 0; i < array.length; i += 16384) binary += String.fromCharCode(...array.subarray(i, i + 16384));
  return btoa(binary);
}
// Synthetic geometry exercises the exact production outline/holdout scopes and true MSAA capture,
// rather than claiming a full VRM or the Character Shaper UI is under test.
function toonMaterial(name: string, color: string, outline = false) {
  const material = new THREE.MeshStandardMaterial({ color, roughness: 1 });
  return Object.assign(material, { name, isMToonMaterial: true, isOutline: outline,
    shadeColorFactor: new THREE.Color(color), shadingShiftFactor: -.25, shadingToonyFactor: .9 });
}
function plane(name: string, material: THREE.Material, size: [number, number], at: [number, number, number], angle = 0) {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(...size), material);
  mesh.name = name; mesh.position.set(...at); mesh.rotation.z = angle;
  return mesh;
}
function inkLayer(name: string, opacity: number, color: number, at: [number, number, number], angle: number) {
  const layer = new THREE.Group(); layer.name = name;
  Object.assign(layer.userData, { toonstudioSurfaceInk: true, toonstudioSurfaceInkLayerId: name,
    toonstudioSurfaceInkLayerName: name, toonstudioSurfaceInkLayerOpacity: opacity, toonstudioSurfaceInkLayerVisible: true });
  const material = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false });
  material.name = name; material.userData.toonstudioSurfaceInkStrokeOpacity = 1;
  const ribbon = plane(`surface-ink:Face:${name}`, material, [.31, .035], at, angle);
  ribbon.userData.toonstudioSurfaceInk = true; layer.add(ribbon);
  return { layer, ribbon };
}
async function scenario(split: boolean) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  const { width, height } = dimensions;
  renderer.setSize(width, height); renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.NoToneMapping;
  const scene = new THREE.Scene(); const root = new THREE.Group(); root.name = "VRMRoot";
  scene.add(root, new THREE.AmbientLight(0xffffff, 2));
  const camera = new THREE.OrthographicCamera(-1.777, 1.777, 1, -1, .01, 100);
  camera.position.z = 5; camera.lookAt(0, 0, 0);
  const body = plane("Face", toonMaterial("FaceBase", "#c98d74"), [1.25, 1.2], [.011, .005, 0], .065);
  const outline = plane("Face_Outline", toonMaterial("FaceBase (Outline)", "#20131d", true), [1.36, 1.31], [.011, .005, -.02], .065);
  const eyeMaterial = new THREE.MeshBasicMaterial({ color: 0xffddbc, transparent: true, opacity: .6, depthWrite: false });
  eyeMaterial.name = "EyeHighlight";
  const eye = plane("eye-overlay", eyeMaterial, [.19, .1], [.50, .25, .025], .065);
  eye.userData[CHARACTER_EYE_HIGHLIGHT_MARKER] = true; body.add(eye);
  const ink = new THREE.Group(); ink.name = "surface-ink"; ink.userData.toonstudioSurfaceInk = true;
  const lower = inkLayer("아래 펜선", .7, 0x487cbe, [.43, .27, .05], .22);
  if (split) ink.add(lower.layer, inkLayer("위 펜선", .5, 0xb34b69, [.45, .265, .06], -.17).layer);
  else ink.add(lower.ribbon);
  root.add(outline, body, ink); scene.updateMatrixWorld(true);
  try {
    // Independent real PNG reference is captured before any PSD scopes change the scene.
    const reference = captureStudioVrmRgba(renderer, scene, camera, dimensions);
    const result = await captureCharacterSemanticPasses({ capture: { gl: renderer, scene, camera },
      vrm: { scene: root } as unknown as VRM, ...dimensions });
    const beauty = result.passes.find(pass => pass.id === "beauty")!.rgba;
    invariant(beauty.every((value, i) => value === reference[i]), "PSD Beauty differs from independently captured frame");
    invariant(Boolean(result.eyeHighlight && result.outlineCompositeAlpha), "Mixed eye and outline reference missing");
    invariant(split ? result.inkLayers?.length === 2 : result.passes.some(pass => pass.id === "line-ink"), "Missing independent pen data");
    const outer = result.passes.find(pass => pass.id === "line-outer")!.rgba;
    const fractional = outer.filter((value, i) => i % 4 === 3 && value > 0 && value < 255).length;
    invariant(fractional > 0 && body.visible && outline.visible && eye.visible && ink.visible, "Missing fractional outline or unrestored scene");
    const inkLayers = result.inkLayers?.map(({ name, opacity, hidden }) => ({ name, opacity, hidden })) ?? [];
    const psd = await assembleCharacterPsdInWorker(result.passes, result.skipped, { title: "혼합 PSD 실제 렌더 검사",
      extractedLines: result.lineSource === "extracted", eyeHighlight: result.eyeHighlight, inkLayers: result.inkLayers,
      outlineCompositeAlpha: result.outlineCompositeAlpha, ownership: "transfer" });
    const canvas = new OffscreenCanvas(width, height); const context = canvas.getContext("2d")!;
    context.putImageData(new ImageData(new Uint8ClampedArray(reference), width, height), 0, 0);
    const png = await canvas.convertToBlob({ type: "image/png" });
    const bitmap = await createImageBitmap(png);
    try { context.clearRect(0, 0, width, height); context.drawImage(bitmap, 0, 0); } finally { bitmap.close(); }
    const decodedPng = context.getImageData(0, 0, width, height).data;
    const gl = renderer.getContext(), debug = gl.getExtension("WEBGL_debug_renderer_info");
    return { split, ...dimensions, fractional, inkLayers,
      renderer: String(gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER)),
      reference: base64(decodedPng), png: base64(new Uint8Array(await png.arrayBuffer())), psd: base64(new Uint8Array(await psd.blob.arrayBuffer())) };
  } finally { renderer.dispose(); scene.traverse(object => { if (object instanceof THREE.Mesh) { object.geometry.dispose(); (object.material as THREE.Material).dispose(); } }); }
}

Object.assign(window, { characterPsdOverlayResult: (async () => [await scenario(false), await scenario(true)])() });
