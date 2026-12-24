import { describe, expect, it } from "vitest";

import { buildThumbNodes } from "../studio-page-thumbs";
import { studioProjectPreviewFromAutosave } from "./studio-autosave-preview-page";

import type { StudioAutosavePayload } from "../studio-autosave";

const stroke = (id: string, groupId: string) => ({ id, type: "draw", mode: "pen", points: [100, 100, 400, 100], stroke: "#111111", strokeWidth: 8, groupId });
const previewOf = (page: object) => studioProjectPreviewFromAutosave({ version: 7, savedAt: "2026-12-10T00:00:00Z", pagesList: [page] } as unknown as StudioAutosavePayload)!.page;

describe("기기에 남은 원고의 미리보기", () => {
  it("넓은 원고는 그 너비로 보여 준다", () => {
    expect(previewOf({ id: "p", canvasW: 1920, canvasH: 1080, elements: [stroke("a", "ink")] }).canvasW).toBe(1920);
    expect(previewOf({ id: "p", canvasH: 1080, elements: [stroke("a", "ink")] })).not.toHaveProperty("canvasW");
  });

  it("숨긴 폴더의 그림은 보여 주지 않는다", () => {
    const page = previewOf({ id: "p", canvasH: 1080, groups: [{ id: "ink", name: "선화" }, { id: "rough", name: "밑그림", hidden: true }], elements: [stroke("a", "ink"), stroke("b", "rough")] });
    expect(buildThumbNodes(page).nodes.map(({ key }) => key)).toEqual(["a"]);
  });
});
