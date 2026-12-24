/** Own API routing shared by the early gate and the deferred request classifier.
 * Exact outside routes avoid blocking unrelated storage, payments or administration
 * just because a path happens to contain words such as generate or retry. */
/** 이 아래의 쓰기 길은 표에 «open»으로 적힌 것만 꺼져 있을 때 지나간다. */
export const GENERATIVE_API_PREFIXES = ["/studio-ai", "/studio/ai", "/studio-music", "/creator-intelligence"] as const;

export const GENERATIVE_API_OUTSIDE_ROUTES = [
  "POST /creator/assets/generate",
  "POST /creator/marketplace/resources/recommendations",
  "POST /customer-support/ai-chat",
  "POST /support/conversations/:id/retry",
] as const;

export const GENERATIVE_API_OPEN_ROUTES = [
  // 원고와 작업 기록 저장
  "POST /studio-ai/comic-director/sessions",
  "PATCH /studio-ai/comic-director/sessions/:id",
  "POST /studio-ai/comic-director/sessions/:id/visual-bible",
  "POST /studio-ai/comic-director/sessions/:id/jobs",
  "PATCH /studio-ai/comic-director/sessions/:id/jobs/:jobId",
  "POST /studio-ai/comic-director/sessions/:id/artifacts",
  "POST /studio-ai/comic-director/sessions/:id/approval",
  "PUT /studio-ai/scenario-node/projects/:id",
  "POST /studio-ai/scenario-node/parse",
  // 이미 접수한 작업의 확인, 내려받기, 취소
  "POST /studio-ai/motion/artifacts/:id",
  "POST /studio-ai/3d/jobs/:id/advance",
  "POST /studio-ai/3d/jobs/:id/cancel",
  "POST /studio-ai/media/jobs/:id/cancel",
  "POST /studio-ai/inference/jobs/:id/cancel",
  "POST /creator-intelligence/custom-voices/:id/refresh",
  // 만들지 않고 계산하거나 검사만 하는 길
  "POST /studio-ai/3d/smart-broker/plan-route",
  "POST /studio-ai/3d/smart-broker/plan-cross-mcp",
  "POST /studio-ai/3d/rights-bom/attest",
  "POST /studio-ai/3d/rights-bom/verify",
  "POST /studio-ai/credit-cascade/plan",
  "POST /studio-ai/credit-cascade/cross-pipeline-plan",
  "POST /studio-ai/credit-cascade/burn-rate-plan",
  "POST /studio/ai/lora-eligibility",
  "POST /studio/ai/monthly-credits/activity-reward",
  "POST /studio/ai/monthly-credits/check-gpu-budget",
  "POST /creator-intelligence/preflight/safe-search",
  "POST /creator-intelligence/glb/preflight",
] as const;

export const GENERATIVE_READ_METHODS: ReadonlySet<string> = new Set(["GET", "HEAD", "DELETE", "OPTIONS"]);

export const compileGenerativeRoutes = (routes: readonly string[]): RegExp =>
  new RegExp(`^(?:${routes.map((route) => route.replace(/:\w+/gu, "[^/]+")).join("|")})$`, "u");

const outsideRoutes = compileGenerativeRoutes(GENERATIVE_API_OUTSIDE_ROUTES);
const openRoutes = compileGenerativeRoutes(GENERATIVE_API_OPEN_ROUTES);

export function isUnderGenerativeApiPrefix(path: string): boolean {
  return GENERATIVE_API_PREFIXES.some(prefix => path === prefix || path.startsWith(`${prefix}/`));
}
export function isOpenGenerativeApiRoute(method: string, path: string): boolean {
  return path.endsWith("/cancel") || openRoutes.test(`${method} ${path}`);
}
export function mayBeGenerativeOwnWrite(method: string, pathname: string): boolean {
  const path = pathname.replace(/\/+$/u, "");
  if (!path.startsWith("/api/")) return false;
  const apiPath = path.slice("/api".length), verb = method.toUpperCase();
  return outsideRoutes.test(`${verb} ${apiPath}`)
  || (isUnderGenerativeApiPrefix(apiPath) && !isOpenGenerativeApiRoute(verb, apiPath));
}
