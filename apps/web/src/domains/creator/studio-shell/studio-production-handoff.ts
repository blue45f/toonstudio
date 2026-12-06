/**
 * 전 공정 6단계 원클릭 동선 및 세션 콘텍스트 인계 순수/브리지 모듈.
 *
 * - 1. 기획·콘티(/create?intent=my-story) → 2. 쉬운 컷·3D 무대(/studio/easy-comic · /studio/bg3d)
 *   → 3. 본편 작화(/studio) → 4. 모션·더빙(/studio/motion-webtoon)
 *   → 5. 홍보·카드뉴스(/showcase/promo) → 6. 연재 발행(/studio/publish)
 * - 마운트/렌더 시 브라우저 저장소에 절대 쓰지 않고, 사용자의 명시적 단계 이동 시에만
 *   sessionStorage(및 인메모리 미러)에 현재 세션 콘텍스트와 1클릭 복귀 경로를 기록한다.
 */

export type StudioProductionStageId =
  | "plan-conti"
  | "easy-stage-3d"
  | "main-studio"
  | "motion-dubbing"
  | "promo-cards"
  | "publish-release";

export interface StudioProductionStageSpec {
  readonly id: StudioProductionStageId;
  readonly stepNumber: 1 | 2 | 3 | 4 | 5 | 6;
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
    id: "plan-conti", stepNumber: 1, tone: "character",
    titleKo: "1. 기획·콘티", titleEn: "1. Plan & Storyboard",
    shortKo: "기획·콘티", shortEn: "Plan & Board",
    summaryKo: "이야기 질문과 한 줄 콘티로 컷·대사 골격을 잡아요",
    summaryEn: "Shape story beats and panel dialogue from one line",
    primaryHref: "/create?intent=my-story", primaryLabelKo: "기획·콘티 열기", primaryLabelEn: "Open Plan & Board",
    secondaryHref: "/create#ai-composer", secondaryLabelKo: "한 줄 콘티", secondaryLabelEn: "1-Line Board",
  },
  {
    id: "easy-stage-3d", stepNumber: 2, tone: "3d",
    titleKo: "2. 쉬운 컷·3D 무대", titleEn: "2. Easy Cuts & 3D",
    shortKo: "쉬운 컷·3D", shortEn: "Easy & 3D",
    summaryKo: "쉬운 컷 조립이나 3D 배경·소품 무대로 구도를 잡아요",
    summaryEn: "Assemble quick panels or stage 3D sets and props",
    primaryHref: "/studio/easy-comic", primaryLabelKo: "쉬운 컷 열기", primaryLabelEn: "Open Easy Cuts",
    secondaryHref: "/studio/bg3d", secondaryLabelKo: "3D 무대", secondaryLabelEn: "3D Stage",
  },
  {
    id: "main-studio", stepNumber: 3, tone: "draw",
    titleKo: "3. 본편 작화", titleEn: "3. Main Drawing",
    shortKo: "본편 작화", shortEn: "Main Studio",
    summaryKo: "브러시·레이어·필터가 갖춰진 본편 작업실에서 그려요",
    summaryEn: "Draw full episodes with brushes, layers, and filters",
    primaryHref: "/studio", primaryLabelKo: "본편 작업실", primaryLabelEn: "Open Studio",
    secondaryHref: "/studio/comic", secondaryLabelKo: "컷툰 캔버스", secondaryLabelEn: "Comic Canvas",
  },
  {
    id: "motion-dubbing", stepNumber: 4, tone: "collab",
    titleKo: "4. 모션·더빙", titleEn: "4. Motion & Dubbing",
    shortKo: "모션·더빙", shortEn: "Motion & Dub",
    summaryKo: "컷 움직임과 다국어 더빙·효과음을 더해 영상으로 엮어요",
    summaryEn: "Animate panels with multilingual voice and audio cues",
    primaryHref: "/studio/motion-webtoon", primaryLabelKo: "모션·더빙 열기", primaryLabelEn: "Open Motion",
  },
  {
    id: "promo-cards", stepNumber: 5, tone: "market",
    titleKo: "5. 홍보·카드뉴스", titleEn: "5. Promo & Cards",
    shortKo: "홍보·카드", shortEn: "Promo Cards",
    summaryKo: "런칭 카드뉴스와 예고편 에셋을 한 번에 준비해요",
    summaryEn: "Generate launch card news and trailer promos",
    primaryHref: "/showcase/promo", primaryLabelKo: "홍보·카드뉴스", primaryLabelEn: "Open Promo",
  },
  {
    id: "publish-release", stepNumber: 6, tone: "market",
    titleKo: "6. 연재 발행", titleEn: "6. Episode Publish",
    shortKo: "연재 발행", shortEn: "Publish",
    summaryKo: "회차 검수·권리 확인 후 발행용 산출물을 점검해요",
    summaryEn: "Verify episode rights, quality, and release settings",
    primaryHref: "/studio/publish", primaryLabelKo: "연재 발행 열기", primaryLabelEn: "Open Publish",
  },
]);

const STAGE_BY_ID: ReadonlyMap<StudioProductionStageId, StudioProductionStageSpec> = new Map(
  STUDIO_PRODUCTION_HANDOFF_STAGES.map((stage) => [stage.id, stage]),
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
  return trimmed.startsWith("/") && !trimmed.startsWith("//") ? trimmed.slice(0, 320) : null;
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
  if (pathname.startsWith("/create") || pathname.startsWith("/story-lab")) return "plan-conti";
  if (pathname.startsWith("/studio/easy-comic") || pathname.startsWith("/studio/bg3d") || pathname.startsWith("/studio/poser")) {
    return "easy-stage-3d";
  }
  if (pathname.startsWith("/studio/motion-webtoon")) return "motion-dubbing";
  if (pathname.startsWith("/showcase/promo")) return "promo-cards";
  if (pathname.startsWith("/studio/publish")) return "publish-release";
  return "main-studio";
}

export function buildProductionStageHref(
  stageId: StudioProductionStageId,
  context?: Partial<StudioProductionSessionContext> | null,
  options?: { readonly useSecondary?: boolean },
): string {
  const spec = getProductionStageSpec(stageId);
  const rawHref = options?.useSecondary && spec.secondaryHref ? spec.secondaryHref : spec.primaryHref;
  const hashIndex = rawHref.indexOf("#");
  const hash = hashIndex >= 0 ? rawHref.slice(hashIndex) : "";
  const withoutHash = hashIndex >= 0 ? rawHref.slice(0, hashIndex) : rawHref;
  const qIndex = withoutHash.indexOf("?");
  const pathname = qIndex >= 0 ? withoutHash.slice(0, qIndex) : withoutHash;
  const params = new URLSearchParams(qIndex >= 0 ? withoutHash.slice(qIndex + 1) : "");

  const projectId = sanitizeOptionalText(context?.projectId, 80);
  const ideaSummary = sanitizeOptionalText(context?.ideaSummary, 160);
  const fromStage = context?.activeStageId;
  if (projectId && stageId !== "plan-conti" && !params.has("projectId")) params.set("projectId", projectId);
  if (ideaSummary && stageId === "plan-conti" && !params.has("idea")) params.set("idea", ideaSummary);
  if (fromStage && fromStage !== stageId && !params.has("fromStage")) params.set("fromStage", fromStage);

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
      projectTitle: sanitizeOptionalText(parsed.projectTitle, 100),
      ideaSummary: sanitizeOptionalText(parsed.ideaSummary, 160),
      cutCount: typeof parsed.cutCount === "number" && Number.isFinite(parsed.cutCount) ? parsed.cutCount : null,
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
  memoryContext = context;
  try {
    storage?.setItem(STUDIO_PRODUCTION_HANDOFF_STORAGE_KEY, JSON.stringify(context));
  } catch {
    // 저장소 쓰기가 제한되어도 인메모리 세션 콘텍스트는 유지한다.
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
  const existing = readProductionHandoffContext(storage);
  const fromSpec = getProductionStageSpec(input.fromStageId);
  return writeProductionHandoffContext(
    {
      activeStageId: input.toStageId,
      previousStageId: input.fromStageId,
      returnHref: sanitizeSafeInternalHref(input.returnHref) ?? fromSpec.primaryHref,
      projectId: sanitizeOptionalText(input.projectId, 80) ?? existing?.projectId ?? null,
      projectTitle: sanitizeOptionalText(input.projectTitle, 100) ?? existing?.projectTitle ?? null,
      ideaSummary: sanitizeOptionalText(input.ideaSummary, 160) ?? existing?.ideaSummary ?? null,
      cutCount: typeof input.cutCount === "number" && Number.isFinite(input.cutCount) ? input.cutCount : existing?.cutCount ?? null,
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
