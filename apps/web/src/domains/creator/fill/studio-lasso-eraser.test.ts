import { describe, expect, it, vi } from "vitest";

import type { El, ImageEl } from "../studio-element-model";
import { eraseLassoPixels, lassoPathInRaster, prepareStudioLassoErasure } from "./studio-lasso-eraser";

function layer(id: string, changes: Partial<Extract<El, ImageEl>> = {}): Extract<El, ImageEl> {
  return { id, type: "image", src: id, x: 0, y: 0, width: 4, height: 4, rotation: 0, ...changes };
}
const path = [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 4 }, { x: 0, y: 4 }];
const scope = {
  selectedId: "first", scope: "erase-visible" as const, groups: [{ id: "locked", name: "", locked: true }],
  locallyHidden: new Set(["solo-hidden"]), path, signal: new AbortController().signal,
};

describe("올가미 지우개", () => {
  it("회전·반전된 레이어에서 경계 픽셀까지 포함하고 바깥쪽은 보존한다", () => {
    const flipped = layer("first", { x: 4, y: 8, rotation: 90, flipped: true });
    const stagePath = path.map(({ x, y }) => ({ x: 4 - y, y: 8 + x }));
    const points = lassoPathInRaster(flipped, stagePath);
    const pixels = { width: 4, height: 4, data: new Uint8ClampedArray(64).fill(255) };
    expect(eraseLassoPixels(pixels, points)).toBe(true);
    expect([...pixels.data.filter((_, i) => i % 4 === 3)]).toEqual(Array(4).fill([255,255,0,0]).flat());
    expect(eraseLassoPixels(pixels, points)).toBe(false);
  });

  it("기울어진 레이어에서 화면상의 경로를 원본 픽셀로 돌린다", () => {
    const skewed = layer("first", { skewX: 45 });
    const stagePath = path.map(({ x, y }) => ({ x: x + y, y }));
    const points = lassoPathInRaster(skewed, stagePath);
    for (const [i, p] of points.entries()) {
      expect(p.x).toBeCloseTo(path[i]!.x / 4);
      expect(p.y).toBeCloseTo(path[i]!.y / 4);
    }
  });

  it("현재 또는 편집 가능한 표시 래스터만 한 결과로 모은다", async () => {
    const elements = [layer("first"), layer("second"), layer("reference", { fillReference: true }),
      layer("alpha", { alphaLocked: true }), layer("hidden", { hidden: true }), layer("group", { groupId: "locked" }),
      layer("solo-hidden"), layer("outside", { x: 9 }), layer("linked", { src: "studio-opfs-cas:abc" }),
      layer("team-asset", { src: "work-asset://image/team-asset" }), layer("transparent", { opacity: 0 }),
      Object.assign(layer("living-ink"), { livingInkReceipt: { kind: "studio-living-ink/document-receipt" } }),
      Object.assign(layer("hokusai"), { hokusaiLiveReceipt: { kind: "studio-hokusai-live/document-receipt" } })];
    const edit = vi.fn(async (el: ImageEl) => el.id + "-erased");
    const output = await prepareStudioLassoErasure({ ...scope, elements }, edit);
    expect(edit.mock.calls.map(([el]) => el.id)).toEqual(["first", "second"]);
    expect(output?.slice(0, 2).map((el) => el.type === "image" && el.src)).toEqual(["first-erased", "second-erased"]);
    expect(output?.slice(2)).toEqual(elements.slice(2));
    edit.mockClear();
    await prepareStudioLassoErasure({ ...scope, scope: "erase-current", elements }, edit);
    expect(edit.mock.calls.map(([el]) => el.id)).toEqual(["first"]);
  });

  it("중간 실패나 취소 때는 어느 원본도 바꾸지 않는다", async () => {
    const elements = [layer("first"), layer("second")];
    const edit = vi.fn().mockResolvedValueOnce("new-source").mockRejectedValueOnce(new Error("decode failed"));
    await expect(prepareStudioLassoErasure({ ...scope, elements }, edit)).rejects.toThrow("decode failed");
    expect(elements.map((el) => el.src)).toEqual(["first", "second"]);
    const controller = new AbortController();
    await expect(prepareStudioLassoErasure({ ...scope, signal: controller.signal, elements }, async () => {
      controller.abort();
      return "cancelled-source";
    })).rejects.toMatchObject({ name: "AbortError" });
    expect(elements.map((el) => el.src)).toEqual(["first", "second"]);
  });
});

describe("편집기 실행 취소 경계", () => {
  it("여러 레이어를 한 번에 커밋하고 편집 도중 바뀐 문서는 보존한다", async () => {
    const { bindStudioLassoFillRun } = await import("../studio-cuttoon-editor/studio-cuttoon-advanced-fill-run");
    const eraser = await import("./studio-lasso-eraser");
    const elements = [layer("first"), layer("second")];
    const next = elements.map((el) => ({ ...el, src: el.id + "-erased" }));
    const host = {
      advancedFillSettings: { lassoFill: "erase-visible" }, advancedFillArmed: true,
      advancedFillRasterArmed: true, advancedFillBusy: false, selected: elements[0],
      advancedFillAbortRef: { current: null }, advancedFillRunIdRef: { current: 0 }, pagesHiRef: { current: 1 },
      activeElementsRef: { current: elements }, activeGroupsRef: { current: [] },
      localHiddenElementIdsRef: { current: new Set<string>() }, activeSurfaceReviewLockedRef: { current: false },
      advancedFillApplyingRef: { current: false }, pendingStrokeCommitsRef: { current: null },
      captureStudioMutationTicket: () => 1, canApplyStudioMutation: () => true,
      commit: vi.fn(() => true), setAdvancedFillBusy: vi.fn(), setAdvancedFillPreview: vi.fn(),
      setAdvancedFillStatus: vi.fn(), setError: vi.fn(), t: (_key: string, message: string) => message,
    };
    const run = bindStudioLassoFillRun(host);
    const prepare = vi.spyOn(eraser, "prepareStudioLassoErasure");
    try {
      prepare.mockResolvedValueOnce(next);
      await run(path, layer("first"));
      expect(host.commit).toHaveBeenCalledTimes(1);
      expect(host.commit).toHaveBeenCalledWith(next);
      prepare.mockImplementationOnce(async () => {
        host.activeElementsRef.current = [layer("new-page")];
        return next;
      });
      await run(path, layer("first"));
      expect(host.commit).toHaveBeenCalledTimes(1);
      expect(host.setAdvancedFillStatus).toHaveBeenLastCalledWith(expect.stringContaining("취소"));
      expect(host.advancedFillAbortRef.current).toBeNull();
    } finally {
      prepare.mockRestore();
    }
  });
});
