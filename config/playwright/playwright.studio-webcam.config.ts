import { defineConfig } from "@playwright/test";

const port = 5349;
const baseURL = `http://127.0.0.1:${port}`;
const video = process.env.STUDIO_WEBCAM_Y4M;

export default defineConfig({
  testDir: "../../e2e",
  testMatch: "studio-vrm-webcam.spec.ts",
  workers: 1,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  use: { baseURL, viewport: { width: 375, height: 812 }, locale: "ko-KR" },
  projects: [
    { name: "chromium", grepInvert: /@native-camera/, use: { browserName: "chromium" } },
    { name: "firefox", grepInvert: /@native-camera/, use: { browserName: "firefox" } },
    { name: "webkit", grepInvert: /@native-camera/, use: { browserName: "webkit" } },
    {
      name: "chromium-native-camera", grep: /@native-camera/,
      use: {
        browserName: "chromium",
        // headless_shell은 getUserMedia를 NotSupportedError로 거부하므로 전체 Chromium을 사용한다.
        channel: "chromium",
        launchOptions: { args: ["--use-fake-device-for-media-stream"] },
      },
    },
    ...(video ? [{
      name: "chromium-mediapipe", grep: /@soak/,
      use: {
        browserName: "chromium" as const,
        channel: "chromium",
        launchOptions: { args: [
          "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-video-capture=${video}`,
          "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
        ] },
      },
    }] : []),
  ],
  webServer: {
    cwd: "../..",
    command: `pnpm exec vite --config apps/web/vite.config.ts --host 127.0.0.1 --port ${port} --strictPort`,
    url: baseURL + "/tools/browser-harnesses/studio-webcam.html",
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
