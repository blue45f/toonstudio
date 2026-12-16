import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const adminCss = readFileSync(new URL("./admin-visual.css", import.meta.url), "utf8");

describe("admin visual identity contract", () => {
  it("gives protected administration routes the image-led visual language", () => {
    expect(adminCss).toContain('[data-admin-shell="true"]');
    expect(adminCss).toContain(".admin-nav-art");
    expect(adminCss).toContain('[data-admin-notice="true"]');
    expect(adminCss).toContain("@media(prefers-reduced-motion:reduce)");
  });
});
