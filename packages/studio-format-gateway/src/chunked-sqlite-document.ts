/**
 * @file chunked-sqlite-document.ts
 * @description `CSFCHUNK` 문서(`.clip`) 읽기 코덱: 컨테이너, 임베디드 SQLite 문서 DB(캔버스·레이어 트리), 래스터 레이어 픽셀(RGBA8로 환원),
 *              레이어 마스크 값, 미리보기 PNG 원본, 진단.
 *
 * 범위는 읽기다. 레이어 합성, 블렌드 모드 계산, 텍스트·벡터·필터·3D 레이어의 편집 정보 해석, 색 변환(ICC), 애니메이션, 쓰기는 하지 않는다.
 * 래스터·이미지 소재·3D 레이어는 저장된 픽셀을 읽는다(3D는 편집 정보가 아니라 렌더 캐시만, 이미지 소재는 놓기 전의 원본과 놓는 법을 읽는다고 `unsupported`에 남긴다). 텍스트·벡터·
 * 채움 레이어와 색조 보정 레이어는 저장된 픽셀이 있어도 읽지 않고 그 사실을 `unsupported`에 남긴다. SQLite는 번들하지 않는다: 호출자가
 * `openSqlite`로 읽기 전용 판독기를 넘긴다(앱 연결은 이 코덱의 범위 밖이고, 이 저장소에서 쓰는 판독기는 시험과 검사 도구의 `node:sqlite`뿐이다).
 * 원본 파일의 바이트는 호출자가 가지고 있고, 결과는
 * 길이와 SHA-256만 담는다.
 *
 * 근거 수준(중요): 이 코덱이 따른 포맷 사실은 **제3자가 공개한 명세**에서 왔다(출처와 경위는
 * `docs/design/chunked-sqlite-document-reader-secondary-spec-2026-10-29.md` 2절). 9차 개정에서 CELSYS 공식 샘플 26개(R0)로 가져오기 전체를 돌려 봤다(7.1절).
 * 명세들은 실제 파일을 관찰하거나 대조했다고 밝히지만 CELSYS의 공식 문서가 아니며 일부는 서로 어긋난다.
 * - S1 nanikasheila/CLIP_STUDIO_PAINT_Format `docs/spec/` (MIT, `.clip` 719건·`.cmc` 42건의 코퍼스(한 작성자의 파일)나 CSP로 만든 시험 파일로
 *   확인했다고 밝힘. 항목마다 확신 수준(확인됨·추측·미해명)을 표시함)
 * - S2 wamsoft/clipparse `docs/CLIP_FORMAT.md` (MIT, 1차 자료는 animeops/clip-tools의 소스 분석이고 실제 파일 4개로 추검증했다고 밝힘.
 *   [실측]은 S2가 파일로 확인한 항목, [추정]은 clip-tools의 미확인 라벨을 옮긴 항목이며 꼬리표가 없는 항목도 있다)
 * - S3 Inochi2D/clip-d `SPEC.md` (BSD-2-Clause, 저장소의 `COPYING`으로 확인(2026-10-30). 컨테이너 틀만 적었다)
 * 래스터 경로와 컨테이너는 두 명세 이상이 같게 적은 사실을 따랐다. 텍스트 서식 레코드와 벡터 객체 배치처럼 S1만 적은 사실은 S1의 확신
 * 표시(확인됨)를 따라 읽고, 설계 문서에 단일 출처로 표시했다. 어느 쪽의 문장이나 코드도 옮기지 않았다. 항목별 교차 확인 표와 어긋난 항목
 * 목록은 `docs/design/chunked-sqlite-document-reader-secondary-spec-2026-10-29.md`에 있다. 이 구현은 CSP와의 호환을 보증하지 않으며 법적
 * 결론이 아니다. 오류·경고 문구도 이 구분을 따른다.
 *
 * 래스터 경로(S1·S2 일치): `Layer.LayerRenderMipmap` → `Mipmap.BaseMipmapInfo` → `MipmapInfo.Offscreen`(첫 단계, 원본 크기) → `Offscreen.Attribute`
 * (배치 BLOB)와 `Offscreen.BlockData`(외부 ID) → 컨테이너의 `CHNKExta` 외부 블록. 픽셀의 왼쪽 위는 `LayerOffset + LayerRenderOffscrOffset`
 * (S1), 마스크는 `LayerOffset + LayerMaskOffset + LayerMaskOffscrOffset`(S1)이다. S2는 `DrawToRenderOffscreenType`이 있는 레이어에서 렌더
 * 오프셋이 이미 래스터에 반영돼 있을 수 있다고 경고한다(S2 자신의 측정이 아니라 다른 도구의 경고를 옮긴 것). 이 불일치는 풀리지 않았으므로 결과는
 * 위치 계산에 쓴 원본 값을 `placement`에 그대로 남긴다.
 *
 * 레이어 종류별 읽기 정책: 래스터·이미지 소재·3D 레이어는 저장된 픽셀을 읽는다(키프레임이 켜졌으면 변환 전 원본, `chunked-sqlite-keyframe.ts`. 이미지 소재는 늘 원본, `chunked-sqlite-material.ts`). 텍스트·벡터 레이어는 픽셀을 읽지 않고 알린다. S1 03의 합성
 * 규칙은 저장된 화소가 있으면 쓰라고 하지만 S1 05는 벡터 레이어가 화소를 대개 저장하지 않는다고 적었다. S2는 실측 파일에서 텍스트 레이어의
 * 원본 크기 밉맵에 데이터가 없고(글자 이미지는 어느 표의 외래 키로도 닿지 않는 외접 사각형 크기의 오프스크린에 있다) 벡터 레이어에는 섬네일
 * 말고 래스터가 없었다고 적었다. 그래서 연결을 따라 읽으면 대개 빈 레이어가 나온다. 대신 글자 묶음(`text`)과 벡터 객체(`vector`)를 읽는다.
 * 채움 레이어의 저장 픽셀은 낡았을 수 있다고 S1이 적어 읽지 않는다. 컷 틀 폴더는 마스크를 저장하지 않는다(S1만 적음, S2에는 컷 틀 폴더 서술이 없다). 데이터 청크가 없는
 * 오프스크린은 저장된 데이터가 없는 것으로 본다(S1·S2 일치): 모든 블록이 초기 색을 따른다. 컨테이너를 끝까지 읽은 경우에만 그렇게 본다.
 */

import { readClipLayerAdjustments } from "./chunked-sqlite-adjustment";
import { readClipBrushStyles } from "./chunked-sqlite-brush-reader";
import { clipBrushPictureIds, readClipBrushPictures } from "./chunked-sqlite-brush-tip-reader";
import { parseClipContainer, type ClipExternalBlock } from "./chunked-sqlite-container";
import {
  createClipOffscreenReader,
  readClipCanvas,
  readClipLayerRows,
  readClipPreviewPng,
  readClipVectorLayerIds,
  throwIfClipAborted,
  type ClipReaderContext,
} from "./chunked-sqlite-document-reader";
import {
  CLIP_DOCUMENT_LIMITS,
  CLIP_STREAMING_MAX_WORK_BYTES,
  ClipDocumentError,
  type ClipDocumentImportOptions,
  type ClipDocumentImportResult,
  type ClipDocumentLimits,
  type ClipLayer,
  type ClipLayerKind,
  type ClipSqliteDatabase,
  type ClipVectorContent,
} from "./chunked-sqlite-document-types";
import { readClipLayerEffects } from "./chunked-sqlite-effects";
import { readClipFillStyles } from "./chunked-sqlite-fill-style";
import { readClipLayerGradients } from "./chunked-sqlite-gradient";
import { ClipIssueList, clipDiagnosticText, quoteDiagnosticText } from "./chunked-sqlite-issues";
import { clipLayerOpacityRaw, planClipKeyframes, type ClipKeyframePlan } from "./chunked-sqlite-keyframe";
import { findClipBases, isClipPassThroughFolder, resolveClipVisibility } from "./chunked-sqlite-layer-clipping";
import {
  classifyClipLayer,
  clipCompositeModeId,
  clipExpressionColorMode,
  flattenClipLayerTree,
  type ClipFlatLayer,
} from "./chunked-sqlite-layer-model";
import { readClipLayerMaterials, type ClipMaterialInfo } from "./chunked-sqlite-material";
import { createClipPacer } from "./chunked-sqlite-pacing";
import {
  clipExternalKey,
  decodeClipLayerMasks,
  decodeClipLayerPixels,
  describeClipExternalId,
  emptyClipLayerPixelOutcome,
  type ClipLayerPixelOutcome,
  type ClipPixelDecodeSetup,
} from "./chunked-sqlite-pixels";
import { readClipPrintFrames } from "./chunked-sqlite-print-frame";
import { readClipRulers } from "./chunked-sqlite-rulers";
import { readClipLayerTexts } from "./chunked-sqlite-text";
import { decodeClipTextLayerPixels, placeClipTextImage, type ClipTextLayerTarget } from "./chunked-sqlite-text-glyphs";
import { readClipTimeline } from "./chunked-sqlite-timeline";
import { readClipLayerVectors, type ClipVectorChunkLookup } from "./chunked-sqlite-vector";
import { openRasterSha256Hex } from "./openraster";

export type * from "./chunked-sqlite-document-types";
export {
  CLIP_DOCUMENT_LIMITS,
  CLIP_SQLITE_MAX_IN_VALUES,
  CLIP_STREAMING_MAX_WORK_BYTES,
  CLIP_VECTOR_BALLOON_FLAG,
  CLIP_VECTOR_OBJECT_FLAG,
  CLIP_VECTOR_POINT_FLAG,
  CLIP_VECTOR_POINT_VALUE,
  ClipDocumentError,
} from "./chunked-sqlite-document-types";
export { clipCompositeModeId } from "./chunked-sqlite-layer-model";
export {
  CLIP_BRUSH_DEFAULT_GRAPH_POINTS,
  CLIP_BRUSH_EFFECTOR_COLUMNS,
  CLIP_BRUSH_EFFECTOR_FLAG,
  applyClipBrushEffector,
  clipBrushFlow,
  clipBrushSize,
  clipBrushThickness,
  createClipBrushDefaultGraphs,
  evaluateClipBrushGraph,
  nextClipBrushRandom,
  parseClipBrushEffector,
  parseClipBrushGraph,
  type ClipBrushDefaultGraphs,
} from "./chunked-sqlite-brush";
export { CLIP_BRUSH_INTEGER_COLUMNS, CLIP_BRUSH_INTEGER_DEFAULTS, CLIP_BRUSH_VALUE_COLUMNS, CLIP_BRUSH_VALUE_DEFAULTS } from "./chunked-sqlite-brush-defaults";
export {
  clipBrushLineDirection,
  clipBrushStamp,
  clipBrushUsesLineDirection,
  interpolateClipBrushPenAngle,
  wrapClipBrushAngle,
  type ClipBrushStamp,
  type ClipBrushStampOptions,
  type ClipBrushStampPoint,
  type ClipBrushTipChoice,
} from "./chunked-sqlite-brush-stamp";
export {
  CLIP_FILL_COMPOSITE,
  clipBalloonOutline,
  clipBalloonOutlinePieces,
  clipMainBalloons,
  clipVectorFillComposite,
  clipVectorFillPaint,
  isClipBalloonStampVisible,
  type ClipBalloonOutline,
  type ClipBalloonOutlineOptions,
  type ClipVectorFillPaint,
} from "./chunked-sqlite-vector-paint";
export {
  clipVectorFillPolygon,
  clipVectorPolyline,
  clipVectorSegmentCount,
  clipVectorSegmentCurve,
  clipVectorShape,
  isClipVectorPathFinite,
  isInsideClipVectorShape,
  type ClipVectorPolyline,
  type ClipVectorPosition,
  type ClipVectorSegmentCurve,
  type ClipVectorShape,
} from "./chunked-sqlite-vector-path";

/**
 * 의도적으로 읽지 않거나 해석하지 않는 레이어 종류·형식을 알리는 `unsupported` 진단 코드. 이것 말고 `unsupported`에 남는 항목은 가정이
 * 파일과 어긋났거나 파일이 손상되었다는 신호이므로 실파일 검증은 이 집합을 뺀 나머지가 비어 있는지 본다. 코드별 건수는
 * `diagnosticCounts.unsupported`로 본다(목록은 코드당 50건에서 접힌다).
 */
export const CLIP_BY_DESIGN_UNSUPPORTED_CODES: ReadonlySet<string> = new Set([
  "clip-layer-kind-not-rendered",
  "clip-layer-text-glyphs-only",
  "clip-text-image-absent",
  "clip-layer-cache-only",
  "clip-layer-material-not-placed",
  "clip-layer-adjustment-not-applied",
  "clip-layer-transform-not-applied",
  "clip-layer-effect-not-applied",
  "clip-layer-kind-unsupported",
  "clip-layer-frame-mask-not-stored",
]);

/** `LayerLock` 비트(R1: CSP 내부 함수): 편집, 투명 픽셀, 위치, 화상 픽셀 잠금. */
const LOCK_EDIT_BIT = 0x1;
const LOCK_TRANSPARENCY_BIT = 0x10;
const LOCK_POSITION_BIT = 0x20;
const LOCK_IMAGE_BIT = 0x40;
/** `LayerFolder` 비트 0(폴더)과 비트 4(팔레트에서 접힘, R1: CSP의 행 목록 함수는 이 비트가 켜진 폴더의 아래 레이어를 넣지 않는다). */
const FOLDER_COLLAPSED_BITS = 0x11;

// ---------------------------------------------------------------------------
// 한도·입력
// ---------------------------------------------------------------------------

/**
 * 호출자의 한도를 기본값 안에서 정한다(낮추기만 할 수 있다). 레이어를 하나씩 넘겨받는 가져오기(`streaming`)는 `maxWorkBytes`의 기본값이
 * `CLIP_STREAMING_MAX_WORK_BYTES`다(설계 문서 5.4절).
 */
function resolveLimits(requested: Partial<ClipDocumentLimits> | null | undefined, streaming: boolean): ClipDocumentLimits {
  const defaults: ClipDocumentLimits = streaming ? Object.freeze({ ...CLIP_DOCUMENT_LIMITS, maxWorkBytes: CLIP_STREAMING_MAX_WORK_BYTES }) : CLIP_DOCUMENT_LIMITS;
  if (requested === undefined || requested === null) return defaults;
  if (typeof requested !== "object") throw new ClipDocumentError("limits는 객체여야 한다", "limit-invalid");
  const resolved = { ...defaults } as { -readonly [K in keyof ClipDocumentLimits]: number };
  for (const key of Object.keys(requested)) {
    if (!Object.hasOwn(CLIP_DOCUMENT_LIMITS, key)) {
      throw new ClipDocumentError(`알 수 없는 한도 이름 ${clipDiagnosticText(key)}`, "limit-invalid");
    }
  }
  for (const key of Object.keys(CLIP_DOCUMENT_LIMITS) as Array<keyof ClipDocumentLimits>) {
    const value = requested[key];
    if (value === undefined) continue;
    if (!Number.isSafeInteger(value) || value < 0 || value > defaults[key]) {
      throw new ClipDocumentError(`${key}는 0 이상 ${defaults[key]} 이하의 정수여야 한다`, "limit-invalid");
    }
    resolved[key] = value;
  }
  return Object.freeze(resolved);
}

async function readSourceBytes(source: Blob | Uint8Array | ArrayBuffer, maxBytes: number, signal: AbortSignal | undefined): Promise<Uint8Array> {
  throwIfClipAborted(signal);
  let size: number;
  if (source instanceof Blob) size = source.size;
  else if (source instanceof Uint8Array || source instanceof ArrayBuffer) size = source.byteLength;
  else throw new ClipDocumentError("지원하지 않는 입력 형식이다", "source-invalid");
  if (size > maxBytes) throw new ClipDocumentError(`입력 ${size}바이트가 한도 ${maxBytes}를 넘는다`, "source-too-large");
  let bytes: Uint8Array;
  try {
    if (source instanceof Blob) bytes = new Uint8Array(await source.arrayBuffer());
    else if (source instanceof Uint8Array) bytes = new Uint8Array(source);
    else bytes = new Uint8Array(source.slice(0));
  } catch (error) {
    throwIfClipAborted(signal);
    if (error instanceof RangeError) throw new ClipDocumentError(`입력 ${size}바이트를 메모리에 올릴 수 없다`, "source-too-large", { cause: error });
    throw new ClipDocumentError(`입력을 읽지 못했다: ${clipDiagnosticText(error instanceof Error ? error.message : String(error), 200)}`, "source-invalid", { cause: error });
  }
  throwIfClipAborted(signal);
  return bytes;
}

/** 가능하면 플랫폼의 SHA-256(비동기, 빠르다)을 쓰고 없으면 순수 구현으로 돌아간다. */
async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const subtle = (globalThis as { crypto?: { subtle?: SubtleCrypto } }).crypto?.subtle;
  if (subtle !== undefined) {
    try {
      const digest = new Uint8Array(await subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>));
      return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
    } catch {
      // 지원하지 않는 환경이면 아래의 순수 구현을 쓴다.
    }
  }
  return openRasterSha256Hex(bytes);
}

/** 이 진단이 있으면 컨테이너에서 외부 블록을 다 찾았다고 볼 수 없다(개수 한도 초과, 읽지 않은 남은 바이트, 해석하지 않은 낯선 종류의 청크). */
const INCOMPLETE_CONTAINER_CODES: ReadonlySet<string> = new Set(["clip-external-count-exceeded", "clip-trailing-bytes", "clip-chunk-type-unknown"]);

// ---------------------------------------------------------------------------
// 가져오기
// ---------------------------------------------------------------------------

/** 저장된 픽셀을 읽는 레이어 종류. 3D·키프레임 레이어는 편집 정보가 아니라 저장된 그림(키프레임이 켜졌으면 변환 전 원본)만 읽는다. */
const PIXEL_KINDS: ReadonlySet<ClipLayerKind> = new Set(["raster", "image-material", "model3d", "keyframe"]);
/** 저장된 그림만 읽는 종류. 이미지 소재는 놓기 정보나 원본이 없을 때만 그렇다. */
const CACHE_ONLY_KINDS: ReadonlySet<ClipLayerKind> = new Set(["image-material", "model3d", "keyframe"]);
/** 글자 묶음(`ClipLayer.text`)을 읽는 종류. 작품 정보 레이어도 같은 텍스트 열을 쓴다(S1 06). */
const TEXT_KINDS: ReadonlySet<ClipLayerKind> = new Set(["text", "story-info"]);
/**
 * 픽셀을 읽지 않는 이유(제3자 명세). 벡터: S1 03의 합성 규칙은 저장된 화소가 있으면 쓰라고 하지만 S1 05는 벡터 레이어가 화소를 대개
 * 저장하지 않는다고 적었고, S2는 실측 파일의 벡터 레이어에 섬네일 말고 래스터가 없었다고 적었다. 연결을 따라 읽으면 대개 빈 레이어가 나와 실제
 * 모습과 다르므로 읽지 않는다. 채움: 저장 픽셀이 낡았을 수 있다고 S1이 적었고, CSP는 열 때 설정에서 다시 그린다(S1 V6b. R0의 채움 레이어
 * 26개는 렌더 오프스크린에 블록 데이터가 없었다). 텍스트는 22차 개정부터 저장 픽셀 대신 글자 이미지를 합성한다(`TEXT_GLYPHS_REASON`).
 */
const NOT_RENDERED_REASONS: Readonly<Partial<Record<ClipLayerKind, string>>> = {
  vector: "벡터 레이어: 제3자 명세 S1은 화소를 대개 저장하지 않고 CSP가 `VectorObjectList.VectorData`(외부 청크)에서 다시 그린다고 적었고, S2는 실측 파일의 벡터 레이어에 섬네일 말고 래스터가 없었다고 적었다. 벡터 객체는 `vector`로 읽지만 그리지 않고 픽셀도 읽지 않는다(브러시 엔진은 공개되지 않았다)",
  audio: "오디오 레이어: 타임라인의 소리를 담은 레이어라 그릴 것이 없고, 소리는 읽지 않는다",
  fill: "채움(그라데이션·단색) 레이어: 설정은 `gradient`로 읽지만 그리지 않고, 저장된 픽셀은 낡았을 수 있다고 제3자 명세 S1이 적어 읽지 않는다",
};

/** 텍스트 레이어의 픽셀(22차 개정, 설계 문서 3.8절). */
const TEXT_GLYPHS_REASON =
  "텍스트 레이어: 글자 묶음은 `text`로 읽고, 픽셀을 풀면 CSP가 묶음마다 그려 둔 글자 이미지(서식 레코드 50)를 CSP가 놓는 자리에 합성한다. 말풍선 모양과 글자 뒤 배경은 그리지 않고(말풍선은 `vector`), 저장된 렌더 픽셀은 읽지 않는다";

/**
 * `.clip` 문서를 가져온다. 구조적으로 읽을 수 없는 문서(컨테이너·DB가 아님, 필수 표 없음)는 `ClipDocumentError`로 던지고, 레이어 하나의
 * 픽셀·마스크를 읽지 못한 것은 던지지 않고 `unsupported`에 남긴다.
 */
export async function importChunkedSqliteDocument(
  source: Blob | Uint8Array | ArrayBuffer,
  options: ClipDocumentImportOptions,
): Promise<ClipDocumentImportResult> {
  if (typeof options?.openSqlite !== "function") throw new ClipDocumentError("openSqlite는 함수여야 한다", "options-invalid");
  const limits = resolveLimits(options.limits, options.pixelSink !== undefined && options.pixelSink !== null);
  const signal = options.signal;
  const decodePixels = options.decodePixels !== false;
  const pixelSink = options.pixelSink ?? null;
  if (pixelSink !== null && typeof pixelSink !== "function") throw new ClipDocumentError("pixelSink는 함수여야 한다", "options-invalid");
  const bytes = await readSourceBytes(source, limits.maxSourceBytes, signal);

  const warnings = new ClipIssueList(limits.maxIssues);
  const unsupported = new ClipIssueList(limits.maxIssues);

  const container = parseClipContainer(bytes);
  if (container.kind !== "csfchunk") {
    const detail =
      container.kind === "lip-sqlite3"
        ? "CSFCHUNK로 감싸지 않은 SQLite 단독 파일(`.lip` 소재나 `.cmc` 작품 파일)은 `.clip` 문서가 아니라 가져올 수 없다"
        : "CSFCHUNK 컨테이너가 아니다";
    throw new ClipDocumentError(detail, "container-invalid");
  }
  for (const issue of container.issues) warnings.add(issue.scope, issue.code, issue.message, issue.path);
  if (container.truncated) warnings.add("container", "clip-container-truncated", "컨테이너가 중간에 끊겨 있다. 읽을 수 있는 부분만 가져온다");
  const section = container.sqlite;
  if (section === null || section.inspection.container !== "sqlite3") {
    throw new ClipDocumentError("문서 DB(CHNKSQLi)를 찾을 수 없다", "container-invalid");
  }
  // 문서 DB 구간은 복사하지 않고 비공개 사본(`bytes`)의 보기로 넘긴다. 판독기는 열기 전에 필요한 만큼 가져가야 하며 이 보기를 고치면 안 된다.
  const databaseBytes = bytes.subarray(section.payloadOffset, section.payloadOffset + section.payloadLength);

  const externals = new Map<string, ClipExternalBlock>();
  for (const block of container.externalBlocks) {
    if (!block.parsed) continue;
    const key = clipExternalKey(block.externalId);
    if (externals.has(key)) {
      warnings.add("container", "clip-external-duplicate-id", `같은 외부 블록(${describeClipExternalId(block.externalId)})이 둘 이상의 CHNKExta에 있다(대소문자만 다른 것 포함). 처음 것만 쓴다`);
      continue;
    }
    externals.set(key, block);
  }

  // 컨테이너를 끝까지 읽었고(마지막 청크 뒤에 읽지 않은 바이트도, 해석하지 않은 낯선 종류의 청크도 없고) 외부 블록을 모두 해석했을 때만
  // "없는 외부 블록 = 저장된 데이터 없음"으로 본다.
  const externalsComplete =
    !container.truncated &&
    container.externalBlocks.every((block) => block.parsed) &&
    !container.issues.some((issue) => INCOMPLETE_CONTAINER_CODES.has(issue.code));

  const sha256 = await sha256Hex(bytes);
  throwIfClipAborted(signal);

  let db: ClipSqliteDatabase;
  try {
    db = await options.openSqlite(databaseBytes, signal === undefined ? {} : { signal });
  } catch (error) {
    throwIfClipAborted(signal);
    const message = error instanceof Error ? error.message : String(error);
    throw new ClipDocumentError(`문서 DB를 열지 못했다: ${clipDiagnosticText(message, 200)}`, "reader-failed", { cause: error });
  }

  try {
    const ctx: ClipReaderContext = { db, limits, warnings, signal };
    const pace = createClipPacer(signal);

    const canvas = await readClipCanvas(ctx);
    const rows = await readClipLayerRows(ctx, canvas.id);
    if (!rows.has(canvas.rootFolderId)) {
      throw new ClipDocumentError(`루트 폴더 레이어 ${canvas.rootFolderId}가 Layer 표에 없다`, "database-invalid");
    }
    const vectorIds = await readClipVectorLayerIds(ctx);

    const flat = flattenClipLayerTree(rows, canvas.rootFolderId, { maxLayers: limits.maxLayers, maxDepth: limits.maxGroupDepth }, (code, message) => {
      warnings.add("semantic", code, message);
    });
    if (rows.size - 1 > flat.length) {
      warnings.add("semantic", "clip-layer-unreachable", `루트에서 닿지 않는 Layer 행 ${rows.size - 1 - flat.length}개는 읽지 않았다`);
    }
    const external: ClipVectorChunkLookup = (externalId) => {
      const block = externals.get(clipExternalKey(externalId));
      if (block !== undefined) return { kind: "found", data: bytes.subarray(block.dataOffset, block.dataOffset + block.dataLength) };
      return { kind: externalsComplete ? "absent" : "missing" };
    };
    // 31차 개정(R1·R0): 애니메이션 폴더의 셀과 구간 밖의 레이어 가운데 CSP가 현재 프레임에 그리지 않는 것을 가른다.
    const timeline = await readClipTimeline(ctx, unsupported, flat, external, { pace });

    const kinds = flat.map((entry) => classifyClipLayer(entry.row, vectorIds.has(entry.row.id)));
    const outcomes: ClipLayerPixelOutcome[] = flat.map(() => emptyClipLayerPixelOutcome());
    // 레이어 속성을 읽은 행들을 넘긴다. 벡터 관리자 열은 그 행의 값을 쓰고, 텍스트 칸과 옛 벡터 목록 열은 그 행의 행 ID(`_PW_ID`가 없으면
    // `MainId`)로 다시 읽으며 돌아온 행의 캔버스를 그 행의 `CanvasId` 셀과 견준다.
    const layerCtx: ClipReaderContext = { ...ctx, layerRows: rows };
    const settingTargets = (kind: ClipLayerKind) => flat.flatMap((entry, index) => (kinds[index] === kind ? [{ index, id: entry.row.id, path: layerPath(entry, index) }] : []));
    const materials = await readClipLayerMaterials(layerCtx, unsupported, settingTargets("image-material"));
    // 31차 개정(R1·R0): 키프레임이 켜진 레이어와 이미지 소재는 저장된 렌더 대신 변환 전 그림을 읽고, 현재 프레임의 변환과 놓는 법을 따로 싣는다.
    const keyframes = planClipKeyframes(flat, timeline.items, (index) => PIXEL_KINDS.has(kinds[index]!), materials);
    reportKinds(flat, kinds, keyframes, unsupported);
    const texts = await readClipLayerTexts(
      layerCtx,
      unsupported,
      flat.flatMap((entry, index) => (TEXT_KINDS.has(kinds[index]!) ? [{ index, id: entry.row.id, path: layerPath(entry, index) }] : [])),
    );
    // 30차 개정(R1): CSP는 벡터 관리자가 있는 레이어(VectorNormalType이 NULL이 아니고 연결 열이나 옛 목록 열 하나라도 NULL이 아님)에서만
    // 목록을 찾는다. 관리자가 없는데 VectorObjectList에 행이 있는 레이어는 그 표로 벡터라고 판정했으므로 알린다.
    const typeMissing = flat.filter((entry) => entry.row.vectorManager === null && vectorIds.has(entry.row.id)).length;
    if (typeMissing > 0) {
      warnings.add(
        "semantic",
        "clip-vector-type-missing",
        `VectorObjectList에 행이 있지만 벡터 관리자 열(VectorNormalType, 연결 열·옛 목록 열)이 없거나 NULL인 레이어 ${typeMissing}개는 목록을 찾지 않았다(vector는 null. CSP도 목록을 만들지 않는다)`,
      );
    }
    const vectors = await readClipLayerVectors(
      layerCtx,
      unsupported,
      canvas.id,
      flat.flatMap((entry, index) => (entry.row.vectorManager !== null ? [{ index, id: entry.row.id, path: layerPath(entry, index) }] : [])),
      external,
      { pace, pointDetails: options.vectorPointDetails === true },
    );
    // 28차 개정(R1·R0): 요청하면 벡터 객체가 가리키는 브러시 설정을 CSP처럼 관리자 사슬에서 찾아 싣는다(29차 개정: 관리자 행은 Canvas가 가리킨다).
    const brushStyles = options.vectorBrushStyles === true ? await readClipBrushStyles(ctx, unsupported, canvas.id, vectorStyleIds(vectors.values(), "brushStyleId"), { pace }) : null;
    // 31차 개정(R1·R0): 채움 객체와 말풍선 안쪽의 채움 설정도 같은 관리자의 사슬에서 찾는다.
    const fillStyles = options.vectorFillStyles === true ? await readClipFillStyles(ctx, unsupported, canvas.id, vectorStyleIds(vectors.values(), "fillStyleId"), { pace }) : null;
    const setup: ClipPixelDecodeSetup = { bytes, externals, externalsComplete, limits, budget: { decoded: 0, work: 0 }, pace, sink: pixelSink };
    // 31차 개정(R1·R0): 끝 모양 그림이나 종이 질감을 쓰는 설정이면 그 그림도 읽는다. 그림은 브러시 설정의 일부라 `decodePixels`와 상관없다.
    const pictureIds = options.vectorBrushPictures === true && brushStyles !== null ? clipBrushPictureIds(brushStyles.values()) : null;
    const readOffscreens = decodePixels || (pictureIds !== null && pictureIds.tips.size + pictureIds.textures.size > 0) ? await createClipOffscreenReader(ctx) : null;
    const brushPictures = pictureIds === null ? null : await readClipBrushPictures(ctx, unsupported, canvas.id, pictureIds, { setup, readOffscreens });
    // 22차 개정(R1·R0): 텍스트 레이어 묶음의 글자 이미지 자리를 CSP처럼 정한다. 자리는 늘 싣고, 놓지 못한 까닭은 픽셀을 풀 때만 알린다.
    const glyphTargets: ClipTextLayerTarget[] = [];
    for (const [index, content] of texts) {
      if (kinds[index] !== "text") continue;
      const row = flat[index]!.row;
      const vector = vectors.get(index);
      const list = vector?.lists.find((candidate) => candidate.role === "balloon");
      // 말풍선 목록이 없으면 CSP처럼 중심 (0, 0)이고, 목록을 다 읽지 못했으면 번호가 있는 묶음의 자리를 정하지 않는다.
      const balloons = vector === undefined ? [] : vector.listsTruncated || list?.truncated === true ? null : (list?.objects ?? []);
      const images: ClipTextLayerTarget["images"][number][] = [];
      const groups = content.groups.map((group, position) => {
        const placement = placeClipTextImage(group, balloons, row.offsetX, row.offsetY);
        const path = `${layerPath(flat[index]!, index)} 글자 묶음 ${position + 1}`;
        if (!placement.placed) {
          // 서식이 없는 자리 채움 묶음(첫 칸이 비고 배열에만 묶음이 있을 때의 첫 묶음)은 그려 둔 이미지가 없는 것이 정상이라 알리지 않는다.
          if (decodePixels && group.layout !== null) unsupported.add(placement.code === "clip-text-image-unplaced" ? "resource" : "semantic", placement.code, placement.message, path);
          return group;
        }
        if (placement.balloonMissing && decodePixels) {
          warnings.add("semantic", "clip-text-balloon-missing", `말풍선 번호 ${group.balloonIndex}에 맞는 말풍선 객체가 없어 CSP처럼 말풍선 중심 없이 놓았다`, path);
        }
        images.push({ group: position, offscreenId: group.renderedOffscreenId!, x: placement.x, y: placement.y });
        return { ...group, imageOrigin: { x: placement.x, y: placement.y } };
      });
      texts.set(index, { ...content, groups });
      glyphTargets.push({ index, images });
    }
    const adjustments = await readClipLayerAdjustments(layerCtx, unsupported, settingTargets("adjustment"));
    const effects = await readClipLayerEffects(
      layerCtx,
      unsupported,
      flat.flatMap((entry, index) => (entry.row.effectsAttached ? [{ index, id: entry.row.id, path: layerPath(entry, index) }] : [])),
    );
    const gradients = await readClipLayerGradients(layerCtx, unsupported, settingTargets("fill"));
    const rulers = options.specialRulers !== true ? null : await readClipRulers(ctx, canvas.id, flat.map(({ row }, index) => (
      { index, manager: row.rulerManager, range: row.rulerRange, visibility: row.visibility, offsetX: row.offsetX, offsetY: row.offsetY })), options.rulerTraversalBudget);
    const printFrames = options.printFrames === true ? await readClipPrintFrames(ctx, canvas) : null;

    if (decodePixels) {
      const pathOf = (index: number): string => layerPath(flat[index]!, index);
      const { sources } = keyframes;
      const pixelTargets = sources.flatMap((entry, index) => (PIXEL_KINDS.has(kinds[index]!) && entry.row.renderMipmap > 0 ? [index] : []));
      await decodeClipLayerPixels(ctx, setup, readOffscreens, sources, pixelTargets, outcomes, unsupported, pathOf);
      await decodeClipLayerMasks(ctx, setup, readOffscreens, sources, maskTargets(sources, kinds, unsupported), outcomes, unsupported, pathOf);
      await decodeClipTextLayerPixels(ctx, setup, readOffscreens, flat, glyphTargets, outcomes, unsupported, pathOf);
    }

    const previewPng = await readClipPreviewPng(ctx, canvas.id);

    // 31차 개정(R1): 클리핑된 레이어의 기준과, 기준이 숨어서 함께 숨는 레이어를 CSP처럼 가른다.
    const passThrough = flat.map((entry, index) => isClipPassThroughFolder(entry.row, kinds[index]!, effects.get(index)));
    const clipBases = findClipBases(flat, kinds, passThrough);
    const visibility = resolveClipVisibility(flat, clipBases, timeline.hidden);
    const layers = flat.map((entry, index) =>
      buildLayer(entry, index, kinds[index]!, outcomes[index]!, {
        effectiveVisible: visibility[index]!,
        clipBase: clipBases[index]!,
        passThrough: passThrough[index]!,
        text: texts.get(index) ?? null,
        vector: vectors.get(index) ?? null,
        adjustment: adjustments.get(index) ?? null,
        effects: effects.get(index) ?? null,
        gradient: gradients.get(index) ?? null,
        material: layerMaterial(materials.get(index), index, keyframes),
        timeline: timeline.items.get(index) ?? null,
        timelineHidden: timeline.hidden.has(index),
        transform: keyframes.transforms.get(index) ?? null,
        maskTransform: keyframes.maskTransforms.get(index) ?? null,
      }),
    );
    return {
      format: "clip-document",
      specProfile: "clip-secondary-spec",
      canvas,
      layers,
      previewPng,
      warnings: warnings.toArray(),
      unsupported: unsupported.toArray(),
      diagnosticCounts: { warnings: warnings.totals(), unsupported: unsupported.totals() },
      source: { byteLength: bytes.byteLength, sha256 },
      brushStyles,
      brushPictures,
      fillStyles,
      timeline: timeline.timeline,
      rulers,
      printFrames,
    };
  } finally {
    try {
      await db.close();
    } catch {
      // 닫기 실패는 결과에 영향이 없다.
    }
  }
}

/**
 * 벡터 객체가 가리키는 설정 번호. `brushStyleId`는 `BrushStyle.MainId`(획 객체와 말풍선 객체의 테두리), `fillStyleId`는 `FillStyle.MainId`(채움 객체와
 * 말풍선 객체의 안쪽)다(29차·30차 개정, R1). 두 번호는 서로 다른 표의 것이라 섞지 않는다.
 */
function vectorStyleIds(contents: Iterable<ClipVectorContent>, field: "brushStyleId" | "fillStyleId"): Set<number> {
  const ids = new Set<number>();
  for (const content of contents) {
    for (const list of content.lists) {
      for (const object of list.objects) {
        const id = object[field];
        if (id !== null) ids.add(id);
      }
    }
  }
  return ids;
}

/** 이미지 소재의 놓기 정보에, 원본을 읽었으면 원본의 자리를 붙인다. */
function layerMaterial(info: ClipMaterialInfo | undefined, index: number, { originals }: ClipKeyframePlan): ClipLayer["material"] {
  return info === undefined ? null : { ...info, original: originals.get(index) ?? null };
}

function layerPath(entry: ClipFlatLayer, index: number): string {
  return `layers[${index}] (id ${entry.row.id} ${quoteDiagnosticText(entry.row.name, 40)})`;
}

function reportKinds(flat: readonly ClipFlatLayer[], kinds: readonly ClipLayerKind[], keyframes: ClipKeyframePlan, unsupported: ClipIssueList): void {
  flat.forEach((entry, index) => {
    const kind = kinds[index]!;
    const path = layerPath(entry, index);
    if (keyframes.transforms.has(index) || keyframes.maskTransforms.has(index)) {
      unsupported.add("semantic", "clip-layer-transform-not-applied", "키프레임이 켜진 레이어: 그림과 내용은 변환 전의 것이고, 현재 프레임의 변환은 적용하지 않고 `transform`·`maskTransform`에 싣는다", path);
    }
    const notRendered = NOT_RENDERED_REASONS[kind];
    if (notRendered !== undefined) {
      unsupported.add("semantic", "clip-layer-kind-not-rendered", notRendered, path);
    } else if (keyframes.originals.has(index)) {
      unsupported.add("semantic", "clip-layer-material-not-placed", "이미지 소재 레이어: 그림은 놓기 전의 원본이고, 놓는 법은 적용하지 않고 `material`에 싣는다", path);
    } else if (CACHE_ONLY_KINDS.has(kind)) {
      const picture = keyframes.sources[index]!.row.renderMipmap === entry.row.renderMipmap ? "렌더 캐시" : "변환 전 그림의";
      unsupported.add("semantic", "clip-layer-cache-only", `${kind} 레이어: 편집 정보는 해석하지 않고 저장된 ${picture} 픽셀만 읽는다`, path);
    } else if (kind === "adjustment") {
      unsupported.add("semantic", "clip-layer-adjustment-not-applied", "색조 보정 레이어: 보정을 적용하지 않으며 픽셀도 읽지 않는다(종류와 설정 바이트는 adjustment)", path);
    } else if (kind === "text") {
      unsupported.add("semantic", "clip-layer-text-glyphs-only", TEXT_GLYPHS_REASON, path);
    } else if (kind === "story-info") {
      unsupported.add("semantic", "clip-layer-kind-unsupported", "story-info 레이어: 글자 묶음은 `text`로 읽지만 작품명·화수·작가를 가르지 않으며 픽셀도 읽지 않는다", path);
    } else if (kind === "other") {
      // 의도된 미지원이 아니다: 판정 표 어디에도 맞지 않았다는 뜻이라 실파일 검증이 따로 볼 수 있게 다른 코드를 쓴다.
      unsupported.add("semantic", "clip-layer-kind-unknown", `other 레이어: 명세의 종류 판정 표 어디에도 맞지 않아 종류를 모르며 픽셀도 읽지 않는다 (LayerType ${entry.row.layerType})`, path);
    }
  });
}

/** 마스크를 읽을 레이어. 컷 틀 폴더는 마스크를 저장하지 않으므로(S1만 적음) 마스크 연결 값이 있어도 빼고 알린다. */
function maskTargets(flat: readonly ClipFlatLayer[], kinds: readonly ClipLayerKind[], unsupported: ClipIssueList): number[] {
  const targets: number[] = [];
  flat.forEach((entry, index) => {
    if (entry.row.maskMipmap <= 0) return;
    if (kinds[index] === "frame-folder") {
      unsupported.add("semantic", "clip-layer-frame-mask-not-stored", "컷 틀 폴더: 마스크를 저장하지 않는다고 제3자 명세 S1이 적어(S2에는 컷 틀 폴더 서술이 없다) 마스크 연결을 레이어 마스크로 읽지 않는다", layerPath(entry, index));
      return;
    }
    targets.push(index);
  });
  return targets;
}

function buildLayer(
  entry: ClipFlatLayer,
  index: number,
  kind: ClipLayerKind,
  outcome: ClipLayerPixelOutcome,
  parts: Pick<
    ClipLayer,
    "text" | "vector" | "adjustment" | "effects" | "gradient" | "material" | "timeline" | "timelineHidden" | "transform" | "maskTransform" | "effectiveVisible" | "clipBase" | "passThrough"
  >,
): ClipLayer {
  const { row } = entry;
  return {
    index,
    id: row.id,
    parentIndex: entry.parentIndex,
    depth: entry.depth,
    kind,
    layerType: row.layerType,
    name: row.name,
    uuid: row.uuid,
    visible: (row.visibility & 1) !== 0,
    effectiveVisible: parts.effectiveVisible,
    timeline: parts.timeline,
    timelineHidden: parts.timelineHidden,
    transform: parts.transform,
    maskTransform: parts.maskTransform,
    visibilityRaw: row.visibility,
    editLocked: (row.lock & LOCK_EDIT_BIT) !== 0,
    transparencyLocked: (row.lock & LOCK_TRANSPARENCY_BIT) !== 0,
    positionLocked: (row.lock & LOCK_POSITION_BIT) !== 0,
    imageLocked: (row.lock & LOCK_IMAGE_BIT) !== 0,
    lockRaw: row.lock,
    // CSP의 내부 함수처럼 비트 0만 본다(R0의 값은 0·1뿐이었다).
    clipToBelow: (row.clip & 1) !== 0,
    clipBase: parts.clipBase,
    outputAttribute: row.outputAttribute,
    folderFlags: row.folder,
    folderCollapsed: (row.folder & FOLDER_COLLAPSED_BITS) === FOLDER_COLLAPSED_BITS,
    fillReference: row.refer !== 0,
    opacity: Math.min(1, Math.max(0, clipLayerOpacityRaw(row, parts.timeline ?? undefined) / 256)),
    opacityRaw: row.opacity,
    compositeRaw: row.composite,
    compositeMode: clipCompositeModeId(row.composite),
    passThrough: parts.passThrough,
    placement: {
      layerOffsetX: row.offsetX,
      layerOffsetY: row.offsetY,
      renderOffsetX: row.renderOffsetX,
      renderOffsetY: row.renderOffsetY,
      maskOffsetX: row.maskOffsetX,
      maskOffsetY: row.maskOffsetY,
      maskRenderOffsetX: row.maskRenderOffsetX,
      maskRenderOffsetY: row.maskRenderOffsetY,
      drawToRenderOffscreenType: row.drawToRenderType,
    },
    drawColor: row.drawColor,
    drawColorEnabled: row.drawColorEnabled,
    drawSubColor: row.drawSubColor,
    previewColor: row.previewColor,
    expressionColor: row.expressionColor === null ? null : { ...row.expressionColor, mode: clipExpressionColorMode(row.expressionColor.index) },
    extent: outcome.extent,
    colorMode: outcome.colorMode,
    initialPixel: outcome.initialPixel,
    pixels: outcome.pixels,
    storedBlocks: outcome.storedBlocks,
    mask: outcome.mask,
    text: parts.text,
    vector: parts.vector,
    effectsAttached: row.effectsAttached,
    masksBeforeEffects: row.masksBeforeEffects,
    effects: parts.effects,
    adjustment: parts.adjustment,
    gradient: parts.gradient,
    material: parts.material,
  };
}
