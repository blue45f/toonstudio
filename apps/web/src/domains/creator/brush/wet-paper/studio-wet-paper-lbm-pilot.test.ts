/** STUDIO_WET_PAPER_GPU_PILOT=1 pnpm exec vitest run studio-wet-paper-lbm-pilot.test.ts */
import { fileURLToPath } from "node:url";

import { chromium } from "playwright";
import { createServer } from "vite";
import { expect, it } from "vitest";

it.skipIf(process.env.STUDIO_WET_PAPER_GPU_PILOT !== "1")("합성 흐름층 WGSL 되읽기와 후속 CPU 안료의 수치가 일치한다", async () => {
  const server = await createServer({
    configFile: false,
    root: fileURLToPath(new URL(".", import.meta.url)),
    server: { host: "127.0.0.1", port: 0, watch: null },
    logLevel: "silent",
    optimizeDeps: { noDiscovery: true, include: [] },
    plugins: [{
      name: "wet-paper-pilot-fixture",
      configureServer({ middlewares }) {
        middlewares.use("/__wet_paper_pilot__", (_request, response) => {
          response.setHeader("content-type", "text/html; charset=utf-8");
          response.end("<!doctype html><title>Wet paper compute fixture</title>");
        });
      },
    }],
  });
  try {
    await server.listen();
    const address = server.httpServer?.address();
    if (!address || typeof address === "string") throw new Error("합성 검증 서버를 시작할 수 없습니다.");
    const browser = await chromium.launch({
      channel: process.env.STUDIO_WET_PAPER_GPU_CHANNEL,
      args: ["--enable-unsafe-webgpu", "--use-angle=swiftshader"],
    });
    try {
      const page = await browser.newPage();
      await page.goto(`http://127.0.0.1:${address.port}/__wet_paper_pilot__`);
      type PilotResult = Awaited<ReturnType<typeof import("./studio-wet-paper-lbm-pilot-fixture").runWetPaperLbmPilotFixture>>;
      // 브라우저에서 ESM을 불러오므로 Vitest의 서버측 import 변환을 거치지 않는다.
      const result = await page.evaluate<PilotResult>(
        'import("/studio-wet-paper-lbm-pilot-fixture.ts").then(({ runWetPaperLbmPilotFixture }) => runWetPaperLbmPilotFixture())',
      );
      console.info("습식 흐름층 GPU 대조", JSON.stringify(result));
      expect(result.steps).toBe(3);
      expect(result.cells).toBe(400);
      expect(result.maxPigmentChange).toBeGreaterThan(0.01);
      expect(result.maxDensityChange).toBeGreaterThan(0.01);
      for (const [plane, error] of Object.entries(result.errors)) expect(error, plane).toBeLessThan(2e-6);
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
}, 40_000);
