import { afterEach, describe, expect, it, vi } from "vitest";

import { getStudioActiveDrawingGroupId, setStudioActiveDrawingGroupId } from "../layer/studio-active-layer-target-store";
import { runStudioCutMerge, type StudioCutMergeHost } from "./studio-cut-merge-command";
import { studioCutMergeBlockCopy, studioCutMergeDoneCopy } from "./studio-cut-merge-copy";

import type { PageState } from "../project/page-state";
import type { El } from "../studio-element-model";
import type { StudioCutMergeBlock } from "./studio-cut-merge";

const folder = (id: string) => ({ id, name: "컷 폴더 · 컷", collapsed: false, hidden: false, locked: false });
const elements: El[] = [
  { id: "upper", type: "frame", x: 24, y: 24, width: 672, height: 230 }, { id: "lower", type: "frame", x: 24, y: 278, width: 672, height: 230 },
  { id: "tall", type: "image", src: "/tall.png", x: 40, y: 40, width: 100, height: 400, rotation: 0, frameClipId: "upper" },
];
const page: PageState = { id: "A", elements, groups: [folder("f1"), folder("f2")], bg: "#ffffff", bgGrad: null, canvasH: 1000 };

function host(extra: Partial<StudioCutMergeHost> = {}) {
  return {
    selectedIds: ["upper", "lower"], teamThreads: [], isCurrent: () => true,
    applyPageMove: vi.fn<StudioCutMergeHost["applyPageMove"]>((plan) => plan(page)),
    select: vi.fn(), announce: vi.fn<(message: string) => void>(), reportError: vi.fn<(message: string | null) => void>(), ...extra,
  };
}

afterEach(() => setStudioActiveDrawingGroupId(null));

describe("컷 합치기 명령", () => {
  it("합친 컷을 고르고, 메운 간격과 더 보이게 된 것을 알린다", async () => {
    const run = host();
    await runStudioCutMerge(run);
    expect(run.applyPageMove).toHaveBeenCalledOnce();
    expect(run.select).toHaveBeenCalledExactlyOnceWith("upper");
    expect(run.announce).toHaveBeenCalledExactlyOnceWith("간격 24px을 메워 한 컷으로 합쳤어요. 컷 선에서 잘려 있던 그림 1개가 이어져 보여요.");
    expect(run.reportError).toHaveBeenLastCalledWith(null);
  });

  it("그리던 레이어가 합쳐져 없어진 컷 폴더면 남은 컷 폴더로 옮긴다", async () => {
    setStudioActiveDrawingGroupId("f2");
    await runStudioCutMerge(host());
    expect(getStudioActiveDrawingGroupId()).toBe("f1");
    setStudioActiveDrawingGroupId("mine");
    await runStudioCutMerge(host());
    expect(getStudioActiveDrawingGroupId()).toBe("mine");
  });

  it("합칠 수 없으면 이유만 알리고 고른 것과 원고를 그대로 둔다", async () => {
    const run = host({ selectedIds: ["upper"] });
    await runStudioCutMerge(run);
    expect(run.reportError).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("컷 두 개를 함께 고르세요"));
    expect(run.select).not.toHaveBeenCalled();
    expect(run.announce).not.toHaveBeenCalled();
  });

  it("편집이 잠겼거나 그리는 중이면 할 일을 알리고, 불러오는 사이 원고가 바뀌었으면 손대지 않는다", async () => {
    const locked = host({ applyPageMove: vi.fn(() => null) });
    await runStudioCutMerge(locked);
    expect(locked.reportError).toHaveBeenCalledExactlyOnceWith("지금은 컷을 합칠 수 없어요. 편집 잠금을 풀거나 하던 그리기를 마친 뒤 다시 눌러 주세요.");
    const stale = host({ isCurrent: () => false });
    await runStudioCutMerge(stale);
    expect(stale.applyPageMove).not.toHaveBeenCalled();
    expect(stale.reportError).not.toHaveBeenCalled();
  });

  it("커밋이 거절되면 커밋이 알린 이유를 덮어쓰지 않는다", async () => {
    const run = host({ applyPageMove: vi.fn<StudioCutMergeHost["applyPageMove"]>((plan) => { plan(page); return null; }) });
    await runStudioCutMerge(run);
    expect(run.reportError).not.toHaveBeenCalled();
    expect(run.select).not.toHaveBeenCalled();
  });

  it("합칠 수 없는 까닭마다 다른 안내가 있다", () => {
    const reasons: StudioCutMergeBlock[] = ["pick-two", "locked", "hidden", "backgrounds", "apart", "cut-between", "hole", "too-complex"];
    expect(new Set(reasons.map(studioCutMergeBlockCopy)).size).toBe(reasons.length);
  });

  it("바뀐 것이 있을 때만 그 줄을 적는다", () => {
    const quiet = { gap: 0, hasOtherLook: false, hasPicture: false, joinedTwins: 0, revealed: [], foldersStayApart: false, leftTeamPins: 0 };
    expect(studioCutMergeDoneCopy(quiet)).toBe("두 컷을 한 컷으로 합쳤어요.");
    const all = studioCutMergeDoneCopy({ gap: 24, hasOtherLook: true, hasPicture: true, joinedTwins: 3, revealed: elements.slice(2), foldersStayApart: true, leftTeamPins: 2 });
    for (const part of ["24px", "먼저 읽는 컷", "배경 그림", "3개는 한 장씩으로", "그림 1개", "컷 폴더는 둘로", "팀 댓글 2개"]) expect(all).toContain(part);
  });
});
