import {
  applyHomography3x3,
  isValidConvexVpQuad,
  solveHomography3x3,
  type VpPoint2D,
  type VpQuad,
} from "../transform/studio-vanishing-point-planes";

export type MockupPresetId = "smartphone" | "tankobon" | "acrylic" | "poster";

export interface MockupRasterBuffer {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}

export interface MockupPresetDefinition {
  readonly id: MockupPresetId;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly captionKo: string;
  readonly captionEn: string;
  readonly normalizedDstQuad: VpQuad;
  readonly frameStyle: "phone" | "book" | "standee" | "frame";
  readonly backdropRgba: readonly [number, number, number, number];
}

export const MOCKUP_PRESETS: readonly MockupPresetDefinition[] = Object.freeze([
  {
    id: "smartphone",
    labelKo: "스마트폰 세로 뷰어",
    labelEn: "Phone reader",
    captionKo: "세로 스크롤 모바일 열람 구도",
    captionEn: "Vertical scroll on a phone",
    normalizedDstQuad: [
      { x: 0.34, y: 0.14 },
      { x: 0.66, y: 0.12 },
      { x: 0.68, y: 0.87 },
      { x: 0.32, y: 0.85 },
    ],
    frameStyle: "phone",
    backdropRgba: [247, 245, 240, 255],
  },
  {
    id: "tankobon",
    labelKo: "단행본 표지",
    labelEn: "Book cover",
    captionKo: "좌측 책등과 원근 표지 구도",
    captionEn: "Cover in perspective with a left spine",
    normalizedDstQuad: [
      { x: 0.25, y: 0.14 },
      { x: 0.72, y: 0.10 },
      { x: 0.76, y: 0.86 },
      { x: 0.27, y: 0.90 },
    ],
    frameStyle: "book",
    backdropRgba: [243, 239, 231, 255],
  },
  {
    id: "acrylic",
    labelKo: "아크릴 스탠드",
    labelEn: "Acrylic stand",
    captionKo: "투명 베젤과 받침대 굿즈 구도",
    captionEn: "Clear stand with a base",
    normalizedDstQuad: [
      { x: 0.31, y: 0.12 },
      { x: 0.69, y: 0.12 },
      { x: 0.72, y: 0.77 },
      { x: 0.28, y: 0.77 },
    ],
    frameStyle: "standee",
    backdropRgba: [245, 244, 241, 255],
  },
  {
    id: "poster",
    labelKo: "포스터 프레임",
    labelEn: "Framed poster",
    captionKo: "갤러리 액자 매트보드 전시 구도",
    captionEn: "Gallery frame with a mat board",
    normalizedDstQuad: [
      { x: 0.20, y: 0.15 },
      { x: 0.77, y: 0.17 },
      { x: 0.76, y: 0.85 },
      { x: 0.19, y: 0.83 },
    ],
    frameStyle: "frame",
    backdropRgba: [238, 235, 229, 255],
  },
]);

export function createDemoCutRaster(width = 160, height = 240): MockupRasterBuffer {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    const t = y / Math.max(1, height - 1);
    for (let x = 0; x < width; x += 1) {
      const off = (y * width + x) * 4;
      const border = x < 6 || x >= width - 6 || y < 6 || y >= height - 6;
      const sky = !border && y < height * 0.48;
      if (border) {
        data[off] = 36;
        data[off + 1] = 42;
        data[off + 2] = 52;
      } else if (sky) {
        data[off] = Math.round(234 - t * 40);
        data[off + 1] = Math.round(240 - t * 20);
        data[off + 2] = 244;
      } else {
        data[off] = 246;
        data[off + 1] = 232;
        data[off + 2] = 216;
      }
      data[off + 3] = 255;
    }
  }
  return { width, height, data };
}

function pointInConvexQuad(pt: VpPoint2D, quad: VpQuad): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i += 1) {
    const a = quad[i]!;
    const b = quad[(i + 1) % 4]!;
    const cross = (b.x - a.x) * (pt.y - a.y) - (b.y - a.y) * (pt.x - a.x);
    if (Math.abs(cross) < 1e-6) continue;
    const s = cross > 0 ? 1 : -1;
    if (sign === 0) sign = s;
    else if (sign !== s) return false;
  }
  return true;
}

function sampleBilinear(
  source: MockupRasterBuffer,
  sx: number,
  sy: number,
): readonly [number, number, number, number] {
  const x0 = Math.max(0, Math.min(source.width - 1, Math.floor(sx)));
  const y0 = Math.max(0, Math.min(source.height - 1, Math.floor(sy)));
  const x1 = Math.max(0, Math.min(source.width - 1, x0 + 1));
  const y1 = Math.max(0, Math.min(source.height - 1, y0 + 1));
  const fx = Math.max(0, Math.min(1, sx - x0));
  const fy = Math.max(0, Math.min(1, sy - y0));

  const idx00 = (y0 * source.width + x0) * 4;
  const idx10 = (y0 * source.width + x1) * 4;
  const idx01 = (y1 * source.width + x0) * 4;
  const idx11 = (y1 * source.width + x1) * 4;

  const ch = (c: number) => {
    const v00 = source.data[idx00 + c] ?? 0;
    const v10 = source.data[idx10 + c] ?? 0;
    const v01 = source.data[idx01 + c] ?? 0;
    const v11 = source.data[idx11 + c] ?? 0;
    return Math.round(
      v00 * (1 - fx) * (1 - fy) +
        v10 * fx * (1 - fy) +
        v01 * (1 - fx) * fy +
        v11 * fx * fy,
    );
  };
  return [ch(0), ch(1), ch(2), ch(3)];
}

/**
 * 역호모그래피(solveHomography3x3 + applyHomography3x3)로 컷 이미지를 4종 원근 목업에 투영한다.
 */
export function renderPerspectiveMockupBuffer(
  source: MockupRasterBuffer,
  outWidth: number,
  outHeight: number,
  presetId: MockupPresetId,
): { readonly raster: MockupRasterBuffer; readonly dstQuad: VpQuad; readonly warpedPixels: number } {
  const preset = MOCKUP_PRESETS.find((item) => item.id === presetId) ?? MOCKUP_PRESETS[0]!;
  const out = new Uint8ClampedArray(outWidth * outHeight * 4);
  const [br, bg, bb, ba] = preset.backdropRgba;
  for (let i = 0; i < outWidth * outHeight; i += 1) {
    const off = i * 4;
    out[off] = br;
    out[off + 1] = bg;
    out[off + 2] = bb;
    out[off + 3] = ba;
  }

  const dstQuad: VpQuad = [
    { x: preset.normalizedDstQuad[0].x * outWidth, y: preset.normalizedDstQuad[0].y * outHeight },
    { x: preset.normalizedDstQuad[1].x * outWidth, y: preset.normalizedDstQuad[1].y * outHeight },
    { x: preset.normalizedDstQuad[2].x * outWidth, y: preset.normalizedDstQuad[2].y * outHeight },
    { x: preset.normalizedDstQuad[3].x * outWidth, y: preset.normalizedDstQuad[3].y * outHeight },
  ];
  if (!isValidConvexVpQuad(dstQuad)) {
    throw new Error("유효하지 않은 목업 원근 사각형이에요.");
  }

  const srcQuad: VpQuad = [
    { x: 0, y: 0 },
    { x: Math.max(1, source.width - 1), y: 0 },
    { x: Math.max(1, source.width - 1), y: Math.max(1, source.height - 1) },
    { x: 0, y: Math.max(1, source.height - 1) },
  ];
  const inverseH = solveHomography3x3(dstQuad, srcQuad);

  const minX = Math.max(0, Math.floor(Math.min(...dstQuad.map((p) => p.x))));
  const maxX = Math.min(outWidth - 1, Math.ceil(Math.max(...dstQuad.map((p) => p.x))));
  const minY = Math.max(0, Math.floor(Math.min(...dstQuad.map((p) => p.y))));
  const maxY = Math.min(outHeight - 1, Math.ceil(Math.max(...dstQuad.map((p) => p.y))));

  let warpedPixels = 0;
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const pt = { x, y };
      if (!pointInConvexQuad(pt, dstQuad)) continue;
      const mapped = applyHomography3x3(inverseH, pt);
      if (mapped.x < 0 || mapped.y < 0 || mapped.x >= source.width || mapped.y >= source.height) continue;
      const [sr, sg, sb, sa] = sampleBilinear(source, mapped.x, mapped.y);
      const off = (y * outWidth + x) * 4;
      const alpha = sa / 255;
      out[off] = Math.round(out[off]! * (1 - alpha) + sr * alpha);
      out[off + 1] = Math.round(out[off + 1]! * (1 - alpha) + sg * alpha);
      out[off + 2] = Math.round(out[off + 2]! * (1 - alpha) + sb * alpha);
      out[off + 3] = 255;
      warpedPixels += 1;
    }
  }

  return { raster: { width: outWidth, height: outHeight, data: out }, dstQuad, warpedPixels };
}
