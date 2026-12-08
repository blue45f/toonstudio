import { canonicalSitePath } from "@/shared/lib/site-route-authority";

export type JourneyStageNumber = 1 | 2 | 3 | 4 | 5;

export type PageJourneyAccentTone =
  | "creation"
  | "three-d"
  | "collab"
  | "market"
  | "support";

export interface CreatorJourneyStage {
  readonly stageNumber: JourneyStageNumber;
  readonly stepCode: "01" | "02" | "03" | "04" | "05";
  readonly stageId:
    | "start"
    | "create"
    | "collaborate"
    | "discover-market"
    | "support-account";
  readonly circleBadge: "①" | "②" | "③" | "④" | "⑤";
  readonly badgeKo: string;
  readonly badgeEn: string;
  readonly shortLabelKo: string;
  readonly shortLabelEn: string;
  readonly subtitleKo: string;
  readonly subtitleEn: string;
  readonly primaryHref: string;
  readonly accentTone: PageJourneyAccentTone;
}

export interface ShellPageJourneySummary {
  readonly stageNumber: JourneyStageNumber;
  readonly stageBadgeKo: string;
  readonly stageBadgeEn: string;
  readonly roleHeadlineKo: string;
  readonly roleHeadlineEn: string;
  readonly accentTone: PageJourneyAccentTone;
}

/**
 * ToonStudio 5단계 창작 여정 단일 정본(초기 셸 경량 공유 모듈).
 * 상세 42+ 라우트 안내(`page-role-journey-map.ts`)는 지연 로딩 표면에서만 불러와
 * 초기 critical precache 크기를 엄격히 유지한다.
 */
export const CREATOR_JOURNEY_STAGES: readonly CreatorJourneyStage[] = Object.freeze([
  {
    stageNumber: 1, stepCode: "01", stageId: "start", circleBadge: "①",
    badgeKo: "시작·홈", badgeEn: "Start & Home",
    shortLabelKo: "시작·홈", shortLabelEn: "Start & Home",
    subtitleKo: "작업 홈·새 작품 시작", subtitleEn: "Workspace home & new work",
    primaryHref: "/home", accentTone: "creation",
  },
  {
    stageNumber: 2, stepCode: "02", stageId: "create", circleBadge: "②",
    badgeKo: "작품 제작", badgeEn: "Studio & Create",
    shortLabelKo: "작품 제작", shortLabelEn: "Studio & Create",
    subtitleKo: "스튜디오·3D·AI·포토샵", subtitleEn: "Canvas, 3D, AI & layers",
    primaryHref: "/studio", accentTone: "three-d",
  },
  {
    stageNumber: 3, stepCode: "03", stageId: "collaborate", circleBadge: "③",
    badgeKo: "분업·협업", badgeEn: "Collaborate",
    shortLabelKo: "분업·협업", shortLabelEn: "Collaborate",
    subtitleKo: "제작 관리·팀·커뮤니티", subtitleEn: "Production, teams & community",
    primaryHref: "/production", accentTone: "collab",
  },
  {
    stageNumber: 4, stepCode: "04", stageId: "discover-market", circleBadge: "④",
    badgeKo: "작품 탐색·마켓", badgeEn: "Discover & Market",
    shortLabelKo: "작품 탐색·마켓", shortLabelEn: "Discover & Market",
    subtitleKo: "작품 찾기·소재 마켓·배움", subtitleEn: "Discover stories, market & learn",
    primaryHref: "/market", accentTone: "market",
  },
  {
    stageNumber: 5, stepCode: "05", stageId: "support-account", circleBadge: "⑤",
    badgeKo: "내 공간·보관·지원", badgeEn: "My Space & Support",
    shortLabelKo: "내 공간·지원", shortLabelEn: "My Space & Support",
    subtitleKo: "내 서재·계정·1:1 지원", subtitleEn: "My library, account & 1:1 support",
    primaryHref: "/studio/support", accentTone: "support",
  },
]);

const STAGE_BY_NUMBER: Readonly<Record<JourneyStageNumber, CreatorJourneyStage>> = {
  1: CREATOR_JOURNEY_STAGES[0]!,
  2: CREATOR_JOURNEY_STAGES[1]!,
  3: CREATOR_JOURNEY_STAGES[2]!,
  4: CREATOR_JOURNEY_STAGES[3]!,
  5: CREATOR_JOURNEY_STAGES[4]!,
};

type ShellRouteTuple = readonly [
  pattern: string,
  stageNumber: JourneyStageNumber,
  accentTone: PageJourneyAccentTone,
  exact?: true,
];

const SHELL_ROUTE_TUPLES: readonly ShellRouteTuple[] = [
  ["/", 1, "creation", true],
  ["/home", 1, "creation"],
  ["/create", 1, "creation", true],
  ["/studio/new", 1, "creation"],
  ["/studio/templates", 1, "creation"],
  ["/studio/import", 1, "creation"],
  ["/now", 1, "creation"],
  ["/studio", 2, "creation", true],
  ["/studio/comic", 2, "creation"],
  ["/studio/motion-webtoon", 2, "creation"],
  ["/studio/bg3d", 2, "three-d"],
  ["/studio/ai-lab", 2, "three-d"],
  ["/studio/ai-runtime", 2, "three-d"],
  ["/studio/generate", 2, "three-d"],
  ["/studio/character", 2, "three-d"],
  ["/studio/assets/characters", 2, "three-d"],
  ["/studio/assets", 2, "three-d"],
  ["/studio/publish", 2, "creation"],
  ["/studio/growth", 2, "creation"],
  ["/studio/present", 2, "creation"],
  ["/studio/jobs", 2, "three-d"],
  ["/studio/p/", 2, "creation"],
  ["/production", 3, "collab"],
  ["/studio/review", 3, "collab"],
  ["/studio/projects", 3, "collab"],
  ["/studio/share", 3, "collab"],
  ["/studio/space", 3, "collab"],
  ["/team", 3, "collab"],
  ["/collaborate", 3, "collab"],
  ["/community", 3, "collab"],
  ["/character-chat", 3, "collab"],
  ["/showcase", 3, "collab"],
  ["/reviews", 3, "collab"],
  ["/opportunities", 3, "collab"],
  ["/research/materials", 4, "market"],
  ["/market", 4, "market"],
  ["/hub", 4, "market"],
  ["/discover", 4, "market"],
  ["/cuts", 4, "market"],
  ["/explore", 4, "market"],
  ["/ranking", 4, "market"],
  ["/calendar", 4, "market"],
  ["/search", 4, "market"],
  ["/recommend", 4, "market"],
  ["/tags", 4, "market"],
  ["/authors", 4, "market"],
  ["/random", 4, "market"],
  ["/compare", 4, "market"],
  ["/news", 4, "market"],
  ["/title/", 4, "market"],
  ["/research", 4, "market"],
  ["/learn", 4, "market"],
  ["/guide", 4, "market"],
  ["/insights", 4, "market"],
  ["/about/technology", 4, "three-d"],
  ["/play", 4, "market"],
  ["/fortune", 4, "market"],
  ["/studio/support", 5, "support"],
  ["/support", 5, "support"],
  ["/creator-support", 5, "support"],
  ["/studio/versions", 5, "support"],
  ["/studio/ai-settings", 5, "support"],
  ["/settings/ai", 5, "support"],
  ["/help", 5, "support"],
  ["/pricing", 5, "support"],
  ["/membership", 5, "support"],
  ["/my", 5, "support"],
  ["/me", 5, "support"],
  ["/library", 5, "support"],
  ["/notifications", 5, "support"],
  ["/integrations", 5, "support"],
  ["/devices", 5, "support"],
  ["/watch", 5, "support"],
  ["/settings", 5, "support"],
  ["/sitemap", 5, "support"],
];

function normalizeShellPath(pathname: string): string {
  const withoutHash = pathname.split("#")[0] ?? "/";
  const withoutQuery = withoutHash.split("?")[0] ?? "/";
  const canonical = canonicalSitePath(withoutQuery || "/");
  return canonical.length > 1 && canonical.endsWith("/")
    ? canonical.slice(0, -1)
    : canonical;
}

/** 셸 헤더/LNB 전용 경량 여정 단계·톤 해석기(상세 42라우트 사전 미포함). */
export function resolveShellJourneySummary(pathname: string): ShellPageJourneySummary {
  const path = normalizeShellPath(pathname);
  let best: ShellRouteTuple | null = null;
  let bestLength = -1;

  for (const tuple of SHELL_ROUTE_TUPLES) {
    const [pattern, , , exact] = tuple;
    const matched = exact
      ? path === pattern
      : pattern.endsWith("/")
        ? path.startsWith(pattern)
        : path === pattern || path.startsWith(`${pattern}/`);
    if (matched && pattern.length > bestLength) {
      best = tuple;
      bestLength = pattern.length;
    }
  }

  const stageNumber: JourneyStageNumber = best ? best[1] : 1;
  const accentTone: PageJourneyAccentTone = best ? best[2] : "creation";
  const stage = STAGE_BY_NUMBER[stageNumber];
  return {
    stageNumber,
    stageBadgeKo: stage.badgeKo,
    stageBadgeEn: stage.badgeEn,
    roleHeadlineKo: stage.subtitleKo,
    roleHeadlineEn: stage.subtitleEn,
    accentTone,
  };
}

const TONE_PIGMENT: Readonly<Record<PageJourneyAccentTone, string>> = {
  creation: "oklch(0.64_0.16_28)",
  "three-d": "oklch(0.62_0.15_252)",
  collab: "oklch(0.62_0.14_302)",
  market: "oklch(0.62_0.14_156)",
  support: "oklch(0.66_0.14_72)",
};

/**
 * 단계 배지 클래스. 강조 토큰은 화면의 주 행동 한 곳에만 두고 여정 지표는 OKLCH 안료 띠를 쓴다.
 */
export function accentToneBadgeClasses(tone: PageJourneyAccentTone): string {
  const pigment = TONE_PIGMENT[tone];
  return `border-[color-mix(in_oklch,${pigment}_45%,var(--color-line))] bg-[color-mix(in_oklch,${pigment}_12%,var(--color-card))] text-fg-2`;
}

/**
 * 단계·다음 동선 칩 클래스(명시적 transition 속성 + 180ms 리프트 + 모션 감소 가드).
 * 단계마다 미세한 OKLCH 안료 점/경계 리듬으로 공정 흐름을 직관적으로 구분하고,
 * 현재 칩은 진한 중립 테두리(border-line-strong)와 올린 면을 유지한다.
 */
export function accentToneChipClasses(
  tone: PageJourneyAccentTone,
  active = false,
): string {
  const pigment = TONE_PIGMENT[tone];
  const base =
    "transition-[border-color,background-color,color,transform] duration-[180ms] ease-out motion-safe:hover:-translate-y-0.5 motion-reduce:transform-none motion-reduce:transition-none";
  return active
    ? `${base} border-line-strong border-b-2 border-b-[${pigment}] bg-[color-mix(in_oklch,${pigment}_10%,var(--color-raised))] text-fg`
    : `${base} border-line bg-card text-fg-2 hover:border-line-strong hover:bg-[color-mix(in_oklch,${pigment}_8%,var(--color-raised))] hover:text-fg`;
}
