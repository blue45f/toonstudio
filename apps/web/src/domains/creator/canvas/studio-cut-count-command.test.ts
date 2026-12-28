import { beforeAll, describe, expect, it, vi } from "vitest";
import { addStudioCommentThread, createEmptyStudioCommentsDocument } from "../review/comments";
import { loadPolygonClipping } from "../vector/studio-polygon-union";
import { planStudioCutCount, runStudioCutCount } from "./studio-cut-count-command";
import { cutMergeRanges, cutRowIds, studioCutRows } from "./studio-cut-rows";
import { applyStudioPageMove } from "./studio-page-canvas-size";

import type { PageState } from "../project/page-state";
import type { El } from "../studio-element-model";
import type { StudioPolygonClipping } from "./studio-cut-outline";

let clipping: StudioPolygonClipping;
beforeAll(async () => { clipping = await loadPolygonClipping(); });

type Cut = Extract<El, { type: "frame" }>;
const frame = (i: number, extra: Partial<Cut> = {}): Cut => ({
  id: `cut-${i}`, type: "frame", x: 24, y: 24 + i * 264, height: 240, width: 672, ...extra,
});
const page = (...elements: El[]): PageState => ({ id: "page", elements, groups: [], bg: "white", bgGrad: null, canvasH: 1200 });
const request = (source: PageState, target: number) => ({
  pageId: source.id, target, frameIds: cutRowIds(studioCutRows(source.elements).frames),
});
const plan = (source: PageState, target: number) => {
  const result = planStudioCutCount(source, request(source, target), [], clipping);
  if (typeof result === "string") throw new Error(result);
  return result;
};
const pin = (frameId: string) => ({ anchor: { type: "frame" as const, pageId: "page", frameId } });

describe("원고 한 페이지의 컷 수 조절", () => {
  it("빈 원고에서도 한 번에 여러 컷과 폴더를 만들고 필요한 만큼만 대지를 늘린다", () => {
    const empty = { ...page(), canvasW: 900 };
    const { move, selectedId } = plan(empty, 4);
    expect(move.size).toEqual({ width: 900, height: 1560 });
    expect(move.elements).toHaveLength(4);
    expect(move.records.groups).toHaveLength(4);
    expect(new Set(move.elements.map(e => e.id)).size).toBe(4);
    expect(move.elements[0]).toMatchObject({ id: selectedId, x: 24, y: 24, width: 852, height: 360 });
    expect(move.elements[3]).toMatchObject({ y: 1176 });
    expect(empty.elements).toEqual([]);
  });

  it("맨 아래 컷 높이와 소수 좌표를 이어받고 컷 밖 그림을 새로 자르지 않는다", () => {
    const ink: El = { id: "ink", type: "image", src: "/art.png", x: 40, y: 570, width: 160, height: 150, rotation: 0 };
    const original = page(frame(1, { y: 288.2 }), ink, frame(0));
    const { move } = plan(original, 6);
    expect(move.elements[3]).toMatchObject({ y: 552.2, height: 240 });
    expect(move.elements[1]).toMatchObject({ ...ink, noClip: true });
    expect(move.size.height).toBe(1609);
    expect(ink.noClip).toBeUndefined();
  });

  it("미리 본 순서대로 이웃한 컷을 합치고 그림과 댓글을 남긴다", () => {
    const ink: El = { id: "ink", type: "image", src: "/art.png", x: 40, y: 610, width: 150, height: 90, rotation: 0, frameClipId: "cut-2" };
    const source = page(frame(3), frame(2), frame(1), frame(0), ink);
    expect(cutMergeRanges(5, 3)).toEqual([{ start: 1, end: 2 }, { start: 3, end: 4 }]);
    const { move } = plan(source, 1);
    expect(move.elements).toHaveLength(2);
    expect(move.elements[0]).toMatchObject({ id: "cut-0", height: 1032 });
    expect(move.elements[1]).toMatchObject({ ...ink, frameClipId: "cut-0" });
    const comments = ["cut-1", "cut-2", "cut-3"].reduce((doc, id) => addStudioCommentThread(doc, {
      id: `note-${id}`, ...pin(id), author: { id: "artist", displayName: "작가" }, body: "확인",
    }), createEmptyStudioCommentsDocument());
    const before = { comments, guides: [], symmetryCentre: { x: 0, y: 0 } };
    const { next, back } = move.places(before);
    for (const thread of next.comments.threads) expect(thread.anchor).toEqual(pin("cut-0").anchor);
    expect(back(next)).toEqual(before);
    expect(source.elements).toHaveLength(5);
  });

  it.each([{ locked: true }, { hidden: true }, { stroke: "#123456" }, { bg: "other.png" }])("뒤 묶음이 충돌해도 앞 묶음까지 그대로 둔다 %j", async extra => {
    const original = page(frame(0), frame(1), frame(2, { bg: "art.png" }), frame(3, extra));
    const commit = vi.fn(() => true), select = vi.fn();
    const result = await runStudioCutCount(request(original, 2), {
      isCurrent: () => true, teamThreads: [], select, announce: vi.fn(),
      applyPageMove: planner => applyStudioPageMove({
        plan: planner, disabled: false, latestPage: () => original, hasOtherPages: () => false,
        commit, notePlaces: vi.fn(), reportError: vi.fn(),
      }) ? {} : null,
    });
    expect(result).toBeTruthy();
    expect(commit).not.toHaveBeenCalled();
    expect(select).not.toHaveBeenCalled();
    expect(original.elements).toHaveLength(4);
  });

  it("팀 댓글이 사라지거나 회차·컷 순서가 바뀌면 적용하지 않는다", () => {
    const source = page(frame(0), frame(1));
    const change = request(source, 1);
    expect(typeof planStudioCutCount(source, change, [pin("cut-0"), pin("cut-1")], clipping)).toBe("string");
    expect(typeof planStudioCutCount({ ...source, id: "other" }, change, [], clipping)).toBe("string");
    expect(typeof planStudioCutCount(page(frame(0), frame(2)), change, [], clipping)).toBe("string");
  });

  it("여러 쌍을 한 번에 커밋하고, 요청 도중 편집 대상이 바뀌면 커밋하지 않는다", async () => {
    const source = page(frame(0), frame(1), frame(2), frame(3));
    const commit = vi.fn(() => true), notePlaces = vi.fn(), select = vi.fn();
    const adjust = (current: boolean) => runStudioCutCount(request(source, 2), {
      isCurrent: () => current, teamThreads: [], select, announce: vi.fn(),
      applyPageMove: planner => applyStudioPageMove({
        plan: planner, disabled: false, latestPage: () => source, hasOtherPages: () => false,
        commit, notePlaces, reportError: vi.fn(),
      }) ? {} : null,
    });
    expect(await adjust(false)).toBeTruthy();
    expect(await adjust(true)).toBeNull();
    expect(commit).toHaveBeenCalledOnce();
    expect(notePlaces).toHaveBeenCalledOnce();
    expect(select).toHaveBeenCalledWith("cut-0");
  });

  it("0, 소수, 무한대, 대지 높이 한도를 초과하는 요청은 거부한다", () => {
    const source = page(frame(0, { y: 29_600 }));
    expect(studioCutRows(source.elements).available).toBe(0);
    for (const target of [0, 0.5, Infinity, 1, 2, 1_000_000]) {
      expect(typeof planStudioCutCount(source, request(source, target), [], null)).toBe("string");
    }
  });
});
