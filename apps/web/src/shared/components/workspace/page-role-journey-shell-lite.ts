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
    | "draw"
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
 * ToonStudio 단일 5단계 제작 여정 정본(초기 셸 경량 공유 모듈).
 * 01 기획·콘티 → 02 3D·소재·리서치 → 03 작화·채색·식자 → 04 검수·연재 협업 → 05 출고·독자 발견.
 */
export const CREATOR_JOURNEY_STAGES: readonly CreatorJourneyStage[] = Object.freeze([
  {
    stageNumber: 1, stepCode: "01", stageId: "start", circleBadge: "①",
    badgeKo: "기획·콘티", badgeEn: "Plan & Story",
    shortLabelKo: "기획·콘티", shortLabelEn: "Plan & Story",
    subtitleKo: "새 작품·스토리·콘티", subtitleEn: "New work, story & storyboard",
    primaryHref: "/create", accentTone: "support",
  },
  {
    stageNumber: 2, stepCode: "02", stageId: "create", circleBadge: "②",
    badgeKo: "3D·소재·리서치", badgeEn: "3D, Assets & Research",
    shortLabelKo: "3D·소재·리서치", shortLabelEn: "3D & Assets",
    subtitleKo: "3D 무대·소재 마켓·리서치", subtitleEn: "3D stage, assets & research",
    primaryHref: "/studio/assets", accentTone: "three-d",
  },
  {
    stageNumber: 3, stepCode: "03", stageId: "draw", circleBadge: "③",
    badgeKo: "작화·채색·식자", badgeEn: "Draw, Color & Letter",
    shortLabelKo: "작화·채색·식자", shortLabelEn: "Draw & Color",
    subtitleKo: "스튜디오 원고·채색·식자", subtitleEn: "Studio canvas, color & lettering",
    primaryHref: "/studio", accentTone: "creation",
  },
  {
    stageNumber: 4, stepCode: "04", stageId: "collaborate", circleBadge: "④",
    badgeKo: "검수·연재 협업", badgeEn: "Review & Collab",
    shortLabelKo: "검수·연재 협업", shortLabelEn: "Review & Collab",
    subtitleKo: "검수·팀·연재 관리·커뮤니티", subtitleEn: "Review, team, series & community",
    primaryHref: "/studio/review", accentTone: "collab",
  },
  {
    stageNumber: 5, stepCode: "05", stageId: "discover-market", circleBadge: "⑤",
    badgeKo: "출고·독자 발견", badgeEn: "Publish & Discover",
    shortLabelKo: "출고·독자 발견", shortLabelEn: "Publish & Discover",
    subtitleKo: "출고·독자 발견·내 공간", subtitleEn: "Export, discovery & my space",
    primaryHref: "/studio/publish", accentTone: "market",
  },
]);

const STAGE_BY_NUMBER: Readonly<Record<JourneyStageNumber, CreatorJourneyStage>> = {
  1: CREATOR_JOURNEY_STAGES[0]!,
  2: CREATOR_JOURNEY_STAGES[1]!,
  3: CREATOR_JOURNEY_STAGES[2]!,
  4: CREATOR_JOURNEY_STAGES[3]!,
  5: CREATOR_JOURNEY_STAGES[4]!,
};

type StageRouteGroup = readonly [
  stageNumber: JourneyStageNumber,
  accentTone: PageJourneyAccentTone,
  patterns: readonly string[],
  exact?: true,
];

const SHELL_ROUTE_GROUPS: readonly StageRouteGroup[] = [
  [1, "support", ["/", "/create"], true],
  [1, "support", ["/home", "/studio/new", "/studio/templates", "/studio/import", "/now", "/story-lab", "/studio/storyworld", "/studio/story-tools"]],
  [2, "three-d", ["/studio/bg3d", "/studio/3d", "/studio/poser", "/studio/character", "/studio/assets/characters", "/studio/assets", "/studio/lift3d", "/studio/ai-lab", "/studio/ai-runtime", "/studio/generate", "/studio/jobs", "/about/technology"]],
  [2, "market", ["/market", "/research/materials", "/research", "/learn", "/insights"]],
  [3, "creation", ["/studio"], true],
  [3, "creation", ["/studio/canvas", "/studio/comic", "/studio/easy-comic", "/studio/motion-webtoon", "/studio/p/"]],
  [4, "collab", ["/production", "/studio/review", "/studio/projects", "/studio/share", "/studio/space", "/team", "/collaborate", "/community", "/character-chat", "/showcase", "/reviews", "/opportunities"]],
  [5, "market", ["/studio/publish", "/publish", "/studio/growth", "/studio/present", "/discover", "/hub", "/cuts", "/explore", "/ranking", "/calendar", "/search", "/recommend", "/tags", "/authors", "/random", "/compare", "/news", "/title/", "/guide", "/play", "/fortune"]],
  [5, "support", ["/studio/support", "/support", "/creator-support", "/studio/versions", "/studio/ai-settings", "/settings/ai", "/help", "/pricing", "/membership", "/my", "/me", "/library", "/notifications", "/integrations", "/devices", "/watch", "/settings", "/sitemap"]],
];

function normalizeShellPath(pathname: string): string {
  const withoutQuery = (pathname.split("#")[0] ?? "/").split("?")[0] ?? "/";
  const canonical = canonicalSitePath(withoutQuery || "/");
  return canonical.length > 1 && canonical.endsWith("/") ? canonical.slice(0, -1) : canonical;
}

export function inWorkspaceArea(pathname: string, href: string): boolean {
  const path = normalizeShellPath(pathname);
  return path === href || path.startsWith(href + "/");
}

/** 셸 헤더/LNB 전용 경량 여정 단계·톤 해석기. */
export function resolveShellJourneySummary(pathname: string): ShellPageJourneySummary {
  const path = normalizeShellPath(pathname);
  let bestStage: JourneyStageNumber = 1;
  let bestTone: PageJourneyAccentTone = "support";
  let bestLength = -1;

  for (const [stageNumber, accentTone, patterns, exact] of SHELL_ROUTE_GROUPS) {
    for (const pattern of patterns) {
      const matched = exact
        ? path === pattern
        : pattern.endsWith("/")
          ? path.startsWith(pattern)
          : path === pattern || path.startsWith(`${pattern}/`);
      if (matched && pattern.length > bestLength) {
        bestStage = stageNumber;
        bestTone = accentTone;
        bestLength = pattern.length;
      }
    }
  }

  const stage = STAGE_BY_NUMBER[bestStage];
  return {
    stageNumber: bestStage,
    stageBadgeKo: stage.badgeKo,
    stageBadgeEn: stage.badgeEn,
    roleHeadlineKo: stage.subtitleKo,
    roleHeadlineEn: stage.subtitleEn,
    accentTone: bestTone,
  };
}

const TONE_PIGMENT: Readonly<Record<PageJourneyAccentTone, string>> = {
  creation: "var(--spectrum-pigment-draw)",
  "three-d": "var(--spectrum-pigment-3d)",
  collab: "var(--spectrum-pigment-collab)",
  market: "var(--spectrum-pigment-market)",
  support: "var(--spectrum-pigment-character)",
};

export function journeyTonePigment(tone: PageJourneyAccentTone): string {
  return TONE_PIGMENT[tone];
}

// Tailwind 빌드를 위해 완성된 정적 클래스 리터럴을 유지한다.
const TONE_PIGMENT_CLASS: Readonly<Record<PageJourneyAccentTone, string>> = {
  creation: "[--journey-pigment:var(--spectrum-pigment-draw)]",
  "three-d": "[--journey-pigment:var(--spectrum-pigment-3d)]",
  collab: "[--journey-pigment:var(--spectrum-pigment-collab)]",
  market: "[--journey-pigment:var(--spectrum-pigment-market)]",
  support: "[--journey-pigment:var(--spectrum-pigment-character)]",
};

export function accentToneBadgeClasses(tone: PageJourneyAccentTone): string {
  return `${TONE_PIGMENT_CLASS[tone]} border-[color-mix(in_oklch,var(--journey-pigment)_45%,var(--color-line))] bg-[color-mix(in_oklch,var(--journey-pigment)_12%,var(--color-card))] text-fg-2`;
}

export function accentToneChipClasses(tone: PageJourneyAccentTone, active = false): string {
  const base =
    "transition-[border-color,background-color,color,transform] duration-[180ms] ease-out motion-safe:hover:-translate-y-0.5 motion-reduce:transform-none motion-reduce:transition-none";
  return active
    ? `${base} ${TONE_PIGMENT_CLASS[tone]} border-line-strong border-b-2 border-b-[var(--journey-pigment)] bg-[color-mix(in_oklch,var(--journey-pigment)_10%,var(--color-raised))] text-fg`
    : `${base} ${TONE_PIGMENT_CLASS[tone]} border-line bg-card text-fg-2 hover:border-line-strong hover:bg-[color-mix(in_oklch,var(--journey-pigment)_8%,var(--color-raised))] hover:text-fg`;
}
