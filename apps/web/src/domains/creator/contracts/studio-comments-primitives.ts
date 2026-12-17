import { z } from "zod";

/**
 * 스튜디오 댓글 문서의 원시 계약 — 저장 한도 상수, 재시도 안전 메시지 ID, 필드·작성자·앵커 스키마와
 * 앵커 정규 키를 소유한다. 스레드·답글·문서 스키마와 정규화·변경 연산은 상위 studio-comments.ts 가
 * 이 원시 계약 위에서 조립하며, 기존 소비자는 계속 studio-comments 경로로만 가져온다.
 */

export const STUDIO_COMMENTS_VERSION = 1 as const;
export const STUDIO_COMMENTS_MAX_THREADS = 200;
export const STUDIO_COMMENTS_MAX_REPLIES_PER_THREAD = 50;
export const STUDIO_COMMENTS_MAX_TOTAL_MESSAGES = 1_000;
export const STUDIO_COMMENTS_MAX_ID_LENGTH = 120;
// Team-comment API user names are bounded to the same 160-character contract.
export const STUDIO_COMMENTS_MAX_DISPLAY_NAME_LENGTH = 160;
export const STUDIO_COMMENTS_MAX_BODY_LENGTH = 4_000;
export const STUDIO_COMMENTS_MAX_MENTIONS = 20;

/**
 * Creates one retry-safe local message identifier that is also accepted as a team-comment
 * mutation id. Callers should keep the returned value for the whole submit/retry lifecycle.
 */
export function createStudioCommentMessageId(prefix: "comment" | "reply"): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return `${prefix}_${globalThis.crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

/** Prevents a late mutation receipt from closing a newer comment draft. */
export function studioCommentMutationReceiptOwnsDraft(
  currentMessageId: string | null | undefined,
  receiptMessageId: string
): boolean {
  return currentMessageId === receiptMessageId;
}

export const IdSchema = z.string().trim().min(1).max(STUDIO_COMMENTS_MAX_ID_LENGTH);
const DisplayNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(STUDIO_COMMENTS_MAX_DISPLAY_NAME_LENGTH);
export const BodySchema = z.string().trim().min(1).max(STUDIO_COMMENTS_MAX_BODY_LENGTH);

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCanonicalTimestamp(value: string): boolean {
  if (value.length > 40 || !Number.isFinite(Date.parse(value))) return false;
  try {
    return new Date(value).toISOString() === value;
  } catch {
    return false;
  }
}

export const TimestampSchema = z.string().refine(isCanonicalTimestamp, "UTC ISO timestamp required");

export const StudioCommentActorSchema = z
  .object({
    id: IdSchema.optional(),
    displayName: DisplayNameSchema,
  })
  .strict();

export type StudioCommentActor = z.infer<typeof StudioCommentActorSchema>;

const PageCommentAnchorSchema = z
  .object({
    type: z.literal("page"),
    pageId: IdSchema,
  })
  .strict();

const FrameCommentAnchorSchema = z
  .object({
    type: z.literal("frame"),
    pageId: IdSchema,
    frameId: IdSchema,
  })
  .strict();

const ElementCommentAnchorSchema = z
  .object({
    type: z.literal("element"),
    pageId: IdSchema,
    frameId: IdSchema.optional(),
    elementId: IdSchema,
  })
  .strict();

/** Figma식 자유 위치 핀 — 캔버스 논리 좌표를 0..1 로 정규화해 문서 크기와 무관하게 재투영한다. */
const PointCommentAnchorSchema = z
  .object({
    type: z.literal("point"),
    pageId: IdSchema,
    x: z.number().finite().min(0).max(1),
    y: z.number().finite().min(0).max(1),
  })
  .strict();

/**
 * 페이지 위 영역 댓글 — 드래그로 잡은 사각형을 0..1 정규화 좌표로 둔다.
 * 한 변이 0.01보다 작으면 영역이 아니라 핀(point)으로 본다. 서버 팀 댓글
 * 앵커 검사와 DB 제약이 같은 기준을 쓴다.
 */
export const STUDIO_COMMENT_REGION_MIN_SIZE = 0.01;
const RegionCommentAnchorSchema = z
  .object({
    type: z.literal("region"),
    pageId: IdSchema,
    x: z.number().finite().min(0).max(1),
    y: z.number().finite().min(0).max(1),
    width: z.number().finite().min(STUDIO_COMMENT_REGION_MIN_SIZE).max(1),
    height: z.number().finite().min(STUDIO_COMMENT_REGION_MIN_SIZE).max(1),
  })
  .strict()
  .superRefine((anchor, context) => {
    if (anchor.x + anchor.width > 1 || anchor.y + anchor.height > 1) {
      context.addIssue({
        code: "custom",
        message: "영역 댓글은 페이지 안에 있어야 해요.",
        path: ["width"],
      });
    }
  });

/**
 * 가져온 PDF의 원본 페이지를 가리키는 앵커 (cat7 T3 저장 통합, 2026-10-08).
 * 스튜디오 페이지가 아니라 파일 내용 지문(SHA-256)이 문서 스코프이고, 페이지 번호는
 * 원본 기준이라 워크벤치에서 재배열·삭제해도 따라 움직이지 않는다. 좌표는 선택 —
 * 둘 다 없으면 페이지 전체 앵커, 있으면 페이지 위 핀이다.
 */
const PdfPageCommentAnchorSchema = z
  .object({
    type: z.literal("pdf-page"),
    documentId: IdSchema,
    sourcePageIndex: z.number().int().min(0),
    x: z.number().finite().min(0).max(1).optional(),
    y: z.number().finite().min(0).max(1).optional(),
  })
  .strict();

/**
 * 비교 검수 이미지 위의 핀 (비교 검수 3단계, FLAGSHIP §5.5·§7).
 * 원고 페이지가 아니라 비교 소스 풀 항목(poolItemId)이 스코프이고, 좌표는 그 이미지의
 * 정규화 좌표다. pairedPoolItemId는 핀 작성 당시 마주 보던 상대 소스로,
 * 나중에 핀만 봐도 "무엇과 비교해 하는 말인지"를 재현하기 위해 함께 남긴다.
 */
const CompareImageCommentAnchorSchema = z
  .object({
    type: z.literal("compare-image"),
    poolItemId: IdSchema,
    x: z.number().finite().min(0).max(1),
    y: z.number().finite().min(0).max(1),
    pairedPoolItemId: IdSchema.optional(),
  })
  .strict();

export const StudioCommentAnchorSchema = z.discriminatedUnion("type", [
  PageCommentAnchorSchema,
  FrameCommentAnchorSchema,
  ElementCommentAnchorSchema,
  PointCommentAnchorSchema,
  RegionCommentAnchorSchema,
  PdfPageCommentAnchorSchema,
  CompareImageCommentAnchorSchema,
]);

export type StudioCommentAnchor = z.infer<typeof StudioCommentAnchorSchema>;

const STUDIO_COMMENT_POINT_KEY_DECIMALS = 4;

/**
 * Returns the one canonical identity used everywhere an anchor is grouped or compared.
 *
 * Point coordinates intentionally use the same four-decimal bucket as canvas pins. At the
 * largest practical Webtoon canvas this absorbs sub-pixel serialization noise without mutating
 * the persisted v1 coordinate. JSON tuples keep arbitrary user-generated IDs collision-safe,
 * and an element's optional frame remains part of its identity.
 */
export function canonicalStudioCommentAnchorKey(value: StudioCommentAnchor): string {
  const anchor = StudioCommentAnchorSchema.parse(value);
  if (anchor.type === "page") return JSON.stringify(["page", anchor.pageId]);
  if (anchor.type === "frame") {
    return JSON.stringify(["frame", anchor.pageId, anchor.frameId]);
  }
  if (anchor.type === "element") {
    // Studio element IDs are page-global. A legacy frameId is descriptive metadata, not a
    // second identity axis; treating it as identity would render duplicate pins for one element.
    return JSON.stringify(["element", anchor.pageId, anchor.elementId]);
  }
  if (anchor.type === "compare-image") {
    // 비교 핀도 point와 같은 네 자리 버킷을 쓴다. 풀 항목 id가 스코프이고,
    // 상대 소스(paired)는 맥락 재현용 메타데이터라 정체성에는 포함하지 않는다 —
    // 같은 자리의 핀은 비교 상대가 달라도 하나의 자리로 묶여야 하기 때문이다.
    return JSON.stringify([
      "compare-image",
      anchor.poolItemId,
      anchor.x.toFixed(STUDIO_COMMENT_POINT_KEY_DECIMALS),
      anchor.y.toFixed(STUDIO_COMMENT_POINT_KEY_DECIMALS),
    ]);
  }
  if (anchor.type === "region") {
    return JSON.stringify([
      "region",
      anchor.pageId,
      anchor.x.toFixed(STUDIO_COMMENT_POINT_KEY_DECIMALS),
      anchor.y.toFixed(STUDIO_COMMENT_POINT_KEY_DECIMALS),
      anchor.width.toFixed(STUDIO_COMMENT_POINT_KEY_DECIMALS),
      anchor.height.toFixed(STUDIO_COMMENT_POINT_KEY_DECIMALS),
    ]);
  }
  if (anchor.type === "pdf-page") {
    // Ported verbatim from the workbench's canonicalPdfPageAnchorKey so both key spaces stay
    // byte-identical: page-only anchors omit the coordinate pair entirely, and pins share the
    // point four-decimal bucket. The document fingerprint keeps PDFs collision-safe even when
    // two files share a page number.
    const base = ["pdf-page", anchor.documentId, anchor.sourcePageIndex];
    if (anchor.x === undefined || anchor.y === undefined) return JSON.stringify(base);
    return JSON.stringify([
      ...base,
      anchor.x.toFixed(STUDIO_COMMENT_POINT_KEY_DECIMALS),
      anchor.y.toFixed(STUDIO_COMMENT_POINT_KEY_DECIMALS),
    ]);
  }
  return JSON.stringify([
    "point",
    anchor.pageId,
    anchor.x.toFixed(STUDIO_COMMENT_POINT_KEY_DECIMALS),
    anchor.y.toFixed(STUDIO_COMMENT_POINT_KEY_DECIMALS),
  ]);
}

/**
 * 댓글이 가리키는 원고 대상 — 어느 버전의 어느 회차·컷 지적인지 고정한다.
 * 버전이 바뀌어도 댓글은 작성 당시 버전에 남는다. 없는 칸은 적지 않는다.
 */
export const StudioCommentTargetSchema = z
  .object({
    versionId: IdSchema.optional(),
    episodeId: IdSchema.optional(),
    cutId: IdSchema.optional(),
  })
  .strict()
  .refine(
    (target) => Boolean(target.versionId || target.episodeId || target.cutId),
    "댓글 대상은 버전·회차·컷 중 하나는 있어야 해요.",
  );
export type StudioCommentTarget = z.infer<typeof StudioCommentTargetSchema>;

/** 내부 댓글은 팀만, 외부 댓글은 게스트 검토자까지 본다. 기본값은 내부다. */
export const StudioCommentVisibilitySchema = z.enum(["internal", "external"]);
export type StudioCommentVisibility = z.infer<
  typeof StudioCommentVisibilitySchema
>;
export const STUDIO_COMMENT_VISIBILITY_LABELS: Readonly<
  Record<StudioCommentVisibility, string>
> = { internal: "내부", external: "외부" };

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/**
 * 캔버스 드래그를 댓글 앵커로 바꾼다. 좌표는 페이지 정규화(0..1)다.
 * 한 변이라도 최소 크기보다 작으면 영역이 아니라 시작점 핀으로 본다.
 */
export function studioCommentAnchorFromDrag(input: {
  readonly pageId: string;
  readonly start: { readonly x: number; readonly y: number };
  readonly end: { readonly x: number; readonly y: number };
}): Extract<StudioCommentAnchor, { type: "point" | "region" }> {
  const round4 = (value: number) => Math.round(value * 10_000) / 10_000;
  const x1 = round4(clamp01(input.start.x));
  const y1 = round4(clamp01(input.start.y));
  const x2 = round4(clamp01(input.end.x));
  const y2 = round4(clamp01(input.end.y));
  const width = Math.abs(x2 - x1);
  const height = Math.abs(y2 - y1);
  if (width < STUDIO_COMMENT_REGION_MIN_SIZE || height < STUDIO_COMMENT_REGION_MIN_SIZE) {
    return { type: "point", pageId: input.pageId, x: x1, y: y1 };
  }
  return {
    type: "region",
    pageId: input.pageId,
    x: Math.min(x1, x2),
    y: Math.min(y1, y2),
    width: round4(width),
    height: round4(height),
  };
}

/** 피드백 3요소 패킷(설명+영역+레퍼런스)의 레퍼런스 첨부 상한 — 스레드당 최대 4개. */
export const STUDIO_COMMENTS_MAX_REFERENCES_PER_THREAD = 4;
export const STUDIO_COMMENTS_MAX_REFERENCE_LABEL_LENGTH = 120;
export const STUDIO_COMMENTS_MAX_REFERENCE_URL_LENGTH = 2_048;

/**
 * 레퍼런스 첨부 출처. url=직접 링크, upload=업로드 이미지, reference-board=회차/개인
 * 레퍼런스 보드 항목, compare-pool=비교 검수 풀 항목. 보드·풀 출처는 sourceId로
 * 원본 항목과 연결돼 비교 검수 핀에서도 같은 레퍼런스를 따라갈 수 있다.
 */
export const StudioCommentReferenceSourceKindSchema = z.enum([
  "url", "upload", "reference-board", "compare-pool",
]);

export type StudioCommentReferenceSourceKind = z.infer<
  typeof StudioCommentReferenceSourceKindSchema
>;

/**
 * 피드백 레퍼런스 첨부 1건 — "어떻게 바꿔야 하는지"를 보여 주는 기준 이미지.
 * We-toon 실증(Ko et al., UIST '22): 텍스트 모호함과 부적절한 레퍼런스가 수정
 * 왕복 반복의 주원인이므로, 레퍼런스는 본문과 분리된 구조화 필드로 저장한다.
 */
export const StudioCommentReferenceSchema = z
  .object({
    id: IdSchema,
    label: z
      .string()
      .trim()
      .min(1)
      .max(STUDIO_COMMENTS_MAX_REFERENCE_LABEL_LENGTH),
    sourceKind: StudioCommentReferenceSourceKindSchema,
    sourceId: IdSchema.optional(),
    imageUrl: z
      .string()
      .trim()
      .min(1)
      .max(STUDIO_COMMENTS_MAX_REFERENCE_URL_LENGTH)
      .optional(),
  })
  .strict()
  .superRefine((reference, context) => {
    if (
      (reference.sourceKind === "reference-board" ||
        reference.sourceKind === "compare-pool") &&
      !reference.sourceId
    ) {
      context.addIssue({
        code: "custom",
        message: "board and compare-pool references require sourceId",
        path: ["sourceId"],
      });
    }
    if (
      (reference.sourceKind === "url" || reference.sourceKind === "upload") &&
      !reference.imageUrl
    ) {
      context.addIssue({
        code: "custom",
        message: "url and upload references require imageUrl",
        path: ["imageUrl"],
      });
    }
  });

export type StudioCommentReference = z.infer<typeof StudioCommentReferenceSchema>;
