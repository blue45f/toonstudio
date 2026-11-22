/** Pure PSD assembly: no scene, renderer, DOM canvas, or capture code is imported. */
import { writePsd, type BlendMode, type Layer, type Psd } from "ag-psd";

import { isEmptyPass } from "./character-shaper-image-math";
import { partitionCharacterPsdCoverage } from "./character-shaper-psd-coverage";
import { clearCharacterPsdHairPixels, separateCharacterPsdHair, withoutCharacterPsdHair } from "./character-shaper-psd-hair";
import { validateCharacterPsdPasses, CHARACTER_PSD_MAX_OUTPUT_BYTES } from "./character-shaper-psd-worker-protocol";

import type { CharacterPsdExportReceipt, CharacterSemanticPass, CharacterSemanticPassId } from "./character-shaper-contract";

export type CharacterSemanticMaskId = Extract<CharacterSemanticPassId, `mask-${string}`>;
export interface CharacterSemanticSkip {
  readonly pass: CharacterSemanticPassId;
  readonly reason: string;
}
export interface BuildCharacterSemanticPsdOptions {
  readonly title: string;
  readonly createHairLayer?: boolean;
  readonly extractLuminanceOutline?: boolean;
}
export interface CharacterSemanticPsdResult {
  readonly blob: Blob;
  readonly receipt: CharacterPsdExportReceipt;
}

export const PSD_MIME = "image/vnd.adobe.photoshop";

/** Photoshop top-to-bottom order inside 「밑색」 — detail on top, skin underneath everything. */
export const CHARACTER_SEMANTIC_MASK_ORDER: readonly CharacterSemanticMaskId[] = Object.freeze([
  "mask-eyes",
  "mask-face",
  "mask-hair",
  "mask-accessory",
  "mask-top",
  "mask-bottom",
  "mask-shoes",
  "mask-skin",
]);

export const CHARACTER_SEMANTIC_MASK_LABELS: Readonly<Record<CharacterSemanticMaskId, string>> =
  Object.freeze({
    "mask-face": "얼굴",
    "mask-eyes": "눈",
    "mask-hair": "머리",
    "mask-skin": "피부",
    "mask-top": "상의",
    "mask-bottom": "하의",
    "mask-shoes": "신발",
    "mask-accessory": "액세서리",
  });

/** Group names, and the single layer each non-mask group starts with. */
export const CHARACTER_PSD_GROUP_NAMES = Object.freeze({
  character: "캐릭터",
  flats: "밑색",
  shadow: "음영",
  highlight: "하이라이트",
  paint: "표면 드로잉",
  line: "주선",
});

/** The colourist keeps adding layers into these groups, so the first child names the pixels. */
const CHARACTER_PSD_CHILD_NAMES = Object.freeze({
  shadow: "어두운 면",
  highlight: "밝은 면",
  paint: "브러시 획",
  line: "윤곽선",
  flatsWhole: "밑색 (전체)",
});

/** Hidden reference frame at the bottom of the stack — what the viewport actually showed. */
export const CHARACTER_PSD_PREVIEW_LAYER_NAME = "미리보기 (Beauty)";

function escapeXml(value: string): string {
  return value
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

function titleXmp(title: string): string {
  return [
    '<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>',
    '<x:xmpmeta xmlns:x="adobe:ns:meta/">',
    '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">',
    '<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/">',
    `<dc:title><rdf:Alt><rdf:li xml:lang="x-default">${escapeXml(title)}</rdf:li></rdf:Alt></dc:title>`,
    "</rdf:Description>",
    "</rdf:RDF>",
    "</x:xmpmeta>",
    '<?xpacket end="w"?>',
  ].join("");
}

function rasterLayer(
  name: string,
  width: number,
  height: number,
  data: Uint8ClampedArray,
  extra: Partial<Layer> = {},
): Layer {
  return {
    name,
    top: 0,
    left: 0,
    bottom: height,
    right: width,
    opacity: 1,
    blendMode: "normal",
    imageData: { width, height, data },
    ...extra,
  };
}

function group(name: string, blendMode: BlendMode, children: Layer[]): Layer {
  return { name, opened: true, blendMode, opacity: 1, children };
}

function collectLayerNames(layers: readonly Layer[]): string[] {
  const names: string[] = [];
  for (const layer of layers) {
    names.push(layer.name ?? "");
    if (layer.children) names.push(...collectLayerNames(layer.children));
  }
  return names;
}

/** Native PSD records store each sibling list bottom-first, unlike palette/receipt order. */
function toPhysicalPsdOrder(palette: readonly Layer[]): Layer[] {
  return [...palette].reverse().map((layer) => layer.children
    ? { ...layer, children: toPhysicalPsdOrder(layer.children) } : layer);
}

function firstVisibleRaster(layers: readonly Layer[]): Layer["imageData"] {
  for (const layer of layers) {
    if (layer.hidden) continue;
    const image = layer.imageData ?? (layer.children ? firstVisibleRaster(layer.children) : undefined);
    if (image) return image;
  }
  return undefined;
}

/**
 * Assemble the passes into one PSD in the order a colourist expects to find them:
 * Hidden extraction references → isolated character (highlight → shadow → flats) → hidden Beauty.
 * Colour layers are opaque within their owned regions; a parent raster mask applies Beauty alpha
 * once. Normal isolated groups and byte/sRGB Multiply/Screen follow W3C Compositing Level 1.
 * https://www.w3.org/TR/compositing-1/ — sections 6, 8 and 10.
 *
 * Author in top-first palette order; only the PSD writer receives native bottom-first records.
 * Passes that never arrived, and masks that came back empty, are added to the receipt's
 * `skipped` list instead of becoming blank layers.
 */
export function buildCharacterSemanticPsd(
  passes: readonly CharacterSemanticPass[],
  skipped: readonly CharacterSemanticSkip[],
  options: BuildCharacterSemanticPsdOptions,
): CharacterSemanticPsdResult {
  if (passes.length === 0) throw new Error("PSD로 저장할 렌더 패스가 없습니다.");
  validateCharacterPsdPasses(passes, skipped, options.title);
  const { width, height } = passes[0];
  const byId = new Map<CharacterSemanticPassId, CharacterSemanticPass>();
  for (const pass of passes) {
    if (pass.width !== width || pass.height !== height || pass.rgba.length !== width * height * 4) {
      throw new TypeError("렌더 패스 크기가 서로 달라 PSD를 만들 수 없습니다.");
    }
    byId.set(pass.id, pass);
  }

  const notes: CharacterSemanticSkip[] = [...skipped];
  const note = (pass: CharacterSemanticPassId, reason: string) => {
    if (notes.some((entry) => entry.pass === pass)) return;
    notes.push({ pass, reason });
  };

  const beauty = byId.get("beauty") ?? null;
  const flat = byId.get("flat") ?? null;
  const base = flat ?? beauty;

  const semanticMasks: { id: CharacterSemanticMaskId; rgba: Uint8ClampedArray }[] = [];
  for (const mask of CHARACTER_SEMANTIC_MASK_ORDER) {
    const pass = byId.get(mask);
    if (!pass) continue;
    if (isEmptyPass(pass.rgba)) {
      note(mask, `${CHARACTER_SEMANTIC_MASK_LABELS[mask]} 마스크가 비어 있어 레이어를 만들지 않았습니다.`);
      continue;
    }
    semanticMasks.push({ id: mask, rgba: pass.rgba });
  }

  const coverage = base
    ? partitionCharacterPsdCoverage(base.rgba, (beauty ?? base).rgba, semanticMasks.map((mask) => mask.rgba)) : null;
  const line = byId.get("line");
  const shadow = byId.get("shadow");
  const highlight = byId.get("highlight");
  const hairIndex = semanticMasks.findIndex((mask) => mask.id === "mask-hair");
  const ownedHair = coverage?.parts[hairIndex];
  const requestedHair = options.createHairLayer && flat && ownedHair
    ? separateCharacterPsdHair({ flat: flat.rgba, ownedHair, shadow: shadow?.rgba, highlight: highlight?.rgba,
      line: line ? (options.extractLuminanceOutline ? extractShaperPsdOutlineAlpha(line.rgba) : line.rgba) : undefined }) : null;
  const hair = requestedHair && requestedHair.pixels > 0 ? requestedHair : null;
  if (options.createHairLayer && !hair) note("mask-hair", "헤어 분리에 필요한 실제 밑색·보이는 헤어 픽셀이 없어 헤어 그룹을 만들지 않았습니다.");
  if (hair && !shadow) note("shadow", "독립된 음영 패스가 없어 Hair Shadow를 만들지 않았습니다.");
  if (hair && !line) note("line", "추출할 선화 패스가 없어 Hair Line을 만들지 않았습니다.");
  if (hair && line) note("line", "Hair Line은 밑색에 이미 포함된 경계를 추출한 참고 레이어이므로 중복 합성을 막기 위해 기본 숨김으로 저장합니다.");
  const bodyPixels = (rgba: Uint8ClampedArray) => hair ? withoutCharacterPsdHair(rgba, hair.ownership) : rgba;
  if (hair && coverage) {
    for (const part of coverage.parts) clearCharacterPsdHairPixels(part, hair.ownership);
    if (coverage.remainder) clearCharacterPsdHairPixels(coverage.remainder, hair.ownership);
  }
  const flatChildren = semanticMasks.flatMap((mask, index) => hair && mask.id === "mask-hair" ? [] : [rasterLayer(
    CHARACTER_SEMANTIC_MASK_LABELS[mask.id], width, height, coverage ? coverage.parts[index] : mask.rgba,
  )]);
  if (coverage?.remainder) {
    flatChildren.push(rasterLayer(semanticMasks.length > 0 ? "미분류 영역" : CHARACTER_PSD_CHILD_NAMES.flatsWhole,
      width, height, coverage.remainder));
    note("flat", semanticMasks.length > 0
      ? "부위 마스크 밖의 색을 미분류 영역에 보존했습니다."
      : "부위별 마스크를 분리하지 못해 밑색을 한 장으로 저장했습니다.");
  }

  const children: Layer[] = [];
  const colourGroups: Layer[] = [];
  const extractedGroup = (name: string, child: Layer): Layer => ({
    ...group(base ? `${name} (추출 참고 · 기본 숨김)` : name, "normal", [child]), hidden: Boolean(base),
  });
  if (line) {
    const lineRgba = options.extractLuminanceOutline ? extractShaperPsdOutlineAlpha(line.rgba) : line.rgba;
    children.push(extractedGroup(CHARACTER_PSD_GROUP_NAMES.line,
      rasterLayer(CHARACTER_PSD_CHILD_NAMES.line, width, height, lineRgba)));
  }
  const paint = byId.get("surface-paint");
  if (paint) {
    children.push(extractedGroup(CHARACTER_PSD_GROUP_NAMES.paint,
      rasterLayer(CHARACTER_PSD_CHILD_NAMES.paint, width, height, paint.rgba)));
  }
  if (hair) {
    colourGroups.push(
      buildShaperHairThreeLayerGroup({
        width,
        height,
        hairBaseRgba: hair.base,
        shadowRgba: hair.shadow && !isEmptyPass(hair.shadow) ? hair.shadow : undefined,
        lineRgba: hair.line && !isEmptyPass(hair.line) ? hair.line : undefined,
      }),
    );
  }
  if (highlight) {
    colourGroups.push(group(CHARACTER_PSD_GROUP_NAMES.highlight, "screen", [
      rasterLayer(CHARACTER_PSD_CHILD_NAMES.highlight, width, height, bodyPixels(highlight.rgba)),
    ]));
  }
  if (shadow) {
    colourGroups.push(group(CHARACTER_PSD_GROUP_NAMES.shadow, "multiply", [
      rasterLayer(CHARACTER_PSD_CHILD_NAMES.shadow, width, height, bodyPixels(shadow.rgba)),
    ]));
  }
  if (flatChildren.length > 0) {
    colourGroups.push(group(CHARACTER_PSD_GROUP_NAMES.flats, "normal", flatChildren));
  }
  if (coverage) {
    children.push({ ...group(CHARACTER_PSD_GROUP_NAMES.character, "normal", colourGroups),
      mask: { top: 0, left: 0, bottom: height, right: width, defaultColor: 0,
        imageData: { width, height, data: coverage.silhouette } },
    });
  } else {
    children.push(...colourGroups);
  }
  if (beauty) {
    children.push(rasterLayer(CHARACTER_PSD_PREVIEW_LAYER_NAME, width, height, beauty.rgba, {
      hidden: true,
    }));
  }
  if (children.length === 0) throw new Error("PSD로 저장할 레이어가 없습니다.");

  const psd: Psd = {
    width,
    height,
    children: toPhysicalPsdOrder(children),
    // ag-psd does not composite layers and otherwise writes an opaque black merged image.
    // Store the captured appearance as the preview. Independent layer-composition tests verify
    // the default colour stack in byte/sRGB space; Photoshop/CSP colour preferences are separate.
    imageData: beauty ? { width, height, data: beauty.rgba }
      : flat ? { width, height, data: flat.rgba } : firstVisibleRaster(children),
    imageResources: { xmpMetadata: titleXmp(options.title) },
  };

  let buffer: ArrayBuffer;
  try {
    buffer = writePsd(psd, {
      noBackground: true,
      generateThumbnail: false,
      trimImageData: false,
    });
  } catch (error) {
    throw new Error(
      `PSD 파일을 만들지 못했습니다: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }

  if (buffer.byteLength > CHARACTER_PSD_MAX_OUTPUT_BYTES) throw new RangeError("PSD 파일 바이트 예산을 초과했습니다.");

  return {
    blob: new Blob([buffer], { type: PSD_MIME }),
    receipt: {
      width,
      height,
      layerNames: collectLayerNames(children),
      skipped: notes,
      byteLength: buffer.byteLength,
    },
  };
}

/**
 * SHAPER `PsdWriter::ExtractOutline` (`0x060002ac`) 내재화:
 * R 채널 휘도를 반전(`a = 1 - r`)하여 순수 잉크 알파 채널로 변환한다.
 */
export function extractShaperPsdOutlineAlpha(
  rgba: Uint8ClampedArray,
  inkRgb: readonly [number, number, number] = [0, 0, 0],
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba.length);
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    const rNorm = rgba[i]! / 255;
    const srcAlpha = rgba[i + 3]! / 255;
    out[i] = inkRgb[0];
    out[i + 1] = inkRgb[1];
    out[i + 2] = inkRgb[2];
    out[i + 3] = Math.round(Math.max(0, Math.min(1, (1 - rNorm) * srcAlpha)) * 255);
  }
  return out;
}

/**
 * SHAPER `PsdWriter::WritePSD` (`0x060002aa`) `createHairLayer` 3-레이어 그룹(`Hair Base` / `Hair Shadow` Multiply / `Hair Line`) 생성기.
 */
export function buildShaperHairThreeLayerGroup(input: {
  readonly width: number;
  readonly height: number;
  readonly hairBaseRgba: Uint8ClampedArray;
  readonly shadowRgba?: Uint8ClampedArray;
  readonly lineRgba?: Uint8ClampedArray;
}): Layer {
  const { width, height, hairBaseRgba, shadowRgba, lineRgba } = input;
  return group("헤어 (SHAPER 3-Layer)", "normal", [
    ...(lineRgba ? [rasterLayer("Hair Line", width, height, lineRgba, { blendMode: "normal", clipping: true, hidden: true })] : []),
    ...(shadowRgba ? [rasterLayer("Hair Shadow", width, height, shadowRgba, { blendMode: "multiply", clipping: true })] : []),
    rasterLayer("Hair Base", width, height, hairBaseRgba, { blendMode: "normal" }),
  ]);
}
