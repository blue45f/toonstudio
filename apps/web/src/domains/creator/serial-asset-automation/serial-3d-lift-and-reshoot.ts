/**
 * 연재 컷 → Lift3D GLB 변환 → 6앵글 결정적 CPU 셀 셰이딩/잉크 선화 재촬영 엔진.
 *
 * WebGL/WebGPU 없이 Node·저사양 기기에서도 동일하게 동작하는 순수 TS 소프트웨어 Z-버퍼로
 * 3단 셀 음영 프레임과 투명 배경 실루엣·크리스 선화를 래스터화한다.
 * 통합 UI 에서는 반드시 `await import(...)` 로 동적 로드해 정적 진입 그래프를 보호한다.
 */

import type { Bg3dModelVerificationOptions, Bg3dVerifiedStoredRecord } from "../bg3d/bg3d-model-library";
import type { StudioLift3dSubject, StudioLift3dTexture } from "../lift3d/studio-lift3d-contract";
import type { StudioLift3dGlbFile } from "../lift3d/studio-lift3d-glb";
import {
  saveStudioLift3dToBg3dLibrary,
  type StudioLift3dLibraryPorts,
  type StudioLift3dLibraryRights,
  type StudioLift3dRightsDeclaration,
} from "../lift3d/studio-lift3d-library-handoff";
import { STUDIO_LIFT3D_PRESETS, liftStudioImageTo3dGlb } from "../lift3d/studio-lift3d-pipeline";
import type { StudioLift3dRenderBuffers } from "../lift3d/studio-lift3d-render-buffers";
import { stageBg3dCameraHandoff, type BackgroundPerspectiveEstimate } from "../reverse-kit/reverse-perspective-estimator";

import type {
  Serial3dAssetBundle,
  Serial3dCameraHandoffResult,
  Serial3dReshootFrame,
  Serial3dReshootPreset,
  SerialCutRgbaInput,
} from "./serial-asset-automation-types";

/** glTF 2.0 바이너리(GLB) 매직 헤더('glTF', 리틀 엔디안). */
export const GLTF_BINARY_MAGIC = 0x46546c67;

/** CPU 소프트웨어 재촬영 프레임 한 변 최대 해상도(px). */
export const MAX_RESHOOT_FRAME_DIMENSION = 2048;

const DEFAULT_FRAME_SIZE = 160;
const DEFAULT_LIFT_RESOLUTION = 64;
const ALLOWED_RIGHTS_STATUSES = new Set<StudioLift3dLibraryRights>(["owned", "public-domain", "unknown"]);
const CREASE_COS_THRESHOLD = Math.cos((46 * Math.PI) / 180);

/** 웹툰 연출 실전 6앵글 재촬영 프리셋(카메라 공간 키 라이트 방향 포함). */
export const SERIAL_3D_RESHOOT_PRESETS: readonly Serial3dReshootPreset[] = Object.freeze([
  Object.freeze({ id: "front", labelKo: "정면", yawDeg: 0, pitchDeg: 0, fovDeg: 40, distanceMultiplier: 1.0, lightDir: Object.freeze([0.32, 0.58, 0.75] as const) }),
  Object.freeze({ id: "three-quarter-left", labelKo: "반측면 좌", yawDeg: -36, pitchDeg: 6, fovDeg: 42, distanceMultiplier: 1.04, lightDir: Object.freeze([0.44, 0.56, 0.7] as const) }),
  Object.freeze({ id: "three-quarter-right", labelKo: "반측면 우", yawDeg: 36, pitchDeg: 6, fovDeg: 42, distanceMultiplier: 1.04, lightDir: Object.freeze([-0.44, 0.56, 0.7] as const) }),
  Object.freeze({ id: "high-angle", labelKo: "하이 앵글 (부감)", yawDeg: -16, pitchDeg: 34, fovDeg: 48, distanceMultiplier: 1.1, lightDir: Object.freeze([0.28, 0.76, 0.58] as const) }),
  Object.freeze({ id: "low-angle", labelKo: "로우 앵글 (앙각)", yawDeg: 16, pitchDeg: -24, fovDeg: 52, distanceMultiplier: 1.08, lightDir: Object.freeze([0.3, 0.7, 0.65] as const) }),
  Object.freeze({ id: "back-three-quarter", labelKo: "후면 반측면", yawDeg: 142, pitchDeg: 10, fovDeg: 42, distanceMultiplier: 1.06, lightDir: Object.freeze([0.38, 0.58, 0.72] as const) }),
]);

export interface ConvertSerialCutAssetTo3dOptions {
  readonly name: string;
  readonly subject?: StudioLift3dSubject;
  readonly liftResolution?: number;
  readonly depthScale?: number;
  readonly frameWidth?: number;
  readonly frameHeight?: number;
  readonly inkColorHex?: string;
  readonly texture?: StudioLift3dTexture | null;
  readonly unlit?: boolean;
  readonly angles?: readonly Serial3dReshootPreset[];
  readonly backgroundRgba?: readonly [number, number, number, number];
  readonly storage?: Storage;
  readonly perspectiveEstimate?: BackgroundPerspectiveEstimate;
  readonly projectId?: string | null;
}

export type ConvertSerialCutAssetTo3dResult =
  | { readonly ok: true; readonly bundle: Serial3dAssetBundle }
  | { readonly ok: false; readonly code: string; readonly detail: string };

export interface RegisterSerial3dBundleOptions {
  readonly verification?: Bg3dModelVerificationOptions;
  readonly ports?: StudioLift3dLibraryPorts;
  readonly storage?: Storage;
  readonly perspectiveEstimate?: BackgroundPerspectiveEstimate;
  readonly projectId?: string | null;
}

export type RegisterSerial3dBundleResult =
  | {
      readonly ok: true;
      readonly record: Bg3dVerifiedStoredRecord;
      readonly cameraHandoff: Serial3dCameraHandoffResult | null;
      readonly rights: StudioLift3dRightsDeclaration;
      readonly warning?: string;
    }
  | { readonly ok: false; readonly detail: string };

interface Vec3 { readonly x: number; readonly y: number; readonly z: number }
interface MeshBounds { readonly min: Vec3; readonly max: Vec3 }

/** 생성 번들과 원본 GLB 파일(버퍼 포함)을 메모리에 1:1 로 연결한다. */
const BUNDLE_GLB_FILES = new WeakMap<Serial3dAssetBundle, StudioLift3dGlbFile>();

const clampByte = (value: number): number => (value <= 0 ? 0 : value >= 255 ? 255 : Math.round(value));
const hasGltfBinaryMagic = (bytes: Uint8Array): boolean =>
  bytes.byteLength >= 12 && new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0, true) === GLTF_BINARY_MAGIC;

function parseInkHex(hex: string | undefined): readonly [number, number, number] {
  if (!hex || !/^#[0-9a-f]{6}$/iu.test(hex)) return [28, 26, 30];
  return [Number.parseInt(hex.slice(1, 3), 16), Number.parseInt(hex.slice(3, 5), 16), Number.parseInt(hex.slice(5, 7), 16)];
}

function normalizeVec3(vec: Vec3): Vec3 {
  const len = Math.hypot(vec.x, vec.y, vec.z);
  return len <= 1e-8 ? { x: 0, y: 0, z: 1 } : { x: vec.x / len, y: vec.y / len, z: vec.z / len };
}

const cross = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });

function sampleSourceRgb(source: SerialCutRgbaInput | null, u: number, texV: number): readonly [number, number, number] {
  if (!source) return [228, 222, 214];
  const cu = u <= 0 ? 0 : u >= 1 ? 1 : u;
  const cv = texV <= 0 ? 0 : texV >= 1 ? 1 : texV;
  const offset = (Math.min(source.height - 1, Math.floor(cv * source.height)) * source.width + Math.min(source.width - 1, Math.floor(cu * source.width))) * 4;
  return [source.data[offset] ?? 228, source.data[offset + 1] ?? 222, source.data[offset + 2] ?? 214];
}

function buildCameraBasis(yawDeg: number, pitchDeg: number): { readonly right: Vec3; readonly up: Vec3; readonly forward: Vec3; readonly orbitDir: Vec3 } {
  const yaw = (yawDeg * Math.PI) / 180;
  const pitch = (pitchDeg * Math.PI) / 180;
  const orbitDir = normalizeVec3({ x: Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: Math.cos(yaw) * Math.cos(pitch) });
  const forward: Vec3 = { x: -orbitDir.x, y: -orbitDir.y, z: -orbitDir.z };
  const worldUp: Vec3 = Math.abs(forward.y) > 0.99 ? { x: 0, y: 0, z: -1 } : { x: 0, y: 1, z: 0 };
  const right = normalizeVec3(cross(forward, worldUp));
  return { right, up: normalizeVec3(cross(right, forward)), forward, orbitDir };
}

function computeCameraDistance(bounds: MeshBounds, right: Vec3, up: Vec3, forward: Vec3, fovDeg: number, aspect: number, multiplier: number): number {
  const hx = (bounds.max.x - bounds.min.x) * 0.5;
  const hy = (bounds.max.y - bounds.min.y) * 0.5;
  const hz = (bounds.max.z - bounds.min.z) * 0.5;
  const maxAbsX = Math.abs(right.x) * hx + Math.abs(right.y) * hy + Math.abs(right.z) * hz;
  const maxAbsY = Math.abs(up.x) * hx + Math.abs(up.y) * hy + Math.abs(up.z) * hz;
  const maxAbsZ = Math.abs(forward.x) * hx + Math.abs(forward.y) * hy + Math.abs(forward.z) * hz;
  const tanHalfV = Math.tan((fovDeg * Math.PI) / 360);
  const fitDist = Math.max(maxAbsY / Math.max(0.1, tanHalfV), maxAbsX / Math.max(0.1, tanHalfV * aspect));
  return Math.max(0.2, fitDist * 1.24 * multiplier + maxAbsZ + 0.05);
}

function extractLineartEdges(
  depthBuf: Float32Array,
  normBuf: Float32Array,
  lineartRgba: Uint8ClampedArray,
  width: number,
  height: number,
  inkColorHex: string | undefined,
): { readonly coveredPixels: number; readonly inkPixelCount: number } {
  const [inkR, inkG, inkB] = parseInkHex(inkColorHex);
  let coveredPixels = 0;
  let inkPixelCount = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = y * width + x;
      const d = depthBuf[idx]!;
      if (!Number.isFinite(d)) continue;
      coveredPixels += 1;
      const n3 = idx * 3;
      const nx = normBuf[n3]!;
      const ny = normBuf[n3 + 1]!;
      const nz = normBuf[n3 + 2]!;
      let isInk = x === 0 || y === 0 || x === width - 1 || y === height - 1;
      if (!isInk) {
        const neighborOffsets = [idx - 1, idx + 1, idx - width, idx + width];
        for (const nIdx of neighborOffsets) {
          const nd = depthBuf[nIdx]!;
          if (!Number.isFinite(nd) || Math.abs(d - nd) / Math.max(d, 0.05) > 0.03) {
            isInk = true;
            break;
          }
          const nn3 = nIdx * 3;
          if (nx * normBuf[nn3]! + ny * normBuf[nn3 + 1]! + nz * normBuf[nn3 + 2]! < CREASE_COS_THRESHOLD) {
            isInk = true;
            break;
          }
        }
      }
      if (isInk) {
        lineartRgba.set([inkR, inkG, inkB, 255], idx * 4);
        inkPixelCount += 1;
      }
    }
  }
  return { coveredPixels, inkPixelCount };
}

function assertValidFrameDimension(value: number, label: string): number {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`재촬영 프레임 ${label} 크기는 1px 이상의 유한한 숫자여야 해요.`);
  }
  const rounded = Math.max(16, Math.round(value));
  if (rounded > MAX_RESHOOT_FRAME_DIMENSION) {
    throw new Error(`재촬영 프레임 ${label} 크기는 최대 ${MAX_RESHOOT_FRAME_DIMENSION}px까지만 지원해요.`);
  }
  return rounded;
}

/** 단일 카메라 구도에서 소프트웨어 Z-버퍼로 3단 셀 음영과 실루엣/크리스 선화를 래스터화한다. */
export function renderSerial3dReshootFrame(
  buffers: StudioLift3dRenderBuffers,
  bounds: MeshBounds,
  preset: Serial3dReshootPreset,
  options: {
    readonly width: number;
    readonly height: number;
    readonly source?: SerialCutRgbaInput | null;
    readonly inkColorHex?: string;
    readonly backgroundRgba?: readonly [number, number, number, number];
  },
): Serial3dReshootFrame {
  const width = assertValidFrameDimension(options.width, "너비");
  const height = assertValidFrameDimension(options.height, "높이");
  const pixelCount = width * height;
  const depthBuf = new Float32Array(pixelCount).fill(Number.POSITIVE_INFINITY);
  const normBuf = new Float32Array(pixelCount * 3);
  const shadedRgba = new Uint8ClampedArray(pixelCount * 4);
  const lineartRgba = new Uint8ClampedArray(pixelCount * 4);
  const optionsBg = options.backgroundRgba ?? [0, 0, 0, 0];
  if (optionsBg[0] || optionsBg[1] || optionsBg[2] || optionsBg[3]) {
    for (let i = 0; i < pixelCount; i += 1) {
      shadedRgba.set(optionsBg, i * 4);
    }
  }

  const center: Vec3 = { x: (bounds.min.x + bounds.max.x) * 0.5, y: (bounds.min.y + bounds.max.y) * 0.5, z: (bounds.min.z + bounds.max.z) * 0.5 };
  const { right, up, forward, orbitDir } = buildCameraBasis(preset.yawDeg, preset.pitchDeg);
  const dist = computeCameraDistance(bounds, right, up, forward, preset.fovDeg, width / height, preset.distanceMultiplier);
  const cam: Vec3 = { x: center.x + orbitDir.x * dist, y: center.y + orbitDir.y * dist, z: center.z + orbitDir.z * dist };
  const focal = (height * 0.5) / Math.tan((preset.fovDeg * Math.PI) / 360);
  const keyLight = normalizeVec3({ x: preset.lightDir[0], y: preset.lightDir[1], z: preset.lightDir[2] });

  const { positions, normals, uvs, indices, vertexCount } = buffers;
  const sx = new Float32Array(vertexCount);
  const sy = new Float32Array(vertexCount);
  const sz = new Float32Array(vertexCount);
  const nxCam = new Float32Array(vertexCount);
  const nyCam = new Float32Array(vertexCount);
  const nzCam = new Float32Array(vertexCount);
  for (let i = 0; i < vertexCount; i += 1) {
    const p3 = i * 3;
    const dx = (positions[p3] ?? 0) - cam.x;
    const dy = (positions[p3 + 1] ?? 0) - cam.y;
    const dz = (positions[p3 + 2] ?? 0) - cam.z;
    const vx = dx * right.x + dy * right.y + dz * right.z;
    const vy = dx * up.x + dy * up.y + dz * up.z;
    const vz = dx * forward.x + dy * forward.y + dz * forward.z;
    sz[i] = vz;
    sx[i] = vz > 0.01 ? width * 0.5 + (vx / vz) * focal : -1e6;
    sy[i] = vz > 0.01 ? height * 0.5 - (vy / vz) * focal : -1e6;
    const nx = normals[p3] ?? 0, ny = normals[p3 + 1] ?? 0, nz = normals[p3 + 2] ?? 1;
    nxCam[i] = nx * right.x + ny * right.y + nz * right.z;
    nyCam[i] = nx * up.x + ny * up.y + nz * up.z;
    nzCam[i] = -(nx * forward.x + ny * forward.y + nz * forward.z);
  }

  const source = options.source ?? null;
  for (let t = 0; t < indices.length; t += 3) {
    const i0 = indices[t]!, i1 = indices[t + 1]!, i2 = indices[t + 2]!;
    const z0 = sz[i0]!, z1 = sz[i1]!, z2 = sz[i2]!;
    if (z0 <= 0.01 || z1 <= 0.01 || z2 <= 0.01) continue;
    const x0 = sx[i0]!, y0 = sy[i0]!, x1 = sx[i1]!, y1 = sy[i1]!, x2 = sx[i2]!, y2 = sy[i2]!;
    const area = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0);
    // y 가 아래로 증가하는 화면 좌표에서 CCW 앞면 삼각형은 음의 면적을 갖는다.
    if (area >= -1e-5) continue;
    const invArea = 1 / area;
    const minX = Math.max(0, Math.floor(Math.min(x0, x1, x2))), maxX = Math.min(width - 1, Math.ceil(Math.max(x0, x1, x2)));
    const minY = Math.max(0, Math.floor(Math.min(y0, y1, y2))), maxY = Math.min(height - 1, Math.ceil(Math.max(y0, y1, y2)));
    const iz0 = 1 / z0, iz1 = 1 / z1, iz2 = 1 / z2;
    const tu0 = (uvs[i0 * 2] ?? 0) * iz0, tv0 = (uvs[i0 * 2 + 1] ?? 0) * iz0;
    const tu1 = (uvs[i1 * 2] ?? 0) * iz1, tv1 = (uvs[i1 * 2 + 1] ?? 0) * iz1;
    const tu2 = (uvs[i2 * 2] ?? 0) * iz2, tv2 = (uvs[i2 * 2 + 1] ?? 0) * iz2;

    for (let y = minY; y <= maxY; y += 1) {
      const py = y + 0.5;
      for (let x = minX; x <= maxX; x += 1) {
        const px = x + 0.5;
        const w0 = ((x1 - px) * (y2 - py) - (y1 - py) * (x2 - px)) * invArea;
        const w1 = ((x2 - px) * (y0 - py) - (y2 - py) * (x0 - px)) * invArea;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const invZ = w0 * iz0 + w1 * iz1 + w2 * iz2;
        if (invZ <= 1e-8) continue;
        const depth = 1 / invZ;
        const idx = y * width + x;
        if (depth >= depthBuf[idx]!) continue;
        depthBuf[idx] = depth;

        const nx = w0 * nxCam[i0]! + w1 * nxCam[i1]! + w2 * nxCam[i2]!;
        const ny = w0 * nyCam[i0]! + w1 * nyCam[i1]! + w2 * nyCam[i2]!;
        const nz = w0 * nzCam[i0]! + w1 * nzCam[i1]! + w2 * nzCam[i2]!;
        const nLen = Math.hypot(nx, ny, nz) || 1;
        const unx = nx / nLen;
        const uny = ny / nLen;
        const unz = nz / nLen;
        const n3 = idx * 3;
        normBuf[n3] = unx;
        normBuf[n3 + 1] = uny;
        normBuf[n3 + 2] = unz;

        const [br, bgC, bb] = sampleSourceRgb(source, (w0 * tu0 + w1 * tu1 + w2 * tu2) * depth, (w0 * tv0 + w1 * tv1 + w2 * tv2) * depth);
        const ndotl = Math.max(0, unx * keyLight.x + uny * keyLight.y + unz * keyLight.z);
        const o = idx * 4;
        // 3단 셀 음영: 밝은 면(1.0) · 중간 면(0.75) · 한색 그림자(0.47/0.49/0.55)
        shadedRgba[o] = clampByte(br * (ndotl >= 0.62 ? 1.0 : ndotl >= 0.28 ? 0.75 : 0.47));
        shadedRgba[o + 1] = clampByte(bgC * (ndotl >= 0.62 ? 1.0 : ndotl >= 0.28 ? 0.75 : 0.49));
        shadedRgba[o + 2] = clampByte(bb * (ndotl >= 0.62 ? 1.0 : ndotl >= 0.28 ? 0.76 : 0.55));
        shadedRgba[o + 3] = 255;
      }
    }
  }

  const { coveredPixels, inkPixelCount } = extractLineartEdges(depthBuf, normBuf, lineartRgba, width, height, options.inkColorHex);
  return Object.freeze({
    id: preset.id,
    labelKo: preset.labelKo,
    width,
    height,
    yawDeg: preset.yawDeg,
    pitchDeg: preset.pitchDeg,
    shadedRgba,
    lineartRgba,
    coverageRatio: Number((coveredPixels / pixelCount).toFixed(4)),
    inkPixelCount,
  });
}

/** 연재 컷 자산을 Lift3D GLB 로 입체화하고 6앵글 재촬영 프레임(셀 음영 + 선화) 묶음을 만든다. */
export function convertSerialCutAssetTo3dAndReshoot(
  source: SerialCutRgbaInput,
  options: ConvertSerialCutAssetTo3dOptions,
): ConvertSerialCutAssetTo3dResult {
  const frameWidth = options.frameWidth ?? DEFAULT_FRAME_SIZE;
  const frameHeight = options.frameHeight ?? DEFAULT_FRAME_SIZE;
  try {
    assertValidFrameDimension(frameWidth, "너비");
    assertValidFrameDimension(frameHeight, "높이");
  } catch (error) {
    return {
      ok: false,
      code: "invalid-frame-size",
      detail: error instanceof Error && error.message.length > 0
        ? error.message
        : `재촬영 프레임 크기는 1~${MAX_RESHOOT_FRAME_DIMENSION}px 범위여야 해요.`,
    };
  }

  const subject: StudioLift3dSubject = options.subject ?? "character";
  const preset = STUDIO_LIFT3D_PRESETS[subject];
  const liftResolution = options.liftResolution ?? Math.min(DEFAULT_LIFT_RESOLUTION, preset.resolution);

  // liftStudioImageTo3dGlb 는 내부에서 liftStudioImageTo3d 를 한 번 호출해 메시·GLB·버퍼를 일치시킨다.
  const exported = liftStudioImageTo3dGlb(
    { width: source.width, height: source.height, pixels: source.data },
    { subject, resolution: liftResolution, depthScale: options.depthScale ?? preset.depthScale },
    { name: options.name, texture: options.texture ?? null, unlit: options.unlit ?? true },
  );
  if (!exported.ok) return { ok: false, code: exported.code, detail: exported.detail };

  const { lift, glb, buffers } = exported.value;
  if (!hasGltfBinaryMagic(glb.bytes)) {
    return { ok: false, code: "invalid-glb-header", detail: "생성된 GLB 바이트 헤더가 glTF 2.0 규격과 일치하지 않아요." };
  }

  const frames = Object.freeze(
    (options.angles ?? SERIAL_3D_RESHOOT_PRESETS).map((angle) =>
      renderSerial3dReshootFrame(buffers, lift.geometry.bounds, angle, {
        width: frameWidth,
        height: frameHeight,
        source,
        inkColorHex: options.inkColorHex,
        backgroundRgba: options.backgroundRgba,
      }),
    ),
  );
  const warnings = exported.warnings.map((warning) => warning.message);
  let cameraHandoff: Serial3dCameraHandoffResult | null = null;
  if (options.storage && options.perspectiveEstimate) {
    try {
      cameraHandoff = stageBg3dCameraHandoff(options.storage, {
        labelKo: options.name,
        estimate: options.perspectiveEstimate,
        projectId: options.projectId,
      });
    } catch (error) {
      const reason = error instanceof Error && error.message.length > 0
        ? error.message
        : "저장소 접근 실패";
      warnings.push(`카메라 투시 핸드오프를 저장하지 못했어요: ${reason}`);
    }
  }

  const bundle: Serial3dAssetBundle = Object.freeze({
    name: options.name,
    subject,
    glbBytes: Uint8Array.from(glb.bytes),
    glbFileName: glb.fileName,
    glbMimeType: glb.mimeType,
    metrics: Object.freeze({
      vertexCount: lift.metrics.vertexCount,
      faceCount: lift.metrics.faceCount,
      triangleCount: lift.metrics.triangleCount,
      boundaryEdgeCount: lift.metrics.boundaryEdgeCount,
      topologyErrorCount: lift.metrics.topologyErrorCount,
      closed: lift.metrics.closed,
      byteLength: glb.metrics.byteLength,
      meshHash: lift.meshHash,
      groundY: lift.geometry.bounds.min.y,
    }),
    frames,
    cameraHandoff,
    warnings: Object.freeze(warnings),
  });
  BUNDLE_GLB_FILES.set(bundle, glb);
  return { ok: true, bundle };
}

function resolveBundleGlbFile(bundle: Serial3dAssetBundle): StudioLift3dGlbFile {
  const existing = BUNDLE_GLB_FILES.get(bundle);
  if (existing) return existing;
  const ownedBytes = Uint8Array.from(bundle.glbBytes);
  return {
    bytes: ownedBytes,
    fileName: bundle.glbFileName,
    mimeType: "model/gltf-binary",
    buffers: {
      positions: new Float32Array(0),
      normals: new Float32Array(0),
      uvs: new Float32Array(0),
      indices: new Uint32Array(0),
      vertexCount: bundle.metrics.vertexCount,
      triangleCount: bundle.metrics.triangleCount,
    },
    metrics: { vertexCount: bundle.metrics.vertexCount, triangleCount: bundle.metrics.triangleCount, byteLength: ownedBytes.byteLength, textureByteLength: 0 },
  };
}

/** 3D 자산 번들을 bg3d 모델 라이브러리에 등록하고 선택적으로 카메라 투시 핸드오프를 예약한다. */
export async function registerSerial3dBundleInBg3dLibrary(
  bundle: Serial3dAssetBundle,
  rights: StudioLift3dRightsDeclaration,
  options: RegisterSerial3dBundleOptions = {},
): Promise<RegisterSerial3dBundleResult> {
  if (!rights || typeof rights !== "object" || !ALLOWED_RIGHTS_STATUSES.has(rights.status)) {
    return { ok: false, detail: "라이선스 이름이 없는 선언은 등록할 수 없어요. owned, public-domain, unknown 중 하나를 선택해 주세요." };
  }
  if (!hasGltfBinaryMagic(bundle.glbBytes)) {
    return { ok: false, detail: "유효한 GLB 바이트가 아니어서 라이브러리에 등록할 수 없어요." };
  }
  const normalizedRights: StudioLift3dRightsDeclaration = {
    status: rights.status,
    commercialUse: rights.status !== "unknown" && Boolean(rights.commercialUse),
  };
  const saved = await saveStudioLift3dToBg3dLibrary(resolveBundleGlbFile(bundle), normalizedRights, options.verification, options.ports);
  if (!saved.ok) return saved;

  let cameraHandoff: Serial3dCameraHandoffResult | null = bundle.cameraHandoff;
  let warning: string | undefined;
  if (options.storage && options.perspectiveEstimate) {
    try {
      cameraHandoff = stageBg3dCameraHandoff(options.storage, { labelKo: bundle.name, estimate: options.perspectiveEstimate, projectId: options.projectId });
    } catch (error) {
      cameraHandoff = null;
      const reason = error instanceof Error && error.message.length > 0
        ? error.message
        : "저장소 접근 실패";
      warning = `3D 모델은 라이브러리에 저장했지만 카메라 투시 핸드오프를 예약하지 못했어요: ${reason}`;
    }
  }
  return warning
    ? { ok: true, record: saved.record, cameraHandoff, rights: normalizedRights, warning }
    : { ok: true, record: saved.record, cameraHandoff, rights: normalizedRights };
}
