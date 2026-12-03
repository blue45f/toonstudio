#!/usr/bin/env node
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export function createLocalTestWebConfig({ root, port, cacheDir }) {
  const parsedPort = Number(port);
  if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
    throw new Error("로컬 웹 포트는 1-65535 정수여야 합니다.");
  }
  return {
    configFile: resolve(root, "apps/web/vite.config.ts"),
    envDir: false,
    ...(cacheDir ? { cacheDir } : {}),
    server: { host: "127.0.0.1", port: parsedPort, strictPort: true },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const config = createLocalTestWebConfig({
      root: process.cwd(), port: process.argv[2], cacheDir: process.env.TOONSPECTRUM_VITE_CACHE_DIR,
    });
    const { createServer } = await import("vite");
    const server = await createServer(config);
    await server.listen();
    server.printUrls();
  } catch (error) {
    console.error("격리 로컬 웹 시작 실패:", error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
