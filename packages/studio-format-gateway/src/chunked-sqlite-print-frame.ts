/**
 * @file chunked-sqlite-print-frame.ts
 * @description `.clip`의 재단 설정(재단선·도련·기본 틀)을 캔버스 화소의 상자로 바꾼다(39차 개정, 설계 문서 3.28절).
 *
 * 근거: 열의 이름은 제3자 명세 S1의 스키마 목록. R1: CLIP STUDIO PAINT 5.1.5(macOS)가 이 설정으로 선을 그리고 내보낼 범위를 정하는 계산을 정적
 * 분석했다. 디컴파일한 코드는 옮기지 않았고 규칙만 자체 표현으로 적었다. R0: 공식 샘플의 인쇄 원고 11개와 맞춰 보았다. 펼침면은 R0에 없다.
 *
 * - 길이는 모두 `CropFrameUnitKind` 한 단위다. 캔버스의 단위와 다를 수 있다.
 * - 상자는 쪽의 가운데가 기준이다. 펼침면에서는 캔버스를 반으로 나눈 것이 한 쪽이다.
 * - 가로로 어긋난 양은 책등 쪽이 양수다. 그래서 오른쪽 쪽에서는 왼쪽으로 옮긴다.
 */

import { clipLengthPixels, selectRows, tableColumns, type ClipReaderContext } from "./chunked-sqlite-document-reader";
import { clipNumberColumn, readClipInteger, readClipNumber } from "./chunked-sqlite-layer-model";

import type { ClipCanvasInfo } from "./chunked-sqlite-document-types";

export interface ClipPrintBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** 쪽 하나의 재단 설정. 자리는 캔버스 화소이고 반올림하지 않는다. */
export interface ClipPrintFrame {
  readonly trim: ClipPrintBox;
  /** 재단선에서 도련선까지의 폭. */
  readonly bleed: number;
  /** 기본 틀. 크기를 정하지 않았으면 null이다. */
  readonly inner: ClipPrintBox | null;
}

/** 상자의 자리와 크기의 최대(px). 이보다 크면 손상된 값으로 본다. */
export const CLIP_PRINT_FRAME_MAX_PIXELS = 100_000;

/** `CropFrameOptionFlag`의 비트: 펼침면, 오른쪽 쪽, 두 쪽의 재단선을 책등에서 맞붙임, 애니메이션용 틀. */
const OPTION = { doublePage: 0x1, rightPage: 0x4, joinedTrims: 0x10, animation: 0x10000 } as const;

const LENGTH_COLUMNS = [
  "CropFrameWidth", "CropFrameHeight", "CropFrameDitch", "CropFrameCropOffsetX", "CropFrameCropOffsetY",
  "CropFrameInnerWidth", "CropFrameInnerHeight", "CropFrameInnerOffsetX", "CropFrameInnerOffsetY", "CropFrameMergeDitch",
] as const;
type LengthColumn = (typeof LENGTH_COLUMNS)[number];
const COLUMNS = ["CropFrameOptionFlag", "CropFrameShow", "CropFrameUnitKind", ...LENGTH_COLUMNS] as const;

const isPlaced = ({ x, y, width, height }: ClipPrintBox): boolean =>
  [x, y, width, height].every((value) => Math.abs(value) <= CLIP_PRINT_FRAME_MAX_PIXELS) && width > 0 && height > 0;

/** 설정한 길이(px)로 쪽마다의 상자를 놓는다. */
function placeClipPrintFrames(option: number, canvas: { readonly width: number; readonly height: number }, length: (column: LengthColumn) => number): readonly ClipPrintFrame[] {
  const isSpread = (option & OPTION.doublePage) !== 0;
  const pageWidth = isSpread ? canvas.width / 2 : canvas.width;
  const [trimWidth, trimHeight] = [length("CropFrameWidth"), length("CropFrameHeight")];
  const [innerWidth, innerHeight] = [length("CropFrameInnerWidth"), length("CropFrameInnerHeight")];
  // 맞붙인 왼쪽 재단선은 책등까지 밀고, 맞붙이는 폭의 절반만큼 도로 뗀다. 오른쪽은 그 거울이다.
  const joined = (pageWidth - trimWidth) / 2 - length("CropFrameMergeDitch") / 2;
  const [leftShift, rightShift] = (option & OPTION.joinedTrims) !== 0 ? [joined, pageWidth - joined] : [0, pageWidth];
  const place = (shift: number, isRight: boolean): ClipPrintFrame => {
    const inward = isRight ? -1 : 1;
    const box = (width: number, height: number, offsetX: number, offsetY: number): ClipPrintBox => ({
      x: (pageWidth - width) / 2 + inward * (length("CropFrameCropOffsetX") + offsetX) + shift,
      y: (canvas.height - height) / 2 + length("CropFrameCropOffsetY") + offsetY,
      width,
      height,
    });
    return {
      trim: box(trimWidth, trimHeight, 0, 0),
      bleed: length("CropFrameDitch"),
      inner: innerWidth === 0 || innerHeight === 0 ? null : box(innerWidth, innerHeight, length("CropFrameInnerOffsetX"), length("CropFrameInnerOffsetY")),
    };
  };
  const isRightPage = (option & OPTION.rightPage) !== 0;
  return isSpread ? [place(leftShift, isRightPage), place(rightShift, true)] : [place(0, isRightPage)];
}

/**
 * 캔버스의 재단 설정을 읽는다. 한 쪽이면 하나, 펼침면이면 왼쪽과 오른쪽 둘이다. 설정이 없거나, CSP에서 보이지 않게 했거나, 애니메이션
 * 캔버스면 null이다. 값이 손상됐으면 null을 돌려주고 알린다.
 */
export async function readClipPrintFrames(ctx: ClipReaderContext, canvas: ClipCanvasInfo): Promise<readonly ClipPrintFrame[] | null> {
  const present = await tableColumns(ctx, "Canvas");
  const names = COLUMNS.filter((name) => present?.has(name) === true);
  if (!names.includes("CropFrameOptionFlag")) return null;
  const [row] = await selectRows(ctx, { table: "Canvas", columns: names.map((name) => clipNumberColumn(name)), where: { column: "MainId", in: [canvas.id] }, limit: 1 });
  const cell = (name: (typeof COLUMNS)[number]) => row?.[names.indexOf(name)] ?? null;
  /** 빈 칸은 0이고, 수가 아닌 값은 null이다. */
  const numberOf = (name: (typeof COLUMNS)[number]): number | null => (cell(name) === null ? 0 : readClipNumber(cell(name)));
  const show = numberOf("CropFrameShow");
  if (cell("CropFrameOptionFlag") === null || show === 0) return null;

  const invalid = (reason: string): null => {
    ctx.warnings.add("semantic", "clip-print-frame-invalid", `재단 설정의 ${reason} 재단선을 읽지 않았다`);
    return null;
  };
  const option = readClipInteger(cell("CropFrameOptionFlag"));
  if (option === null || show === null) return invalid("종류나 보이기 값이 올바르지 않아");
  if ((option & OPTION.animation) !== 0) return null;
  const unitCode = numberOf("CropFrameUnitKind");
  const lengths = new Map<LengthColumn, number>();
  for (const column of LENGTH_COLUMNS) {
    const value = numberOf(column);
    // 크기를 0으로 둔 문서는 단위와 상관없이 재단선이 없다.
    const pixels = value === 0 ? 0 : value === null || unitCode === null ? null : clipLengthPixels(unitCode, value, canvas.resolution);
    if (pixels === null) return invalid(`단위나 ${column} 값이 올바르지 않아`);
    lengths.set(column, pixels);
  }
  const length = (column: LengthColumn): number => lengths.get(column) ?? 0;
  if (length("CropFrameWidth") === 0 || length("CropFrameHeight") === 0) return null;
  // CSP처럼 반올림하기 전의 캔버스 크기로 놓는다.
  const size = {
    width: clipLengthPixels(canvas.unitCode, canvas.widthValue, canvas.resolution) ?? canvas.width,
    height: clipLengthPixels(canvas.unitCode, canvas.heightValue, canvas.resolution) ?? canvas.height,
  };
  const frames = placeClipPrintFrames(option, size, length);
  const isValid = frames.every(({ trim, bleed, inner }) => isPlaced(trim) && bleed >= 0 && bleed <= CLIP_PRINT_FRAME_MAX_PIXELS && (inner === null || isPlaced(inner)));
  return isValid ? frames : invalid("크기나 자리가 범위를 벗어나");
}
