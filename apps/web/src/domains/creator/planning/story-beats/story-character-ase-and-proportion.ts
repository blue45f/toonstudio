/**
 * Photoshop · Clip Studio Paint · Procreate · Illustrator 호환
 * 표준 바이너리 Adobe Swatch Exchange(`ASEF` v1.0, Big-Endian UTF-16BE + IEEE-754 Float32 RGB) 팔레트 컴파일러 및
 * 등장인물 등신대(2.5등신 SD · 7.2등신 웹툰 · 8.0등신 극화) 신장 비교 라인업 차트 SVG 생성기.
 */
import { resolveCharacterBibleSpec } from "./story-beat-character-sheet-model";
import type { PlotrConsistencyAsset, PlotrDocumentState } from "./story-beat-types";
import { parseOklchTokenComponents } from "./story-oklch-palette-harmony";
import { compressLinearRgbGamutOklabToBytes } from "./story-spectral-and-spline-kernels";

const ASE_SIGNATURE = 0x41534546; // "ASEF"
const BLOCK_GROUP_START = 0xc001;
const BLOCK_GROUP_END = 0xc002;
const BLOCK_COLOR_ENTRY = 0x0001;

export interface AseDecodedSwatchEntry {
  readonly groupName: string | null;
  readonly name: string;
  readonly colorModel: string;
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

function oklchTokenToNormalizedSrgb(token: string): readonly [number, number, number] {
  const { L, a, b } = parseOklchTokenComponents(token);
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const lc = l_ * l_ * l_;
  const mc = m_ * m_ * m_;
  const sc = s_ * s_ * s_;
  const lr = 4.0767416621 * lc - 3.3077115913 * mc + 0.2309699292 * sc;
  const lg = -1.2684380046 * lc + 2.6097574011 * mc - 0.3413193965 * sc;
  const lb = -0.0041960863 * lc - 0.7034186147 * mc + 1.707614701 * sc;

  const rgbBytes = new Uint8Array(3);
  compressLinearRgbGamutOklabToBytes(lr, lg, lb, rgbBytes, 0);
  return [
    Number(((rgbBytes[0] ?? 0) / 255).toFixed(6)),
    Number(((rgbBytes[1] ?? 0) / 255).toFixed(6)),
    Number(((rgbBytes[2] ?? 0) / 255).toFixed(6)),
  ];
}

function encodeUtf16BeNullTerminated(text: string): Uint8Array {
  const clean = text.trim() || "Swatch";
  const charCount = clean.length + 1; // null terminator 포함 UTF-16 code unit 개수
  const bytes = new Uint8Array(2 + charCount * 2);
  const view = new DataView(bytes.buffer);
  view.setUint16(0, charCount, false);
  for (let i = 0; i < clean.length; i += 1) {
    view.setUint16(2 + i * 2, clean.charCodeAt(i), false);
  }
  view.setUint16(2 + clean.length * 2, 0, false);
  return bytes;
}

function buildAseBlock(blockType: number, payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(6 + payload.byteLength);
  const view = new DataView(out.buffer);
  view.setUint16(0, blockType, false);
  view.setUint32(2, payload.byteLength, false);
  out.set(payload, 6);
  return out;
}

function buildAseRgbColorBlock(name: string, rgb01: readonly [number, number, number]): Uint8Array {
  const namePart = encodeUtf16BeNullTerminated(name);
  // namePart + 4B model("RGB ") + 12B float32[3] + 2B colorType(0 = Global)
  const payload = new Uint8Array(namePart.byteLength + 18);
  payload.set(namePart, 0);
  const off = namePart.byteLength;
  payload[off] = 0x52; // 'R'
  payload[off + 1] = 0x47; // 'G'
  payload[off + 2] = 0x42; // 'B'
  payload[off + 3] = 0x20; // ' '
  const view = new DataView(payload.buffer);
  view.setFloat32(off + 4, rgb01[0], false);
  view.setFloat32(off + 8, rgb01[1], false);
  view.setFloat32(off + 12, rgb01[2], false);
  view.setUint16(off + 16, 0, false); // 0 = Global swatch
  return buildAseBlock(BLOCK_COLOR_ENTRY, payload);
}

/**
 * 작품 내 모든 인물 바이블(머리·눈동자·의상) 및 배경·소품 대표 OKLCH 스워치를
 * 표준 Big-Endian `ASEF` v1.0(`.ase`) 바이너리로 직렬화한다.
 */
export function encodeCastPaletteAdobeAseBytes(doc: PlotrDocumentState): Uint8Array {
  const blocks: Uint8Array[] = [];

  doc.assets.forEach((asset, idx) => {
    const groupTitle = `${asset.category === "character" ? "인물" : asset.category === "location" ? "배경" : "소품"} · ${asset.name}`;
    blocks.push(buildAseBlock(BLOCK_GROUP_START, encodeUtf16BeNullTerminated(groupTitle)));

    if (asset.category === "character") {
      const spec = resolveCharacterBibleSpec(asset, doc.assets, idx);
      blocks.push(buildAseRgbColorBlock(`${asset.name} 머리색`, oklchTokenToNormalizedSrgb(spec.palette.hairOklch)));
      blocks.push(buildAseRgbColorBlock(`${asset.name} 눈동자`, oklchTokenToNormalizedSrgb(spec.palette.eyeOklch)));
      blocks.push(buildAseRgbColorBlock(`${asset.name} 대표 의상`, oklchTokenToNormalizedSrgb(spec.palette.outfitOklch)));
    } else {
      blocks.push(buildAseRgbColorBlock(`${asset.name} 대표색`, oklchTokenToNormalizedSrgb(asset.swatchOklch)));
    }

    blocks.push(buildAseBlock(BLOCK_GROUP_END, new Uint8Array(0)));
  });

  if (blocks.length === 0) {
    blocks.push(buildAseRgbColorBlock("기본 포인트", oklchTokenToNormalizedSrgb("oklch(0.62 0.16 255)")));
  }

  const bodyLen = blocks.reduce((acc, b) => acc + b.byteLength, 0);
  const out = new Uint8Array(12 + bodyLen);
  const header = new DataView(out.buffer);
  header.setUint32(0, ASE_SIGNATURE, false);
  header.setUint16(4, 1, false); // major version 1
  header.setUint16(6, 0, false); // minor version 0
  header.setUint32(8, blocks.length, false);

  let cursor = 12;
  for (const blk of blocks) {
    out.set(blk, cursor);
    cursor += blk.byteLength;
  }
  return out;
}

/** 생성된 `.ase` 바이너리 헤더·블록 트리·UTF-16BE 스워치명·IEEE-754 RGB 값을 역파싱해 무결성을 검증한다. */
export function inspectAdobeAseBinarySwatches(aseBytes: Uint8Array): readonly AseDecodedSwatchEntry[] {
  if (aseBytes.byteLength < 12) throw new Error("유효한 ASE 파일 크기가 아니에요.");
  const view = new DataView(aseBytes.buffer, aseBytes.byteOffset, aseBytes.byteLength);
  if (view.getUint32(0, false) !== ASE_SIGNATURE) throw new Error("ASEF(0x41534546) 시그니처 불일치");
  const major = view.getUint16(4, false);
  const minor = view.getUint16(6, false);
  if (major !== 1 || minor !== 0) throw new Error(`지원하지 않는 ASE 버전: ${major}.${minor}`);

  const blockCount = view.getUint32(8, false);
  let cursor = 12;
  let activeGroup: string | null = null;
  const swatches: AseDecodedSwatchEntry[] = [];

  const readUtf16BeString = (offset: number): { readonly text: string; readonly nextOffset: number } => {
    const u16Len = view.getUint16(offset, false);
    let chars = "";
    for (let i = 0; i < u16Len; i += 1) {
      const code = view.getUint16(offset + 2 + i * 2, false);
      if (code !== 0) chars += String.fromCharCode(code);
    }
    return { text: chars, nextOffset: offset + 2 + u16Len * 2 };
  };

  for (let b = 0; b < blockCount; b += 1) {
    const bType = view.getUint16(cursor, false);
    const bLen = view.getUint32(cursor + 2, false);
    const payloadStart = cursor + 6;

    if (bType === BLOCK_GROUP_START) {
      activeGroup = readUtf16BeString(payloadStart).text;
    } else if (bType === BLOCK_GROUP_END) {
      activeGroup = null;
    } else if (bType === BLOCK_COLOR_ENTRY) {
      const parsedName = readUtf16BeString(payloadStart);
      const mOff = parsedName.nextOffset;
      const model = String.fromCharCode(
        aseBytes[mOff] ?? 0,
        aseBytes[mOff + 1] ?? 0,
        aseBytes[mOff + 2] ?? 0,
        aseBytes[mOff + 3] ?? 0,
      );
      const r = Number(view.getFloat32(mOff + 4, false).toFixed(4));
      const g = Number(view.getFloat32(mOff + 8, false).toFixed(4));
      const bVal = Number(view.getFloat32(mOff + 12, false).toFixed(4));
      swatches.push({ groupName: activeGroup, name: parsedName.text, colorModel: model, r, g, b: bVal });
    }
    cursor = payloadStart + bLen;
  }

  if (cursor !== aseBytes.byteLength) {
    throw new Error(`ASE 바이트 경계 불일치: ${cursor} !== ${aseBytes.byteLength}`);
  }
  return swatches;
}

function inferCharacterHeightAndHeads(
  asset: PlotrConsistencyAsset,
  proportionStyle: PlotrDocumentState["artStyle"]["proportionStyle"],
  index: number,
): { readonly heightCm: number; readonly headRatio: number } {
  const note = `${asset.visualNote} ${asset.characterBible?.silhouetteRule ?? ""}`;
  const explicitCm = /([12][0-9]{2})\s*cm/iu.exec(note);
  const defaultHeadRatio = proportionStyle === "sd" ? 2.5 : proportionStyle === "realistic" ? 7.8 : 7.2;

  let heightCm = explicitCm ? Math.max(110, Math.min(215, Number(explicitCm[1]))) : 172 - (index % 3) * 7;
  if (!explicitCm) {
    if (/장신|거구|기사|북부대공|호위/u.test(note)) heightCm = 186;
    else if (/소녀|아이|단신|요정/u.test(note)) heightCm = 158;
  }
  if (proportionStyle === "sd") heightCm = Math.round(heightCm * 0.62);
  return { heightCm, headRatio: defaultHeadRatio };
}

function escapeXml(raw: string): string {
  return raw.replace(/&/gu, "&amp;").replace(/</gu, "&lt;").replace(/>/gu, "&gt;").replace(/"/gu, "&quot;");
}

/**
 * 작화 어시스턴트용 등장인물 나란히 서기 신장(cm) 눈금자 & 등신대(턱·가슴·골반·무릎 해부학 분할선) 비교 시트 SVG를 생성한다.
 */
export function buildCastHeightProportionLineupSvg(doc: PlotrDocumentState): string {
  const characters = doc.assets.filter((a) => a.category === "character");
  const targetList =
    characters.length > 0
      ? characters
      : [
          {
            id: "fallback-char",
            category: "character" as const,
            name: "주인공",
            visualNote: "기본 체형",
            swatchOklch: "oklch(0.58 0.16 250)",
            costumeOrMaterial: "기본 의상",
          },
        ];

  const colW = 150;
  const width = Math.max(520, 110 + targetList.length * colW);
  const height = 420;
  const floorY = 368;
  const pxPerCm = 1.6; // 200cm = 320px

  const rulerLines: string[] = [];
  for (let cm = 0; cm <= 200; cm += 20) {
    const y = Number((floorY - cm * pxPerCm).toFixed(1));
    rulerLines.push(
      `<line x1="56" y1="${y}" x2="${width - 24}" y2="${y}" stroke="oklch(0.84 0.02 255)" stroke-width="${cm === 0 ? 1.8 : 0.8}" stroke-dasharray="${cm === 0 ? "none" : "4 3"}" />`,
      `<text x="48" y="${y + 4}" text-anchor="end" font-family="monospace" font-size="11" fill="oklch(0.42 0.03 255)">${cm}cm</text>`,
    );
  }

  const charGroups = targetList.map((char, idx) => {
    const spec = resolveCharacterBibleSpec(char, doc.assets, idx);
    const { heightCm, headRatio } = inferCharacterHeightAndHeads(char, doc.artStyle.proportionStyle, idx);
    const totalPx = heightCm * pxPerCm;
    const headPx = totalPx / headRatio;
    const cx = 135 + idx * colW;
    const topY = floorY - totalPx;
    const chinY = topY + headPx;
    const pelvisY = floorY - totalPx * 0.52;
    const shoulderW = Math.max(26, headPx * (headRatio <= 3 ? 1.15 : 1.75));

    const headTicks: string[] = [];
    for (let hUnit = 1; hUnit < Math.floor(headRatio); hUnit += 1) {
      const ty = Number((topY + hUnit * headPx).toFixed(1));
      headTicks.push(
        `<line x1="${cx - shoulderW * 0.75}" y1="${ty}" x2="${cx + shoulderW * 0.75}" y2="${ty}" stroke="oklch(0.62 0.14 255)" stroke-width="0.7" stroke-dasharray="2 2" opacity="0.65" />`,
      );
    }

    return [
      `<g data-character="${escapeXml(char.name)}">`,
      `  <line x1="${cx - 10}" y1="${pelvisY.toFixed(1)}" x2="${cx - 11}" y2="${floorY}" stroke="${spec.palette.outfitOklch}" stroke-width="10" stroke-linecap="round" />`,
      `  <line x1="${cx + 10}" y1="${pelvisY.toFixed(1)}" x2="${cx + 11}" y2="${floorY}" stroke="${spec.palette.outfitOklch}" stroke-width="10" stroke-linecap="round" />`,
      `  <rect x="${(cx - shoulderW * 0.5).toFixed(1)}" y="${(chinY + 3).toFixed(1)}" width="${shoulderW.toFixed(1)}" height="${Math.max(12, pelvisY - chinY).toFixed(1)}" rx="8" fill="${spec.palette.outfitOklch}" fill-opacity="0.9" />`,
      `  <ellipse cx="${cx}" cy="${(topY + headPx * 0.5).toFixed(1)}" rx="${(headPx * 0.4).toFixed(1)}" ry="${(headPx * 0.5).toFixed(1)}" fill="oklch(0.91 0.03 68)" stroke="${spec.palette.hairOklch}" stroke-width="3" />`,
      ...headTicks,
      `  <text x="${cx}" y="${(topY - 8).toFixed(1)}" text-anchor="middle" font-family="sans-serif" font-size="11" font-weight="700" fill="oklch(0.24 0.03 255)">${heightCm}cm (${headRatio}등신)</text>`,
      `  <text x="${cx}" y="${floorY + 22}" text-anchor="middle" font-family="sans-serif" font-size="12" font-weight="700" fill="oklch(0.22 0.03 255)">${escapeXml(char.name)}</text>`,
      "</g>",
    ].join("\n");
  });

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">`,
    `  <rect width="${width}" height="${height}" fill="oklch(0.985 0.004 255)" />`,
    `  <text x="24" y="26" font-family="sans-serif" font-size="13" font-weight="700" fill="oklch(0.22 0.03 255)">${escapeXml(doc.title || "작품")} · 등장인물 신장 &amp; 등신대 비례 기준표</text>`,
    ...rulerLines,
    ...charGroups,
    "</svg>",
    "",
  ].join("\n");
}

export function triggerStoryAseDownload(filename: string, aseBytes: Uint8Array): boolean {
  if (typeof document === "undefined" || typeof URL === "undefined") return false;
  try {
    const copy = new Uint8Array(aseBytes.byteLength);
    copy.set(aseBytes);
    const blob = new Blob([copy.buffer], { type: "application/octet-stream" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}
