import { describe, expect, it } from "vitest";
import type { ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import { CLIP_TIMELINE_ITEM_KIND } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-timeline";
import { convertClipDocumentToStudioElements } from "./clip-convert";
import { clipDocument, clipIds, clipLayer, stubEncoder } from "./clip-convert-test-kit";
import { clipTimelineNotes } from "./clip-timeline-convert";

const PIXEL = { extent: { x: 0, y: 0, width: 1, height: 1 }, pixels: new Uint8Array(4) };
const animation = (name: string | null, active = true) =>
  ({ timeline: { kind: CLIP_TIMELINE_ITEM_KIND.animationFolder, active, values: new Map([["ImageCelName", { numbers: [0], tag: name }]]) } });

/** 셀 폴더(셀 "2"는 폴더, "1"이 보인다), 구간 밖의 래스터, 용지 아닌 배경. */
const LAYERS: readonly ClipLayer[] = [
  clipLayer({ index: 0, kind: "folder", name: "셀", ...animation("1") }),
  clipLayer({ index: 1, kind: "folder", name: "2", parentIndex: 0, effectiveVisible: false, timelineHidden: true }),
  clipLayer({ index: 2, kind: "raster", name: "셀 안", parentIndex: 1, effectiveVisible: false, ...PIXEL }),
  clipLayer({ index: 3, kind: "raster", name: "3", parentIndex: 0, effectiveVisible: false, timelineHidden: true, ...PIXEL }),
  clipLayer({ index: 4, kind: "raster", name: "1", parentIndex: 0, ...PIXEL }),
  clipLayer({ index: 5, kind: "raster", name: "구간 밖", effectiveVisible: false, timelineHidden: true, ...PIXEL }),
  clipLayer({ index: 6, kind: "raster", name: "배경", ...PIXEL }),
];

describe("타임라인이 있는 .clip 변환", () => {
  it("현재 프레임의 셀만 보이고 나머지 셀과 구간 밖의 레이어는 숨긴 요소로 남는다", async () => {
    const { elements, groups, skipped } = await convertClipDocumentToStudioElements(clipDocument(LAYERS), { canvasWidth: 1000, createId: clipIds(), mediaByLayerIndex: new Map(), encodeRgba: stubEncoder });
    expect(elements.map(({ name, hidden }) => [name, hidden === true])).toEqual([["배경", false], ["구간 밖", true], ["1", false], ["3", true], ["셀 안", false]]);
    // 폴더 셀의 안쪽 요소는 저장된 표시를 지키고, 폴더의 그룹이 숨는다.
    expect(groups.map(({ name, hidden }) => [name, hidden])).toEqual([["셀", false], ["셀 / 2", true]]);
    expect(skipped.map(({ layerName, reason }) => [layerName, reason])).toEqual([
      ["타임라인", "애니메이션 폴더는 현재 프레임의 셀만 보이게 하고 나머지 셀 2장은 숨겨 가져왔어요."],
      ["타임라인", "현재 프레임에 나오지 않는 레이어 1개는 숨겨 가져왔어요."],
    ]);
  });

  it("셀을 고르지 않는 폴더의 숨긴 레이어는 셀로 세지 않는다", () => {
    const folder = clipLayer({ index: 0, kind: "folder", timeline: { kind: CLIP_TIMELINE_ITEM_KIND.keyframeFolder, active: true, values: new Map() } });
    const child = clipLayer({ index: 1, kind: "raster", parentIndex: 0, timelineHidden: true });
    expect(clipTimelineNotes({ layers: [folder, child] })).toEqual(["현재 프레임에 나오지 않는 레이어 1개는 숨겨 가져왔어요."]);
    expect(clipTimelineNotes({ layers: [clipLayer({ index: 0, kind: "folder", ...animation(null) }), clipLayer({ index: 1, kind: "raster", parentIndex: 0 })] })).toEqual([]);
  });

  it("키프레임이 걸린 레이어는 움직임을 옮기지 않았다고 알린다", () => {
    const transform = { center: { x: 0, y: 0 }, position: { x: 1, y: 0 }, scaleX: 1, scaleY: 1, rotationDegrees: 0 };
    const layers = [clipLayer({ index: 0, kind: "keyframe" }), clipLayer({ index: 1, kind: "image-material", transform }), clipLayer({ index: 2, kind: "raster", maskTransform: transform }), clipLayer({ index: 3, kind: "raster" })];
    expect(clipTimelineNotes({ layers })).toEqual(["키프레임이 걸린 레이어 3개는 현재 프레임의 자리와 크기로 가져왔어요. 움직임은 가져오지 않아요."]);
  });
});
