import { afterEach, describe, expect, it, vi } from "vitest";

import type { DrawEl, El } from "../studio-element-model";

const line = (id: string, points: number[]): DrawEl =>
  ({ id, type: "draw", kind: "freehand", mode: "pen", points, stroke: "#111111", strokeWidth: 4, opacity: 1 }) as DrawEl;
const crossing: El[] = [line("가로", [0, 50, 100, 50]), line("세로", [40, 0, 40, 100])];

/** 모듈이 기억한 계산 함수를 시험마다 비우려고 새로 불러온다. */
async function setUp() {
  vi.resetModules();
  const loader = await import("./vector-erase-loader");
  const { runStudioVectorEraseToIntersectionAt } = await import("../cuttoon-edit/studio-host-raster-edit-and-shape-helpers");
  const commit = vi.fn<(elements: El[]) => boolean>(() => true);
  const setError = vi.fn<(message: string | null) => void>();
  const announce = vi.fn<(message: string) => void>();
  let id = 0;
  const press = () => runStudioVectorEraseToIntersectionAt({
    x: 80, y: 50, elements: crossing, groups: [], allocateId: () => `조각-${(id += 1)}`, commit, setError, announceDrawingShortcut: announce,
  });
  return { loader, commit, setError, announce, press };
}

afterEach(() => { vi.doUnmock("./vector-erase-to-intersection-apply"); });

describe("«교점까지 지우기»의 계산 코드", () => {
  it("켤 때 불러 두면 첫 번째로 누른 자리부터 지운다", async () => {
    const { loader, commit, setError, press } = await setUp();
    await loader.loadStudioVectorErase();
    expect(press()).toBe(true);
    expect(setError).not.toHaveBeenCalled();
    expect(commit).toHaveBeenCalledTimes(1);
    const horizontal = commit.mock.calls[0]![0].filter((el) => el.id !== "세로") as DrawEl[];
    expect(horizontal.map((el) => el.points)).toEqual([[0, 50, 40, 50]]);
  });

  it("아직 오지 않았을 때 누르면 원고를 건드리지 않고 기다려 달라고 알린다", async () => {
    const { loader, commit, setError, announce, press } = await setUp();
    expect(loader.readyStudioVectorErase()).toBeNull();
    expect(press()).toBe(true);
    expect(commit).not.toHaveBeenCalled();
    expect(announce).toHaveBeenCalledWith("교점까지 지우기를 준비하고 있어요. 잠시 뒤 다시 눌러 주세요.");
    await vi.waitFor(() => expect(loader.readyStudioVectorErase()).not.toBeNull());
    expect(commit).not.toHaveBeenCalled();
    expect(setError).not.toHaveBeenCalled();
    expect(press()).toBe(true);
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it("불러오지 못하면 까닭을 알리고, 다시 누르면 다시 불러온다", async () => {
    vi.doMock("./vector-erase-to-intersection-apply", () => { throw new Error("offline"); });
    const { loader, commit, setError, press } = await setUp();
    press();
    await vi.waitFor(() => expect(setError).toHaveBeenCalledWith(
      "교점까지 지우기를 불러오지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.",
    ));
    expect(loader.readyStudioVectorErase()).toBeNull();
    vi.doUnmock("./vector-erase-to-intersection-apply");
    press();
    await vi.waitFor(() => expect(loader.readyStudioVectorErase()).not.toBeNull());
    press();
    expect(commit).toHaveBeenCalledTimes(1);
  });
});
