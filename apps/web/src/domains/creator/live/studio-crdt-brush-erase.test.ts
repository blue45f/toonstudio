import {
  hasValidStudioLegacyPigmentArchiveStroke,
  STUDIO_LEGACY_PIGMENT_ARCHIVE_STROKE_VERSION,
} from "@toonstudio/contracts/studio-legacy-pigment-archive";
import { describe, expect, it } from "vitest";

import { captureStudioInkInputContractV2 } from "@/shared/lib/studio-ink-input-contract";

import { isStudioBrushEraseStroke, toStudioBrushEraseStroke } from "../brush/studio-brush-erase-stroke";
import { StudioCrdtDocument, type StudioCrdtStrokeInput, type StudioCrdtStrokeRecord } from "./studio-crdt-document";
import { studioCrdtStrokeToDrawElement, studioDrawElementToCrdtStroke } from "./studio-crdt-page-bridge";

import type { DrawEl } from "../studio-element-model";

// 브러시로 지운 획의 표시는 협업 문서를 오가도 그대로 남아야 두 화면이 같은 모양으로 지운다.
// 표시가 망가졌거나 모르는 판이면 버린다. 그 획은 색을 칠하지 않고 둥근 지우개로 남는다.

const PEN: DrawEl = {
  id: "brush-erase-stroke",
  type: "draw",
  kind: "freehand",
  mode: "pen",
  brush: "pen",
  sampleSpacing: 2,
  pressureModel: "linear-residual-path-v3",
  points: [10, 20, 30, 40],
  stroke: "#123456",
  strokeWidth: 12,
  opacity: 0.6,
  paintModel: "layered-flow-v1",
  inkInput: captureStudioInkInputContractV2("pen"),
  pressures: [0.3, 0.8],
  tiltXs: [10, 12],
  tiltYs: [-5, -8],
  twists: [30, 60],
  speeds: [0, 1.5],
  tangentialPressures: [-0.2, 0.3],
  altitudeAngles: [1.1, 0.9],
  azimuthAngles: [0.3, 0.6],
  contactWidths: [6, 7],
  contactHeights: [5, 6],
  sampleTimeOffsets: [0, 12],
};
const ERASE = toStudioBrushEraseStroke(PEN);
const ROUND: DrawEl = { ...ERASE, eraseWithBrush: undefined };

function record(input: StudioCrdtStrokeInput, orderIndex = 0): StudioCrdtStrokeRecord {
  return { ...input, status: "finalized", deleted: false, orderIndex };
}

describe("브러시로 지운 획 · 협업 문서 왕복", () => {
  it("표시와 기울기·접촉 기록을 그대로 되돌려 주고, 다시 써도 같은 페이로드가 나온다", () => {
    const input = studioDrawElementToCrdtStroke("page-1", ERASE);
    expect(input.payload.mode).toBe("eraser");
    expect(input.payload.extensions?.eraseWithBrush).toEqual({ version: 1, paintModel: "layered-flow-v1" });
    // 지우개 획의 최상위 칠 모델은 서버가 거절하므로 표시 안에만 있어야 한다.
    expect(Object.hasOwn(input.payload.extensions ?? {}, "paintModel")).toBe(false);

    const decoded = studioCrdtStrokeToDrawElement(record(input));
    expect(isStudioBrushEraseStroke(decoded)).toBe(true);
    expect(decoded).toMatchObject({
      mode: "eraser", brush: "pen", opacity: 0.6, eraseWithBrush: ERASE.eraseWithBrush,
      pressures: PEN.pressures, tiltXs: PEN.tiltXs, contactWidths: PEN.contactWidths,
      sampleTimeOffsets: PEN.sampleTimeOffsets,
    });
    expect(studioDrawElementToCrdtStroke("page-1", decoded)).toEqual(input);
  });

  it("둥근 지우개의 페이로드와 판은 그대로다", () => {
    const round = studioDrawElementToCrdtStroke("page-1", ROUND);
    expect(Object.hasOwn(round.payload.extensions ?? {}, "eraseWithBrush")).toBe(false);
    expect(studioDrawElementToCrdtStroke("page-1", ERASE).payload.version).toBe(round.payload.version);
    expect(Object.hasOwn(studioCrdtStrokeToDrawElement(record(round)), "eraseWithBrush")).toBe(false);
  });

  it("칠하는 획에 붙었거나 모르는 판인 표시는 쓰지도 읽지도 않는다", () => {
    const broken: readonly unknown[] = [{ version: 2 }, { version: 1, color: "#ff0000" }, true, []];
    for (const eraseWithBrush of broken) {
      const element = { ...ROUND };
      Reflect.set(element, "eraseWithBrush", eraseWithBrush);
      const written = studioDrawElementToCrdtStroke("page-1", element);
      expect(Object.hasOwn(written.payload.extensions ?? {}, "eraseWithBrush"), JSON.stringify(eraseWithBrush)).toBe(false);

      const { payload, ...rest } = studioDrawElementToCrdtStroke("page-1", ERASE);
      const extensions = { ...payload.extensions };
      Reflect.set(extensions, "eraseWithBrush", eraseWithBrush);
      const read = studioCrdtStrokeToDrawElement(record({ ...rest, payload: { ...payload, extensions } }));
      expect(read.mode).toBe("eraser");
      expect(Object.hasOwn(read, "eraseWithBrush"), JSON.stringify(eraseWithBrush)).toBe(false);
    }
    const painted = studioDrawElementToCrdtStroke("page-1", { ...PEN, eraseWithBrush: { version: 1 } });
    expect(Object.hasOwn(painted.payload.extensions ?? {}, "eraseWithBrush")).toBe(false);
  });

  it("보존 필드와 함께 v7로 담겨도 엄격 검사를 통과하고, 문서와 동료를 거쳐 표시를 되돌려 준다", () => {
    const input = studioDrawElementToCrdtStroke("page-1", { ...ERASE, colorizeMaskEnabled: false });
    expect(input.payload.version).toBe(STUDIO_LEGACY_PIGMENT_ARCHIVE_STROKE_VERSION);
    expect(hasValidStudioLegacyPigmentArchiveStroke(input.payload)).toBe(true);

    const author = new StudioCrdtDocument();
    let peer: StudioCrdtDocument | undefined;
    try {
      author.addStroke(input);
      peer = new StudioCrdtDocument(author.encodeStateAsUpdate());
      for (const document of [author, peer]) {
        const stored = document.getStroke(input.id);
        if (!stored) throw new Error("문서에서 획을 찾지 못했다.");
        expect(studioCrdtStrokeToDrawElement(stored).eraseWithBrush).toEqual(ERASE.eraseWithBrush);
      }
    } finally {
      peer?.destroy();
      author.destroy();
    }
  });
});
