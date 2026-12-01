/**
 * @file chunked-sqlite-text-glyphs.ts
 * @description 텍스트 레이어의 픽셀: CSP가 글자 묶음마다 그려 둔 이미지(서식 레코드 50이 가리키는 오프스크린)를 CSP가 놓는 자리에 합성한다
 *              (22차 개정). 근거(R1: CSP 5.1.5의 텍스트·말풍선 그리기 함수, R0: 저장된 렌더와의 픽셀 대조)와 정책은 설계 문서 3.8절에 있다.
 *              말풍선 모양과 글자 뒤 배경은 그리지 않는다(말풍선은 `vector`로 읽는다).
 */

import { chunkClipIds, type ClipOffscreenRowReader, type ClipReaderContext } from "./chunked-sqlite-document-reader";
import { decodeClipImageOffscreen, describeClipExternalId, releaseClipDecodedBytes, reserveClipDecodedBytes, type ClipLayerPixelOutcome, type ClipPixelDecodeSetup } from "./chunked-sqlite-pixels";

import type { ClipOffscreenPixels } from "./chunked-sqlite-blocks";
import type { ClipVectorObject } from "./chunked-sqlite-document-types";
import type { ClipIssueList } from "./chunked-sqlite-issues";
import type { ClipFlatLayer } from "./chunked-sqlite-layer-model";
import type { ClipTextGroup } from "./chunked-sqlite-text-types";

/** 좌표로 인정하는 절댓값 상한(부호 있는 32비트 정수의 최댓값). 픽셀 해독과 같다. */
const MAX_COORDINATE = 2 ** 31 - 1;
/** 꼬리 객체의 도형 종류(S1 05). CSP는 `PWVectorBalloon::IsTailObject`(본 말풍선이 자기가 아닌 객체)로 가린다(R1, 3.8절). */
const TAIL_SHAPES: ReadonlySet<number> = new Set([0x111, 0x311]);
/** 레코드 58(회전)·59·60(기울기)의 "변환 없음" 값: 회전 = 값 / 10 − 180, 기울기 = 값 / 10 − 90(도). */
const NO_ROTATION = 0;
const NO_SKEW = 0;
/** 레코드 66과 함께 기울기·정렬 오프셋을 끄는 렌더러 판의 하한 아래 값(R1: 판이 이보다 크고 레코드 66이 1이면 쓰지 않는다). */
const MODERN_VERSION_FLOOR = 1002;
/** 한 번에 읽는 `Offscreen` 행 수(픽셀 해독과 같다). */
const OFFSCREEN_BATCH = 16;

/** 묶음 이미지의 자리. 놓지 않으면 그 까닭(진단 코드와 문구)이다. */
export type ClipTextImagePlacement =
  | { readonly placed: true; readonly x: number; readonly y: number; readonly balloonMissing: boolean }
  | { readonly placed: false; readonly code: string; readonly message: string };

/**
 * 묶음 하나의 이미지 왼쪽 위를 캔버스 좌표로 구한다(R1·R0, 설계 문서 3.8절).
 *
 * CSP는 묶음 i를 `GetFrameOffset(i)`(레코드 42의 왼쪽 위)에 말풍선 중심을 더한 자리에 놓는다. 말풍선 중심은 말풍선 번호(레코드 45 − 1)번째
 * 객체(꼬리를 빼고 목록 순서로 센다)의 외접 사각형 중심 `((l + r) >> 1, (t + b) >> 1)`이고, 번호가 0이면 (0, 0)이다. 렌더 오프스크린 좌표에서
 * 캔버스 좌표로 옮기면 중심 + 레코드 42의 왼쪽 위 + 레이어 오프셋이다. 회전·기울기·뒤집기·정렬 오프셋이 있으면 CSP가 변환 행렬로 자리를 더
 * 옮기는데 R0로 확인하지 못해 놓지 않는다.
 *
 * @param balloons 레이어 말풍선 목록의 객체(목록 순서). 목록을 다 읽지 못했으면 null(말풍선 번호가 있는 묶음은 놓지 않는다).
 */
export function placeClipTextImage(group: ClipTextGroup, balloons: readonly ClipVectorObject[] | null, layerOffsetX: number, layerOffsetY: number): ClipTextImagePlacement {
  if (group.renderedOffscreenId === null || group.renderedOffscreenId === 0) {
    return { placed: false, code: "clip-text-image-absent", message: "CSP가 그려 둔 글자 이미지(서식 레코드 50)가 없다. CSP는 글꼴로 다시 그리는데 이 코덱은 글자를 조판하지 않는다" };
  }
  if (group.bounds === null) return { placed: false, code: "clip-text-image-unplaced", message: "서식 레코드 42(외접 사각형)가 없어 글자 이미지를 놓을 자리를 정할 수 없다" };
  const layout = group.layout;
  // R1: 판이 1002보다 크고 레코드 66이 1이면 CSP는 기울기와 정렬 오프셋을 쓰지 않는다(0x1029967a8, 0x102995fd8).
  const modern = layout !== null && layout.rendererVersion !== null && layout.rendererVersion > MODERN_VERSION_FLOOR && layout.modernLayout;
  const transformed =
    layout !== null &&
    (layout.rotationDegrees !== NO_ROTATION || ((layout.skewXDegrees !== NO_SKEW || layout.skewYDegrees !== NO_SKEW) && !modern) || layout.flipHorizontal || layout.flipVertical || (layout.alignmentOffset && !modern));
  if (transformed) {
    return { placed: false, code: "clip-text-image-transformed", message: "회전·기울기·뒤집기·정렬 오프셋이 있는 글자 묶음이라 이미지를 놓지 않았다(CSP의 변환 규칙을 실파일로 확인하지 못했다)" };
  }
  let centerX = 0;
  let centerY = 0;
  let balloonMissing = false;
  const balloonNumber = group.balloonIndex ?? 0;
  if (balloonNumber > 0) {
    if (balloons === null) return { placed: false, code: "clip-text-image-unplaced", message: "말풍선 목록을 다 읽지 못해 글자 이미지를 놓을 자리를 정할 수 없다" };
    let seen = 0;
    const balloon = balloons.find((object) => {
      if (object.shapeType !== null && TAIL_SHAPES.has(object.shapeType)) return false;
      seen += 1;
      return seen === balloonNumber;
    });
    if (balloon === undefined) {
      balloonMissing = true;
    } else {
      // CSP는 정수 사각형의 중심을 산술 시프트로 구한다(내림. 0x10244c007).
      centerX = Math.floor((balloon.bounds.left + balloon.bounds.right) / 2);
      centerY = Math.floor((balloon.bounds.top + balloon.bounds.bottom) / 2);
    }
  }
  const x = centerX + group.bounds.left + layerOffsetX;
  const y = centerY + group.bounds.top + layerOffsetY;
  if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y) || Math.abs(x) > MAX_COORDINATE || Math.abs(y) > MAX_COORDINATE) {
    return { placed: false, code: "clip-text-image-unplaced", message: "글자 이미지의 자리가 좌표 범위를 벗어난다" };
  }
  return { placed: true, x, y, balloonMissing };
}

/** 합성할 텍스트 레이어 하나: 결과 배열의 위치와 자리를 정한 묶음들(묶음 순서 = CSP가 그리는 순서). */
export interface ClipTextLayerTarget {
  readonly index: number;
  readonly images: readonly { readonly group: number; readonly offscreenId: number; readonly x: number; readonly y: number }[];
}

interface DecodedImage {
  readonly group: number;
  readonly x: number;
  readonly y: number;
  readonly pixels: ClipOffscreenPixels;
}

/**
 * 직선 알파 RGBA8 `source`를 `target`의 (dx, dy)에 보통 합성으로 얹는다(CSP: `PWVOffscreenFunction::Composite`, 보통 합성, 불투명도 256).
 * 겹치지 않는 곳은 그대로 옮겨진다. 겹치는 곳은 원본 위(source over)로 섞고 반올림한다.
 */
function compositeOver(target: Uint8Array, targetWidth: number, source: Uint8Array, sourceWidth: number, sourceHeight: number, dx: number, dy: number): void {
  for (let y = 0; y < sourceHeight; y += 1) {
    let s = y * sourceWidth * 4;
    let t = ((dy + y) * targetWidth + dx) * 4;
    for (let x = 0; x < sourceWidth; x += 1, s += 4, t += 4) {
      const sa = source[s + 3]!;
      if (sa === 0) continue;
      const da = target[t + 3]!;
      if (sa === 255 || da === 0) {
        target[t] = source[s]!;
        target[t + 1] = source[s + 1]!;
        target[t + 2] = source[s + 2]!;
        target[t + 3] = sa;
        continue;
      }
      const keep = (da * (255 - sa)) / 255;
      const outA = sa + keep;
      for (let c = 0; c < 3; c += 1) target[t + c] = Math.round((source[s + c]! * sa + target[t + c]! * keep) / outA);
      target[t + 3] = Math.round(outA);
    }
  }
}

/**
 * 대상 텍스트 레이어마다 묶음의 글자 이미지를 풀어 정한 자리에 합성하고 `outcomes`에 붙인다(넘겨받는 함수가 있으면 넘긴다). 묶음 하나의
 * 해독 실패는 `unsupported`로 남기고 나머지 묶음은 놓는다. 합성 버퍼는 묶음 이미지들의 외접 사각형이며 디코드 예산을 잡는다.
 */
export async function decodeClipTextLayerPixels(
  ctx: ClipReaderContext,
  setup: ClipPixelDecodeSetup,
  readOffscreens: ClipOffscreenRowReader | null,
  flat: readonly ClipFlatLayer[],
  targets: readonly ClipTextLayerTarget[],
  outcomes: ClipLayerPixelOutcome[],
  unsupported: ClipIssueList,
  pathOf: (index: number) => string,
): Promise<void> {
  for (const target of targets) {
    if (target.images.length === 0) continue;
    const path = pathOf(target.index);
    const fail = (group: number, code: string, message: string): void => unsupported.add("resource", code, `글자 묶음 ${group + 1}의 이미지 읽기 실패: ${message}`, path);
    if (readOffscreens === null) {
      for (const image of target.images) fail(image.group, "clip-text-image-unreachable", "Offscreen 표가 없다");
      continue;
    }
    const decoded: DecodedImage[] = [];
    try {
      for (const batch of chunkClipIds([...new Set(target.images.map((image) => image.offscreenId))], OFFSCREEN_BATCH)) {
        const rows = await readOffscreens(batch);
        for (const image of target.images.filter((candidate) => batch.includes(candidate.offscreenId))) {
          const row = rows.get(image.offscreenId);
          if (row === undefined) {
            fail(image.group, "clip-text-image-unreachable", `Offscreen 행 ${image.offscreenId}가 없다`);
            continue;
          }
          const outcome = await decodeClipImageOffscreen(setup, row);
          await setup.pace();
          if (!outcome.ok) {
            fail(image.group, outcome.code, outcome.message);
            continue;
          }
          if (outcome.absentExternalId !== null) {
            ctx.warnings.add("resource", "clip-offscreen-external-absent", `글자 묶음 ${image.group + 1}: 외부 블록(${describeClipExternalId(outcome.absentExternalId)})이 컨테이너에 없어 저장된 데이터가 없는 것으로 보고 초기 색을 썼다 (제3자 명세 S1·S2)`, path);
          }
          if (outcome.pixels.checksumMismatches > 0) {
            ctx.warnings.add("resource", "clip-block-checksum-mismatch", `글자 묶음 ${image.group + 1}: 블록 ${outcome.pixels.checksumMismatches}개의 BlockCheckSum(Adler-32)이 맞지 않아 CSP처럼 그 블록의 데이터를 버리고 초기 색을 썼다`, path);
          }
          decoded.push({ group: image.group, x: image.x + outcome.pixels.originX, y: image.y + outcome.pixels.originY, pixels: outcome.pixels });
        }
      }
      // 묶음 순서대로 겹쳐 그린다(CSP는 0번부터 그린다). 빈 이미지(잘라 담아 0x0)는 자리를 차지하지 않는다.
      const drawn = decoded.filter((image) => image.pixels.width > 0 && image.pixels.height > 0 && image.pixels.pixels !== null).sort((a, b) => a.group - b.group);
      if (drawn.length === 0) continue;
      const left = Math.min(...drawn.map((image) => image.x));
      const top = Math.min(...drawn.map((image) => image.y));
      const width = Math.max(...drawn.map((image) => image.x + image.pixels.width)) - left;
      const height = Math.max(...drawn.map((image) => image.y + image.pixels.height)) - top;
      if (width * height > setup.limits.maxLayerPixels || Math.abs(left) > MAX_COORDINATE || Math.abs(top) > MAX_COORDINATE) {
        unsupported.add("resource", "clip-text-image-limit", `글자 이미지들을 합친 ${width}x${height}가 레이어 픽셀 한도 ${setup.limits.maxLayerPixels}를 넘거나 좌표 범위를 벗어나 합성하지 않았다`, path);
        continue;
      }
      const problem = reserveClipDecodedBytes(setup, width * height * 4);
      if (problem !== null) {
        unsupported.add("resource", "clip-text-image-limit", `글자 이미지를 합성하지 않았다: ${problem}`, path);
        continue;
      }
      const pixels = new Uint8Array(width * height * 4);
      for (const image of drawn) compositeOver(pixels, width, image.pixels.pixels!, image.pixels.width, image.pixels.height, image.x - left, image.y - top);
      const outcome = outcomes[target.index]!;
      outcome.extent = { x: left, y: top, width, height };
      outcome.colorMode = "color";
      outcome.initialPixel = [0, 0, 0, 0];
      outcome.pixels = pixels;
      outcome.storedBlocks = drawn.reduce((total, image) => total + image.pixels.decodedBlocks, 0);
      if (setup.sink !== null) {
        outcome.pixels = null;
        await setup.sink({ index: target.index, id: flat[target.index]!.row.id, target: "pixels", extent: outcome.extent, data: pixels });
        releaseClipDecodedBytes(setup, pixels.byteLength);
      }
      await setup.pace();
    } finally {
      // 묶음 이미지는 합성한 뒤 버린다(합성 버퍼만 예산에 남는다).
      for (const image of decoded) releaseClipDecodedBytes(setup, (image.pixels.pixels?.byteLength ?? 0) + (image.pixels.values?.byteLength ?? 0));
    }
  }
}
