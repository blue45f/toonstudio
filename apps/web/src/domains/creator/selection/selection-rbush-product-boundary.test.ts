import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { readStudioCuttoonEditorSource } from "../studio-cuttoon-editor/read-studio-cuttoon-editor-source";
import { selectIdsByMarquee as marqueeImplementation } from "./studio-object-selection-marquee";
import { pickObjectIdAtPoint as pickImplementation } from "./studio-object-selection-pick";
import {
  pickObjectIdAtPoint,
  selectIdsByMarquee,
} from "./selection";

describe("selection hit helpers used by product marquee / pick paths", () => {
  it("selects marquee hits through selectIdsByMarquee used by StudioPage", () => {
    const items = [
      { id: "a", x: 0, y: 0, w: 10, h: 10 },
      { id: "b", x: 20, y: 20, w: 10, h: 10 },
      { id: "c", x: 5, y: 5, w: 10, h: 10 },
      { id: "far", x: 200, y: 200, w: 5, h: 5 },
    ];
    const hits = selectIdsByMarquee(
      items,
      (item) => ({ x: item.x, y: item.y, w: item.w, h: item.h }),
      { x: 0, y: 0, w: 18, h: 18 },
    );
    expect(hits.sort()).toEqual(["a", "c"]);
  });

  it("picks the topmost document object at a point", () => {
    const items = [
      { id: "back", x: 0, y: 0, w: 100, h: 100 },
      { id: "front", x: 10, y: 10, w: 20, h: 20 },
      { id: "side", x: 80, y: 80, w: 10, h: 10 },
    ];
    const id = pickObjectIdAtPoint(
      items,
      (item) => ({ x: item.x, y: item.y, w: item.w, h: item.h }),
      { x: 15, y: 15 },
    );
    expect(id).toBe("front");
    expect(pickObjectIdAtPoint(
      items,
      (item) => ({ x: item.x, y: item.y, w: item.w, h: item.h }),
      { x: 500, y: 500 },
    )).toBeNull();
  });

  it("StudioPage marquee completion calls the selection facade", () => {
    const page = readStudioCuttoonEditorSource();
    expect(page).toContain("applyGroupSelectionState(planStudioMarqueeSelection({");
    const completion = readFileSync(new URL("./studio-marquee-selection.ts", import.meta.url), "utf8");
    expect(completion).toMatch(/const hitIds = selectIdsByMarquee\(/u);
    expect(completion).toContain("selectIdsByLasso(");

    const selectionFacade = readFileSync(
      new URL("./selection.ts", import.meta.url),
      "utf8",
    );
    expect(selectionFacade).toContain(
      'from "./studio-object-selection-marquee"',
    );
    expect(selectionFacade).toContain(
      'from "./studio-object-selection-pick"',
    );

    expect(selectIdsByMarquee).toBe(marqueeImplementation);
    expect(pickObjectIdAtPoint).toBe(pickImplementation);

    const marqueeModule = readFileSync(
      new URL("./studio-object-selection-marquee.ts", import.meta.url),
      "utf8",
    );
    const pickModule = readFileSync(
      new URL("./studio-object-selection-pick.ts", import.meta.url),
      "utf8",
    );
    expect(marqueeModule).toContain("export function selectIdsByMarquee");
    expect(pickModule).toContain("export function pickObjectIdAtPoint");
  });

  it("large-doc spatial index remains available on the hybrid object-pick path", () => {
    const hybrid = readFileSync(
      new URL("../hybrid-dcc/studio-hybrid-brush-filter-edit-runtime.ts", import.meta.url),
      "utf8",
    );
    expect(hybrid).toContain('from "../render/studio-engine-scene-spatial-index"');
    expect(hybrid).toContain("createStudioEngineSceneSpatialIndex");
    expect(hybrid).toContain("hitTestPoint");
  });
});
