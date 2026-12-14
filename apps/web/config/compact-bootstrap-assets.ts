import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { transformWithEsbuild } from "vite";

import { compactI18nAssets } from "./compact-i18n-assets";
import { compactOfflineDrawingHtml } from "./compact-offline-drawing-html";
import { compactSvgStructureWhitespace } from "./compact-svg-structure";

const BOOTSTRAP_FILES = ["bootstrap-compat.js", "bootstrap-theme.js", "bootstrap-entry.js"] as const;
const OFFLINE_DRAW_JS_FILES = [
  "offline-draw/model.js",
  "offline-draw/storage.js",
  "offline-draw/editor.js",
  "offline-draw/cache.js",
  "offline-draw/bootstrap.js",
] as const;
const STRUCTURAL_SVG_FILES = ["brand/production-os-hero.svg", "brand/production-os-workspace.svg"] as const;

/** 공개 원본은 유지하고, precache 크기·지문 계산 전에 빌드 복사본만 압축한다. */
export async function compactBootstrapAssets(outDir: string): Promise<readonly string[]> {
  const outputs = await Promise.all(BOOTSTRAP_FILES.map(async (filename) => {
    const source = await readFile(path.join(outDir, filename), "utf8");
    // Oxc의 출력은 문자열을 template literal로 바꿀 수 있어 구형 브라우저 안내에 부적합하다.
    // 이 classic script에만 기존 Vite의 ES5 지원 변환기를 사용한다.
    const result = await transformWithEsbuild(source, filename, {
      target: "es5",
      minify: true,
      legalComments: "inline",
      sourcemap: false,
    });
    return { filename, code: result.code };
  }));
  for (const { filename, code } of outputs) {
    await writeFile(path.join(outDir, filename), code);
  }
  const presentOfflineDrawFiles = OFFLINE_DRAW_JS_FILES.filter((filename) =>
    existsSync(path.join(outDir, filename)),
  );
  const offlineDrawOutputs = await Promise.all(presentOfflineDrawFiles.map(async (filename) => {
    const source = await readFile(path.join(outDir, filename), "utf8");
    const result = await transformWithEsbuild(source, filename, {
      target: "es2020",
      minify: true,
      legalComments: "inline",
      sourcemap: false,
    });
    return { filename, code: result.code };
  }));
  for (const { filename, code } of offlineDrawOutputs) {
    await writeFile(path.join(outDir, filename), code);
  }
  const portablePath = path.join(outDir, "offline-draw/portable.html");
  if (existsSync(portablePath)) {
    const source = await readFile(portablePath, "utf8");
    await writeFile(portablePath, await compactOfflineDrawingHtml(source));
  }
  for (const filename of STRUCTURAL_SVG_FILES) {
    const source = await readFile(path.join(outDir, filename), "utf8");
    await writeFile(path.join(outDir, filename), compactSvgStructureWhitespace(source));
  }
  console.info("[i18n-output-compaction]", JSON.stringify(await compactI18nAssets(outDir)));

  const htmlPath = path.join(outDir, "index.html");
  if (!existsSync(htmlPath)) return [];
  const html = await readFile(htmlPath, "utf8");
  const themeTag = /(<script\b[^>]*\ssrc=")\/(?:bootstrap-theme\.js|assets\/bootstrap-theme-[a-f0-9]{64}\.js)(")/gu;
  if (!themeTag.test(html)) return [];
  // 구 워커는 고정 부팅 주소의 query를 버리고 구 캐시를 읽는다. 파일명에 압축 내용의
  // 지문을 넣어 새 HTML에는 새 복구 코드가 실행되게 하고, 원본 주소는 이전 문서용으로 둔다.
  const theme = await readFile(path.join(outDir, "bootstrap-theme.js"), "utf8");
  const themeUrl = `/assets/bootstrap-theme-${createHash("sha256").update(theme).digest("hex")}.js`;
  await mkdir(path.join(outDir, "assets"), { recursive: true });
  await writeFile(path.join(outDir, themeUrl.slice(1)), theme);
  await writeFile(htmlPath, html.replace(themeTag, (_tag, before, after) => before + themeUrl + after));
  return [themeUrl];
}
