import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

// exec마다 localhost가 분리되는 환경에서도 허용된 로컬 서버와 브라우저를 같은 실행 안에서 소유한다.
const sourceRoot = path.resolve(process.env.STUDIO_BG3D_UI_SOURCE_ROOT ?? fileURLToPath(new URL("../", import.meta.url)));
const url = new URL(process.env.STUDIO_BG3D_UI_URL ?? "http://127.0.0.1:5261");
if (url.protocol !== "http:" || !["127.0.0.1", "localhost"].includes(url.hostname) || url.username || url.password) {
  throw new Error("이 실행기는 로컬 HTTP 편집기 검증에만 사용해요.");
}
process.env.TOONSPECTRUM_VITE_DISABLE_OPTIMIZE_DEPS ??= "1";
process.env.TOONSTUDIO_VITE_DISABLE_WATCH ??= "1";
// 실제 게스트 local transport를 사용한다. 입장권이나 WebSocket 성공을 모의하지 않는다.
process.env.VITE_STUDIO_LIVE_ORIGIN = "";
process.env.VITE_STUDIO_REALTIME_ORIGIN = "";
process.env.VITE_STUDIO_LIVE_DEV_PROXY_ENABLED = "false";
const server = await createServer({ configFile: path.join(sourceRoot, "apps/web/vite.config.ts"), clearScreen: false,
  server: { host: "127.0.0.1", port: Number(url.port || "80"), strictPort: true, preTransformRequests: false } });
try {
  await server.listen();
  console.log(`로컬 편집기 서비스 준비: ${url.origin}`);
  console.log("로컬 편집기 선행 변환 설정:", JSON.stringify({
    preTransformRequests: server.config.server.preTransformRequests,
    clientPreTransformRequests: server.environments.client.config.dev.preTransformRequests,
  }));
  await import("./run-studio-bg3d-editor-ui.mjs");
} finally {
  await server.close();
  console.log("로컬 편집기 서비스를 종료했어요.");
}
