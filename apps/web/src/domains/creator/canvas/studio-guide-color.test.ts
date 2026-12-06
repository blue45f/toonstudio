// @vitest-environment jsdom

import { describe, expect, it } from "vitest";

import {
  normalizeStudioGuideColor,
  requestStudioGuideColor,
  resetStudioGuideColorForTests,
  studioGuideColorForDocument,
  studioGuideColorStroke,
  STUDIO_GUIDE_COLOR_DEFAULT,
  STUDIO_GUIDE_COLOR_EVENT,
} from "./studio-guide-color";

describe("studio guide color", () => {
  it("keeps the default blue and drops it from the document", () => {
    expect(normalizeStudioGuideColor(undefined)).toBe(STUDIO_GUIDE_COLOR_DEFAULT);
    expect(normalizeStudioGuideColor("  #FF00AA ")).toBe("#ff00aa");
    expect(normalizeStudioGuideColor("blue")).toBe(STUDIO_GUIDE_COLOR_DEFAULT);
    expect(studioGuideColorForDocument(STUDIO_GUIDE_COLOR_DEFAULT)).toBeUndefined();
    expect(studioGuideColorForDocument("#ff00aa")).toBe("#ff00aa");
  });

  it("paints the same grid alphas the canvas already used", () => {
    expect(studioGuideColorStroke(STUDIO_GUIDE_COLOR_DEFAULT, "0.20")).toBe("rgba(37, 99, 235, 0.20)");
    expect(studioGuideColorStroke("#ff0000", "0.42")).toBe("rgba(255, 0, 0, 0.42)");
  });

  it("asks the page to store a chosen color", () => {
    const seen: string[] = [];
    const onColor = (event: Event) => {
      seen.push((event as CustomEvent<string>).detail);
    };
    window.addEventListener(STUDIO_GUIDE_COLOR_EVENT, onColor);
    try {
      expect(requestStudioGuideColor("#00ff00")).toBe("#00ff00");
      expect(seen).toEqual(["#00ff00"]);
    } finally {
      window.removeEventListener(STUDIO_GUIDE_COLOR_EVENT, onColor);
      resetStudioGuideColorForTests();
    }
  });
});
