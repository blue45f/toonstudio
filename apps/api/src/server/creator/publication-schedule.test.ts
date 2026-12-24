import { createDefaultCreatorPublicationDirective, readCreatorPublicationDirective, writeCreatorPublicationDirective } from "@toonstudio/contracts/creator-publication-contract";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { assertStudioAuthoringReader } from "../../modules/creator/studio-authoring-reader";
import { cancelScheduledCreatorPublication, promoteDueCreatorPublications } from "./publication";

import type { CreatorWorkInput } from "../../modules/creator/works-contract";

const boundary = vi.hoisted(() => ({ query: vi.fn(), getWork: vi.fn(), updateWork: vi.fn() }));

vi.mock("../../platform/database", async (original) => {
  const { drizzle } = await import("drizzle-orm/pg-proxy");
  return { ...await original<typeof import("../../platform/database")>(), db: drizzle(boundary.query) };
});
vi.mock("../../modules/creator/community-schema", async (original) => ({
  ...await original<typeof import("../../modules/creator/community-schema")>(),
  requireCreatorCommunitySchema: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../../modules/creator/community-publishing", async (original) => ({
  ...await original<typeof import("../../modules/creator/community-publishing")>(),
  listHiatusSeriesIds: vi.fn().mockResolvedValue(new Set()),
  promoteDueCreatorCommunityPublications: vi.fn().mockResolvedValue([]),
}));
vi.mock("./works", async (original) => ({ ...await original<typeof import("./works")>(), getWork: boundary.getWork, updateWork: boundary.updateWork }));

const SCHEDULED_AT = "2030-01-02T03:04:05.000Z";
const scheduled = { ...createDefaultCreatorPublicationDirective(), mode: "scheduled" as const, scheduledAt: SCHEDULED_AT };
/** 재단선이 든 원고. 재단선을 모르는 편집기가 저장하면 사라지므로, 서버는 읽을 수 있는지 확인하고 저장한다. */
const manuscript = {
  version: 9, pagesList: [{ id: "p", elements: [], bg: "#ffffff", bgGrad: null, canvasH: 1080, printFrames: [{ trim: { x: 20, y: 20, width: 680, height: 980 }, bleed: 10, inner: null }] }],
};
const doc = writeCreatorPublicationDirective(manuscript, scheduled);

beforeEach(() => {
  // 실제 저장과 같은 확인을 거친다.
  boundary.updateWork.mockReset().mockImplementation(async (_userId: string, _id: string, input: CreatorWorkInput) => {
    assertStudioAuthoringReader(input.doc, input.readerCapabilities ?? []);
    return { id: "work", revision: 5 };
  });
  boundary.getWork.mockReset().mockResolvedValue({ id: "work", doc, revision: 4, status: "draft", seriesId: null, challengeId: null });
});
const saved = (): CreatorWorkInput => boundary.updateWork.mock.calls[0]?.[2] ?? {};

describe("예약 공개", () => {
  it("이전 편집기가 모르는 내용이 든 원고도 예약한 때가 되면 공개한다. 원고는 그대로다", async () => {
    boundary.query.mockReset().mockResolvedValue({ rows: [["work", "작가", JSON.stringify(doc), 4, null]] });
    expect(await promoteDueCreatorPublications({ now: new Date(SCHEDULED_AT) })).toEqual({ promoted: 1, workIds: ["work"], skipped: 0 });
    expect(saved()).toMatchObject({ status: "published", baseRevision: 4, doc: manuscript });
    expect(readCreatorPublicationDirective(saved().doc)?.publishedAt).toBe(SCHEDULED_AT);
  });

  it("그런 원고의 예약도 취소한다", async () => {
    boundary.query.mockReset().mockResolvedValue({ rows: [] });
    expect(await cancelScheduledCreatorPublication("작가", "work")).toEqual({ workId: "work", source: "legacy", state: "unpublished" });
    expect(saved()).toMatchObject({ status: "draft", baseRevision: 4, doc: manuscript });
    expect(readCreatorPublicationDirective(saved().doc)).toMatchObject({ mode: "immediate", visibility: "private", scheduledAt: null });
  });
});
