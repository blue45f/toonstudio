/** 페이지가 지닌 재단 안내선: 복제와 좌우 반전, 비우기, 크기 바꾸기, 되돌리기, 저장과 다시 열기, 손상된 값. */
import { describe, expect, it } from "vitest";

import { createDefaultStudioDrawingAssistDocument } from "../brush/studio-drawing-assist-document";
import { createStudioAdvancedRulerOfType } from "../workspace/advanced-ruler-document";
import { applyStudioPageCanvasSize } from "../canvas/studio-page-canvas-size";
import { parseStudioProjectFile, serializeStudioProjectFile } from "../project/project-file";
import { parseStudioAutosave, serializeStudioAutosave } from "../studio-autosave";
import { clearPage, duplicateMirroredPage, duplicatePageState, insertBlankPageAt } from "../workspace/pages";
import { summarizeStudioHistorySnapshot } from "../workspace/pages-history-command-journal";
import { appendStudioPagesHistorySnapshot } from "../workspace/pending-stroke-durability";
import { mirrorStudioPrintFrames, moveStudioPrintFrames } from "./studio-page-print-frames";

import type { PageState } from "../project/page-state";
import type { StudioPrintFrame } from "@toonstudio/contracts/studio-print-frame";

const CANVAS_W = 720;
const box = (x: number, width: number) => ({ x, y: 94, width, height: 832 });
const single: readonly StudioPrintFrame[] = [{ trim: box(41.02, 638.02), bleed: 14.01, inner: box(80, 577.26) }];
const page = (printFrames?: readonly StudioPrintFrame[]): PageState => ({
  id: "page", elements: [{ id: "text", type: "text", text: "대사", x: 10, y: 20, width: 100, fontSize: 20, fill: "#111", rotation: 0 }], bg: "#fff", bgGrad: null, canvasH: 1_020,
  ...(printFrames === undefined ? {} : { printFrames }),
});
function ids(): () => string {
  let value = 0;
  return () => `new-${++value}`;
}

describe("mirrorStudioPrintFrames", () => {
  it("가로 자리만 뒤집고, 두 번 뒤집으면 제자리다", () => {
    const mirrored = mirrorStudioPrintFrames(single, CANVAS_W)!;
    expect(mirrored).toEqual([{ trim: box(40.96, 638.02), bleed: 14.01, inner: box(62.74, 577.26) }]);
    expect(mirrorStudioPrintFrames(mirrored, CANVAS_W)).toEqual(single);
  });

  it("펼침면은 두 쪽이 자리를 바꾸므로 차례도 바꿔 왼쪽 쪽을 먼저 적는다", () => {
    const spread = [{ trim: box(100, 500), bleed: 10, inner: null }, { trim: box(700, 640), bleed: 0, inner: box(720, 600) }];
    expect(mirrorStudioPrintFrames(spread, 1_440)).toEqual([{ trim: box(100, 640), bleed: 0, inner: box(120, 600) }, { trim: box(840, 500), bleed: 10, inner: null }]);
  });

  it("없거나 손상됐거나 한도를 넘게 되면 두지 않는다", () => {
    expect(mirrorStudioPrintFrames(undefined, CANVAS_W)).toBeUndefined();
    expect(mirrorStudioPrintFrames([{ trim: box(0, 0), bleed: 0, inner: null }], CANVAS_W)).toBeUndefined();
    expect(mirrorStudioPrintFrames([{ trim: box(-100_000, 100), bleed: 0, inner: null }], CANVAS_W)).toBeUndefined();
  });
});

describe("재단 안내선을 지닌 페이지", () => {
  it("복제하면 따라가고, 좌우를 뒤집어 복제하면 뒤집힌다. 원본은 그대로다", () => {
    const source = page(single);
    expect(duplicatePageState(source, ids()).printFrames).toEqual(single);
    expect(duplicateMirroredPage(source, ids(), CANVAS_W).printFrames).toEqual(mirrorStudioPrintFrames(single, CANVAS_W));
    expect(source).toEqual(page(single));
    // 재단 안내선이 없는 페이지에는 키도 남기지 않는다.
    expect(duplicatePageState(page(), ids())).not.toHaveProperty("printFrames");
    expect(duplicateMirroredPage(page(), ids(), CANVAS_W)).not.toHaveProperty("printFrames");
  });

  it("내용만 비우면 남고, 새 빈 페이지에는 옮겨 가지 않는다", () => {
    const [cleared] = clearPage([page(single)], "page");
    expect(cleared).toMatchObject({ elements: [], printFrames: single });
    expect(insertBlankPageAt([page(single)], 1, ids())[1]).not.toHaveProperty("printFrames");
  });

  it("내용을 옮기지 않고 페이지의 크기만 바꾸면 자리를 지킨다", () => {
    let resized = page(single);
    const isApplied = applyStudioPageCanvasSize({
      page: resized, size: { width: 1_080, height: 2_000 }, disabled: false, reportError: (message) => { throw new Error(message); },
      commit: (patch) => { resized = { ...resized, ...patch }; return true; },
    });
    expect(isApplied).toBe(true);
    expect(resized).toMatchObject({ canvasW: 1_080, canvasH: 2_000, printFrames: single });
  });

  it("지운 단계를 되돌리면 그대로 돌아오고, 되돌리기 기록은 재단 안내선만 다른 상태도 가려낸다", () => {
    const before = [page(single)];
    const after = [{ ...page(single), printFrames: undefined }];
    const { history, historyIndex } = appendStudioPagesHistorySnapshot([before], 0, after);
    expect(history[historyIndex]?.[0]?.printFrames).toBeUndefined();
    expect(history[historyIndex - 1]?.[0]?.printFrames).toEqual(single);
    const digest = (pages: readonly PageState[]) => summarizeStudioHistorySnapshot(pages, 0).contentDigest;
    expect(digest(after)).not.toBe(digest(before));
    expect(digest([page(single)])).toBe(digest(before));
  });

  it("프로젝트 파일과 자동 저장에 그대로 남는다", () => {
    const pagesList = [page(single)];
    const file = JSON.parse(serializeStudioProjectFile({ version: 2, pagesList }));
    expect(file.version).toBe(8);
    expect(parseStudioProjectFile(file).pagesList[0].printFrames).toEqual(single);
    const saved = serializeStudioAutosave({ version: 2, savedAt: "2026-12-23T00:00:00.000Z", pagesList });
    expect(JSON.parse(saved)).toMatchObject({ kind: "studio-print-guide-autosave", version: 8 });
    expect(parseStudioAutosave(serializeStudioAutosave({ version: 2, savedAt: "2026-12-23T00:00:00.000Z", pagesList }))?.pagesList[0]).toMatchObject({ printFrames: single });
  });

  it("타원 자만 포함해도 새 버전이며, 설정을 비워도 열린 새 버전을 내리지 않는다", () => {
    const viewport = { canvasWidth: 720, canvasHeight: 1020 };
    const ruler = createStudioAdvancedRulerOfType("concentric", { id: "ring", name: "타원", ...viewport });
    if (ruler.type !== "concentric") throw new Error("expected concentric ruler");
    const ellipse = { ratio: 0.5, angleDeg: 25 };
    const assist = createDefaultStudioDrawingAssistDocument(viewport);
    const pagesList = [{ ...page(), drawingAssist: { ...assist, advanced: { ...assist.advanced, rulers: [{ ...ruler, ellipse }] } } }];
    const file = JSON.parse(serializeStudioProjectFile({ version: 2, pagesList }));
    expect(file.version).toBe(8);
    expect(parseStudioProjectFile(file).pagesList[0].drawingAssist).toMatchObject({ advanced: { rulers: [{ ellipse }] } });
    expect(JSON.parse(serializeStudioProjectFile({ version: 8, pagesList: [page()] })).version).toBe(8);
    expect(JSON.parse(serializeStudioProjectFile({ version: 2, pagesList: [{ ...page(), printFrames: undefined }] })).version).toBe(2);
  });
  it("재단 안내선이 손상된 프로젝트 파일은 열지 않고 까닭을 알린다", () => {
    const file = JSON.parse(serializeStudioProjectFile({ version: 2, pagesList: [page(single)] })) as { pagesList: { printFrames: unknown }[] };
    for (const printFrames of [null, [], "A4", [{ trim: box(0, 100), bleed: -1, inner: null }], [{ trim: box(0, 200_000), bleed: 0, inner: null }]]) {
      file.pagesList[0]!.printFrames = printFrames;
      expect(() => parseStudioProjectFile(file)).toThrow("페이지 재단선이 손상되었거나 허용 범위를 벗어났어요.");
    }
  });
});

describe("페이지의 내용과 함께 옮긴 재단 안내선", () => {
  const paper: StudioPrintFrame = { trim: { x: 40, y: 60, width: 640, height: 900 }, bleed: 12, inner: { x: 80, y: 100, width: 560, height: 820 } };
  const below = (line: number, dy: number) => ({ x, y }: { readonly x: number; readonly y: number }) => ({ x, y: y >= line ? y + dy : y });

  it("페이지를 자르거나 늘리면 그림과 함께 밀리고, 페이지 밖에도 남는다", () => {
    expect(moveStudioPrintFrames([paper], ({ x, y }) => ({ x: x - 100, y: y - 300.5 }))).toEqual([
      { trim: { x: -60, y: -240.5, width: 640, height: 900 }, bleed: 12, inner: { x: -20, y: -200.5, width: 560, height: 820 } },
    ]);
  });

  it("안을 지나는 자리에 여백을 넣으면 그만큼 길어지고, 위에 넣으면 통째로 내려가고, 아래에 넣으면 그대로다", () => {
    expect(moveStudioPrintFrames([paper], below(500, 300))).toEqual([{ ...paper, trim: { ...paper.trim, height: 1200 }, inner: { ...paper.inner, height: 1120 } }]);
    expect(moveStudioPrintFrames([{ ...paper, inner: null }], below(20, 300))).toEqual([{ ...paper, trim: { ...paper.trim, y: 360 }, inner: null }]);
    expect(moveStudioPrintFrames([paper], below(1000, 300))).toEqual([paper]);
  });

  it("뺀 구간에 통째로 든 상자는 납작해지지 않고 크기를 지킨다", () => {
    const squash = ({ x, y }: { readonly x: number; readonly y: number }) => ({ x, y: y >= 1500 ? y - 1500 : 0 });
    expect(moveStudioPrintFrames([{ ...paper, inner: null }], squash)).toEqual([{ trim: { x: 40, y: 0, width: 640, height: 900 }, bleed: 12, inner: null }]);
  });

  it("없거나 읽을 수 없는 값이면 옮기지 않는다", () => {
    for (const frames of [undefined, null, [], [{ trim: null }]]) expect(moveStudioPrintFrames(frames, (point) => point)).toBeUndefined();
  });
});
