// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { studioCoreBrushCatalogItemById } from "../studio-brush-catalog-core";
import { studioBrushPackDescriptorById } from "../studio-brush-pack-index";
import { BRUSH_QUALITY_CATALOG } from "./brush-studio-quality-catalog";
import { StarterBrushStroke } from "./StarterBrushStroke";

afterEach(cleanup);

describe("StarterBrushStroke", () => {
  it("시작 브러시마다 등록된 획 모양이 있다", () => {
    const missing = BRUSH_QUALITY_CATALOG
      .filter((entry) => !studioBrushPackDescriptorById(entry.id) && !studioCoreBrushCatalogItemById(entry.id))
      .map((entry) => entry.id);
    expect(missing).toEqual([]);
  });

  it("종류가 다른 브러시는 다른 획으로 그린다", () => {
    const shapes = new Set(BRUSH_QUALITY_CATALOG.map((entry) => {
      const { container, unmount } = render(<StarterBrushStroke brushId={entry.id} />);
      const markup = container.innerHTML;
      unmount();
      expect(markup).toMatch(/<(path|circle)/u);
      return markup;
    }));
    expect(shapes.size).toBeGreaterThan(4);
  });
});
