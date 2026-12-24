import { STUDIO_AUTHORING_READER_CAPABILITIES } from "@toonstudio/contracts/studio-authoring-reader";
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
const create = (doc: Record<string, unknown>, readerCapabilities?: readonly string[]) => createWork("작가", {
  title: "새 원고", format: "cuttoon", status: "draft", doc,
  ...(readerCapabilities ? { readerCapabilities: [...readerCapabilities] } : {}),
});
const acceptedReaders = [...STUDIO_AUTHORING_READER_CAPABILITIES];
const requiresReader: [string, Record<string, unknown>][] = [
  ["너비를 정한 대지", documentOf({ canvasW: 1920 })],
  ["재단선", documentOf({ printFrames: [{ trim: { x: 20, y: 20, width: 680, height: 980 }, bleed: 10, inner: null }] })],
  ["합성 폴더", { ...documentOf({}), pagesList: [{ ...page, groups: [{ id: "g", name: "폴더", compositePath: [{ id: "f", name: "폴더", opacity: 0.5 }] }] }] }],
  ["배경 상자가 있는 글자", documentOf({}, { id: "t", type: "text", text: "대사", textBackgroundEnabled: true })],
];
const savedDocument = () => boundary.query.mock.calls
  .filter(([statement]) => String(statement).startsWith('insert into "creator_work"'))
  .flatMap(([, parameters]) => parameters as unknown[]);

beforeEach(() => { boundary.query.mockReset().mockResolvedValue({ rows: [] }); });

describe("새 작품의 첫 저장", () => {
  it("예전 편집기의 보통 원고는 읽기 기능 없이 저장한다", async () => {
    const doc = { ...documentOf({}), version: 7 };
    await expect(create(doc)).resolves.toMatchObject({ title: "새 원고", revision: 1 });
    expect(savedDocument()).toContain(JSON.stringify(doc));
  });

  it.each(requiresReader)("지원 reader가 있으면 새 내용을 그대로 저장한다: %s", async (_name, doc) => {
    await expect(create(doc, acceptedReaders)).resolves.toMatchObject({ title: "새 원고", revision: 1 });
    expect(savedDocument()).toContain(JSON.stringify(doc));
  });

  it.each(requiresReader)("지원 reader가 없으면 저장을 거절한다: %s", async (_name, doc) => {
    await expect(create(doc)).rejects.toMatchObject({
      status: 409,
      response: { code: "studio_authoring_reader_upgrade_required" },
    });
    expect(savedDocument()).toHaveLength(0);
  });

  it("손상된 새 내용은 저장하지 않는다", async () => {
    await expect(create(documentOf({ printFrames: [{ trim: { x: 0, y: 0, width: -1, height: 5 }, bleed: 0, inner: null }] }), acceptedReaders)).rejects.toThrow("페이지 재단선이 손상되었거나 허용 범위를 벗어났어요.");
    await expect(create(documentOf({ canvasW: -4 }), acceptedReaders)).rejects.toThrow("대지 너비가 저장 범위를 벗어났어요.");
    expect(boundary.query).not.toHaveBeenCalled();
  });
});
