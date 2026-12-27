import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

describe("studio-bg3d-webgpu-engine-browser cold capture cost measurement", () => {
  it("measures captureCost before opaque/transparent parity captures warm the pipelines", () => {
    const source = readFileSync(
      new URL("./studio-bg3d-webgpu-engine-browser.ts", import.meta.url),
      "utf8",
    );
    const costIndex = source.indexOf("const captureCost = {");
    const opaqueIndex = source.indexOf("const opaqueWebgpu = await captureWith(webgpuAdapter, 1);");
    expect(costIndex).toBeGreaterThan(-1);
    expect(opaqueIndex).toBeGreaterThan(costIndex);
  });
});
