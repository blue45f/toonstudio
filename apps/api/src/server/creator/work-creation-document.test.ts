import { beforeEach, describe, expect, it, vi } from "vitest";

import { createWork } from "./works";

const boundary = vi.hoisted(() => ({ query: vi.fn() }));

vi.mock("../../platform/database", async (original) => {
  const { drizzle } = await import("drizzle-orm/pg-proxy");
  const statements = drizzle(boundary.query);
  return {
    ...await original<typeof import("../../platform/database")>(),
    db: { select: statements.select.bind(statements), transaction: (run: (transaction: typeof statements) => Promise<unknown>) => run(statements) },
  };
});

vi.mock("../../modules/creator/community-schema", async (original) => ({
  ...await original<typeof import("../../modules/creator/community-schema")>(),
  requireCreatorCommunitySchema: vi.fn().mockResolvedValue(undefined),
}));

// 3D 묶음의 검사는 데이터베이스의 표를 묻는다. 새 작품에는 묶음이 없다.
vi.mock("../../modules/creator/studio-bg3d-bundle-rest-gate", async (original) => ({
  ...await original<typeof import("../../modules/creator/studio-bg3d-bundle-rest-gate")>(),
  assertStudioBg3dRestDocumentInTransaction: vi.fn().mockResolvedValue(undefined),
}));

const page = { id: "page-a", elements: [], bg: "#ffffff", bgGrad: null, canvasH: 1080 };
const documentOf = (extra: Readonly<Record<string, unknown>>, element?: Readonly<Record<string, unknown>>): Record<string, unknown> =>
  ({ version: 9, pagesList: [{ ...page, ...extra, elements: element ? [element] : [] }] });
const create = (doc: Record<string, unknown>) => createWork("작가", { title: "새 원고", format: "cuttoon", status: "draft", doc });

beforeEach(() => { boundary.query.mockReset().mockResolvedValue({ rows: [] }); });

describe("새 작품의 첫 저장", () => {
  it.each<[string, Record<string, unknown>]>([
    ["보통 원고", documentOf({})],
    ["너비를 정한 대지", documentOf({ canvasW: 1920 })],
    ["재단선", documentOf({ printFrames: [{ trim: { x: 20, y: 20, width: 680, height: 980 }, bleed: 10, inner: null }] })],
    ["합성 폴더", { ...documentOf({}), pagesList: [{ ...page, groups: [{ id: "g", name: "폴더", compositePath: [{ id: "f", name: "폴더", opacity: 0.5 }] }] }] }],
    ["배경 상자가 있는 글자", documentOf({}, { id: "t", type: "text", text: "대사", textBackgroundEnabled: true })],
  ])("요청에 읽기 기능이 없어도 저장한다: %s", async (_name, doc) => {
    await expect(create(doc)).resolves.toMatchObject({ title: "새 원고", revision: 1 });
    const saved = boundary.query.mock.calls.filter(([statement]) => String(statement).startsWith('insert into "creator_work"')).flatMap(([, parameters]) => parameters as unknown[]);
    expect(saved).toContain(JSON.stringify(doc));
  });

  it("손상된 새 내용은 저장하지 않는다", async () => {
    await expect(create(documentOf({ printFrames: [{ trim: { x: 0, y: 0, width: -1, height: 5 }, bleed: 0, inner: null }] }))).rejects.toThrow("페이지 재단선이 손상되었거나 허용 범위를 벗어났어요.");
    await expect(create(documentOf({ canvasW: -4 }))).rejects.toThrow("대지 너비가 저장 범위를 벗어났어요.");
    expect(boundary.query).not.toHaveBeenCalled();
  });
});
