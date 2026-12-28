import {
  BRANCHING_NARRATIVE_HOTSPOT_ACTIONS,
  BRANCHING_NARRATIVE_LIMITS,
  BRANCHING_NARRATIVE_MAX_BYTES,
  BRANCHING_NARRATIVE_SPREAD_MODES,
  BranchingNarrativeGraphSchema,
  computeBranchingNarrativeVersion,
  validateBranchingNarrativeGraph,
  type BranchingNarrativeGraph,
  type BranchingNarrativeHotspot,
  type BranchingNarrativeNode,
  type BranchingNarrativePictureBook,
  type BranchingNarrativeSpreadMode,
} from "@toonstudio/contracts/branching-narrative-graph";
import { z } from "zod";

import { PICTURE_BOOK_EPUB_COMPAT_NOTICE } from "../export/studio-book-layout-model";

export const PICTURE_BOOK_FORMAT = "toonstudio.picture-book";
export const PICTURE_BOOK_SCHEMA_VERSION = 1;
export const PICTURE_BOOK_COMPATIBILITY_NOTICE = PICTURE_BOOK_EPUB_COMPAT_NOTICE;

export const PICTURE_BOOK_COMPATIBILITY_MATRIX: ReadonlyArray<{
  readonly target: string;
  readonly textOverlay: string;
  readonly audio: string;
  readonly hotspotBranching: string;
}> = Object.freeze([
  {
    target: "인쇄용 PDF",
    textOverlay: "이미지 래스터/벡터 인쇄",
    audio: "미지원",
    hotspotBranching: "미지원",
  },
  {
    target: "표준 EPUB3",
    textOverlay: "접근성 XHTML 오버레이 지원",
    audio: "선택적 SMIL(지원 리더 한정)",
    hotspotBranching: "미지원(일반 뷰어 JS 차단)",
  },
  {
    target: "ToonStudio .tsbook / 웹 리더",
    textOverlay: "오버레이·자막 대체 텍스트 지원",
    audio: "첫 탭 이후 재생·음소거 토글",
    hotspotBranching: "탭 핫스팟·분기 이동 지원",
  },
]);

export const PictureBookAudioMediaTypeSchema = z.enum(["audio/mpeg", "audio/mp4"]);
export type PictureBookAudioMediaType = z.infer<typeof PictureBookAudioMediaTypeSchema>;

const SAFE_AUDIO_URL_PATTERN = /^(?:https:\/\/|\/(?!\/)|data:audio\/(?:mpeg|mp4);base64,)/iu;

export const PictureBookAudioAssetSchema = z
  .object({
    id: z.string().trim().min(1).max(BRANCHING_NARRATIVE_LIMITS.audioAssetIdLength),
    title: z.string().trim().min(1).max(80),
    mediaType: PictureBookAudioMediaTypeSchema,
    sourceUrl: z.string().trim().min(1).max(200_000).refine(
      (url) => SAFE_AUDIO_URL_PATTERN.test(url),
      "안전한 오디오 경로(https://, 단일 슬래시 상대 경로, data:audio/)만 사용할 수 있어요.",
    ),
    durationMs: z.number().int().min(0).max(BRANCHING_NARRATIVE_LIMITS.maxCueMs).optional(),
  })
  .strict();
export type PictureBookAudioAsset = z.infer<typeof PictureBookAudioAssetSchema>;

export const PictureBookHotspotActionSchema = z.enum(BRANCHING_NARRATIVE_HOTSPOT_ACTIONS);
export type PictureBookHotspotAction = z.infer<typeof PictureBookHotspotActionSchema>;

export const PictureBookHotspotSchema = z
  .object({
    id: z.string().trim().min(1).max(BRANCHING_NARRATIVE_LIMITS.idLength).regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/u),
    xPct: z.number().finite().min(0).max(100),
    yPct: z.number().finite().min(0).max(100),
    wPct: z.number().finite().gt(0).max(100),
    hPct: z.number().finite().gt(0).max(100),
    action: PictureBookHotspotActionSchema,
    sfxAudioId: z.string().trim().min(1).max(BRANCHING_NARRATIVE_LIMITS.audioAssetIdLength).optional(),
    /** 접근성·음소거 독자를 위한 자막 대체 텍스트(필수). */
    captionKo: z.string().trim().min(1, "모든 핫스팟에 자막 대체 텍스트를 입력해 주세요.").max(BRANCHING_NARRATIVE_LIMITS.captionKoLength),
    targetNodeId: z.string().trim().min(1).max(BRANCHING_NARRATIVE_LIMITS.idLength).optional(),
  })
  .strict()
  .superRefine((hs, ctx) => {
    if (hs.xPct + hs.wPct > 100.001 || hs.yPct + hs.hPct > 100.001) {
      ctx.addIssue({ code: "custom", message: "핫스팟 영역이 페이지 범위(0~100%)를 벗어났어요." });
    }
    if (hs.action === "play-sfx" && !hs.sfxAudioId) {
      ctx.addIssue({ code: "custom", message: "효과음 재생 핫스팟에는 오디오 ID가 필요해요." });
    }
    if (hs.action === "goto-node" && !hs.targetNodeId) {
      ctx.addIssue({ code: "custom", message: "페이지 이동 핫스팟에는 이동할 노드 ID가 필요해요." });
    }
  });
export type PictureBookHotspot = z.infer<typeof PictureBookHotspotSchema>;

export const PictureBookDocumentSchema = z
  .object({
    format: z.literal(PICTURE_BOOK_FORMAT),
    schemaVersion: z.literal(PICTURE_BOOK_SCHEMA_VERSION),
    title: z.string().trim().min(1).max(BRANCHING_NARRATIVE_LIMITS.graphTitleLength),
    author: z.string().trim().max(60).optional(),
    language: z.string().trim().min(2).max(16).default("ko"),
    trimPresetId: z.string().trim().min(1).max(48).default("square-210"),
    spreadMode: z.enum(BRANCHING_NARRATIVE_SPREAD_MODES).default("spread"),
    readingDirection: z.enum(["ltr", "rtl"]).default("ltr"),
    audioAssets: z.record(z.string().min(1), PictureBookAudioAssetSchema).default({}),
    graph: BranchingNarrativeGraphSchema,
  })
  .strict();
export type PictureBookDocument = z.infer<typeof PictureBookDocumentSchema>;

const utf8Encoder = new TextEncoder();

export function createDefaultPictureBookGraph(title = "새 인터랙티브 그림책"): BranchingNarrativeGraph {
  return {
    title,
    startNodeId: "page-1",
    cuts: [{ id: "cut-1", caption: "숲속 작은 문 앞에 섰어요. 문을 두드려 볼까요?" }],
    nodes: [
      {
        id: "page-1",
        kind: "start",
        title: "숲속 문 앞",
        cutIds: ["cut-1"],
        choices: [{ id: "go-end", label: "문 안으로 들어가기", targetNodeId: "page-2" }],
        pictureBook: {
          spreadMode: "spread",
          hotspots: [
            {
              id: "hs-door",
              xPct: 58,
              yPct: 32,
              wPct: 24,
              hPct: 32,
              action: "show-caption",
              captionKo: "나무 문고리에서 따뜻한 빛이 새어 나와요.",
            },
          ],
        },
      },
      {
        id: "page-2",
        kind: "ending",
        title: "따뜻한 다락방",
        cutIds: [],
        choices: [],
        pictureBook: { spreadMode: "spread", hotspots: [] },
      },
    ],
  };
}

/** 노드에서 그림책 메타데이터와 핫스팟을 통합 추출한다. 레거시 node.hotspots도 중복 없이 병합한다. */
export function extractNodePictureBook(node: BranchingNarrativeNode): BranchingNarrativePictureBook {
  const seen = new Set<string>();
  const merged: BranchingNarrativeHotspot[] = [];
  for (const hs of [...(node.pictureBook?.hotspots ?? []), ...(node.hotspots ?? [])]) {
    if (seen.has(hs.id)) continue;
    seen.add(hs.id);
    merged.push(hs);
  }
  return {
    spreadMode: node.pictureBook?.spreadMode ?? "spread",
    ...(node.pictureBook?.narrationAudioId ? { narrationAudioId: node.pictureBook.narrationAudioId } : {}),
    ...(node.pictureBook?.bgmLoop !== undefined ? { bgmLoop: node.pictureBook.bgmLoop } : {}),
    hotspots: merged,
  };
}

/** 노드의 pictureBook 필드를 갱신하면서 기존 graph의 다른 노드와 속성은 보존한다. */
export function updateNodePictureBookInGraph(
  graph: BranchingNarrativeGraph,
  nodeId: string,
  updater: (current: BranchingNarrativePictureBook) => BranchingNarrativePictureBook,
): BranchingNarrativeGraph {
  return {
    ...graph,
    nodes: graph.nodes.map((node) => {
      if (node.id !== nodeId) return node;
      const next = updater(extractNodePictureBook(node));
      return { ...node, pictureBook: next };
    }),
  };
}

export function setNodeSpreadMode(
  graph: BranchingNarrativeGraph,
  nodeId: string,
  spreadMode: BranchingNarrativeSpreadMode,
): BranchingNarrativeGraph {
  return updateNodePictureBookInGraph(graph, nodeId, (current) => ({ ...current, spreadMode }));
}

export function buildHotspotAccessibleLabel(
  hotspot: BranchingNarrativeHotspot,
  nodeTitleById?: ReadonlyMap<string, string>,
): string {
  const caption = hotspot.captionKo?.trim();
  if (caption) return caption;
  if (hotspot.action === "play-sfx") return `효과음 재생 (${hotspot.sfxAudioId ?? "오디오"})`;
  if (hotspot.action === "goto-node") {
    const targetTitle = hotspot.targetNodeId ? nodeTitleById?.get(hotspot.targetNodeId) : undefined;
    return `${targetTitle || hotspot.targetNodeId || "다음 페이지"}로 이동`;
  }
  return "설명 보기";
}

const ISSUE_LABEL_KO: Readonly<Record<string, string>> = Object.freeze({
  "hotspot-caption-missing": "자막 대체 텍스트를 입력해 주세요.",
  "hotspot-audio-missing": "효과음 오디오 ID를 입력해 주세요.",
  "hotspot-target-dangling": "이동할 페이지가 존재하지 않아요.",
  "hotspot-out-of-bounds": "핫스팟 영역이 페이지 범위(0~100%)를 벗어났어요.",
  "hotspot-id-invalid": "핫스팟 식별자 형식을 확인해 주세요.",
  "hotspot-id-duplicate": "같은 페이지 안에 중복된 핫스팟 ID가 있어요.",
});

export function validatePictureBookDocument(doc: PictureBookDocument): {
  readonly valid: boolean;
  readonly issues: readonly string[];
  readonly graphVersion: string;
} {
  const issues: string[] = [];
  const nodeIds = new Set(doc.graph.nodes.map((node) => node.id));
  for (const node of doc.graph.nodes) {
    const pb = extractNodePictureBook(node);
    for (const hs of pb.hotspots) {
      const parsed = PictureBookHotspotSchema.safeParse(hs);
      if (!parsed.success) {
        issues.push(`${node.title || node.id} · ${hs.id}: ${parsed.error.issues[0]?.message ?? "핫스팟 오류"}`);
      } else if (hs.action === "goto-node" && hs.targetNodeId && !nodeIds.has(hs.targetNodeId)) {
        issues.push(`${node.title || node.id} · ${hs.id}: 이동 대상 노드가 없어요.`);
      }
    }
  }
  const report = validateBranchingNarrativeGraph(doc.graph);
  for (const issue of report.issues) {
    if (issue.severity !== "error") continue;
    const friendly = ISSUE_LABEL_KO[issue.code];
    const message = friendly ?? `그래프 오류(${issue.code})`;
    const line = `${issue.nodeId ?? "그래프"}${issue.hotspotId ? ` · ${issue.hotspotId}` : ""}: ${message}`;
    if (!issues.some((existing) => existing.includes(message) && existing.includes(issue.hotspotId ?? ""))) {
      issues.push(line);
    }
  }
  return {
    valid: issues.length === 0,
    issues,
    graphVersion: computeBranchingNarrativeVersion(doc.graph),
  };
}

export function serializeTsbookJson(doc: PictureBookDocument): string {
  const parsed = PictureBookDocumentSchema.safeParse(doc);
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "그림책 문서 형식을 확인해 주세요.");
  }
  const check = validatePictureBookDocument(parsed.data);
  if (!check.valid) {
    throw new Error(check.issues[0] ?? "그림책 문서 검증을 통과하지 못했어요.");
  }
  const json = JSON.stringify(parsed.data, null, 2);
  if (utf8Encoder.encode(json).byteLength > BRANCHING_NARRATIVE_MAX_BYTES) {
    throw new Error("그림책 문서가 1 MiB 제한을 초과했어요.");
  }
  return json;
}

export function parseTsbookJson(
  raw: string,
): { readonly ok: true; readonly data: PictureBookDocument } | { readonly ok: false; readonly error: string; readonly issues: readonly string[] } {
  if (utf8Encoder.encode(raw).byteLength > BRANCHING_NARRATIVE_MAX_BYTES) {
    return { ok: false, error: "그림책 파일이 1 MiB 제한을 초과했어요.", issues: ["byte-limit"] };
  }
  let parsedRaw: unknown;
  try {
    parsedRaw = JSON.parse(raw);
  } catch {
    return { ok: false, error: "올바른 .tsbook JSON 형식이 아니에요.", issues: ["invalid-json"] };
  }
  const parsed = PictureBookDocumentSchema.safeParse(parsedRaw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.join(".") || "문서"}: ${issue.message}`);
    return { ok: false, error: issues[0] ?? "문서 구조를 확인해 주세요.", issues };
  }
  const check = validatePictureBookDocument(parsed.data);
  if (!check.valid) {
    return { ok: false, error: check.issues[0] ?? "문서 검증 오류가 있어요.", issues: check.issues };
  }
  return { ok: true, data: parsed.data };
}
