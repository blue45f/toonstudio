// @vitest-environment jsdom

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  STUDIO_ALL_BRUSH_CATALOG_ITEMS,
  STUDIO_LIBRARY_ALL_BRUSH_CATALOG_ITEMS,
} from "./studio-brush-catalog";
import { STUDIO_V6_BRUSH_CATALOG_ITEMS } from "./studio-brush-catalog-brush";
import {
  BRUSH_STUDIO_V6_NODES,
  BRUSH_STUDIO_V6_RECIPES,
} from "./stroke-sandbox/brush-studio-engine";
import { StudioBrushLibrarySheet } from "./StudioBrushLibrarySheet";

const VERSION_LABEL_PATTERN = /\b[Vv]\d+\b|BRUSH_STUDIO_V\d+/u;

/** Names are also accessible selection labels: collisions must identify both saved IDs. */
describe("complete brush catalogue selection labels", () => {
  it("keeps every registered name non-empty and unambiguous", () => {
    const byName = new Map<string, string[]>();
    for (const item of STUDIO_ALL_BRUSH_CATALOG_ITEMS) {
      const name = item.name.normalize("NFKC").trim().toLocaleLowerCase("ko-KR");
      expect(name, item.id).not.toBe("");
      byName.set(name, [...(byName.get(name) ?? []), item.id]);
    }
    const collisions = [...byName].filter(([, ids]) => ids.length > 1);
    expect(collisions, "Ambiguous displayed names and their stable IDs").toEqual([]);
  });

  it("exposes zero version labels or internal spec identifiers in user-visible brush copy", () => {
    const violations: string[] = [];

    const checkFields = (
      source: string,
      id: string,
      fields: Readonly<Record<string, string | undefined>>,
    ) => {
      for (const [field, value] of Object.entries(fields)) {
        if (value && VERSION_LABEL_PATTERN.test(value)) {
          violations.push(`${source}[${id}].${field}=${value}`);
        }
      }
    };

    for (const item of STUDIO_ALL_BRUSH_CATALOG_ITEMS) {
      checkFields("all-catalog", item.id, {
        name: item.name,
        shortName: item.shortName,
        hint: item.hint,
      });
    }
    for (const item of STUDIO_LIBRARY_ALL_BRUSH_CATALOG_ITEMS) {
      checkFields("library-catalog", item.id, {
        name: item.name,
        shortName: item.shortName,
        hint: item.hint,
      });
    }
    for (const recipe of BRUSH_STUDIO_V6_RECIPES) {
      checkFields("recipe", recipe.id, {
        label: recipe.label,
        description: recipe.description,
      });
    }
    for (const node of BRUSH_STUDIO_V6_NODES) {
      checkFields("engine-node", node.id, {
        label: node.label,
        description: node.description,
      });
    }

    expect(violations).toEqual([]);
  });

  it("renders zero visible V6 labels in StudioBrushLibrarySheet", () => {
    const materialBrush = STUDIO_V6_BRUSH_CATALOG_ITEMS[0];
    expect(materialBrush).toBeDefined();
    const html = renderToStaticMarkup(
      createElement(StudioBrushLibrarySheet, {
        open: true,
        activeBrushId: materialBrush!.id,
        restoredView: { tab: "all", query: "", viewMode: "stroke" },
        onClose: () => undefined,
        onSelect: () => undefined,
      }),
    );
    const dom = new DOMParser().parseFromString(html, "text/html");
    const visibleText = dom.body.textContent ?? "";

    expect(html).toContain(`data-studio-brush-profile-card="${materialBrush!.id}"`);
    expect(visibleText).not.toMatch(/\b[Vv]6\b/u);
    expect(visibleText).not.toContain("신형");
  });
});
