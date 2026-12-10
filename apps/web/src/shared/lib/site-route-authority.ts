// 이 파일은 import 가 없는 순수 모듈이다. scripts/ux-audit 의 측정 CLI 가 평범한 Node 로 직접 읽어 라우트 권위를
// 주석으로 붙이는데, Node 는 `@/` 별칭을 풀지 못한다(scripts/ux-audit/cli-args.test.mjs 가 import 0개를 지킨다).
// 그래서 shared/lib/trim-trailing-slashes.ts 와 같은 뒤→앞 한 번 훑기(정규식 제곱 시간 방지)를 여기에 둔다.
function trimTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value.charCodeAt(end - 1) === 47) end -= 1;
  return end === value.length ? value : value.slice(0, end);
}

export type SiteRouteProduct = "studio" | "spectrum" | "docs";
export type SiteRoutePurpose = "create" | "discover" | "learn" | "connect" | "manage" | "trust";
export type SiteRouteMaturity = "stable" | "beta" | "experimental";
export type SiteRouteAccess = "public" | "sign-in" | "project";
export type SiteRouteDevice = "responsive" | "desktop-first";
export type SiteRouteProjectContext = "none" | "optional" | "required";
export type SiteRouteTier = "core" | "ecosystem" | "labs";
export type SiteRouteAuthorityKind = "static" | "family";

export interface SiteRouteText {
  readonly ko: string;
  readonly en: string;
}

export interface SiteRouteAuthorityDefinition {
  readonly id: string;
  readonly kind: SiteRouteAuthorityKind;
  readonly pattern: string;
  readonly canonicalPath: string;
  readonly titleKey: string;
  readonly label: SiteRouteText;
  readonly description: SiteRouteText;
  readonly product: SiteRouteProduct;
  readonly purpose: SiteRoutePurpose;
  readonly maturity: SiteRouteMaturity;
  readonly access: SiteRouteAccess;
  readonly device: SiteRouteDevice;
  readonly projectContext: SiteRouteProjectContext;
  readonly tier: SiteRouteTier;
  readonly directory: boolean;
}

interface RouteDefinitionOptions {
  readonly id: string;
  readonly path: string;
  readonly titleKey: string;
  readonly label: SiteRouteText;
  readonly description: SiteRouteText;
  readonly purpose: SiteRoutePurpose;
  readonly access?: SiteRouteAccess;
  readonly projectContext?: SiteRouteProjectContext;
  readonly product?: SiteRouteProduct;
  readonly tier?: SiteRouteTier;
  readonly directory?: boolean;
  readonly kind?: SiteRouteAuthorityKind;
  readonly maturity?: SiteRouteMaturity;
  readonly device?: SiteRouteDevice;
}

const route = ({
  id,
  path,
  titleKey,
  label,
  description,
  purpose,
  access = "public",
  projectContext = "none",
  product = "studio",
  tier,
  directory = false,
  kind = "static",
  maturity = "stable",
  device = "responsive",
}: RouteDefinitionOptions): SiteRouteAuthorityDefinition => ({
  id,
  kind,
  pattern: path,
  canonicalPath: path,
  titleKey,
  label,
  description,
  product,
  purpose,
  maturity,
  access,
  device,
  projectContext,
  tier: tier ?? (
    maturity === "experimental"
      ? "labs"
      : product !== "studio" || purpose === "discover" || purpose === "learn" || purpose === "connect"
        ? "ecosystem"
        : "core"
  ),
  directory,
});

/** Historical URLs stay routable, but user-facing consumers emit canonical destinations. */
/**
 * 별칭 → 정식 경로. 리다이렉트만 하는 호환 주소(app/routes/groups/legacy.routes.tsx의
 * /new·/more·/tour·/principles·/story·/canvas)도 여기 등록해 머리글 현재 위치·시각 분류가
 * 목적지와 같은 문맥을 쓴다. legacy.routes.test.ts가 두 표의 목적지 일치를 검증한다.
 */
export const SITE_ROUTE_ALIASES = {
  "/ai": "/studio/ai-lab",
  "/asset-points": "/account/points",
  "/brush-lab": "/studio/assets/brushes/new",
  "/canvas": "/studio/canvas",
  "/challenges": "/showcase/challenges",
  "/character": "/studio/assets/characters/new",
  "/character-lab": "/studio/character",
  "/character-shaper": "/studio/assets/characters/new",
  "/create/challenges": "/showcase/challenges",
  "/create/promo": "/showcase/promo",
  "/creator-hub": "/studio",
  "/creator-hub/references": "/research/assets",
  "/creator-support": "/support-creators",
  "/login": "/auth/login",
  "/make": "/create",
  "/market/fit-lab": "/market/fit",
  "/marketplace": "/market",
  "/more": "/sitemap",
  "/music": "/studio/assets/audio",
  "/new": "/create",
  "/open-creation": "/research/open-creation",
  "/principles": "/about/principles",
  "/publishing": "/studio/publish",
  "/recipes": "/learn/recipes",
  "/research/character-3d": "/studio/character",
  "/research/story": "/story-lab",
  "/shaper": "/studio/assets/characters/new",
  "/signup": "/auth/signup",
  "/story": "/story-lab",
  "/studio/brush-lab": "/studio/assets/brushes/new",
  "/studio/character-lab": "/studio/character",
  "/studio/office": "/studio/space",
  "/studio/onboarding": "/onboarding/character",
  "/tour": "/product-tour",
} as const satisfies Readonly<Record<string, string>>;

export function canonicalSitePath(input: string): string {
  const pathname = input.split(/[?#]/u, 1)[0] || "/";
  const normalized = pathname !== "/" ? trimTrailingSlashes(pathname) || "/" : "/";
  return SITE_ROUTE_ALIASES[normalized as keyof typeof SITE_ROUTE_ALIASES] ?? normalized;
}

export const SITE_ROUTE_AUTHORITIES = Object.freeze([
  route({
    id: "studio-introduction",
    path: "/about/studio",
    titleKey: "route.about",
    label: { ko: "서비스 소개", en: "Studio introduction" },
    description: { ko: "제작 흐름과 기능을 살펴보는 공개 소개", en: "Explore the production workflow and tools" },
    purpose: "learn",
    tier: "ecosystem",
    directory: true,
  }),
  route({
    id: "studio-character-onboarding",
    path: "/onboarding/character",
    titleKey: "route.characterOnboarding",
    label: { ko: "캐릭터 선택", en: "Choose character" },
    description: { ko: "서비스와 가상스튜디오에서 사용할 내 캐릭터 선택", en: "Choose your identity for the service and virtual studio" },
    purpose: "create",
  }),
  // /home은 개인 공간이 아니라 "작업 홈"이다 (BLUEPRINT §1.2). 개인 정본 허브는 /my이며,
  // /home은 이어할 작업·오늘 할 일의 작업 대시보드로만 안내한다.
  route({
    id: "workspace-home", path: "/home", titleKey: "route.studio",
    label: { ko: "작업 홈", en: "Work home" },
    description: { ko: "이어할 작업과 오늘 할 일을 확인하는 작업 대시보드", en: "Work dashboard for resuming projects and checking today's tasks" },
    purpose: "create", projectContext: "optional", directory: true,
  }),
  route({
    id: "studio-personal-space",
    path: "/studio/space",
    titleKey: "route.studio",
    label: { ko: "내 가상스튜디오", en: "My virtual studio" },
    description: { ko: "직접 고른 캐릭터로 내 공간에 입장", en: "Enter your space with the character you chose" },
    purpose: "connect",
    tier: "ecosystem",
  }),
  route({
    id: "workspace-team", path: "/team", titleKey: "route.collaborate",
    label: { ko: "팀", en: "Team" },
    description: { ko: "멤버·권한과 모집·의뢰를 구분해 관리", en: "Manage members, permissions and recruitment" },
    purpose: "connect", projectContext: "optional", directory: true,
  }),
  route({
    id: "workspace-hub", path: "/hub", titleKey: "route.hub",
    label: { ko: "둘러보기", en: "Explore" },
    description: { ko: "공개 작품·소재·사람·배움 둘러보기", en: "Discover public work, materials, people and learning" },
    purpose: "discover", directory: true,
    tier: "ecosystem",
  }),
  route({
    id: "integration-center",
    path: "/settings/integrations",
    titleKey: "route.settingsIntegrations",
    label: { ko: "외부 연동", en: "Integrations" },
    description: { ko: "외부 계정·권한·실행 가능 상태 관리", en: "Manage external accounts, grants and executable state" },
    purpose: "manage",
    access: "sign-in",
    tier: "ecosystem",
    directory: true,
  }),
  route({
    id: "integration-api-key-hub",
    path: "/settings/api-keys",
    titleKey: "route.settingsApiKeys",
    label: { ko: "API 키 허브", en: "API key hub" },
    description: { ko: "외부 서비스 API 키 한곳 관리", en: "Manage external service API keys in one place" },
    purpose: "manage",
    access: "sign-in",
    tier: "ecosystem",
  }),
  route({
    id: "automation-hub",
    path: "/automation",
    titleKey: "route.production",
    label: { ko: "자동화", en: "Automation" },
    description: { ko: "제작 이벤트를 외부 작업과 안전하게 연결", en: "Connect production events to external actions safely" },
    purpose: "manage",
    access: "sign-in",
    projectContext: "optional",
    tier: "labs",
    directory: true,
  }),
  // 게시 2표면 역할 고정 (BLUEPRINT §1.2, S1-6): /publish는 작품 단위 연재 운영
  // 뷰이며 회차 게시의 정본이 아니다. 정본은 아래 studio-publish(/studio/publish)
  // 게시 명령 센터이고, 두 표면의 역할 한 줄·상호 링크는 publish-surface-guide가 맡는다.
  route({
    id: "publish-center",
    path: "/publish",
    titleKey: "route.serialCenter",
    label: { ko: "연재 센터", en: "Serialization center" },
    description: { ko: "연재 운영 뷰 — 내 작품의 연재 현황과 게시 패키지를 한곳에서 확인하고 준비", en: "Serialization operations view — check serialization status and prepare publication packages for your works in one place" },
    purpose: "create",
    access: "sign-in",
    projectContext: "optional",
    directory: true,
  }),
  route({
    id: "developer-platform",
    path: "/developers",
    titleKey: "route.about",
    label: { ko: "개발자", en: "Developers" },
    description: { ko: "REST API·Webhook·MCP 권한 계약", en: "REST API, webhook and MCP permission contracts" },
    purpose: "connect",
    tier: "labs",
    directory: true,
  }),
  // 캐릭터 앵커 연구실: Labs(experimental). 편집기 호스트에 연결하지 않는 독립 화면이라 프로젝트 문맥이 필요 없다.
  // 점수는 휴리스틱 참고 값이며 같은 캐릭터인지 판정하거나 일관성을 보장하지 않는다(docs/features/anchor-consistency.md).
  route({
    id: "studio-anchor-lab",
    path: "/studio/anchor-lab",
    titleKey: "route.anchorLab",
    label: { ko: "캐릭터 앵커 연구실", en: "Character anchor lab" },
    description: {
      ko: "정/반측 턴테이블 앵커 세트를 만들고 후보 이미지를 휴리스틱 참고 점수로 견주기",
      en: "Build front/side/back anchor sets and compare candidate images with a heuristic reference score",
    },
    purpose: "create",
    maturity: "experimental",
  }),
  route({
    id: "production",
    path: "/production",
    titleKey: "route.production",
    label: { ko: "제작 관리", en: "Production" },
    description: {
      ko: "기획·회차·일정·검수·계약을 한 흐름으로 관리",
      en: "Manage planning, episodes, schedules, review and agreements in one flow",
    },
    purpose: "manage",
    projectContext: "optional",
    directory: true,
  }),
  route({
    id: "production-projects",
    path: "/production/projects",
    titleKey: "route.production",
    label: { ko: "제작 프로젝트", en: "Production projects" },
    description: {
      ko: "제작 프로젝트를 찾아 운영 화면으로 이동",
      en: "Find a production project and open its operations workspace",
    },
    purpose: "manage",
    projectContext: "optional",
    directory: true,
  }),
  route({
    id: "production-project",
    path: "/production/projects/:projectId/*",
    titleKey: "route.production",
    label: { ko: "제작 프로젝트", en: "Production project" },
    description: {
      ko: "역할·일정·검수·권리 기준으로 프로젝트 운영",
      en: "Operate a project through roles, schedules, review and rights",
    },
    purpose: "manage",
    access: "project",
    projectContext: "required",
    kind: "family",
  }),
  route({
    id: "studio-home",
    path: "/studio",
    titleKey: "route.myWork",
    label: { ko: "내 작업", en: "My work" },
    description: {
      ko: "최근 작품·공유 작업·복구 항목을 한곳에서",
      en: "Recent projects, shared work and recovery in one place",
    },
    purpose: "manage",
    projectContext: "optional",
    directory: true,
  }),
  route({
    id: "studio-new",
    path: "/studio/new",
    titleKey: "route.studioNew",
    label: { ko: "새 작품", en: "New work" },
    description: {
      ko: "웹툰·컷툰·일러스트를 알맞은 작업공간에서 시작",
      en: "Start a webtoon, short comic or illustration in the right workspace",
    },
    purpose: "create",
    directory: true,
  }),
  route({
    id: "studio-import",
    path: "/studio/import",
    titleKey: "route.studioImport",
    label: { ko: "가져오기", en: "Import" },
    description: {
      ko: "작업 파일과 ToonStudio 프로젝트 패키지 가져오기",
      en: "Import working files and ToonStudio project packages",
    },
    purpose: "create",
  }),
  route({
    id: "studio-templates",
    path: "/studio/templates",
    titleKey: "route.studioTemplates",
    label: { ko: "템플릿", en: "Templates" },
    description: {
      ko: "작품 유형과 제작 흐름에 맞는 시작 형식 선택",
      en: "Choose a starting format for the work and production flow",
    },
    purpose: "create",
  }),
  route({
    id: "studio-assets",
    path: "/studio/assets",
    titleKey: "route.studioAssets",
    label: { ko: "작품 재료", en: "Assets" },
    description: {
      ko: "캐릭터·배경·브러시·오디오와 사용 권리를 함께 정리",
      en: "Organize characters, backgrounds, brushes, audio and usage rights",
    },
    purpose: "manage",
    projectContext: "optional",
    directory: true,
  }),
  route({
    id: "studio-character-new",
    path: "/studio/assets/characters/new",
    titleKey: "route.shaper",
    label: { ko: "캐릭터 만들기", en: "Create a character" },
    description: {
      ko: "캐릭터·표정·포즈와 3D 참고 제작",
      en: "Build characters, expressions, poses and 3D references",
    },
    purpose: "create",
    projectContext: "optional",
    directory: true,
  }),
  // 게시 정본 선언 (BLUEPRINT §1.2, S1-6): 회차 게시는 이 표면이 정본이다.
  // /publish(연재 센터)는 연재 운영 뷰로 역할이 고정되며 서로를 상호 링크한다.
  route({
    id: "studio-publish",
    path: "/studio/publish",
    titleKey: "route.studioPublish",
    label: { ko: "검수·내보내기", en: "Review & export" },
    description: {
      ko: "회차 게시의 정본 — 모바일 읽기 흐름과 플랫폼 규격을 확인하고 파일로 내보내기",
      en: "Canonical episode publishing — check mobile reading flow and platform requirements before export",
    },
    purpose: "create",
    access: "project",
    projectContext: "required",
    directory: true,
  }),
  // Labs(experimental): 핵심 제작 여정과 같은 위계로 노출하지 않는다. 사이트맵의 "실험·자료" 단계로만 찾을 수 있다.
  route({
    id: "studio-branching-cuttoon",
    path: "/studio/branching-cuttoon",
    titleKey: "route.branchingCuttoon",
    label: { ko: "분기형 컷툰 실험", en: "Branching cuttoon lab" },
    description: {
      ko: "독자가 선택지를 눌러 이야기가 갈라지는 컷툰을 만들고 미리 읽는 실험 도구",
      en: "Experimental tool to build and preview a cuttoon whose story branches by reader choices",
    },
    purpose: "create",
    maturity: "experimental",
    tier: "labs",
  }),
  route({
    id: "studio-project",
    path: "/studio/p/:projectId/*",
    titleKey: "route.studioProject",
    label: { ko: "Studio 프로젝트", en: "Studio project" },
    description: {
      ko: "프로젝트 파일·원고·검토·내보내기를 한 문맥에서 관리",
      en: "Manage project files, documents, review and export in one context",
    },
    purpose: "manage",
    access: "project",
    projectContext: "required",
    kind: "family",
  }),
  route({
    id: "studio-draft",
    path: "/studio/draft/:draftId",
    titleKey: "route.studioDraft",
    label: { ko: "임시 작업", en: "Draft" },
    description: {
      ko: "아직 정식 프로젝트로 저장하지 않은 로컬 작업",
      en: "A local work that has not been saved as a formal project yet",
    },
    purpose: "create",
    projectContext: "optional",
    kind: "family",
  }),
  route({
    id: "studio-work",
    path: "/studio/work/:workId/*",
    titleKey: "route.studio",
    label: { ko: "Studio 작업", en: "Studio work" },
    description: {
      ko: "저장된 원고와 제작 도구 열기",
      en: "Open a saved work and its production tools",
    },
    purpose: "create",
    access: "project",
    projectContext: "required",
    kind: "family",
  }),
] as const satisfies readonly SiteRouteAuthorityDefinition[]);

const AUTHORITY_BY_ID = new Map(SITE_ROUTE_AUTHORITIES.map((definition) => [definition.id, definition]));
const FAMILY_AUTHORITIES = SITE_ROUTE_AUTHORITIES
  .filter((definition) => definition.kind === "family")
  .sort((a, b) => b.pattern.length - a.pattern.length);

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

function routePatternExpression(pattern: string): RegExp {
  const segments = pattern.split("/").filter(Boolean);
  const source = segments.map((segment) => {
    if (segment === "*") return "(?:/.*)?";
    if (segment.startsWith(":")) return "/[^/]+";
    return `/${escapeRegExp(segment)}`;
  }).join("");
  return new RegExp(`^${source}/?$`, "u");
}

const FAMILY_MATCHERS = FAMILY_AUTHORITIES.map((definition) => ({
  definition,
  expression: routePatternExpression(definition.pattern),
}));

export function siteRouteAuthorityById(id: string): SiteRouteAuthorityDefinition | null {
  return AUTHORITY_BY_ID.get(id) ?? null;
}

export function resolveSiteRouteAuthority(input: string): SiteRouteAuthorityDefinition | null {
  const canonicalPath = canonicalSitePath(input);
  const exact = SITE_ROUTE_AUTHORITIES.find((definition) => (
    definition.kind === "static" && definition.pattern === canonicalPath
  ));
  if (exact) return exact;
  return FAMILY_MATCHERS.find(({ expression }) => expression.test(canonicalPath))?.definition ?? null;
}

export const SITE_PRIMARY_ROUTE_IDS = [
  "workspace-home",
  "workspace-team",
  "workspace-hub",
  "production",
  "studio-home",
  "studio-new",
  "studio-assets",
  "studio-publish",
] as const;

export type SitePrimaryRouteId = (typeof SITE_PRIMARY_ROUTE_IDS)[number];

export function primarySiteRouteAuthority(id: SitePrimaryRouteId): SiteRouteAuthorityDefinition {
  const definition = siteRouteAuthorityById(id);
  if (!definition) throw new Error(`Missing primary site route authority: ${id}`);
  return definition;
}
