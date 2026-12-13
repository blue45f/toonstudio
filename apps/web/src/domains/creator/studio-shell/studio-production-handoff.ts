import { studioProjectSectionHref } from "../studio-project-views";

import { WEBTOON_STAGES, type WebtoonStageId } from "@/shared/navigation/webtoon-stages";

/** 제작 단계는 소개와 같은 순서로 둔다. 사용자가 이동할 때만 이 탭에 복귀 위치를 기록한다. */
export type StudioProductionStageId =
  | "plan-conti"
  | "character-world"
  | "easy-stage-3d"
  | "team-review"
  | "series-management"
  | "main-studio"
  | "motion-dubbing"
  | "promo-cards"
  | "publish-release";

export interface StudioProductionStageSpec {
  readonly id: StudioProductionStageId;
  readonly stageKey: WebtoonStageId | null;
  readonly stepNumber: 1 | 2 | 3 | 4 | 5 | 6 | 7 | null;
  readonly titleKo: string;
  readonly titleEn: string;
  readonly shortKo: string;
  readonly shortEn: string;
  readonly summaryKo: string;
  readonly summaryEn: string;
  readonly primaryHref: string;
  readonly primaryLabelKo: string;
  readonly primaryLabelEn: string;
  readonly secondaryHref?: string;
  readonly secondaryLabelKo?: string;
  readonly secondaryLabelEn?: string;
  readonly tone: "draw" | "character" | "3d" | "collab" | "market";
}

export interface StudioProductionSessionContext {
  readonly activeStageId: StudioProductionStageId;
  readonly previousStageId: StudioProductionStageId | null;
  readonly returnHref: string | null;
  readonly projectId: string | null;
  readonly projectTitle: string | null;
  readonly ideaSummary: string | null;
  readonly cutCount: number | null;
  readonly updatedAtIso: string;
}

export const STUDIO_PRODUCTION_HANDOFF_STORAGE_KEY = "toonstudio:production-handoff-context";

export const STUDIO_PRODUCTION_HANDOFF_STAGES: readonly StudioProductionStageSpec[] = Object.freeze([
  {
    id: "plan-conti", stageKey: "plan", stepNumber: 1, tone: "character",
    titleKo: WEBTOON_STAGES.plan.ko, titleEn: WEBTOON_STAGES.plan.en,
    shortKo: WEBTOON_STAGES.plan.ko, shortEn: WEBTOON_STAGES.plan.en,
    summaryKo: "주인공과 첫 사건을 정해요.", summaryEn: "Choose a lead and an opening event.",
    primaryHref: WEBTOON_STAGES.plan.href, primaryLabelKo: "기획 워크시트 열기", primaryLabelEn: "Open planning worksheet",
    secondaryHref: "/create?intent=my-story", secondaryLabelKo: "내 이야기 쓰기", secondaryLabelEn: "Write my story",
  },
  {
    id: "character-world", stageKey: "world", stepNumber: 2, tone: "character",
    titleKo: WEBTOON_STAGES.world.ko, titleEn: WEBTOON_STAGES.world.en,
    shortKo: WEBTOON_STAGES.world.ko, shortEn: WEBTOON_STAGES.world.en,
    summaryKo: "인물의 외모와 배경을 정해요.", summaryEn: "Design your cast and setting.",
    primaryHref: WEBTOON_STAGES.world.href, primaryLabelKo: "캐릭터 만들기", primaryLabelEn: "Create a character",
    secondaryHref: "/studio/storyworld", secondaryLabelKo: "세계관", secondaryLabelEn: "Storyworld",
  },
  {
    id: "easy-stage-3d", stageKey: "script", stepNumber: 3, tone: "3d",
    titleKo: WEBTOON_STAGES.script.ko, titleEn: WEBTOON_STAGES.script.en,
    shortKo: WEBTOON_STAGES.script.ko, shortEn: WEBTOON_STAGES.script.en,
    summaryKo: "대사를 넣고 컷을 나눠요.", summaryEn: "Break the script into panels.",
    primaryHref: WEBTOON_STAGES.script.href, primaryLabelKo: "웹툰 편집기 열기", primaryLabelEn: "Open webtoon editor",
    secondaryHref: "/studio/easy-comic", secondaryLabelKo: "쉬운 웹툰", secondaryLabelEn: "Easy comic",
  },
  {
    id: "main-studio", stageKey: "art", stepNumber: 4, tone: "draw",
    titleKo: WEBTOON_STAGES.art.ko, titleEn: WEBTOON_STAGES.art.en,
    shortKo: WEBTOON_STAGES.art.ko, shortEn: WEBTOON_STAGES.art.en,
    summaryKo: "원고에 선과 색을 더해요.", summaryEn: "Ink and color your episode.",
    primaryHref: "/studio", primaryLabelKo: "내 작업 열기", primaryLabelEn: "Open my work",
    secondaryHref: "/studio/new", secondaryLabelKo: "새 원고 설정", secondaryLabelEn: "Set up a page",
  },
  {
    id: "team-review", stageKey: "review", stepNumber: 5, tone: "collab",
    titleKo: WEBTOON_STAGES.review.ko, titleEn: WEBTOON_STAGES.review.en,
    shortKo: WEBTOON_STAGES.review.ko, shortEn: WEBTOON_STAGES.review.en,
    summaryKo: "작업 홈에서 검수할 원고를 골라요.", summaryEn: "Choose a manuscript to review on Work home.",
    primaryHref: "/home", primaryLabelKo: "검수할 원고 선택", primaryLabelEn: "Choose a manuscript",
    secondaryHref: WEBTOON_STAGES.review.href, secondaryLabelKo: "검수 예시", secondaryLabelEn: "Sample review",
  },
  {
    id: "publish-release", stageKey: "save", stepNumber: 6, tone: "market",
    titleKo: WEBTOON_STAGES.save.ko, titleEn: WEBTOON_STAGES.save.en,
    shortKo: WEBTOON_STAGES.save.ko, shortEn: WEBTOON_STAGES.save.en,
    summaryKo: "휴대폰에서 읽을 길이와 파일 규격을 확인해요.", summaryEn: "Check the phone view and file format.",
    primaryHref: WEBTOON_STAGES.save.href, primaryLabelKo: "원고 파일로 받기", primaryLabelEn: "Download artwork",
    secondaryHref: "/publish", secondaryLabelKo: "게시 정보 파일", secondaryLabelEn: "Publication details",
  },
  {
    id: "series-management", stageKey: "release", stepNumber: 7, tone: "collab",
    titleKo: WEBTOON_STAGES.release.ko, titleEn: WEBTOON_STAGES.release.en,
    shortKo: WEBTOON_STAGES.release.ko, shortEn: WEBTOON_STAGES.release.en,
    summaryKo: "다음 화 마감과 담당자를 정해요.", summaryEn: "Set a deadline and assign the next episode.",
    primaryHref: WEBTOON_STAGES.release.href, primaryLabelKo: "연재 관리 열기", primaryLabelEn: "Manage series",
    secondaryHref: "/studio/growth", secondaryLabelKo: "독자 반응", secondaryLabelEn: "Reader insights",
  },
]);

/** 모션과 홍보는 별도로 선택한다. 원고를 마친 뒤 곧장 검수로 이동할 수 있다. */
export const STUDIO_PRODUCTION_OPTIONAL_TOOLS: readonly StudioProductionStageSpec[] = Object.freeze([
  {
    id: "motion-dubbing", stageKey: null, stepNumber: null, tone: "collab",
    titleKo: "모션·더빙", titleEn: "Motion & dubbing",
    shortKo: "모션·더빙", shortEn: "Motion & dubbing",
    summaryKo: "컷에 움직임과 목소리를 더해요.", summaryEn: "Animate panels and add voices.",
    primaryHref: "/studio/motion-webtoon", primaryLabelKo: "모션·더빙 열기", primaryLabelEn: "Open motion tools",
  },
  {
    id: "promo-cards", stageKey: null, stepNumber: null, tone: "market",
    titleKo: "예고편·홍보 이미지", titleEn: "Trailers & promo art",
    shortKo: "예고편", shortEn: "Trailers",
    summaryKo: "작품을 소개할 예고편과 이미지를 만들어요.", summaryEn: "Prepare a trailer and artwork for your series.",
    primaryHref: "/showcase/promo", primaryLabelKo: "예고편 만들기", primaryLabelEn: "Make a trailer",
  },
]);

const STAGE_BY_ID: ReadonlyMap<StudioProductionStageId, StudioProductionStageSpec> = new Map(
  [...STUDIO_PRODUCTION_HANDOFF_STAGES, ...STUDIO_PRODUCTION_OPTIONAL_TOOLS].map((stage) => [stage.id, stage] as const),
);

let memoryContext: StudioProductionSessionContext | null = null;

function defaultSessionStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function sanitizeSafeInternalHref(href: string | null | undefined): string | null {
  if (!href || typeof href !== "string") return null;
  const trimmed = href.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) return null;
  try {
    const base = "https://toonstudio.invalid";
    const parsed = new URL(trimmed, base);
    if (parsed.origin !== base || parsed.pathname.startsWith("//")) return null;
    // 복귀 주소에는 작품 설정 원문이나 예전 화면의 임의 검색값을 옮기지 않는다.
    const keep = new URLSearchParams();
    for (const key of ["intent", "from", "section", "view", "fromStage"]) {
      const value = parsed.searchParams.get(key);
      if (value && /^[a-z0-9_-]{1,48}$/iu.test(value)) keep.set(key, value);
    }
    const hash = /^#[a-z0-9_-]{1,64}$/iu.test(parsed.hash) ? parsed.hash : "";
    return parsed.pathname + (keep.size ? "?" + keep.toString() : "") + hash;
  } catch {
    return null;
  }
}

function sanitizeOptionalText(value: string | null | undefined, maxLen = 140): string | null {
  if (!value || typeof value !== "string") return null;
  const clean = value.replace(/\s+/gu, " ").trim();
  return clean.length > 0 ? clean.slice(0, maxLen) : null;
}

export function getProductionStageSpec(stageId: StudioProductionStageId): StudioProductionStageSpec {
  return STAGE_BY_ID.get(stageId) ?? STUDIO_PRODUCTION_HANDOFF_STAGES[0]!;
}

export function getNextProductionStage(stageId: StudioProductionStageId): StudioProductionStageSpec | null {
  const idx = STUDIO_PRODUCTION_HANDOFF_STAGES.findIndex((s) => s.id === stageId);
  return idx >= 0 && idx < STUDIO_PRODUCTION_HANDOFF_STAGES.length - 1
    ? STUDIO_PRODUCTION_HANDOFF_STAGES[idx + 1] ?? null
    : null;
}

export function getPreviousProductionStage(stageId: StudioProductionStageId): StudioProductionStageSpec | null {
  const idx = STUDIO_PRODUCTION_HANDOFF_STAGES.findIndex((s) => s.id === stageId);
  return idx > 0 ? STUDIO_PRODUCTION_HANDOFF_STAGES[idx - 1] ?? null : null;
}

export function inferProductionStageFromPath(pathname: string, _search = ""): StudioProductionStageId {
  const matches = (base: string) => pathname === base || pathname.startsWith(base + "/");
  if (matches("/create") || matches("/story-lab")) return "plan-conti";
  if (matches("/studio/storyworld") || matches("/studio/assets/characters")) return "character-world";
  if (["/studio/easy-comic", "/studio/bg3d", "/studio/poser", "/studio/comic"].some(matches)) return "easy-stage-3d";
  if (matches("/studio/motion-webtoon")) return "motion-dubbing";
  if (matches("/showcase/promo")) return "promo-cards";
  if (matches("/home") || /^\/(?:production\/projects|studio\/p)\/[^/]+\/review(?:\/|$)/u.test(pathname)) return "team-review";
  if (matches("/studio/publish") || matches("/publish") || /^\/studio\/p\/[^/]+\/export(?:\/|$)/u.test(pathname)) return "publish-release";
  if (matches("/production") || matches("/studio/growth")) return "series-management";
  return "main-studio";
}

export function buildProductionStageHref(
  stageId: StudioProductionStageId,
  context?: Partial<StudioProductionSessionContext> | null,
  options?: { readonly useSecondary?: boolean },
): string {
  const spec = getProductionStageSpec(stageId);
  const rawHref = options?.useSecondary && spec.secondaryHref ? spec.secondaryHref : spec.primaryHref;
  // 작업 중인 개인 작품이 명확하면 그 작품의 검수함과 파일 규격 확인 화면으로 이어 간다.
  if (!options?.useSecondary && context?.projectId && (stageId === "team-review" || stageId === "publish-release")) {
    try {
      return stageId === "team-review"
        ? studioProjectSectionHref(context.projectId, "review", "inbox")
        : studioProjectSectionHref(context.projectId, "export", "preflight");
    } catch {
      // 손상된 식별자를 고치거나 잘라서 다른 작품을 열지 않는다.
      return rawHref;
    }
  }
  const hashIndex = rawHref.indexOf("#");
  const hash = hashIndex >= 0 ? rawHref.slice(hashIndex) : "";
  const withoutHash = hashIndex >= 0 ? rawHref.slice(0, hashIndex) : rawHref;
  const qIndex = withoutHash.indexOf("?");
  const pathname = qIndex >= 0 ? withoutHash.slice(0, qIndex) : withoutHash;
  const params = new URLSearchParams(qIndex >= 0 ? withoutHash.slice(qIndex + 1) : "");

  const projectId = sanitizeOptionalText(context?.projectId, 80);
  // 개인 문서의 식별자를 공개 예시나 연재 팀 주소에 보내지 않는다.
  // 새 원고와 기획 화면도 현재 작품 정보를 덧붙이지 않고 연다.
  const linkedTool = ["/studio", "/studio/comic", "/studio/easy-comic", "/studio/bg3d",
    "/studio/motion-webtoon", "/showcase/promo"].includes(pathname);
  if (projectId && linkedTool) {
    params.set("projectId", projectId);
    const fromStage = context?.activeStageId;
    if (fromStage && fromStage !== stageId) params.set("fromStage", fromStage);
  }
  const serialized = params.toString();
  return `${pathname}${serialized ? `?${serialized}` : ""}${hash}`;
}

export function readProductionHandoffContext(
  storage: Pick<Storage, "getItem"> | null = defaultSessionStorage(),
): StudioProductionSessionContext | null {
  try {
    const raw = storage?.getItem(STUDIO_PRODUCTION_HANDOFF_STORAGE_KEY);
    if (!raw) return memoryContext;
    const parsed = JSON.parse(raw) as Partial<StudioProductionSessionContext> | null;
    if (!parsed || typeof parsed !== "object" || !parsed.activeStageId || !STAGE_BY_ID.has(parsed.activeStageId)) {
      return memoryContext;
    }
    const normalized: StudioProductionSessionContext = {
      activeStageId: parsed.activeStageId,
      previousStageId: parsed.previousStageId && STAGE_BY_ID.has(parsed.previousStageId) ? parsed.previousStageId : null,
      returnHref: sanitizeSafeInternalHref(parsed.returnHref),
      projectId: sanitizeOptionalText(parsed.projectId, 80),
      // 예전 탭에 남은 원고 정보로 현재 작품을 대신하지 않는다.
      projectTitle: null,
      ideaSummary: null,
      cutCount: null,
      updatedAtIso: typeof parsed.updatedAtIso === "string" ? parsed.updatedAtIso : new Date().toISOString(),
    };
    memoryContext = normalized;
    return normalized;
  } catch {
    return memoryContext;
  }
}

export function writeProductionHandoffContext(
  context: StudioProductionSessionContext,
  storage: Pick<Storage, "setItem"> | null = defaultSessionStorage(),
): StudioProductionSessionContext {
  const position = {
    activeStageId: context.activeStageId,
    previousStageId: context.previousStageId,
    returnHref: sanitizeSafeInternalHref(context.returnHref),
    projectId: sanitizeOptionalText(context.projectId, 80),
    updatedAtIso: context.updatedAtIso,
  };
  memoryContext = { ...position, projectTitle: null, ideaSummary: null, cutCount: null };
  try {
    storage?.setItem(STUDIO_PRODUCTION_HANDOFF_STORAGE_KEY, JSON.stringify(position));
  } catch {
    // 탭에 남길 수 없다면 지금 열린 화면에서만 복귀 위치를 기억한다.
  }
  return context;
}

export function recordProductionStageJump(
  input: {
    readonly fromStageId: StudioProductionStageId;
    readonly toStageId: StudioProductionStageId;
    readonly returnHref?: string | null;
    readonly projectId?: string | null;
    readonly projectTitle?: string | null;
    readonly ideaSummary?: string | null;
    readonly cutCount?: number | null;
  },
  storage: Pick<Storage, "getItem" | "setItem"> | null = defaultSessionStorage(),
): StudioProductionSessionContext {
  const previous = readProductionHandoffContext(storage);
  const nextProjectId = sanitizeOptionalText(input.projectId, 80);
  const existing = previous?.activeStageId === input.fromStageId &&
    input.projectId === undefined ? previous : null;
  const fromSpec = getProductionStageSpec(input.fromStageId);
  return writeProductionHandoffContext(
    {
      activeStageId: input.toStageId,
      previousStageId: input.fromStageId,
      returnHref: sanitizeSafeInternalHref(input.returnHref) ?? fromSpec.primaryHref,
      projectId: nextProjectId ?? existing?.projectId ?? null,
      projectTitle: sanitizeOptionalText(input.projectTitle, 100),
      ideaSummary: sanitizeOptionalText(input.ideaSummary, 160),
      cutCount: typeof input.cutCount === "number" && Number.isFinite(input.cutCount) ? input.cutCount : null,
      updatedAtIso: new Date().toISOString(),
    },
    storage,
  );
}

export function clearProductionHandoffContext(
  storage: Pick<Storage, "removeItem"> | null = defaultSessionStorage(),
): void {
  memoryContext = null;
  try {
    storage?.removeItem(STUDIO_PRODUCTION_HANDOFF_STORAGE_KEY);
  } catch {
    // 무시
  }
}
