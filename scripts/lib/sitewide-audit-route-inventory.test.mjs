import assert from "node:assert/strict";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

import { collectAuditRouteInventory, expandAuditRouteInventory } from "./sitewide-audit-route-inventory.mjs";

const GROUPS = "apps/web/src/app/routes/groups/";
const STUDIO = "apps/web/src/domains/creator/";
const ADMIN = "apps/web/src/domains/admin/router/admin-route-manifest.ts";
const LEARN = "apps/web/src/domains/learn/";

function fixture(overrides = {}) {
  const files = {
    [`${GROUPS}app-routes.tsx`]: 'import { creatorRoutes as creators } from "./creator.routes"; export const appRoutes = [...creators];',
    [`${GROUPS}creator.routes.tsx`]: `
      import { creatorShowcaseRoutes } from "./creator-showcase-routes";
      export const creatorRoutes = defineAppRoutes([
        { id: "studio", path: studioRoutePath("home"), element: <Page /> },
        ...creatorShowcaseRoutes,
        route("account", "/auth/:action", Page),
        { id: "studio-owner", path: "/studio/*", element: <Router /> },
      ]);
      // { id: "comment-only", path: "/not-a-route" }
      const unused = [{ id: "unused", path: "/also-not-a-route" }];
      throw new Error("이 모듈은 실행하면 안 됩니다");
    `,
    [`${GROUPS}creator-showcase-routes.tsx`]: `export const creatorShowcaseRoutes = [
      { id: "start", path: "/create", element: <Start /> },
      { id: "review", path: "/showcase/reviews/:shareId", element: <Review /> },
    ] as const;`,
    [`${STUDIO}workspace/route-registry.ts`]: 'export const STUDIO_ROUTE_REGISTRY = Object.freeze([route("home", "/studio", "studio", "none", "내 작업", "My work", ["/creator-hub"])]);',
    [`${STUDIO}studio-router/studio-route-manifest.ts`]: `
      export const STUDIO_COMPANION_SURFACES = ["workspace", "review"] as const;
      export const STUDIO_ROUTE_MANIFEST = Object.freeze([
        { id: "editor", pattern: "/studio/(work/:workId/)?canvas" },
        { id: "companion", pattern: "/studio/companion/:surface" },
      ] as const);
    `,
    [ADMIN]: `
      export const ADMIN_ROUTES = [{ id: "members", path: "/admin/users/members" }];
      export function resolveAdminRedirectHref(pathname) {
        const normalized = pathname;
        if (normalized === "/admin" || normalized === "/admin/members") return "/admin/users/members";
        return null;
      }
    `,
    [`${LEARN}LearnPage.tsx`]: `export function LearnPage() {
      const normalizedPath = location.pathname;
      return normalizedPath === "/learn" ? <Home /> : normalizedPath === "/learn/trace" ? <Trace /> : <Content />;
    }`,
    [`${LEARN}LearnContent.tsx`]: `export function LearnPage() { return <Routes>
      <Route path="glossary" element={<Glossary />} />
      <Route path={"lessons/:lessonId"} element={<Lesson />} />
      <Route path="*" element={<NotFound />} />
    </Routes>; }`,
    [`${LEARN}learning-content.ts`]: 'export const LESSONS = [{ id: "first-lesson", sections: [{ id: "nested-id" }] }];',
    [`${LEARN}learning-paths.ts`]: 'export const LEARNING_PATHS = [{ id: "starter" }];',
    ...overrides,
  };
  return { readSource: async (filename) => {
    if (Object.hasOwn(files, filename)) return files[filename];
    throw Object.assign(new Error(`없는 fixture: ${filename}`), { code: "ENOENT" });
  } };
}

test("실제 import·spread를 따라 분리한 showcase와 create 경로를 수집하고 앱 모듈은 실행하지 않는다", async () => {
  const inventory = await collectAuditRouteInventory("/unused", fixture());
  assert.equal(inventory.appRouteDeclarations, 5);
  assert.ok(inventory.routes.includes("/create"));
  assert.ok(inventory.routes.includes("/showcase/reviews/visual-audit"));
  assert.ok(!inventory.routes.includes("/not-a-route"));
  assert.ok(!inventory.routes.includes("/also-not-a-route"));
  const entry = inventory.entries.find((item) => item.path === "/showcase/reviews/visual-audit");
  assert.equal(entry.usesPlaceholder, true);
  assert.equal(entry.sources[0].source, `${GROUPS}creator-showcase-routes.tsx`);
  assert.equal(entry.sources[0].id, "review");
  assert.ok(entry.sources[0].line > 0);
});

test("Studio 등록·별칭·선택 surface와 관리자 resolver 별칭의 출처를 보존한다", async () => {
  const inventory = await collectAuditRouteInventory("/unused", fixture());
  for (const route of ["/creator-hub", "/studio/canvas", "/studio/work/visual-audit/canvas", "/studio/companion/workspace", "/studio/companion/review", "/admin", "/admin/members"]) {
    assert.ok(inventory.routes.includes(route), route);
  }
  assert.ok(!inventory.routes.includes("/studio/companion/visual-audit"));
  assert.equal(inventory.entries.find((item) => item.path === "/studio").sources.length, 2);
  assert.equal(inventory.entries.find((item) => item.path === "/admin/members").sources[0].kind, "admin-alias");
  assert.ok(inventory.excluded.some((entry) => entry.pattern === "/studio/*" && entry.reason === "wildcard-owner"));
});

test("Studio 최상위 선택 경로는 한 URL로 중복 제거하면서 각 정본 선언의 출처를 보존한다", async () => {
  const pattern = "/studio/canvas/poser | /studio/(work/:workId/)?canvas";
  const inventory = await collectAuditRouteInventory("/unused", fixture({
    [`${STUDIO}studio-router/studio-route-manifest.ts`]: `
      export const STUDIO_ROUTE_MANIFEST = Object.freeze([
        { id: "editor", pattern: "${pattern}" },
        { id: "poser-alias", pattern: "/studio/canvas/poser" },
      ] as const);
    `,
  }));
  const studioEntries = inventory.entries.filter((entry) => entry.sources.some((source) => source.kind === "studio-manifest"));
  assert.deepEqual(studioEntries.map((entry) => entry.path), [
    "/studio/canvas", "/studio/canvas/poser", "/studio/work/visual-audit/canvas",
  ]);
  const poser = studioEntries.find((entry) => entry.path === "/studio/canvas/poser");
  assert.deepEqual(poser.sources.map((source) => source.id), ["editor", "poser-alias"]);
  assert.equal(poser.sources[0].pattern, pattern);
  assert.equal(poser.usesPlaceholder, false);
  for (const route of inventory.routes) assert.doesNotMatch(route, /[\s|]/u);
});

test("학습 상세는 실제 콘텐츠 ID로 펼치고 JSX 경로와 pathname 분기를 별도로 기록한다", async () => {
  const inventory = await collectAuditRouteInventory("/unused", fixture());
  for (const route of ["/learn", "/learn/trace", "/learn/glossary", "/learn/lessons/first-lesson", "/learn/paths/starter"]) {
    assert.ok(inventory.routes.includes(route), route);
  }
  assert.ok(!inventory.routes.includes("/learn/lessons/visual-audit"));
  assert.ok(!inventory.routes.includes("/learn/lessons/nested-id"));
  assert.equal(inventory.entries.find((entry) => entry.path === "/learn/lessons/first-lesson").sources.length, 2);
});

test("학습·경로 배열의 로컬 상수와 별칭 import spread를 따라 실제 선언 출처를 보존한다", async () => {
  const courseFile = `${LEARN}direction/direction-course.ts`;
  const inventory = await collectAuditRouteInventory("/unused", fixture({
    [`${LEARN}learning-content.ts`]: `
      import { DIRECTION_LESSONS as directionLessons } from "./direction/direction-course";
      const localLessons = Object.freeze([{ id: "first-lesson" }]);
      export const LESSONS = [...localLessons, ...directionLessons] as const;
      throw new Error("학습 콘텐츠 모듈은 실행하면 안 됩니다");
    `,
    [courseFile]: `
      const foundation = [{ id: "direction-reading", sections: [{ id: "not-a-lesson" }] }];
      export const DIRECTION_LESSONS = [...foundation, { id: "direction-shots" }] satisfies readonly Lesson[];
      export const DIRECTION_PATHS = [{ id: "direction-starter" }];
      throw new Error("참조한 수업 모듈도 실행하면 안 됩니다");
    `,
    [`${LEARN}learning-paths.ts`]: `
      import { DIRECTION_PATHS as directionPaths } from "./direction/direction-course";
      export const LEARNING_PATHS = [{ id: "starter" }, ...directionPaths];
    `,
  }));
  for (const [id, source, symbol] of [
    ["first-lesson", `${LEARN}learning-content.ts`, "localLessons"],
    ["direction-reading", courseFile, "foundation"],
    ["direction-shots", courseFile, "DIRECTION_LESSONS"],
  ]) {
    const entry = inventory.entries.find((item) => item.path === `/learn/lessons/${id}`);
    assert.ok(entry, id);
    const declaration = entry.sources.find((item) => item.kind === "learning-content-id");
    assert.equal(declaration.source, source);
    assert.equal(declaration.symbol, symbol);
    assert.ok(declaration.line > 0);
    assert.equal(entry.sources.filter((item) => item.kind === "learning-route").length, 1);
  }
  const directionPath = inventory.entries.find((item) => item.path === "/learn/paths/direction-starter");
  assert.equal(directionPath.sources[0].source, courseFile);
  assert.equal(directionPath.sources[0].symbol, "DIRECTION_PATHS");
  assert.ok(!inventory.routes.includes("/learn/lessons/not-a-lesson"));
  assert.ok(!inventory.routes.includes("/learn/lessons/visual-audit"));
  assert.ok(inventory.sources.includes(courseFile));
  assert.equal(new Set(inventory.sources).size, inventory.sources.length);
});

test("학습 spread의 알 수 없는 값·가변 배열·함수 실행·순환·외부 import를 거부한다", async () => {
  for (const declaration of [
    'export const LESSONS = [...missing];',
    'let changing = [{ id: "changed" }]; export const LESSONS = [...changing];',
    'export const LESSONS = [...buildLessons()];',
    'const computed = buildLessons(); export const LESSONS = [...computed];',
    'export const LESSONS = [{ id: buildId() }];',
    'const other = [...LESSONS]; export const LESSONS = [...other];',
    'import { DIRECTION_LESSONS } from "untrusted-lessons"; export const LESSONS = [...DIRECTION_LESSONS];',
    'import { DIRECTION_LESSONS } from "../../../../../../../outside"; export const LESSONS = [...DIRECTION_LESSONS];',
  ]) {
    await assert.rejects(() => collectAuditRouteInventory("/unused", fixture({
      [`${LEARN}learning-content.ts`]: declaration,
    })), /경로 권위와 감사 수집기/u);
  }
  await assert.rejects(() => collectAuditRouteInventory("/unused", fixture({
    [`${LEARN}learning-content.ts`]: 'import { DIRECTION_LESSONS } from "./direction/direction-course"; export const LESSONS = [...DIRECTION_LESSONS];',
    [`${LEARN}direction/direction-course.ts`]: 'import { LESSONS } from "../learning-content"; export const DIRECTION_LESSONS = [...LESSONS];',
  })), /순환 참조/u);
});

test("해석할 수 없는 path·누락된 spread·순환 배열을 조용히 제외하지 않고 실패한다", async () => {
  for (const declaration of [
    'export const appRoutes = [{ id: "dynamic", path: buildRoute(), element: null }];',
    'export const appRoutes = [...missing];',
    'const other = [...appRoutes]; export const appRoutes = [...other];',
  ]) {
    await assert.rejects(() => collectAuditRouteInventory("/unused", fixture({ [`${GROUPS}app-routes.tsx`]: declaration })), /경로 권위와 감사 수집기/u);
  }
});

test("미지정 Studio ID는 잘못된 URL을 만들지 않고 실패한다", async () => {
  await assert.rejects(() => collectAuditRouteInventory("/unused", fixture({
    [`${GROUPS}app-routes.tsx`]: 'export const appRoutes = [{ id: "missing", path: studioRoutePath("missing"), element: null }];',
  })), /path 표현식/u);
});

test("하나의 URL로 모인 별칭도 출처를 보존하고 wildcard를 별도로 보고한다", () => {
  const result = expandAuditRouteInventory([
    { id: "one", pattern: "/same" },
    { id: "two", pattern: "/same" },
    { id: "not-found", pattern: "*" },
  ]);
  assert.equal(result.entries.length, 1);
  assert.equal(result.entries[0].sources.length, 2);
  assert.equal(result.excluded.length, 1);
});

test("원소를 펼쳐 id를 유지하는 같은 모듈 상수 map은 원본 배열의 수업 ID로 펼친다", async () => {
  const courseFile = `${LEARN}direction/direction-course.ts`;
  const inventory = await collectAuditRouteInventory("/unused", fixture({
    [`${LEARN}learning-content.ts`]: 'import { DIRECTION_LESSONS } from "./direction/direction-course"; export const LESSONS = [...DIRECTION_LESSONS];',
    [courseFile]: `
      const LESSON_CONTENT: readonly Lesson[] = [{ id: "direction-reading", terms: ["a"] }, { id: "direction-shots", terms: [] }];
      export const DIRECTION_LESSONS: readonly Lesson[] = LESSON_CONTENT.map((lesson) => ({
        ...lesson,
        terms: [...new Set([...lesson.terms, ...extraTerms(lesson.id)])],
      }));
      throw new Error("참조한 수업 모듈도 실행하면 안 됩니다");
    `,
  }));
  for (const id of ["direction-reading", "direction-shots"]) {
    const entry = inventory.entries.find((item) => item.path === `/learn/lessons/${id}`);
    assert.ok(entry, id);
    const declaration = entry.sources.find((item) => item.kind === "learning-content-id");
    assert.equal(declaration.source, courseFile);
    assert.equal(declaration.symbol, "DIRECTION_LESSONS");
  }
});

test("id를 바꾸거나 원소를 펼치지 않는 map, 가변·자기 참조 원본은 정적 배열로 보지 않는다", async () => {
  for (const declaration of [
    'const base = [{ id: "a" }]; export const LESSONS = base.map((lesson) => ({ ...lesson, id: "changed" }));',
    'const base = [{ id: "a" }]; export const LESSONS = base.map((lesson) => ({ ...lesson, "id": "changed" }));',
    'const base = [{ id: "a" }]; export const LESSONS = base.map((lesson) => ({ ...lesson, ["id"]: "changed" }));',
    'const base = [{ id: "a" }]; export const LESSONS = base.map((lesson) => ({ ...lesson, get id() { return "changed"; } }));',
    'const base = [{ id: "a" }]; export const LESSONS = base.map((lesson) => ({ ...lesson, terms() { return []; } }));',
    'const base = [{ id: "a" }]; export const LESSONS = base.map((...lesson) => ({ ...lesson, terms: [] }));',
    'const base = [{ id: "a" }]; export const LESSONS = base.map(async (lesson) => ({ ...lesson, terms: [] }));',
    'let base = [{ id: "a" }]; export const LESSONS = base.map((lesson) => ({ ...lesson, terms: [] }));',
    'export const LESSONS = LESSONS.map((lesson) => ({ ...lesson, terms: [] }));',
    'const a = b.map((x) => ({ ...x, terms: [] })); const b = a.map((x) => ({ ...x, terms: [] })); export const LESSONS = [...a];',
    'const base = [{ id: "a" }]; export const LESSONS = base.map((lesson) => ({ ...lesson, ...override }));',
    'const base = [{ id: "a" }]; export const LESSONS = base.map((lesson) => ({ id: lesson.id }));',
    'const base = [{ id: "a" }]; export const LESSONS = base.map((lesson) => ({ ...other, ...lesson }));',
    'let base = [{ id: "a" }]; export const LESSONS = base.map((lesson) => ({ ...lesson }));',
    'export const LESSONS = LESSONS.map((lesson) => ({ ...lesson }));',
    'const a = b.map((x) => ({ ...x })); const b = a.map((x) => ({ ...x })); export const LESSONS = [...a];',
  ]) {
    await assert.rejects(() => collectAuditRouteInventory("/unused", fixture({
      [`${LEARN}learning-content.ts`]: declaration,
    })), /경로 권위와 감사 수집기/u, declaration);
  }
});
