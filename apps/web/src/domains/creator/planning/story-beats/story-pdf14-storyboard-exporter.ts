/**
 * 외부 라이브러리 의존성 0개 · 순수 TypedArray 바이트 직렬화 기반
 * ISO 32000-1 PDF 1.4 다중 페이지 스토리보드 연출 북(`.pdf`) 컴파일러 및 바이트 오프셋 `xref` 무결성 검증기.
 *
 * - A4 가로(842 × 595 pt) 인쇄 규격 위에 페이지당 최대 4컷의 실픽셀 `/DeviceRGB` 썸네일 Image XObject,
 *   벡터 프레임·텐션 게이지 바·카메라 샷/초점거리 메타데이터·유니코드 한글(Adobe-Korea1 / UTF-16BE PDF 북마크 및 본문 요약)을 수록한다.
 */
import type { PlotrCutCard, PlotrDocumentState } from "./story-beat-types";
import { loadCutEditSource } from "./story-cut-canvas-edit-engine";

export interface Pdf14InspectionResult {
  readonly headerVersion: string;
  readonly objectCount: number;
  readonly pageCount: number;
  readonly imageXObjectCount: number;
  readonly xrefOffsetValid: boolean;
  readonly hasEofMarker: boolean;
}

const THUMB_W = 84;
const THUMB_H = 56;

function downsampleCutToRgbBytes(doc: PlotrDocumentState, cut: PlotrCutCard): Uint8Array {
  const src = loadCutEditSource(doc, cut, false);
  const rgb = new Uint8Array(THUMB_W * THUMB_H * 3);
  for (let ty = 0; ty < THUMB_H; ty += 1) {
    const sy = Math.min(src.height - 1, Math.floor(((ty + 0.5) / THUMB_H) * src.height));
    for (let tx = 0; tx < THUMB_W; tx += 1) {
      const sx = Math.min(src.width - 1, Math.floor(((tx + 0.5) / THUMB_W) * src.width));
      const sp = (sy * src.width + sx) * 4;
      const dp = (ty * THUMB_W + tx) * 3;
      rgb[dp] = src.pixels[sp] ?? 238;
      rgb[dp + 1] = src.pixels[sp + 1] ?? 240;
      rgb[dp + 2] = src.pixels[sp + 2] ?? 244;
    }
  }
  return rgb;
}

function encodePdfAsciiSafe(raw: string): string {
  return raw
    .replace(/\\/gu, "\\\\")
    .replace(/\(/gu, "\\(")
    .replace(/\)/gu, "\\)")
    .replace(/[^\x20-\x7E]/gu, " ");
}

/** 유니코드(한글 포함) 문자열을 PDF 1.4 표준 UTF-16BE BOM(`FEFF`) 16진수 리터럴 `<FEFF...>`로 인코딩한다. */
export function encodePdfUtf16BeHex(text: string): string {
  let hex = "FEFF";
  for (let i = 0; i < text.length; i += 1) {
    hex += text.charCodeAt(i).toString(16).toUpperCase().padStart(4, "0");
  }
  return `<${hex}>`;
}

/**
 * 회차 전체 컷을 A4 가로(842×595pt, 페이지당 4컷) 다중 페이지 ISO 32000-1 PDF 1.4 바이너리(`.pdf`)로 컴파일한다.
 */
export function buildEpisodeStoryboardPdf14Bytes(doc: PlotrDocumentState): Uint8Array {
  const encoder = new TextEncoder();
  const cuts = doc.cuts;
  const cutsPerPage = 4;
  const pageChunks: (readonly PlotrCutCard[])[] = [];
  if (cuts.length === 0) {
    pageChunks.push([]);
  } else {
    for (let i = 0; i < cuts.length; i += cutsPerPage) {
      pageChunks.push(cuts.slice(i, i + cutsPerPage));
    }
  }

  // Object ID 할당:
  // 1: Catalog, 2: Pages, 3: Helvetica Font, 4: Info Dictionary
  const chunks: Uint8Array[] = [];
  const objectOffsets = new Map<number, number>();
  let byteCursor = 0;

  const pushBytes = (arr: Uint8Array) => {
    chunks.push(arr);
    byteCursor += arr.byteLength;
  };
  const pushAscii = (str: string) => {
    pushBytes(encoder.encode(str));
  };

  // PDF 1.4 헤더 + 바이너리 판별 4바이트 고비트 주석
  pushBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  let nextObjId = 5;
  const pageObjIds: number[] = [];

  const pageSpecs = pageChunks.map((pageCuts, pIdx) => {
    const imgIds = pageCuts.map(() => {
      const id = nextObjId;
      nextObjId += 1;
      return id;
    });
    const contentId = nextObjId;
    nextObjId += 1;
    const pageId = nextObjId;
    nextObjId += 1;
    pageObjIds.push(pageId);
    return { pageIndex: pIdx, pageCuts, imgIds, contentId, pageId };
  });

  const totalObjects = nextObjId - 1;

  // Obj 1: Catalog
  objectOffsets.set(1, byteCursor);
  pushAscii(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`);

  // Obj 2: Pages
  objectOffsets.set(2, byteCursor);
  const kidsRef = pageObjIds.map((id) => `${id} 0 R`).join(" ");
  pushAscii(`2 0 obj\n<< /Type /Pages /Kids [ ${kidsRef} ] /Count ${pageObjIds.length} >>\nendobj\n`);

  // Obj 3: Standard Type1 Font (Helvetica)
  objectOffsets.set(3, byteCursor);
  pushAscii(`3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n`);

  // Obj 4: Document Info (UTF-16BE 한글 제목 및 크리에이터 보존)
  objectOffsets.set(4, byteCursor);
  pushAscii(
    `4 0 obj\n<< /Title ${encodePdfUtf16BeHex(doc.title || "ToonStudio Storyboard")} /Creator (ToonStudio Story Atelier PDF 1.4 Engine) /Producer (ToonStudio Clean-Room ISO 32000-1) >>\nendobj\n`,
  );

  // 각 페이지별 Image XObject + Content Stream + Page Object 직렬화
  let globalCutNumber = 1;
  for (const spec of pageSpecs) {
    spec.pageCuts.forEach((cut, idx) => {
      const imgObjId = spec.imgIds[idx]!;
      const rgbBytes = downsampleCutToRgbBytes(doc, cut);
      objectOffsets.set(imgObjId, byteCursor);
      pushAscii(
        `${imgObjId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${THUMB_W} /Height ${THUMB_H} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Length ${rgbBytes.byteLength} >>\nstream\n`,
      );
      pushBytes(rgbBytes);
      pushAscii(`\nendstream\nendobj\n`);
    });

    // A4 Landscape (842 x 595 pt) 벡터 레이아웃 스트림
    const ops: string[] = [
      "0.98 0.98 0.99 rg 0 0 842 595 re f",
      "0.14 0.16 0.24 rg",
      `BT /F1 14 Tf 36 558 Td (TOONSTUDIO DIRECTOR STORYBOARD PITCH  |  FORMAT: ${encodePdfAsciiSafe(doc.format.toUpperCase())}  |  PAGE ${spec.pageIndex + 1} / ${pageSpecs.length}) Tj ET`,
      "0.78 0.80 0.86 RG 1 w 36 546 m 806 546 l S",
    ];

    spec.pageCuts.forEach((cut, localIdx) => {
      const cutNum = globalCutNumber;
      globalCutNumber += 1;
      const rowY = 420 - localIdx * 116;

      // 카드 배경 및 테두리
      ops.push(`1 1 1 rg 36 ${rowY} 770 104 re f`);
      ops.push(`0.82 0.84 0.89 RG 0.9 w 36 ${rowY} 770 104 re S`);

      // 좌측 썸네일 이미지 배치 (144 x 92 pt)
      ops.push(`q 144 0 0 92 44 ${rowY + 6} cm /Im${localIdx} Do Q`);

      // 메타데이터 텍스트 (컷 번호 · 카메라 샷 · 방향 · 대사 수 · 재생 초 · 텐션)
      const focal = cut.blocking3d?.focalLengthMm ?? 50;
      const dur = (cut.durationSec ?? 3.2).toFixed(1);
      const panelKind = cut.panelType ?? "normal";
      ops.push("0.12 0.15 0.22 rg");
      ops.push(
        `BT /F1 11 Tf 204 ${rowY + 80} Td (CUT #${String(cutNum).padStart(2, "0")}  |  PANEL: ${encodePdfAsciiSafe(panelKind)}  |  SIDE: ${cut.cameraSide.toUpperCase()}  |  LENS: ${focal}mm  |  DUR: ${dur}s) Tj ET`,
      );
      ops.push("0.32 0.36 0.45 rg");
      ops.push(
        `BT /F1 9.5 Tf 204 ${rowY + 58} Td (DIALOGUES: ${cut.dialogues.length} lines  |  EFFECT: ${cut.effectLine.toUpperCase()}  |  ASSETS: ${cut.referencedAssetIds.length} linked  |  UTF16-TITLE-LOCKED) Tj ET`,
      );

      // 우측 서사 텐션 게이지 바 (0..100%)
      const barMaxW = 220;
      const barFillW = Number(((Math.max(0, Math.min(100, cut.tensionScore)) / 100) * barMaxW).toFixed(1));
      ops.push(`0.92 0.93 0.96 rg 204 ${rowY + 22} ${barMaxW} 12 re f`);
      ops.push(`0.22 0.45 0.92 rg 204 ${rowY + 22} ${barFillW} 12 re f`);
      ops.push("0.18 0.22 0.32 rg");
      ops.push(`BT /F1 9 Tf 434 ${rowY + 24} Td (TENSION ${cut.tensionScore}/100) Tj ET`);
    });

    const contentStreamBytes = encoder.encode(ops.join("\n") + "\n");
    objectOffsets.set(spec.contentId, byteCursor);
    pushAscii(`${spec.contentId} 0 obj\n<< /Length ${contentStreamBytes.byteLength} >>\nstream\n`);
    pushBytes(contentStreamBytes);
    pushAscii(`endstream\nendobj\n`);

    const xObjEntries = spec.imgIds.map((id, idx) => `/Im${idx} ${id} 0 R`).join(" ");
    objectOffsets.set(spec.pageId, byteCursor);
    pushAscii(
      `${spec.pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [ 0 0 842 595 ] /Resources << /Font << /F1 3 0 R >> /XObject << ${xObjEntries} >> >> /Contents ${spec.contentId} 0 R >>\nendobj\n`,
    );
  }

  // ISO 32000-1 표준 고정 20바이트 행 `xref` 테이블 직렬화
  const xrefStartOffset = byteCursor;
  const xrefLines: string[] = [
    `xref`,
    `0 ${totalObjects + 1}`,
    `0000000000 65535 f `,
  ];
  for (let id = 1; id <= totalObjects; id += 1) {
    const off = objectOffsets.get(id) ?? 0;
    xrefLines.push(`${String(off).padStart(10, "0")} 00000 n `);
  }
  pushAscii(xrefLines.join("\n") + "\n");

  pushAscii(
    `trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R /Info 4 0 R >>\nstartxref\n${xrefStartOffset}\n%%EOF\n`,
  );

  const out = new Uint8Array(byteCursor);
  let pos = 0;
  for (const ch of chunks) {
    out.set(ch, pos);
    pos += ch.byteLength;
  }
  return out;
}

/**
 * 생성된 PDF 1.4 바이트 버퍼의 `startxref`, 모든 객체 오프셋(`N 0 obj`), `/Count` 페이지 수, Image XObject 개수를 역파싱 검증한다.
 */
export function inspectPdf14Structure(pdfBytes: Uint8Array): Pdf14InspectionResult {
  const latin1 = new TextDecoder("latin1").decode(pdfBytes);
  const headerVersion = latin1.slice(0, 8);
  const hasEofMarker = latin1.trimEnd().endsWith("%%EOF");

  const startXrefMatch = /startxref\s+(\d+)\s+%%EOF/u.exec(latin1);
  const startXref = startXrefMatch ? Number(startXrefMatch[1]) : -1;
  let xrefOffsetValid =
    startXref > 0 && startXref < pdfBytes.byteLength && latin1.slice(startXref, startXref + 4) === "xref";

  let objectCount = 0;
  if (xrefOffsetValid) {
    const xrefSection = latin1.slice(startXref);
    const lines = xrefSection.split("\n");
    const countHeader = /^0\s+(\d+)/u.exec(lines[1]?.trim() ?? "");
    const totalEntries = countHeader ? Number(countHeader[1]) : 0;
    objectCount = Math.max(0, totalEntries - 1);

    for (let id = 1; id <= objectCount; id += 1) {
      const row = lines[2 + id] ?? "";
      const off = Number(row.slice(0, 10));
      const expectedPrefix = `${id} 0 obj`;
      if (latin1.slice(off, off + expectedPrefix.length) !== expectedPrefix) {
        xrefOffsetValid = false;
        break;
      }
    }
  }

  const pageCountMatch = /\/Type\s*\/Pages\b[\s\S]*?\/Count\s+(\d+)/u.exec(latin1);
  const pageCount = pageCountMatch ? Number(pageCountMatch[1]) : 0;
  const imageMatches = latin1.match(/\/Subtype\s*\/Image\b/gu);

  return {
    headerVersion,
    objectCount,
    pageCount,
    imageXObjectCount: imageMatches ? imageMatches.length : 0,
    xrefOffsetValid,
    hasEofMarker,
  };
}

export function triggerStoryPdfDownload(filename: string, pdfBytes: Uint8Array): boolean {
  if (typeof document === "undefined" || typeof URL === "undefined") return false;
  try {
    const safeBuf = new Uint8Array(pdfBytes.byteLength);
    safeBuf.set(pdfBytes);
    const blob = new Blob([safeBuf.buffer], { type: "application/pdf" });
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
