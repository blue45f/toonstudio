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

describe("studio BG3D isolated browser dependency admission", () => {
  it("prebundles React CommonJS and existing GPU dependencies before the capture starts", () => {
    const source = readFileSync(new URL("./verify-studio-bg3d-webgpu-engine.mjs", import.meta.url), "utf8");
    const optimize = source.match(/optimizeDeps:\s*\{([\s\S]*?)\n {4}\},/u)?.[1] ?? "";
    expect(optimize).toContain("noDiscovery: true");
    for (const dependency of [
      "react", "react-dom/client", "react/jsx-runtime",
      "three", "three/webgpu", "three/tsl",
      "three/examples/jsm/postprocessing/OutputPass.js",
      "@pixiv/three-vrm", "@pixiv/three-vrm/nodes",
      "three/examples/jsm/loaders/GLTFLoader.js", "three/examples/jsm/loaders/KTX2Loader.js",
    ]) expect(optimize).toContain(JSON.stringify(dependency));
  });
});
