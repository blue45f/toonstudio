/** 재단 안내선을 함께 편집하는 사람에게 보내고 받기: 그대로 닿는 값, 지우기와 되돌리기, 복제한 페이지, 손상된 값. */
import { describe, expect, it } from "vitest";

import { StudioCrdtDocument } from "./studio-crdt-document";
import { reconcileStudioCrdtSceneGraphPages } from "./studio-crdt-page-bridge";
import { hasSameStudioCrdtPageMetadata, studioPageToCrdtPage, validateStudioCrdtPagePayload } from "./studio-crdt-page-payload";
import { publishStudioCrdtSceneGraphDiff } from "./studio-crdt-scene-publisher";
import { duplicateMirroredPage, duplicatePageState } from "../workspace/pages";

import type { PageState } from "../project/page-state";

const page: PageState = { id: "page", elements: [], bg: "#fff", bgGrad: null, canvasH: 1_020, note: "메모" };
const printFrames = [{ trim: { x: 41.02, y: 59.25, width: 638.02, height: 902.35 }, bleed: 14.01, inner: { x: 71.4, y: 89.63, width: 577.26, height: 841.58 } }];
const printed: PageState = { ...page, printFrames };

/** 내가 바꾼 페이지를 차례로 보내고, 그때마다 동료가 보는 페이지를 돌려준다. 시작할 때는 둘 다 `page` 하나를 연다. */
function share(...steps: readonly (readonly PageState[])[]): readonly (readonly PageState[])[] {
  const mine = new StudioCrdtDocument();
  const theirs = new StudioCrdtDocument();
  try {
    let sent: readonly PageState[] = [page];
    let seen: readonly PageState[] = [page];
    return steps.map((next) => {
      publishStudioCrdtSceneGraphDiff(mine, [...sent], [...next]);
      theirs.applyUpdate(mine.encodeStateAsUpdate());
      sent = next;
      seen = reconcileStudioCrdtSceneGraphPages([...seen], [], [], theirs.getPages()).pages;
      return seen;
    });
  } finally {
    mine.destroy();
    theirs.destroy();
  }
}

describe("재단 안내선의 실시간 공유", () => {
  it("동료의 페이지에 그대로 닿고, 지우면 함께 지워지고, 되돌리면 다시 나타난다", () => {
    const cleared = { ...printed, printFrames: undefined };
    const [shown, hidden, restored, hiddenAgain] = share([printed], [cleared], [printed], [cleared]).map(([first]) => first);
    expect(shown).toMatchObject({ note: "메모", printFrames });
    expect(hidden).not.toHaveProperty("printFrames");
    expect(hidden).toMatchObject({ note: "메모", canvasH: 1_020 });
    expect(restored).toMatchObject({ note: "메모", printFrames });
    expect(hiddenAgain).not.toHaveProperty("printFrames");
  });

  it("복제한 페이지와 뒤집어 복제한 페이지도 재단 안내선을 지니고 닿는다", () => {
    const copy = duplicatePageState(printed, () => "copy");
    const mirrored = duplicateMirroredPage(printed, () => "mirrored", 720);
    const [seen] = share([printed, copy, mirrored]);
    expect(seen!.map(({ id, printFrames: frames }) => [id, frames])).toEqual([["page", printFrames], ["copy", printFrames], ["mirrored", mirrored.printFrames]]);
    expect(mirrored.printFrames).not.toEqual(printFrames);
  });

  it("재단 안내선이 바뀐 페이지는 다시 보낸다", () => {
    expect(hasSameStudioCrdtPageMetadata(printed, { ...printed })).toBe(true);
    expect(hasSameStudioCrdtPageMetadata(page, printed)).toBe(false);
    expect(hasSameStudioCrdtPageMetadata(printed, { ...printed, printFrames: undefined })).toBe(false);
    expect(studioPageToCrdtPage({ ...printed, printFrames: undefined }).payload.props).not.toHaveProperty("printFrames");
  });

  it.each([[[]], [null], [[{ ...printFrames[0], bleed: -1 }]], [[{ ...printFrames[0], label: "A4" }]], [[...printFrames, ...printFrames, ...printFrames]]])("손상된 값 %j은(는) 보내지도 받지도 않는다", (broken) => {
    const props = { bg: "#fff", bgGrad: null, canvasH: 1_020 };
    expect(validateStudioCrdtPagePayload({ version: 1, props: { ...props, printFrames: JSON.parse(JSON.stringify(printFrames)) } }).props.printFrames).toEqual(printFrames);
    expect(() => validateStudioCrdtPagePayload({ version: 1, props: { ...props, printFrames: broken } })).toThrow("페이지 재단선이 올바르지 않아요.");
  });
});
