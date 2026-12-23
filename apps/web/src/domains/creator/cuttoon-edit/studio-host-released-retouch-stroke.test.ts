import { describe, expect, it, vi } from "vitest";

import { createReleasedStrokeQueue } from "../workspace/released-stroke-queue";
import {
  releaseStudioRetouchStroke, saveReleasedRetouchStroke, type ReleasedRetouchStrokeHost, type StudioReleasedStrokeTool,
} from "./studio-host-released-retouch-stroke";

import type { El } from "../studio-element-model";
import type { StudioRetouchDrawing } from "./studio-host-retouch-live";

// 그림을 PNG로 만드는 일은 브라우저가 한다. 여기서는 캔버스가 스스로 든 글자를 그림으로 삼는다.
vi.mock("../project/page-editor-runtime-loaders", () => ({
  loadStudioPixelEditBrushRuntime: async () => ({ encodeStudioRetouchCanvasPng: async (canvas: { src: string }) => canvas.src }),
}));

const image = (src: string, id = "img"): El => ({ id, type: "image", src, x: 0, y: 0, width: 200, height: 100, rotation: 0 });

function harness(elements: El[] = [image("원본")]) {
  const elementsRef: { current: readonly El[] } = { current: elements };
  let generation = 0;
  let scope = "작품";
  const host: ReleasedRetouchStrokeHost = {
    elementsRef,
    captureTicket: () => ({ authScopeKey: scope, workId: scope, accessGeneration: 0, documentGeneration: generation }),
    canApply: (ticket) => ticket.workId === scope && ticket.documentGeneration === generation,
    isLocked: () => false,
    commit: vi.fn((target: El, src: string) => {
      generation += 1;
      const next = elementsRef.current.map((element) => (element.id === target.id ? { ...element, src } as El : element));
      setTimeout(() => { elementsRef.current = next; }, 8); // 화면은 조금 뒤에 새 목록으로 다시 그려진다.
      return true;
    }),
  };
  return {
    host,
    elementsRef,
    shown: () => elementsRef.current.map((element) => (element.type === "image" ? element.src : element.type)),
    /** 문서의 다른 곳이나 이 그림이 바뀐다. */
    edit(next: El[]) { generation += 1; elementsRef.current = next; },
    leaveWork() { scope = "다른 작품"; },
  };
}

const live = () => new AbortController().signal;

describe("뗀 리터치 획을 문서에 넣기", () => {
  it("지금 문서의 그림 위에 그려 넣고, 문서가 새 그림을 가리킨 뒤에 끝난다", async () => {
    const h = harness();
    await saveReleasedRetouchStroke({ elementId: "img", signal: live(), host: h.host, render: async (target) => `${target.src}+획` });
    expect(h.shown()).toEqual(["원본+획"]);
  });

  it("그리는 사이 문서의 다른 곳이 바뀌어도 획을 버리지 않고, 그 변경도 남긴다", async () => {
    const h = harness();
    await saveReleasedRetouchStroke({
      elementId: "img", signal: live(), host: h.host,
      render: async (target) => { h.edit([image("원본"), image("새로 넣은 그림", "other")]); return `${target.src}+획`; },
    });
    expect(h.shown()).toEqual(["원본+획", "새로 넣은 그림"]);
  });

  it("그리는 사이 이 그림이 바뀌면 바뀐 그림 위에 다시 그린다", async () => {
    const h = harness();
    const render = vi.fn(async (target: { src: string }) => {
      if (target.src === "원본") h.edit([image("다른 사람이 고친 그림")]);
      return `${target.src}+획`;
    });
    await saveReleasedRetouchStroke({ elementId: "img", signal: live(), host: h.host, render });
    expect(h.shown()).toEqual(["다른 사람이 고친 그림+획"]);
    expect(render).toHaveBeenCalledTimes(2);
  });

  it("취소한 획, 잠긴 그림, 사라진 그림, 다른 작품으로 옮긴 뒤에는 넣지 않는다", async () => {
    const cancelled = harness(), locked = harness(), gone = harness([]), moved = harness();
    const controller = new AbortController();
    await saveReleasedRetouchStroke({ elementId: "img", signal: controller.signal, host: cancelled.host, render: async () => { controller.abort(); return "획"; } });
    await saveReleasedRetouchStroke({ elementId: "img", signal: live(), host: { ...locked.host, isLocked: () => true }, render: async () => "획" });
    await saveReleasedRetouchStroke({ elementId: "img", signal: live(), host: gone.host, render: async () => "획" });
    await saveReleasedRetouchStroke({ elementId: "img", signal: live(), host: moved.host, render: async () => { moved.leaveWork(); return "획"; } });
    for (const h of [cancelled, locked, gone, moved]) expect(h.host.commit).not.toHaveBeenCalled();
  });

  it("문서에 들어간 순간부터는 저장 중인 획이 아니다: 화면이 다시 그려지기 전에 되돌려도 문서의 실행 취소로 간다", async () => {
    const h = harness(), queue = createReleasedStrokeQueue<StudioReleasedStrokeTool>();
    const drawing = {
      tool: { tool: "wetMix" }, on: async (src: string) => ({ status: "drawn", canvas: { src: `${src}+획` } }),
      beforeCommit: vi.fn(), committed: vi.fn(), done: vi.fn(), dropped: vi.fn(),
    } as unknown as StudioRetouchDrawing;
    const seen: unknown[] = [];
    const commit: ReleasedRetouchStrokeHost["commit"] = (target, src) => {
      seen.push(queue.size());
      const done = h.host.commit(target, src);
      setTimeout(() => seen.push(h.shown()[0], queue.size(), queue.cancelLatest()), 2);
      return done;
    };
    await releaseStudioRetouchStroke({
      settings: { tool: "wetMix" } as never, elementId: "img", points: [], drawing, queue,
      host: { ...h.host, commit }, report: vi.fn(), failedMessage: "실패",
    });
    expect(seen).toEqual([1, "원본", 0, false]);
    expect(h.shown()).toEqual(["원본+획"]);
  });

  it("바뀐 픽셀이 없으면 실행 취소 기록을 만들지 않는다", async () => {
    const h = harness();
    await saveReleasedRetouchStroke({ elementId: "img", signal: live(), host: h.host, render: async (target) => target.src });
    expect(h.host.commit).not.toHaveBeenCalled();
  });
});
