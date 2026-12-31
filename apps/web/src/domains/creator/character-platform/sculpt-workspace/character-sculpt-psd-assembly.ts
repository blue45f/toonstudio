/** Pure PSD assembly: no scene, renderer, DOM canvas, or capture code is imported. */
import { writePsd, type BlendMode, type Layer, type Psd } from "ag-psd";

import { isEmptyPass } from "./character-sculpt-image-math";
import { partitionCharacterPsdCoverage, trapCharacterPsdCoverageUnderLine } from "./character-sculpt-psd-coverage";
import { clearCharacterPsdHairPixels, separateCharacterPsdHair, withoutCharacterPsdHair } from "./character-sculpt-psd-hair";
import { validateCharacterPsdPasses, CHARACTER_PSD_MAX_OUTPUT_BYTES } from "./character-sculpt-psd-worker-protocol";
import { splitCharacterGarmentRegions, type CharacterGarmentRegionLegendEntry } from "./character-psd-garment-regions";
import { CHARACTER_PSD_EYE_HIGHLIGHT_LAYER_NAME, type CharacterPsdCroppedLayer } from "./character-psd-eye-highlight";

import type { CharacterPsdExportReceipt, CharacterSemanticPass, CharacterSemanticPassId } from "./character-sculpt-contract";
import type { CharacterPsdInkLayer } from "./character-psd-ink-layers";

export type CharacterSemanticMaskId = Extract<CharacterSemanticPassId, `mask-${string}`>;
export interface CharacterSemanticSkip {
  readonly pass: CharacterSemanticPassId;
  readonly reason: string;
}
export interface BuildCharacterSemanticPsdOptions {
  readonly title: string;
  /** Give the hair its own group: its lines, its shading and its flat colour. */
  readonly createHairLayer?: boolean;
  /**
   * The outer and inner line passes were extracted from the flat colours (the model draws no toon
   * outline), so the viewport never showed them. They are kept as hidden references, which keeps
   * the default layer stack equal to the preview and to the merged image.
   */
  readonly extractedLines?: boolean;
  /** G09: legend of the `garment-regions` pass. 「상의」·「하의」·「신발」 flats split into their garment regions. */
  readonly garmentRegions?: readonly CharacterGarmentRegionLegendEntry[];
  /**
   * G10: 눈 하이라이트 오버레이만 그린 픽셀(잘린 레이어). 「캐릭터」 색 묶음의 맨 위에 보통(Normal) 레이어로 둔다 —
   * 뷰포트가 흰 하이라이트를 알파로 덮어 그리므로 보통 합성이 미리보기와 같은 그림이 되고, 레이어 색을 바꿔도
   * 아래 색과 섞이지 않고 그 색으로 보인다. 선화는 그 위에 남는다.
   */
  readonly eyeHighlight?: CharacterPsdCroppedLayer;
  /** 눈/펜선 제외 몸체+외곽선 참조의 픽셀당 알파(레이어로 내보내지 않는다). */
  readonly outlineCompositeAlpha?: Uint8ClampedArray;
  /**
   * G03: 3D 펜선 레이어마다 그 레이어의 획만 그린 픽셀(잘린 레이어, 펜선 패널처럼 위가 먼저). 있으면 「선화」의
   * 「3D 펜선」이 레이어 이름을 단 자식들의 묶음이 되고, 펜선 레이어의 숨김·불투명도가 PSD 레이어에 그대로 실린다.
   * 이때는 합친 `line-ink` 패스가 오지 않는다(같은 펜선이 두 번 들어가지 않게 검증한다). 없으면 한 장짜리 패스를 쓴다.
   */
  readonly inkLayers?: readonly CharacterPsdInkLayer[];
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
  line: "선화",
  hair: "머리카락",
});

/** The colourist keeps adding layers into these groups, so the first child names the pixels. */
export const CHARACTER_PSD_CHILD_NAMES = Object.freeze({
  shadow: "어두운 면",
  highlight: "밝은 면",
  paint: "브러시 획",
  lineOuter: "외곽선",
  lineInner: "내부선",
  lineInk: "3D 펜선",
  hairLine: "머리 선",
  hairShadow: "머리 음영",
  hairBase: "머리 밑색",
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

/** A layer that covers only its crop rectangle of the frame (eye highlight, 3D pen layers). */
function croppedLayer(name: string, layer: CharacterPsdCroppedLayer, extra: Partial<Layer> = {}): Layer {
  const { left, top, width, height, rgba } = layer;
  return {
    name, top, left, bottom: top + height, right: left + width, opacity: 1, blendMode: "normal",
    imageData: { width, height, data: rgba }, ...extra,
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

/**
 * `ag-psd` writes `children[0]` as the bottom layer: it becomes the first layer record, the one
 * Photoshop may treat as a background (`writePsd` passes `index === 0` as the background flag), and
 * psd-tools' compositor and ImageMagick both draw it first. ag-psd's README_PSD says the opposite,
 * so the layers here are built in panel order, top first, and flipped once just before writing.
 */
function stackOrder(layers: readonly Layer[]): Layer[] {
  return layers.map((layer) => layer.children ? { ...layer, children: stackOrder(layer.children) } : layer).reverse();
}

/** The first visible full-frame raster: a cropped layer (eye highlight, 3D pen layers) cannot stand in for the composite. */
function firstVisibleRaster(layers: readonly Layer[], width: number, height: number): Layer["imageData"] {
  for (const layer of layers) {
    if (layer.hidden) continue;
    const own = layer.imageData?.width === width && layer.imageData.height === height ? layer.imageData : undefined;
    const image = own ?? (layer.children ? firstVisibleRaster(layer.children, width, height) : undefined);
    if (image) return image;
  }
  return undefined;
}

/**
 * Assemble the passes into one PSD in the order a colourist expects to find them:
 * line art (3D pen, one child per pen layer when they come split → inner lines → outer contour) → hidden extraction references → isolated
 * character (eye highlight → hair → highlight → shadow → flats) → hidden Beauty. The colour passes are captured
 * without any line draw, so the line layers sit on top of clean flats and can be switched off or
 * recoloured on their own. Colour layers are opaque within their owned regions; a parent raster
 * mask applies the clean silhouette (flat alpha) once. Normal isolated groups and byte/sRGB Multiply/Screen follow W3C Compositing Level 1.
 * https://www.w3.org/TR/compositing-1/ — sections 6, 8 and 10.
 *
 * The layers are listed in panel order (top first) and written bottom first (`stackOrder`); the
 * receipt keeps panel order. Passes that never arrived, and masks that came back empty, are added to
 * the receipt's `skipped` list instead of becoming blank layers.
 */
export function buildCharacterSemanticPsd(
  passes: readonly CharacterSemanticPass[],
  skipped: readonly CharacterSemanticSkip[],
  options: BuildCharacterSemanticPsdOptions,
): CharacterSemanticPsdResult {
  if (passes.length === 0) throw new Error("PSD로 저장할 렌더 패스가 없어요.");
  validateCharacterPsdPasses(passes, skipped, options.title, options.eyeHighlight, options.inkLayers, options.outlineCompositeAlpha);
  const { width, height } = passes[0];
  const byId = new Map<CharacterSemanticPassId, CharacterSemanticPass>();
  for (const pass of passes) {
    if (pass.width !== width || pass.height !== height || pass.rgba.length !== width * height * 4) {
      throw new TypeError("렌더 패스 크기가 서로 달라 PSD를 만들 수 없어요.");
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
      note(mask, `${CHARACTER_SEMANTIC_MASK_LABELS[mask]} 마스크가 비어 있어 레이어를 만들지 않았어요.`);
      continue;
    }
    semanticMasks.push({ id: mask, rgba: pass.rgba });
  }

  const extracted = options.extractedLines === true;
  const lineOuter = byId.get("line-outer");
  const lineInner = byId.get("line-inner");
  const lineInk = byId.get("line-ink");
  const lineHair = byId.get("line-hair");
  // The flat pass is captured without line draws, so its alpha is the clean silhouette the colour
  // layers own; the outer contour lies outside it on its own layer. Where the contour shares an
  // anti-aliased edge pixel with the body, the colour is trapped under it so the stack still
  // composites to the preview there.
  const appearance = flat && lineOuter && !extracted
    ? trapCharacterPsdCoverageUnderLine(flat.rgba, lineOuter.rgba, options.outlineCompositeAlpha ?? beauty?.rgba) : base?.rgba;
  const coverage = base && appearance
    ? partitionCharacterPsdCoverage(base.rgba, appearance, semanticMasks.map((mask) => mask.rgba)) : null;
  const shadow = byId.get("shadow");
  const highlight = byId.get("highlight");
  const hairIndex = semanticMasks.findIndex((mask) => mask.id === "mask-hair");
  const ownedHair = coverage?.parts[hairIndex];
  // Only an inner line the hair itself drew moves into the hair group — a jaw or an arm contour that
  // crosses the back hair stays in the line art — and only where the hair covers the whole pixel:
  // a stroke that runs along the hair's edge over another part stays whole in the line art, and at a
  // translucent edge the hair group's silhouette mask would clip the line a second time.
  const hairLines = lineInner && lineHair && flat && hairIndex >= 0 && !extracted
    ? linesDrawnByHair(lineInner.rgba, lineHair.rgba, flat.rgba, semanticMasks[hairIndex]!.rgba) : undefined;
  const requestedHair = options.createHairLayer && flat && ownedHair
    ? separateCharacterPsdHair({ flat: flat.rgba, ownedHair, shadow: shadow?.rgba, highlight: highlight?.rgba,
      line: hairLines }) : null;
  const hair = requestedHair && requestedHair.pixels > 0 ? requestedHair : null;
  if (options.createHairLayer && !hair) note("mask-hair", "머리카락을 나눌 밑색이나 화면에 보이는 머리카락 픽셀이 없어 머리카락 그룹을 만들지 않았어요.");
  if (hair && !shadow) note("shadow", "따로 뽑은 음영 패스가 없어 머리 음영을 만들지 않았어요.");
  const bodyPixels = (rgba: Uint8ClampedArray) => hair ? withoutCharacterPsdHair(rgba, hair.ownership) : rgba;
  if (hair && coverage) {
    for (const part of coverage.parts) clearCharacterPsdHairPixels(part, hair.ownership);
    if (coverage.remainder) clearCharacterPsdHairPixels(coverage.remainder, hair.ownership);
  }
  const flatChildren = semanticMasks.flatMap((mask, index) => {
    if (hair && mask.id === "mask-hair") return [];
    const pixels = coverage ? coverage.parts[index]! : mask.rgba;
    // Every pixel of the part may lie on the hair's edge, which the hair group owns (a face peeking
    // past the hair from behind): an empty layer would only clutter the PSD.
    if (hair && isEmptyPass(pixels)) {
      note(mask.id, `${CHARACTER_SEMANTIC_MASK_LABELS[mask.id]} 영역이 모두 머리카락 경계에 있어 머리카락 그룹에 들어갔어요.`);
      return [];
    }
    const regionPass = byId.get("garment-regions");
    const split = regionPass && options.garmentRegions && (mask.id === "mask-top" || mask.id === "mask-bottom" || mask.id === "mask-shoes")
      ? splitCharacterGarmentRegions(pixels, regionPass.rgba, options.garmentRegions, mask.id) : null;
    if (split) {
      // 부위 레이어들의 합 = 나누기 전 레이어(픽셀을 옮기기만 한다). 나머지는 부모 이름으로 맨 아래에 둔다.
      return [group(CHARACTER_SEMANTIC_MASK_LABELS[mask.id], "normal", [
        ...split.regions.map((region) => rasterLayer(region.label, width, height, region.pixels)),
        ...(split.remainder ? [rasterLayer(`${CHARACTER_SEMANTIC_MASK_LABELS[mask.id]} (나머지)`, width, height, split.remainder)] : []),
      ])];
    }
    return [rasterLayer(CHARACTER_SEMANTIC_MASK_LABELS[mask.id], width, height, pixels)];
  });
  if (coverage?.remainder && !isEmptyPass(coverage.remainder)) {
    flatChildren.push(rasterLayer(semanticMasks.length > 0 ? "미분류 영역" : CHARACTER_PSD_CHILD_NAMES.flatsWhole,
      width, height, coverage.remainder));
    note("flat", semanticMasks.length > 0
      ? "부위 마스크 밖의 색을 미분류 영역에 보존했어요."
      : "부위별 마스크를 분리하지 못해 밑색을 한 장으로 저장했어요.");
  }

  const children: Layer[] = [];
  const colourGroups: Layer[] = [];
  const extractedGroup = (name: string, child: Layer): Layer => ({
    ...group(base ? `${name} (추출 참고 · 기본 숨김)` : name, "normal", [child]), hidden: Boolean(base),
  });
  const lineChildren: Layer[] = [];
  const inkLayers = options.inkLayers ?? [];
  if (inkLayers.length > 0) {
    // One child per 3D pen layer, top first like the pen panel; the layer's own visibility and opacity live on the PSD layer.
    lineChildren.push(group(CHARACTER_PSD_CHILD_NAMES.lineInk, "normal", inkLayers.map((layer) =>
      croppedLayer(layer.name, layer, { opacity: layer.opacity, hidden: layer.hidden }))));
  } else if (lineInk) lineChildren.push(rasterLayer(CHARACTER_PSD_CHILD_NAMES.lineInk, width, height, lineInk.rgba));
  // An inner line that moved into the hair group leaves the line art, so the two copies never stack.
  const innerPixels = lineInner ? hair && hairLines ? withoutMovedLines(lineInner.rgba, hairLines, hair.ownership) : lineInner.rgba : null;
  const extractedFlag = extracted ? { hidden: true } : {};
  if (innerPixels && !isEmptyPass(innerPixels)) {
    lineChildren.push(rasterLayer(CHARACTER_PSD_CHILD_NAMES.lineInner, width, height, innerPixels, extractedFlag));
  }
  if (lineOuter) lineChildren.push(rasterLayer(CHARACTER_PSD_CHILD_NAMES.lineOuter, width, height, lineOuter.rgba, extractedFlag));
  if (lineChildren.length > 0) children.push(group(CHARACTER_PSD_GROUP_NAMES.line, "normal", lineChildren));
  if (extracted && (lineOuter || lineInner)) {
    note(lineOuter ? "line-outer" : "line-inner",
      "툰 외곽선이 없는 모델이라 밑색의 경계에서 선을 뽑았어요. 미리보기와 똑같이 보이도록 외곽선과 내부선은 기본으로 숨겨 두었어요.");
  }
  const paint = byId.get("surface-paint");
  if (paint) {
    children.push(extractedGroup(CHARACTER_PSD_GROUP_NAMES.paint,
      rasterLayer(CHARACTER_PSD_CHILD_NAMES.paint, width, height, paint.rgba)));
  }
  if (hair) {
    colourGroups.push(buildCharacterHairGroup({
      width,
      height,
      base: hair.base,
      shadow: hair.shadow && !isEmptyPass(hair.shadow) ? hair.shadow : undefined,
      line: hair.line && !isEmptyPass(hair.line) ? hair.line : undefined,
    }));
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
  if (options.eyeHighlight) colourGroups.unshift(croppedLayer(CHARACTER_PSD_EYE_HIGHLIGHT_LAYER_NAME, options.eyeHighlight));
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
  if (children.length === 0) throw new Error("PSD로 저장할 레이어가 없어요.");

  const psd: Psd = {
    width,
    height,
    children: stackOrder(children),
    // ag-psd does not composite layers and otherwise writes an opaque black merged image.
    // Store the captured appearance as the preview. Independent layer-composition tests verify
    // the default colour stack in byte/sRGB space; Photoshop/CSP colour preferences are separate.
    imageData: beauty ? { width, height, data: beauty.rgba }
      : flat ? { width, height, data: flat.rgba } : firstVisibleRaster(children, width, height),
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
      `PSD 파일을 만들지 못했어요: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }

  if (buffer.byteLength > CHARACTER_PSD_MAX_OUTPUT_BYTES) throw new RangeError("PSD 파일 바이트 예산을 초과했어요.");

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
 * The inner line's pixels the hair drew — its own outline covers at least half of the line there —
 * over fully covered colour. Every other pixel is left out.
 */
function linesDrawnByHair(
  line: Uint8ClampedArray,
  hairLine: Uint8ClampedArray,
  flat: Uint8ClampedArray,
  hairMask: Uint8ClampedArray,
): Uint8ClampedArray {
  const result = new Uint8ClampedArray(line.length);
  for (let i = 0; i < line.length; i += 4) {
    // The raw hair mask, not the partitioned part: the partition gives the hair the whole pixel for any share.
    if (flat[i + 3] === 255 && hairMask[i + 3] >= 253 && line[i + 3] > 0 && 2 * hairLine[i + 3] >= line[i + 3]) {
      result.set(line.subarray(i, i + 4), i);
    }
  }
  return result;
}

/** The line without the pixels another group took over (`moved` is non-empty there). */
function withoutMovedLines(line: Uint8ClampedArray, moved: Uint8ClampedArray, ownership: Uint8Array): Uint8ClampedArray {
  const result = new Uint8ClampedArray(line);
  for (let pixel = 0; pixel < ownership.length; pixel += 1) {
    if (ownership[pixel] && moved[pixel * 4 + 3] > 0) result.fill(0, pixel * 4, pixel * 4 + 4);
  }
  return result;
}

/**
 * The hair's own group: its flat colour at the bottom, its shading multiplied and its inner lines
 * on top, both clipped to the flat colour so they never spill past the hair.
 */
export function buildCharacterHairGroup(input: {
  readonly width: number;
  readonly height: number;
  readonly base: Uint8ClampedArray;
  readonly shadow?: Uint8ClampedArray;
  readonly line?: Uint8ClampedArray;
}): Layer {
  const { width, height, base, shadow, line } = input;
  return group(CHARACTER_PSD_GROUP_NAMES.hair, "normal", [
    ...(line ? [rasterLayer(CHARACTER_PSD_CHILD_NAMES.hairLine, width, height, line, { clipping: true })] : []),
    ...(shadow ? [rasterLayer(CHARACTER_PSD_CHILD_NAMES.hairShadow, width, height, shadow, { blendMode: "multiply", clipping: true })] : []),
    rasterLayer(CHARACTER_PSD_CHILD_NAMES.hairBase, width, height, base),
  ]);
}
