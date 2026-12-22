/**
 * @file chunked-sqlite-pixels.ts
 * @description `.clip` 레이어 픽셀과 마스크 값 해독: 레이어의 연결을 따라 오프스크린을 읽어 블록을 풀고(`chunked-sqlite-blocks.ts`) 레이어마다
 *              버퍼를 만든다. 같은 오프스크린을 함께 쓰는 레이어, 디코드 예산(살아 있는 버퍼의 합과 되돌려 주지 않는 작업량), 버퍼를 넘겨받는
 *              함수(`pixelSink`)를 다룬다. 가져오기(`chunked-sqlite-document.ts`)가 부른다. 근거와 정책은 설계 문서 3.5·3.6·5.3·5.4절에 있다.
 */

import {
  CLIP_BLOCK_LIMITS,
  ClipBlockError,
  parseClipOffscreenAttribute,
  resolveClipBlockLayout,
  stepClipOffscreenDecode,
  type ClipOffscreenAttribute,
  type ClipOffscreenPixels,
} from "./chunked-sqlite-blocks";
import {
  CLIP_ATTRIBUTE_MAX_BYTES,
  chunkClipIds,
  resolveClipMipmapChains,
  type ClipChainFailure,
  type ClipOffscreenRef,
  type ClipOffscreenRow,
  type ClipOffscreenRowReader,
  type ClipReaderContext,
} from "./chunked-sqlite-document-reader";
import { clipCoverageGray, type ClipFlatLayer } from "./chunked-sqlite-layer-model";
import { stripTrailingNuls } from "./format-common";

import type { ClipExternalBlock } from "./chunked-sqlite-container";
import type { ClipDocumentLimits, ClipExtent, ClipLayerMask, ClipPixelSink } from "./chunked-sqlite-document-types";
import type { ClipIssueList } from "./chunked-sqlite-issues";

/** 오프스크린 좌표(레이어 오프셋 + 렌더 오프셋)로 인정하는 절댓값 상한(부호 있는 32비트 정수의 최댓값). */
const MAX_COORDINATE = 2 ** 31 - 1;
/** 한 번에 `Offscreen` 행을 읽는 개수. `Attribute` BLOB가 커질 수 있어 작게 잡는다. */
const OFFSCREEN_BATCH = 16;
/**
 * 첫 단계 `MipmapInfo.ThisScale`이 원본 크기(100)에서 벗어나도 받아들이는 허용 오차. 구현의 선택이다(S1의 0.5% 기준은 미리보기 배율과 단계
 * 배율을 비교하는 문장이라 이 용도의 근거가 아니다).
 */
const FULL_SCALE_TOLERANCE = 0.5;

interface DecodeBudget {
  /** 출력 버퍼(레이어 픽셀·마스크 값·공유 복사본)로 잡은 바이트의 합. 버려진 버퍼와 넘겨준 버퍼는 되돌려 준다. */
  decoded: number;
  /** 레코드 순회·출력 버퍼 만들기·압축 블록 풀기에 쓴 작업량의 합(`ClipDocumentLimits.maxWorkBytes`). 되돌려 주지 않는다. */
  work: number;
}

/** 해독에 필요한 것: 원본 바이트, 외부 블록 색인, 한도와 예산, 양보 함수, 버퍼를 넘겨받는 함수. */
export interface ClipPixelDecodeSetup {
  readonly bytes: Uint8Array;
  readonly externals: ReadonlyMap<string, ClipExternalBlock>;
  /** 컨테이너를 끝까지 읽었고 해석하지 못한 외부 블록도 없는지. 아니면 없는 외부 블록을 "저장된 데이터 없음"으로 단정할 수 없다. */
  readonly externalsComplete: boolean;
  readonly limits: ClipDocumentLimits;
  readonly budget: DecodeBudget;
  readonly pace: () => Promise<void>;
  /** 있으면 버퍼를 레이어마다 넘기고 결과에는 싣지 않으며, 초기 색이 비어 있는 오프스크린은 저장된 블록의 범위로 잘라 담는다(설계 문서 5.4절). */
  readonly sink: ClipPixelSink | null;
}

/** 레이어 하나의 해독 결과(가져오기가 `ClipLayer`를 만들 때 쓴다). */
export interface ClipLayerPixelOutcome {
  extent: ClipExtent | null;
  colorMode: "color" | "gray" | null;
  initialPixel: readonly [number, number, number, number] | null;
  pixels: Uint8Array | null;
  storedBlocks: number | null;
  mask: ClipLayerMask | null;
}

/** 아직 아무것도 읽지 않은 해독 결과. */
export function emptyClipLayerPixelOutcome(): ClipLayerPixelOutcome {
  return { extent: null, colorMode: null, initialPixel: null, pixels: null, storedBlocks: null, mask: null };
}

export interface DecodedOffscreen {
  readonly ok: true;
  readonly attribute: ClipOffscreenAttribute;
  readonly pixels: ClipOffscreenPixels;
  /** 데이터 청크가 컨테이너에 없어 초기 색으로 채운 경우의 외부 ID. 청크를 찾았거나 ID가 없으면 null. */
  readonly absentExternalId: string | null;
}

export interface FailedOffscreen {
  readonly ok: false;
  readonly code: string;
  readonly message: string;
}

/** 오프스크린 하나를 푼 결과(성공하면 버퍼, 실패하면 진단 코드와 문구). */
export type ClipOffscreenOutcome = DecodedOffscreen | FailedOffscreen;
type OffscreenOutcome = ClipOffscreenOutcome;

function failure(code: string, message: string): FailedOffscreen {
  return { ok: false, code, message };
}

function decodedBudgetMessage(limits: ClipDocumentLimits): string {
  return `디코드 예산 ${limits.maxDecodedBytes}바이트를 넘는다`;
}

function workBudgetMessage(limits: ClipDocumentLimits): string {
  return `디코드 작업량 예산 ${limits.maxWorkBytes}바이트를 넘는다`;
}

/** 출력 버퍼가 잡은 바이트 수. */
function outputBytes(pixels: ClipOffscreenPixels): number {
  return (pixels.pixels?.byteLength ?? 0) + (pixels.values?.byteLength ?? 0);
}

/**
 * 외부 ID로 컨테이너의 데이터 청크를 찾는 열쇠. 청크와 DB의 ID는 같은 40자(`extrnlid` + 16진 32자)지만 16진 글자의 대소문자가 양쪽에서
 * 같다는 근거는 없다(S2는 대문자라고 적었고 S1은 대소문자를 적지 않았다). 대소문자만 달라 짝을 못 찾으면 레이어가 조용히 투명해지므로 소문자로
 * 맞춰 비교한다. 형식을 확인한 ID에만 의미가 있고, 형식이 아닌 문자열도 같은 방식으로 비교될 뿐이다. R0의 26개 파일에서 이 대조로 저장된
 * 블록을 모두 찾았다(설계 문서 7.1절).
 */
export function clipExternalKey(externalId: string): string {
  // 끝의 NUL은 양쪽 모두 떼고 맞춘다(DB 쪽은 판독기가 이미 떼므로 컨테이너 쪽 ID에만 차이가 난다).
  return stripTrailingNuls(externalId).toLowerCase();
}

const WELL_FORMED_EXTERNAL_ID = /^extrnlid[0-9a-f]{32}$/iu;

/**
 * 진단 문구에 싣는 외부 ID. 형식(`extrnlid` + 16진 32자리, 끝의 NUL은 떼고 본다)을 갖춘 ID만 그대로 싣고 아니면 길이만 적는다.
 * `Offscreen.BlockData`는 형식을 확인하지 않고 읽은 셀이라 임의의 행 내용일 수 있기 때문이다.
 */
export function describeClipExternalId(externalId: string): string {
  const trimmed = stripTrailingNuls(externalId);
  return WELL_FORMED_EXTERNAL_ID.test(trimmed) ? `ID "${trimmed}"` : `형식이 다른 값 ${[...externalId].length}자`;
}

function safeOrigin(base: number, ...offsets: number[]): number | null {
  const sum = offsets.reduce((total, offset) => total + offset, base);
  return Number.isSafeInteger(sum) && Math.abs(sum) <= MAX_COORDINATE ? sum : null;
}

function chainFailureMessage(reason: ClipChainFailure): string {
  switch (reason) {
    case "tables-missing":
      return "Mipmap·MipmapInfo·Offscreen 표가 없다";
    case "mipmap-missing":
      return "Layer가 가리키는 Mipmap 행이 없다";
    case "mipmap-info-missing":
      return "Mipmap이 가리키는 첫 MipmapInfo 행이 없다";
    case "offscreen-link-missing":
      return "MipmapInfo가 가리키는 Offscreen이 없다";
  }
}

/**
 * 오프스크린 하나를 풀어 돌려준다. `expect`가 `mask`면 알파 한 평면 형식만, `image`면 색·회색 형식만 받는다(`coverageGray`가 있으면 알파 한
 * 평면도 받아 그 회색으로 펼친다: 덮임 정도만 저장된 렌더, 설계 문서 3.6절). 어긋나는 데이터는 던지지 않고 실패 결과로 돌려주어 호출자가
 * 레이어 하나만 `unsupported`로 남기게 한다. 중단 신호(`ClipDocumentError`)만 그대로 던진다. 실패한 해독이 잡았던 출력 예산(살아 있는 버퍼의
 * 합)은 되돌려 주고, 레코드를 훑고 버퍼를 만들고 채우고 푸는 데 쓴 작업량은 되돌려 주지 않는다.
 */
async function decodeOffscreen(setup: ClipPixelDecodeSetup, expect: "image" | "mask", row: ClipOffscreenRow, coverageGray: number | null): Promise<OffscreenOutcome> {
  if (row.attributeOversized) return failure("clip-offscreen-attribute-oversized", `오프스크린의 Attribute BLOB가 ${CLIP_ATTRIBUTE_MAX_BYTES}바이트를 넘어 읽지 않는다`);
  if (row.attribute === null) return failure("clip-offscreen-attribute-missing", "오프스크린의 Attribute BLOB가 없다");
  let attribute: ClipOffscreenAttribute;
  try {
    attribute = parseClipOffscreenAttribute(row.attribute, { maxBlocks: CLIP_BLOCK_LIMITS.maxBlocks, maxPixels: setup.limits.maxLayerPixels });
  } catch (error) {
    if (error instanceof ClipBlockError) return failure(`clip-offscreen-${error.code}`, error.message);
    throw error;
  }
  const layout = resolveClipBlockLayout(attribute);
  const isMaskLayout = layout?.kind === "mask8" || layout?.kind === "mask1";
  const matches = layout !== null && (expect === "mask" ? isMaskLayout : !isMaskLayout || coverageGray !== null);
  if (!matches) {
    return failure("clip-offscreen-format", `${expect === "mask" ? "마스크" : "레이어"}에 맞지 않는 블록 형식이다 (채널 순서 0x${attribute.channelOrder.toString(16)}, 바이트 코드 ${attribute.pixelBytesCode})`);
  }

  // 외부 ID가 없거나 그 데이터 청크가 컨테이너에 없으면 저장된 데이터가 없는 것이다(S1·S2): 모든 블록이 초기 색을 따른다. 컨테이너를 끝까지
  // 읽지 못했거나 해석하지 못한 외부 블록이 있으면 청크가 사라진 것일 수 있어 단정하지 않고 실패로 알린다.
  let payload: Uint8Array | null = null;
  let absentExternalId: string | null = null;
  if (row.externalIdInvalid) {
    return failure("clip-offscreen-external-invalid", "오프스크린의 BlockData가 외부 ID(글자·BLOB)가 아니라 숫자다. 저장된 데이터가 있는지 알 수 없어 읽지 않는다");
  }
  if (row.externalId !== null) {
    const block = setup.externals.get(clipExternalKey(row.externalId));
    if (block !== undefined) {
      payload = setup.bytes.subarray(block.dataOffset, block.dataOffset + block.dataLength);
    } else if (setup.externalsComplete) {
      absentExternalId = row.externalId;
    } else {
      return failure(
        "clip-offscreen-external-missing",
        `외부 블록(${describeClipExternalId(row.externalId)})이 컨테이너에 없다. 컨테이너를 끝까지 읽지 못했거나 해석하지 못한 외부 블록이 있어 저장된 데이터가 없다고 단정할 수 없다`,
      );
    }
  }

  let reserved = 0;
  try {
    const steps = stepClipOffscreenDecode({
      attribute,
      payload,
      coverageGray: expect === "image" ? coverageGray : null,
      cropToStoredBlocks: setup.sink !== null,
      reserve: (bytes) => {
        if (setup.budget.decoded + bytes > setup.limits.maxDecodedBytes) throw new ClipBlockError(decodedBudgetMessage(setup.limits), "limit");
        setup.budget.decoded += bytes;
        reserved += bytes;
      },
      chargeWork: (bytes) => {
        if (setup.budget.work + bytes > setup.limits.maxWorkBytes) throw new ClipBlockError(workBudgetMessage(setup.limits), "limit");
        setup.budget.work += bytes;
      },
    });
    for (;;) {
      const step = steps.next();
      if (step.done === true) return { ok: true, attribute, pixels: step.value, absentExternalId };
      await setup.pace();
    }
  } catch (error) {
    if (error instanceof ClipBlockError) {
      setup.budget.decoded -= reserved;
      return failure(`clip-offscreen-${error.code}`, error.message);
    }
    throw error;
  }
}

/**
 * 색·회색 오프스크린 행 하나를 푼다(글자 묶음 이미지, 22차 개정). `coverageGray`가 있으면 불투명도만 저장한 그림도 그 회색으로 펼친다(끝 모양 그림,
 * 31차 개정). 실패는 던지지 않고 결과로 돌려준다(`decodeOffscreen`과 같다).
 */
export function decodeClipImageOffscreen(setup: ClipPixelDecodeSetup, row: ClipOffscreenRow, coverageGray: number | null = null): Promise<ClipOffscreenOutcome> {
  return decodeOffscreen(setup, "image", row, coverageGray);
}

/** 새 출력 버퍼의 바이트를 출력 예산과 작업량에 잡는다. 넘으면 잡지 않고 그 문구를 돌려준다. */
export function reserveClipDecodedBytes(setup: ClipPixelDecodeSetup, bytes: number): string | null {
  if (setup.budget.decoded + bytes > setup.limits.maxDecodedBytes) return decodedBudgetMessage(setup.limits);
  if (setup.budget.work + bytes > setup.limits.maxWorkBytes) return workBudgetMessage(setup.limits);
  setup.budget.work += bytes;
  setup.budget.decoded += bytes;
  return null;
}

/** 버리거나 넘겨준 출력 버퍼의 바이트를 출력 예산에 되돌려 준다. */
export function releaseClipDecodedBytes(setup: ClipPixelDecodeSetup, bytes: number): void {
  setup.budget.decoded -= bytes;
}

/**
 * 같은 오프스크린을 가리키는 다른 레이어에 줄 복사본을 만든다. 복사본도 출력 버퍼이므로 만들기 전에 출력 예산을 잡고, 복사하는 비용은 되돌려
 * 주지 않는 작업량에 센다(위치가 범위를 벗어나 버려질 복사본을 되풀이해 만드는 입력을 막는다). 풀기는 다시 하지 않는다.
 */
function copyDecodedOffscreen(setup: ClipPixelDecodeSetup, source: DecodedOffscreen): OffscreenOutcome {
  const bytes = outputBytes(source.pixels);
  if (setup.budget.decoded + bytes > setup.limits.maxDecodedBytes) return failure("clip-offscreen-limit", decodedBudgetMessage(setup.limits));
  if (setup.budget.work + bytes > setup.limits.maxWorkBytes) return failure("clip-offscreen-limit", workBudgetMessage(setup.limits));
  setup.budget.work += bytes;
  setup.budget.decoded += bytes;
  try {
    return { ...source, pixels: { ...source.pixels, pixels: source.pixels.pixels?.slice() ?? null, values: source.pixels.values?.slice() ?? null } };
  } catch (error) {
    setup.budget.decoded -= bytes;
    if (error instanceof RangeError) return failure("clip-offscreen-limit", "복사본을 만들 메모리가 없다");
    throw error;
  }
}

/** 해독한 버퍼를 레이어에 붙이는 함수. 문제가 있으면 그 문구를 돌려준다. */
type ApplyDecoded = (index: number, decoded: DecodedOffscreen) => string | null;
/** 붙인 버퍼를 넘겨받는 함수에 넘기고 결과에서 떼어 내는 함수. */
type DeliverDecoded = (index: number) => Promise<void>;

/**
 * 대상 레이어의 픽셀(렌더 오프스크린)을 풀어 `outcomes`에 붙인다. 표현색 규칙에 맞는 레이어는 알파 한 평면 렌더를 회색으로 펼친다.
 * `pathOf`는 진단에 붙일 레이어 경로다.
 */
export async function decodeClipLayerPixels(
  ctx: ClipReaderContext,
  setup: ClipPixelDecodeSetup,
  readOffscreens: ClipOffscreenRowReader | null,
  flat: readonly ClipFlatLayer[],
  targets: readonly number[],
  outcomes: ClipLayerPixelOutcome[],
  unsupported: ClipIssueList,
  pathOf: (index: number) => string,
): Promise<void> {
  const chains = await resolveClipMipmapChains(ctx, targets.map((index) => flat[index]!.row.renderMipmap));
  const apply: ApplyDecoded = (index, decoded) => {
    const row = flat[index]!.row;
    const x = safeOrigin(row.offsetX, row.renderOffsetX, decoded.pixels.originX);
    const y = safeOrigin(row.offsetY, row.renderOffsetY, decoded.pixels.originY);
    if (x === null || y === null) return "레이어 위치가 허용 범위를 벗어난다";
    const { pixels } = decoded;
    const outcome = outcomes[index]!;
    outcome.extent = { x, y, width: pixels.width, height: pixels.height };
    outcome.colorMode = pixels.kind === "gray" ? "gray" : "color";
    const [r, g, b, a] = pixels.initial;
    outcome.initialPixel = [r!, g!, b!, a!];
    outcome.pixels = pixels.pixels;
    outcome.storedBlocks = pixels.decodedBlocks;
    return null;
  };
  const sink = setup.sink;
  const deliver: DeliverDecoded | null =
    sink === null
      ? null
      : async (index) => {
          const outcome = outcomes[index]!;
          const data = outcome.pixels;
          outcome.pixels = null;
          if (data === null || outcome.extent === null || data.byteLength === 0) return;
          await sink({ index, id: flat[index]!.row.id, target: "pixels", extent: outcome.extent, data });
        };
  await decodeTargets(ctx, setup, readOffscreens, flat, targets, chains, "image", unsupported, pathOf, apply, deliver);
}

/** 대상 레이어의 마스크 값을 풀어 `outcomes`에 붙인다. 컷 틀 폴더처럼 마스크를 읽지 않는 레이어는 호출자가 대상에서 뺀다. */
export async function decodeClipLayerMasks(
  ctx: ClipReaderContext,
  setup: ClipPixelDecodeSetup,
  readOffscreens: ClipOffscreenRowReader | null,
  flat: readonly ClipFlatLayer[],
  targets: readonly number[],
  outcomes: ClipLayerPixelOutcome[],
  unsupported: ClipIssueList,
  pathOf: (index: number) => string,
): Promise<void> {
  const chains = await resolveClipMipmapChains(ctx, targets.map((index) => flat[index]!.row.maskMipmap));
  const apply: ApplyDecoded = (index, decoded) => {
    const row = flat[index]!.row;
    const x = safeOrigin(row.offsetX, row.maskOffsetX, row.maskRenderOffsetX, decoded.pixels.originX);
    const y = safeOrigin(row.offsetY, row.maskOffsetY, row.maskRenderOffsetY, decoded.pixels.originY);
    if (x === null || y === null) return "마스크 위치가 허용 범위를 벗어난다";
    const { pixels } = decoded;
    outcomes[index]!.mask = {
      extent: { x, y, width: pixels.width, height: pixels.height },
      defaultValue: pixels.initial[0] ?? 0,
      values: pixels.values,
      storedBlocks: pixels.decodedBlocks,
      enabled: (row.visibility & 2) !== 0,
    };
    return null;
  };
  const sink = setup.sink;
  const deliver: DeliverDecoded | null =
    sink === null
      ? null
      : async (index) => {
          const mask = outcomes[index]!.mask;
          if (mask === null) return;
          const data = mask.values;
          outcomes[index]!.mask = { ...mask, values: null };
          if (data === null || data.byteLength === 0) return;
          await sink({ index, id: flat[index]!.row.id, target: "mask", extent: mask.extent, data });
        };
  await decodeTargets(ctx, setup, readOffscreens, flat, targets, chains, "mask", unsupported, pathOf, apply, deliver);
}

/**
 * 대상 레이어마다 연결을 따라 오프스크린을 읽고 풀어 `apply`에 넘긴다. 레이어 하나의 실패는 `unsupported`로 남기고 계속한다. 같은 오프스크린을
 * 가리키는 레이어들은 한 번만 풀고 한 레이어가 원본 버퍼를, 나머지가 예산을 잡은 복사본을 받는다(넘겨받는 함수가 없으면 첫 레이어, 있으면
 * 마지막 레이어가 원본을 받는다: 앞 레이어의 복사본을 손대지 않은 원본에서 다 만든 뒤에 원본을 넘긴다). `apply`가 문제를 알리면 그 버퍼의
 * 예산을 되돌려 준다. `deliver`가 있으면 붙인 버퍼를 넘긴 뒤 그 몫도 되돌려 준다(살아 있는 버퍼만 예산에 남는다).
 */
async function decodeTargets(
  ctx: ClipReaderContext,
  setup: ClipPixelDecodeSetup,
  readOffscreens: ClipOffscreenRowReader | null,
  flat: readonly ClipFlatLayer[],
  targets: readonly number[],
  chains: ReadonlyMap<number, ClipOffscreenRef | ClipChainFailure>,
  expect: "image" | "mask",
  unsupported: ClipIssueList,
  pathOf: (index: number) => string,
  apply: ApplyDecoded,
  deliver: DeliverDecoded | null,
): Promise<void> {
  const area = expect === "mask" ? "mask" : "pixels";
  const label = expect === "mask" ? "마스크" : "픽셀";
  const initial = expect === "mask" ? "초기 값" : "초기 색";
  const unreachable = `clip-layer-${area}-unreachable`;
  const mipmapOf = (index: number): number => (expect === "mask" ? flat[index]!.row.maskMipmap : flat[index]!.row.renderMipmap);
  const layersByOffscreen = new Map<number, number[]>();
  for (const index of targets) {
    const chain = chains.get(mipmapOf(index));
    const path = pathOf(index);
    if (chain === undefined || typeof chain === "string") {
      unsupported.add("resource", unreachable, `${label} 읽기 실패: ${chainFailureMessage(chain ?? "mipmap-missing")}`, path);
    } else if (chain.scale !== null && Math.abs(chain.scale - 100) > FULL_SCALE_TOLERANCE) {
      unsupported.add("resource", `clip-layer-${area}-scale`, `${label} 읽기 실패: 첫 단계 MipmapInfo의 배율이 ${chain.scale}이다 (원본 크기 100이 아니다)`, path);
    } else if (readOffscreens === null) {
      unsupported.add("resource", unreachable, `${label} 읽기 실패: Offscreen 표가 없다`, path);
    } else {
      const sharing = layersByOffscreen.get(chain.offscreenId);
      if (sharing === undefined) layersByOffscreen.set(chain.offscreenId, [index]);
      else sharing.push(index);
    }
  }

  const fail = (index: number, code: string, message: string): void => {
    unsupported.add("resource", code, `${label} 읽기 실패: ${message}`, pathOf(index));
  };
  // Offscreen 표가 없어 판독기가 null이면 위에서 모든 대상이 unsupported로 남아 `layersByOffscreen`이 비므로 이 루프는 돌지 않는다. 도는 동안 판독기는 null이 아니다.
  for (const batch of chunkClipIds([...layersByOffscreen.keys()], OFFSCREEN_BATCH)) {
    const rows = await readOffscreens!(batch);
    for (const offscreenId of batch) {
      const sharers = layersByOffscreen.get(offscreenId)!;
      const row = rows.get(offscreenId);
      if (row === undefined) {
        for (const index of sharers) fail(index, unreachable, `Offscreen 행 ${offscreenId}가 없다`);
        continue;
      }
      // 같은 오프스크린을 함께 쓰는 레이어는 첫 레이어의 표현색으로 푼다.
      const outcome = await decodeOffscreen(setup, expect, row, expect === "image" ? clipCoverageGray(flat[sharers[0]!]!.row) : null);
      // 실패하는 오프스크린이 줄줄이 이어져도 중단 신호를 보고 이벤트 루프에 양보한다(성공 쪽은 레이어마다 아래에서 한 번 더 부른다).
      await setup.pace();
      if (!outcome.ok) {
        for (const index of sharers) fail(index, outcome.code, outcome.message);
        continue;
      }
      let originalAvailable = true;
      for (let position = 0; position < sharers.length; position += 1) {
        const index = sharers[position]!;
        const useOriginal = originalAvailable && (deliver === null || position === sharers.length - 1);
        let decoded: DecodedOffscreen = outcome;
        if (!useOriginal) {
          const copy = copyDecodedOffscreen(setup, outcome);
          if (!copy.ok) {
            fail(index, copy.code, copy.message);
            continue;
          }
          decoded = copy;
        }
        const problem = apply(index, decoded);
        if (problem !== null) {
          fail(index, unreachable, problem);
          if (!useOriginal) setup.budget.decoded -= outputBytes(decoded.pixels);
          continue;
        }
        if (useOriginal) originalAvailable = false;
        if (decoded.absentExternalId !== null) {
          ctx.warnings.add(
            "resource",
            "clip-offscreen-external-absent",
            `${label}: 외부 블록(${describeClipExternalId(decoded.absentExternalId)})이 컨테이너에 없어 저장된 데이터가 없는 것으로 보고 ${initial}을 썼다 (제3자 명세 S1·S2)`,
            pathOf(index),
          );
        }
        if (decoded.pixels.checksumMismatches > 0) {
          ctx.warnings.add(
            "resource",
            "clip-block-checksum-mismatch",
            `${label}: 블록 ${decoded.pixels.checksumMismatches}개의 BlockCheckSum(Adler-32)이 맞지 않아 CSP처럼 그 블록의 데이터를 버리고 ${initial}을 썼다`,
            pathOf(index),
          );
        }
        if (deliver !== null) {
          await deliver(index);
          setup.budget.decoded -= outputBytes(decoded.pixels);
        }
        // 넘겨받는 함수가 중단했으면 여기서 멈춘다(양보 함수는 부를 때마다 중단 신호를 확인한다).
        await setup.pace();
      }
      // 어느 레이어도 원본을 받지 못했으면 그 버퍼는 버려진다.
      if (originalAvailable) setup.budget.decoded -= outputBytes(outcome.pixels);
    }
  }
}
