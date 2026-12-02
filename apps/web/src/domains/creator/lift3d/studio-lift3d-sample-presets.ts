/**
 * Studio Lift3D — 파일 업로드 없이 2D → 3D 파이프라인을 즉시 체험할 수 있는 내장 샘플 원화 3종.
 *
 * 캐릭터 샘플은 브라우저 환경에서 고해상도 투명 배경 원화(`/assets/3d/characters/thumbnails/toonstudio-hero-v1/romance-female.png`)를
 * 우선 불러오며, 오프라인·테스트 환경에서는 안티앨리어싱 처리된 256×256 절차적 RGBA/PNG로 즉시 폴백한다.
 */

import type { StudioLift3dSubject } from "./studio-lift3d-contract";
import {
  decodeStudioLift3dFile,
  type StudioLift3dDecodedFile,
} from "./studio-lift3d-image-decode";

export const STUDIO_LIFT3D_SAMPLE_SIZE = 256;
export const STUDIO_LIFT3D_HERO_CHARACTER_SAMPLE_URL =
  "/assets/3d/characters/thumbnails/toonstudio-hero-v1/romance-female.png";

export interface StudioLift3dSamplePreset {
  readonly id: string;
  readonly subject: StudioLift3dSubject;
  readonly labelKo: string;
  readonly hintKo: string;
  readonly fileName: string;
  readonly assetUrl?: string;
}

export const STUDIO_LIFT3D_SAMPLE_PRESETS: readonly StudioLift3dSamplePreset[] = Object.freeze([
  {
    id: "sample-character-bust",
    subject: "character",
    labelKo: "캐릭터 샘플",
    hintKo: "투명 배경 상반신 실루엣",
    fileName: "sample-webtoon-hero-bust.png",
    assetUrl: STUDIO_LIFT3D_HERO_CHARACTER_SAMPLE_URL,
  },
  {
    id: "sample-prop-potion",
    subject: "prop",
    labelKo: "소품 샘플",
    hintKo: "마법 크리스탈 포션 병",
    fileName: "sample-crystal-potion-prop.png",
  },
  {
    id: "sample-bg-archway",
    subject: "background",
    labelKo: "배경 부조 샘플",
    hintKo: "석조 아치 골목 깊이 부조",
    fileName: "sample-archway-alley-relief.png",
  },
]);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    c = (CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8)) >>> 0;
  }
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    a = (a + bytes[i]!) % 65521;
    b = (b + a) % 65521;
  }
  return (((b << 16) | a) >>> 0);
}

function pngChunk(typeAscii: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i += 1) {
    out[4 + i] = typeAscii.charCodeAt(i);
  }
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)), false);
  return out;
}

const MAX_STORED_DEFLATE_BLOCK_BYTES = 65_535;

/** 임의 해상도의 RGBA 이미지를 표준 다중 블록 stored-deflate 무손실 PNG 바이트로 직렬화한다. */
export function encodeStudioLift3dUncompressedPng(
  width: number,
  height: number,
  rgba: Uint8ClampedArray,
): Uint8Array {
  const rowStride = width * 4 + 1;
  const raw = new Uint8Array(rowStride * height);
  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * rowStride;
    raw[rowOffset] = 0; // filter: None
    raw.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), rowOffset + 1);
  }

  const blockCount = Math.max(1, Math.ceil(raw.length / MAX_STORED_DEFLATE_BLOCK_BYTES));
  const zlib = new Uint8Array(2 + blockCount * 5 + raw.length + 4);
  zlib[0] = 0x78;
  zlib[1] = 0x01;

  let rawCursor = 0;
  let zlibCursor = 2;
  for (let blockIndex = 0; blockIndex < blockCount; blockIndex += 1) {
    const remaining = raw.length - rawCursor;
    const chunkLen = Math.min(MAX_STORED_DEFLATE_BLOCK_BYTES, remaining);
    const isFinal = blockIndex === blockCount - 1;
    zlib[zlibCursor] = isFinal ? 0x01 : 0x00; // BFINAL, BTYPE=00 (stored)
    zlib[zlibCursor + 1] = chunkLen & 0xff;
    zlib[zlibCursor + 2] = (chunkLen >>> 8) & 0xff;
    const nlen = (~chunkLen) & 0xffff;
    zlib[zlibCursor + 3] = nlen & 0xff;
    zlib[zlibCursor + 4] = (nlen >>> 8) & 0xff;
    zlibCursor += 5;
    if (chunkLen > 0) {
      zlib.set(raw.subarray(rawCursor, rawCursor + chunkLen), zlibCursor);
      rawCursor += chunkLen;
      zlibCursor += chunkLen;
    }
  }
  new DataView(zlib.buffer).setUint32(zlibCursor, adler32(raw), false);

  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, width, false);
  ihdrView.setUint32(4, height, false);
  ihdr[8] = 8; // 8-bit
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdrChunk = pngChunk("IHDR", ihdr);
  const idatChunk = pngChunk("IDAT", zlib);
  const iendChunk = pngChunk("IEND", new Uint8Array(0));

  const total = signature.length + ihdrChunk.length + idatChunk.length + iendChunk.length;
  const png = new Uint8Array(total);
  let cursor = 0;
  for (const part of [signature, ihdrChunk, idatChunk, iendChunk]) {
    png.set(part, cursor);
    cursor += part.length;
  }
  return png;
}

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function blendPixel(
  data: Uint8ClampedArray,
  width: number,
  x: number,
  y: number,
  r: number,
  g: number,
  b: number,
  a: number,
): void {
  const alpha = clamp01(a);
  if (alpha <= 0) return;
  const index = (y * width + x) * 4;
  const dstA = data[index + 3]! / 255;
  const outA = alpha + dstA * (1 - alpha);
  if (outA <= 0) return;
  const outR = (r * alpha + data[index]! * dstA * (1 - alpha)) / outA;
  const outG = (g * alpha + data[index + 1]! * dstA * (1 - alpha)) / outA;
  const outB = (b * alpha + data[index + 2]! * dstA * (1 - alpha)) / outA;
  data[index] = Math.max(0, Math.min(255, Math.round(outR)));
  data[index + 1] = Math.max(0, Math.min(255, Math.round(outG)));
  data[index + 2] = Math.max(0, Math.min(255, Math.round(outB)));
  data[index + 3] = Math.max(0, Math.min(255, Math.round(outA * 255)));
}

function sdEllipse(px: number, py: number, cx: number, cy: number, rx: number, ry: number): number {
  const nx = (px - cx) / rx;
  const ny = (py - cy) / ry;
  const d = Math.hypot(nx, ny);
  return (d - 1) * Math.min(rx, ry);
}

function sdRoundedBox(px: number, py: number, cx: number, cy: number, hx: number, hy: number, r: number): number {
  const qx = Math.abs(px - cx) - hx + r;
  const qy = Math.abs(py - cy) - hy + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function renderCharacterBustPixel(
  data: Uint8ClampedArray,
  width: number,
  x: number,
  y: number,
  nx: number,
  ny: number,
  aa: number,
): void {
  // 1) 뒤쪽 풍성한 웨이브 헤어 실루엣
  const hairBackTop = sdEllipse(nx, ny, 0, -0.34, 0.42, 0.44);
  const hairBackLeft = sdEllipse(nx, ny, -0.25, 0.08, 0.2, 0.42);
  const hairBackRight = sdEllipse(nx, ny, 0.25, 0.08, 0.2, 0.42);
  const hairBack = Math.min(hairBackTop, hairBackLeft, hairBackRight);
  if (hairBack < aa) {
    const cov = 1 - smoothstep(-aa, aa, hairBack);
    const wave = Math.sin(nx * 14 + ny * 6) * 0.06;
    const shade = clamp01(0.55 - ny * 0.22 - Math.abs(nx) * 0.18 + wave);
    const edgeInk = smoothstep(-0.022, -0.003, hairBack);
    const r = mix(54 + shade * 42, 26, edgeInk * 0.72);
    const g = mix(48 + shade * 38, 24, edgeInk * 0.72);
    const b = mix(84 + shade * 58, 42, edgeInk * 0.72);
    blendPixel(data, width, x, y, r, g, b, cov);
  }

  // 2) 어깨·재킷 상반신 (웹툰 여주인공 칼라 블레이저)
  const torso = Math.max(sdEllipse(nx, ny, 0, 0.76, 0.62, 0.56), 0.19 - ny);
  if (torso < aa) {
    const cov = 1 - smoothstep(-aa, aa, torso);
    const keyLight = clamp01(0.74 - nx * 0.26 - (ny - 0.55) * 0.24);
    const rim = smoothstep(0.42, 0.6, Math.abs(nx)) * 0.16;
    const isBlouse = Math.abs(nx) < (0.21 - (ny - 0.2) * 0.24) && ny > 0.2;
    const isRibbon = sdEllipse(nx, ny, 0, 0.37, 0.08, 0.055) < 0 || (Math.abs(nx) < 0.095 && ny > 0.37 && ny < 0.52 && Math.abs(nx) > (ny - 0.37) * 0.2);
    let r = (76 + rim * 90) * keyLight;
    let g = (104 + rim * 100) * keyLight;
    let b = (176 + rim * 70) * keyLight;
    if (isBlouse) {
      r = 242 * (0.86 + keyLight * 0.14);
      g = 238 * (0.86 + keyLight * 0.14);
      b = 246 * (0.86 + keyLight * 0.14);
    }
    if (isRibbon) {
      r = 198 * (0.72 + keyLight * 0.28);
      g = 68 * (0.72 + keyLight * 0.28);
      b = 98 * (0.72 + keyLight * 0.28);
    }
    const edgeInk = smoothstep(-0.022, -0.002, torso);
    blendPixel(data, width, x, y, mix(r, 28, edgeInk * 0.7), mix(g, 32, edgeInk * 0.7), mix(b, 52, edgeInk * 0.7), cov);
  }

  // 3) 목선과 턱 그림자
  const neck = sdRoundedBox(nx, ny, 0, 0.12, 0.105, 0.16, 0.04);
  if (neck < aa) {
    const cov = 1 - smoothstep(-aa, aa, neck);
    const chinShadow = smoothstep(0.08, -0.02, ny);
    const shade = mix(0.95 - Math.abs(nx) * 0.6, 0.76, chinShadow);
    blendPixel(data, width, x, y, 248 * shade, 212 * shade, 192 * shade, cov);
  }

  // 4) 애니메이션 얼굴 윤곽 (부드러운 턱선 테이퍼)
  const jawTaper = ny > -0.26 ? 1 - clamp01((ny + 0.26) / 0.42) * 0.34 : 1;
  const face = sdEllipse(nx, ny, 0, -0.28, 0.295 * jawTaper, 0.325);
  if (face < aa) {
    const cov = 1 - smoothstep(-aa, aa, face);
    const light = clamp01(0.97 - (nx + 0.06) * 0.16 - Math.max(0, ny + 0.25) * 0.16);
    const blushL = Math.exp(-(((nx + 0.14) / 0.075) ** 2 + ((ny + 0.17) / 0.045) ** 2));
    const blushR = Math.exp(-(((nx - 0.14) / 0.075) ** 2 + ((ny + 0.17) / 0.045) ** 2));
    const blush = clamp01(blushL + blushR) * 0.26;
    let r = mix(252 * light, 245, blush);
    let g = mix(222 * light, 152, blush);
    let b = mix(204 * light, 156, blush);

    // 눈·눈동자·하이라이트·입술 랜드마크 (부조/음영 깊이 단서)
    const eyeL = sdEllipse(nx, ny, -0.115, -0.24, 0.056, 0.046);
    const eyeR = sdEllipse(nx, ny, 0.115, -0.24, 0.056, 0.046);
    const eye = Math.min(eyeL, eyeR);
    if (eye < aa) {
      const eCov = 1 - smoothstep(-aa, aa, eye);
      const isLeft = eyeL < eyeR;
      const ecx = isLeft ? -0.115 : 0.115;
      const irisD = Math.hypot((nx - ecx) / 0.04, (ny + 0.235) / 0.04);
      const hlD = Math.hypot((nx - (ecx - 0.016)) / 0.014, (ny + 0.252) / 0.014);
      let er = 248;
      let eg = 248;
      let eb = 252;
      if (irisD < 1) {
        const irisGrad = clamp01((ny + 0.27) / 0.07);
        er = mix(52, 92, irisGrad);
        eg = mix(62, 138, irisGrad);
        eb = mix(118, 210, irisGrad);
      }
      if (hlD < 1) {
        er = 255;
        eg = 255;
        eb = 255;
      }
      // 윗속눈썹 라인
      if (ny < -0.265 && Math.abs(nx - ecx) < 0.06) {
        er = 32;
        eg = 26;
        eb = 42;
      }
      r = mix(r, er, eCov);
      g = mix(g, eg, eCov);
      b = mix(b, eb, eCov);
    }

    const mouth = sdEllipse(nx, ny, 0, -0.075, 0.046, 0.012);
    if (mouth < aa) {
      const mCov = 1 - smoothstep(-aa, aa, mouth);
      r = mix(r, 212, mCov * 0.72);
      g = mix(g, 118, mCov * 0.72);
      b = mix(b, 126, mCov * 0.72);
    }

    const edgeInk = smoothstep(-0.018, -0.002, face);
    blendPixel(data, width, x, y, mix(r, 76, edgeInk * 0.52), mix(g, 54, edgeInk * 0.52), mix(b, 56, edgeInk * 0.52), cov);
  }

  // 5) 앞머리·옆머리 레이어 + 엔젤링 하이라이트
  const bangsCurve = -0.34 + 0.06 * Math.cos(nx * 10) + 0.03 * Math.sin(nx * 24);
  const frontCrown = Math.max(sdEllipse(nx, ny, 0, -0.39, 0.36, 0.32), ny - bangsCurve);
  const sideLockL = sdEllipse(nx, ny, -0.27, -0.14, 0.08, 0.28);
  const sideLockR = sdEllipse(nx, ny, 0.27, -0.14, 0.08, 0.28);
  const frontHair = Math.min(frontCrown, sideLockL, sideLockR);
  if (frontHair < aa) {
    const cov = 1 - smoothstep(-aa, aa, frontHair);
    const halo = Math.exp(-(((ny + 0.45 - Math.abs(nx) * 0.14) / 0.055) ** 2)) * (1 - Math.abs(nx) * 1.4);
    const strand = Math.sin(nx * 36) * 0.05;
    const base = clamp01(0.68 - ny * 0.18 + strand);
    const r = mix(64 + base * 48, 178, clamp01(halo) * 0.55);
    const g = mix(58 + base * 44, 172, clamp01(halo) * 0.55);
    const b = mix(102 + base * 66, 232, clamp01(halo) * 0.55);
    const edgeInk = smoothstep(-0.018, -0.002, frontHair);
    blendPixel(data, width, x, y, mix(r, 26, edgeInk * 0.65), mix(g, 24, edgeInk * 0.65), mix(b, 42, edgeInk * 0.65), cov);
  }
}

export function buildStudioLift3dSampleDecodedFile(
  presetId: string,
): StudioLift3dDecodedFile {
  const spec = STUDIO_LIFT3D_SAMPLE_PRESETS.find((item) => item.id === presetId)
    ?? STUDIO_LIFT3D_SAMPLE_PRESETS[0]!;
  const width = STUDIO_LIFT3D_SAMPLE_SIZE;
  const height = STUDIO_LIFT3D_SAMPLE_SIZE;
  const data = new Uint8ClampedArray(width * height * 4);
  const aa = 2.2 / width;

  for (let y = 0; y < height; y += 1) {
    const ny = (y / (height - 1)) * 2 - 1; // -1(top) .. +1(bottom)
    for (let x = 0; x < width; x += 1) {
      const nx = (x / (width - 1)) * 2 - 1; // -1(left) .. +1(right)

      if (spec.subject === "character") {
        renderCharacterBustPixel(data, width, x, y, nx, ny, aa);
      } else if (spec.subject === "prop") {
        const bulb = sdEllipse(nx, ny, 0, 0.24, 0.46, 0.46);
        const bottleneck = sdRoundedBox(nx, ny, 0, -0.34, 0.145, 0.2, 0.03);
        const rimRing = sdRoundedBox(nx, ny, 0, -0.5, 0.2, 0.045, 0.02);
        const stopper = sdRoundedBox(nx, ny, 0, -0.63, 0.155, 0.095, 0.025);
        const glass = Math.min(bulb, bottleneck, rimRing);
        if (stopper < aa) {
          const cov = 1 - smoothstep(-aa, aa, stopper);
          const shade = clamp01(0.86 - nx * 0.32);
          blendPixel(data, width, x, y, 192 * shade, 138 * shade, 84 * shade, cov);
        }
        if (glass < aa) {
          const cov = 1 - smoothstep(-aa, aa, glass);
          const radial = Math.hypot((nx + 0.12) / 0.46, (ny - 0.14) / 0.46);
          const glow = clamp01(1.02 - radial * 0.58);
          const specHl = Math.exp(-(((nx + 0.18) / 0.09) ** 2 + ((ny - 0.06) / 0.16) ** 2));
          const liquidLevel = ny > 0.08 + Math.sin(nx * 6) * 0.025 ? 1 : 0.62;
          const r = mix(52 * glow * liquidLevel, 240, specHl * 0.85);
          const g = mix(206 * glow * liquidLevel, 252, specHl * 0.85);
          const b = mix(236 * glow, 255, specHl * 0.85);
          blendPixel(data, width, x, y, r, g, b, cov);
        }
      } else {
        // background: 석조 아치 프레임 + 안쪽 골목 원근 명암
        const archOpening = Math.abs(nx) < 0.48 && (ny > -0.1 || Math.hypot(nx / 0.48, (ny + 0.1) / 0.48) < 1);
        const brick = ((Math.floor((ny + 1) * 10) + Math.floor((nx + 1) * 6)) % 2) * 8;
        const depthShade = archOpening
          ? 88 + (1 - Math.abs(nx)) * 78 + (1 - Math.abs(ny)) * 46
          : 196 - Math.abs(nx) * 34 - Math.abs(ny) * 20 - brick;
        blendPixel(
          data,
          width,
          x,
          y,
          depthShade,
          archOpening ? depthShade * 0.96 : depthShade * 0.91,
          archOpening ? depthShade * 1.09 : depthShade * 0.83,
          1,
        );
      }
    }
  }

  const bytes = encodeStudioLift3dUncompressedPng(width, height, data);
  return {
    source: { width, height, pixels: data },
    bytes,
    mimeType: "image/png",
    texture: { mimeType: "image/png", bytes },
    fileName: spec.fileName,
    naturalWidth: width,
    naturalHeight: height,
  };
}

/**
 * 내장 샘플 프리셋을 비동기로 불러온다.
 * 고해상도 정적 PNG(`assetUrl`)가 있는 캐릭터 샘플은 브라우저 환경에서 우선 디코드하고,
 * 네트워크·오프라인·헤드리스 테스트 환경에서는 256×256 안티앨리어싱 절차적 샘플로 즉시 폴백한다.
 */
export async function loadStudioLift3dSampleDecodedFile(
  presetId: string,
  options: { readonly signal?: AbortSignal } = {},
): Promise<StudioLift3dDecodedFile> {
  const spec = STUDIO_LIFT3D_SAMPLE_PRESETS.find((item) => item.id === presetId)
    ?? STUDIO_LIFT3D_SAMPLE_PRESETS[0]!;
  if (
    spec.assetUrl
    && typeof globalThis.fetch === "function"
    && typeof File !== "undefined"
    && (typeof createImageBitmap === "function" || typeof HTMLImageElement !== "undefined")
  ) {
    try {
      const response = await globalThis.fetch(spec.assetUrl, {
        cache: "force-cache",
        signal: options.signal,
      });
      if (response.ok) {
        const contentType = response.headers.get("content-type") ?? "";
        if (!contentType.includes("text/html")) {
          const blob = await response.blob();
          const file = new File([blob], spec.fileName, { type: "image/png" });
          const decoded = await decodeStudioLift3dFile(file);
          if (decoded.naturalWidth >= 64 && decoded.naturalHeight >= 64) {
            return decoded;
          }
        }
      }
    } catch {
      // 오프라인·jsdom·Asset 미포함 환경에서는 절차적 256×256 샘플로 안전 폴백한다.
    }
  }
  return buildStudioLift3dSampleDecodedFile(spec.id);
}
