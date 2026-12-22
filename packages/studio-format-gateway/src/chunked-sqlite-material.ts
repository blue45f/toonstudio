/**
 * @file chunked-sqlite-material.ts
 * @description 이미지 소재 레이어가 원본 그림을 놓는 법(`Layer.ResizableImageInfo`)을 읽는다(31차 개정, 설계 문서 3.18절). 놓은 그림을 그리는 식은
 *              `chunked-sqlite-material-paint.ts`에 있다.
 *
 * CSP는 이미지 소재를 원본 그림(`ResizableOriginalMipmap`)과 놓는 법으로 저장하고, 열 때 캔버스 크기로 다시 그린다. R0의 소재 레이어 13개에는 그린
 * 결과가 하나도 저장되어 있지 않았다.
 *
 * 근거: 칸의 배치와 뜻은 CLIP STUDIO PAINT 5.1.5(macOS)의 읽기·쓰기·그리기 함수를 정적 분석해 알아냈고(R1, 디컴파일한 코드는 옮기지 않았다), R0의
 * BLOB 13개와 제3자 명세(S1 03)의 서술과 맞춰 보았다.
 *
 * 배치(모두 빅엔디언):
 * - +0 `u32 머리 길이`(120), +4 `u32 점 하나의 길이`(16), +8 `u32 점 개수`, +12 `u32 변형의 종류`(0·1 배율과 회전, 2 원근, 3 메시, 4 퍼펫)
 * - +16 `u32 타일을 쓰는지`, +20 `u32 타일 방식`(비트 0x2 가로로 되풀이, 0x1 세로로 되풀이, 0x10 되접기, 0x20 뒤집기)
 * - +24 `u32` 점의 가로·세로 개수, +32 `u32` 원본의 폭·높이(px)
 * - +40 `f64` 배율 x·y, +56 `f64` 회전(도, 화면에서 시계 방향), +64 `f64` 놓는 자리 x·y(레이어 화소 좌표), +80 `f64` 그 자리에 오는 원본의 점 x·y
 * - +96 `u32 품질`, +100 벡터의 굵기도 바꾸는지, +104 옛 타일 자리, +108 가로세로 비율 고정, +112 벡터 변형용, +116 원근에서 줄인 원본을 쓰는지.
 *   머리 길이보다 앞에 있는 칸만 있고, 없으면 품질은 3, 나머지는 1이다.
 * - 머리 뒤에 점 하나의 길이 간격으로 `f64 x`, `f64 y`(레이어 화소 좌표, 윗줄부터 왼쪽에서 오른쪽으로)
 *
 * 원본의 점 p는 `자리 + R(회전)·diag(배율)·(p - 기준점)`에 놓이고, 캔버스 좌표는 여기에 레이어 오프셋을 더한 것이다.
 */

import { readClipLayerSettings, type ClipLayerSettingParse, type ClipLayerSettingTarget } from "./chunked-sqlite-layer-cells";

import type { ClipReaderContext } from "./chunked-sqlite-document-reader";
import type { ClipSqliteValue } from "./chunked-sqlite-document-types";
import type { ClipIssueList } from "./chunked-sqlite-issues";
import type { ClipTimelinePoint, ClipTimelineTransform } from "./chunked-sqlite-keyframe";

/** 놓기 정보 BLOB 하나의 상한. 점이 넷이면 184바이트고(R0·S1의 모든 파일), 메시 변형은 점마다 16바이트가 는다. */
export const CLIP_MATERIAL_INFO_MAX_BYTES = 65_536;
/** 늘 있는 칸의 끝. */
const HEADER_MIN_BYTES = 96;
const POINT_BYTES = 16;
const DEFAULT_QUALITY = 3;
const SHAPES: readonly ClipMaterialShape[] = ["place", "place", "perspective", "mesh", "puppet"];
const TILE_DOWN = 0x1;
const TILE_ACROSS = 0x2;
const TILE_FOLD = 0x10;
const TILE_FLIP = 0x20;

/** `place`는 배율과 회전만으로 놓는다. 나머지는 `vertices`가 모양을 정한다. */
export type ClipMaterialShape = "place" | "perspective" | "mesh" | "puppet";

/** 원본을 되풀이해 까는 법. */
export interface ClipMaterialTile {
  readonly across: boolean;
  readonly down: boolean;
  /** 되접기: 한 칸 건너 거울에 비춘 그림을 놓는다. 켜져 있으면 뒤집기는 쓰지 않는다. */
  readonly fold: boolean;
  /** 모든 칸을 이 방향으로 뒤집는다. 가로로 되풀이하면 좌우, 아니면 상하다. */
  readonly flip: "horizontal" | "vertical" | null;
}

/** 이미지 소재 레이어의 놓기 정보. */
export interface ClipMaterialInfo {
  /** 모르는 번호면 null이다. */
  readonly shape: ClipMaterialShape | null;
  readonly shapeCode: number;
  /** 되풀이하지 않으면 null이다. */
  readonly tile: ClipMaterialTile | null;
  /** 원본 그림의 크기(px). */
  readonly width: number;
  readonly height: number;
  /** 1이 원래 크기다. 음수면 뒤집힌다. */
  readonly scaleX: number;
  readonly scaleY: number;
  /** 화면에서 시계 방향. 종류 번호가 0이면 CSP가 회전을 쓰지 않으므로 0이다. */
  readonly rotationDegrees: number;
  /** 놓는 기준이 되는 원본의 점(원본 화소 좌표). */
  readonly center: ClipTimelinePoint;
  /** 그 점이 놓이는 자리(레이어 화소 좌표). */
  readonly position: ClipTimelinePoint;
  /** 0 자동, 1 가장 가까운 화소, 2·3 양선형(돌린 그림에서는 2가 쌍삼차), 4 쌍삼차, 5 면적 평균. */
  readonly qualityCode: number;
  /** 원근으로 놓을 때도 배율에 맞춰 줄인 원본을 쓰는지. */
  readonly reducesPerspective: boolean;
  readonly columns: number;
  readonly rows: number;
  /** 모양을 정하는 점의 자리(레이어 화소 좌표). 윗줄부터 왼쪽에서 오른쪽으로 `columns`개씩 `rows`줄이다. */
  readonly vertices: readonly ClipTimelinePoint[];
}

/** 픽셀이 놓기 전의 원본일 때, 원본이 있는 자리와 놓는 변환. */
export interface ClipMaterialOriginal {
  /** 원본의 왼쪽 위 귀퉁이가 놓이기 전에 있는 캔버스 좌표. */
  readonly origin: ClipTimelinePoint;
  /**
   * 원본을 놓는 변환(캔버스 좌표). 키프레임이 자리를 정하면 null이고 그 변환은 `ClipLayer.transform`에 있다. 원근·메시·퍼펫이면 이 변환이 아니라
   * `vertices`가 모양을 정한다.
   */
  readonly placement: ClipTimelineTransform | null;
}

/** 이미지 소재 레이어의 놓기 정보와, 픽셀이 어느 그림인지. */
export interface ClipLayerMaterial extends ClipMaterialInfo {
  /** `ClipLayer.pixels`가 놓기 전의 원본이면 그 자리, 이미 놓인 렌더 캐시면 null이다. */
  readonly original: ClipMaterialOriginal | null;
}

function invalid(message: string): ClipLayerSettingParse<ClipMaterialInfo> {
  return { setting: null, issue: { code: "clip-layer-material-info-invalid", message: `ResizableImageInfo를 읽지 못했다: ${message}`, resource: false } };
}

/** `ResizableImageInfo` 칸 하나를 푼다. 판독기는 한도보다 1바이트 더 돌려주므로 그보다 길면 한도를 넘은 것이다. */
export function parseClipMaterialInfo(cell: ClipSqliteValue): ClipLayerSettingParse<ClipMaterialInfo> {
  if (!(cell instanceof Uint8Array)) return invalid("BLOB이 아니다");
  if (cell.byteLength > CLIP_MATERIAL_INFO_MAX_BYTES) {
    return { setting: null, issue: { code: "clip-layer-material-info-too-large", message: `ResizableImageInfo가 한도 ${CLIP_MATERIAL_INFO_MAX_BYTES}바이트를 넘어 읽지 않았다`, resource: true } };
  }
  if (cell.byteLength < HEADER_MIN_BYTES) return invalid(`머리(${HEADER_MIN_BYTES}바이트)보다 짧다(${cell.byteLength}바이트)`);
  const view = new DataView(cell.buffer, cell.byteOffset, cell.byteLength);
  const word = (at: number): number => view.getUint32(at, false);
  const point = (at: number): ClipTimelinePoint => ({ x: view.getFloat64(at, false), y: view.getFloat64(at + 8, false) });
  const headerLength = word(0);
  const pointLength = word(4);
  const count = word(8);
  if (headerLength < HEADER_MIN_BYTES || headerLength > cell.byteLength) return invalid(`머리 길이 ${headerLength}가 BLOB 길이 ${cell.byteLength}와 맞지 않는다`);
  if (count > 0 && (pointLength < POINT_BYTES || headerLength + (count - 1) * pointLength + POINT_BYTES > cell.byteLength)) {
    return invalid(`점 ${count}개(하나에 ${pointLength}바이트)가 BLOB 안에 들지 않는다`);
  }
  const extra = (at: number, fallback: number): number => (at < headerLength && at + 4 <= cell.byteLength ? word(at) : fallback);

  const shapeCode = word(12);
  const pattern = word(20);
  const scale = point(40);
  const rotation = view.getFloat64(56, false);
  const position = point(64);
  const center = point(80);
  const vertices = Array.from({ length: count }, (_, index) => point(headerLength + index * pointLength));
  if (![rotation, ...[scale, position, center, ...vertices].flatMap(({ x, y }) => [x, y])].every(Number.isFinite)) return invalid("유한하지 않은 수가 있다");
  const setting: ClipMaterialInfo = {
    shape: SHAPES[shapeCode] ?? null,
    shapeCode,
    tile: word(16) === 0 ? null : readTile(pattern),
    width: word(32),
    height: word(36),
    scaleX: scale.x,
    scaleY: scale.y,
    rotationDegrees: shapeCode === 0 ? 0 : rotation,
    center,
    position,
    qualityCode: extra(96, DEFAULT_QUALITY),
    reducesPerspective: extra(116, 1) !== 0,
    columns: word(24),
    rows: word(28),
    vertices,
  };
  return { setting, issue: null };
}

function readTile(pattern: number): ClipMaterialTile | null {
  const across = (pattern & TILE_ACROSS) !== 0;
  const down = (pattern & TILE_DOWN) !== 0;
  const fold = (pattern & TILE_FOLD) !== 0;
  const flips = !fold && (pattern & TILE_FLIP) !== 0;
  return across || down || flips ? { across, down, fold, flip: !flips ? null : across ? "horizontal" : "vertical" } : null;
}

/**
 * 원본을 놓는 변환(캔버스 좌표). `origin`은 놓기 전 원본의 왼쪽 위 귀퉁이가 있는 캔버스 좌표(레이어 오프셋)다. 메시와 퍼펫이면 변형하지 않은 원본의
 * 자리다.
 */
export function clipMaterialPlacement({ center, position, scaleX, scaleY, rotationDegrees }: ClipMaterialInfo, origin: ClipTimelinePoint): ClipTimelineTransform {
  const from = ({ x, y }: ClipTimelinePoint): ClipTimelinePoint => ({ x: origin.x + x, y: origin.y + y });
  return { center: from(center), position: from(position), scaleX, scaleY, rotationDegrees };
}

/** 대상 레이어(이미지 소재 레이어)의 `ResizableImageInfo`를 읽어 푼다. 읽지 못한 레이어는 결과에 없다(`ClipLayer.material`이 null). */
export function readClipLayerMaterials(
  ctx: ClipReaderContext,
  unsupported: ClipIssueList,
  targets: readonly ClipLayerSettingTarget[],
): Promise<Map<number, ClipMaterialInfo>> {
  return readClipLayerSettings(ctx, unsupported, targets, {
    what: "이미지 소재 설정",
    column: "ResizableImageInfo",
    maxBytes: CLIP_MATERIAL_INFO_MAX_BYTES,
    parse: parseClipMaterialInfo,
    unreadable: { code: "clip-layer-material-unreadable", message: "이미지 소재 설정을 끝까지 읽지 못해 남은 레이어의 material은 null이다" },
  });
}
