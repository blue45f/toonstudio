import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { pickDiscoverSpotlight } from "../src/domains/catalog/discover-spotlight-pick";

import type { DiscoverHomeSnapshot } from "../src/domains/catalog/discover-home";

const THEME = /<script src="\/bootstrap-theme\.js"[^>]*><\/script>/u;
const ENTRY = /<script type="module" crossorigin src="\/assets\/index-[\w-]+\.js"><\/script>/gu;
const HINT = /<link rel="modulepreload" crossorigin href="\/assets\/[\w.-]+\.js">/gu;
const STYLE = /<link rel="stylesheet" crossorigin href="\/assets\/index-[\w-]+\.css">/gu;

/** 앱과 같은 대표작·기본 그림을 사용한다. 표지 공개 설정을 알기 전에는 외부 이미지를 요청하지 않는다. */
export function openingPick(snapshot: DiscoverHomeSnapshot): string {
  const title = pickDiscoverSpotlight(snapshot)?.lead;
  if (!title?.title?.trim() || !title.slug || !/^[\w-]+$/u.test(title.slug)) return "";
  const escape = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  return `<a class="opening-pick" href="/title/${title.slug}">
    <span class="opening-cover"><img alt="" src="/brand/illustrated-20260928/luna-640.webp" fetchpriority="high" width="640" height="640"></span>
    <span><span data-en="Today's story">오늘 만날 이야기</span><strong>${escape(title.title)}</strong><span class="opening-author">${escape(title.author ?? "")}</span></span>
  </a>`;
}

// 앱의 아홉 테마에서 첫 화면이 실제 사용하는 색만 가져온다. 다른 요소의 스타일은 바꾸지 않는다.
export function openingPalette(css: string): string {
  const rules: string[] = [];
  for (const [, theme, block] of css.matchAll(/:root\[data-design-theme="([a-z]+)"\],\s*\[data-appearance-preview="\1"\]\s*\{([^}]+)\}/gu)) {
    const colors = [...block.matchAll(/--ui-palette-(canvas|panel|card|line|line-strong|fg|fg-2|accent|on-accent):\s*([^;]+);/gu)];
    if (colors.length !== 9) throw new Error("첫 화면의 테마 색상이 누락됐습니다. " + theme);
    rules.push(':where([data-design-theme="' + theme + '"] #public-opening){' +
      colors.map(([, name, value]) => "--color-" + name + ":" + value + ";").join("") + "}");
  }
  if (!rules.length) throw new Error("첫 화면의 테마 규칙을 찾지 못했습니다.");
  return rules.join("");
}

/** Vite가 실제로 생성한 동일 출처 자산만 옮긴다. 형식이 달라지면 원래의 부팅 경로를 유지한다. */
export function stageAppResources(html: string, openingStyles: string, pick: string): string {
  if (!THEME.test(html) || !html.includes('id="public-opening-template"') || html.includes('id="app-resources"')) return html;
  const entry = html.match(ENTRY) ?? [];
  const style = html.match(STYLE) ?? [];
  const hints = html.match(HINT) ?? [];
  if (entry.length !== 1 || style.length !== 1 || !hints.length) return html;
  const template = '<template id="app-resources">' + [...entry, ...style, ...hints].join("") + "</template>";
  return html.replace(ENTRY, "").replace(STYLE, "").replace(HINT, "")
    .replace(THEME, (tag) => template + tag + '<script defer src="/bootstrap-entry.js"></script>')
    .replace(/(<section id="public-opening"[^>]*>\s*<style>)/u, (tag) => tag + openingStyles)
    .replace(/<div class="opening-discover">[\s\S]*?<\/nav>/u, (nav) => nav + pick);
}

export function preparePublicOpening(html: string, root: string, stage = true): string {
  if (!THEME.test(html)) return html;
  const styles = readFileSync(join(root, "src/app/styles/design-themes.css"), "utf8");
  const css = readFileSync(join(root, "config/public-opening.css"), "utf8");
  const cover = readFileSync(join(root, "src/domains/marketing/home-scene-reel/home-cover.css"), "utf8");
  const shared = html.replace(/(<section id="public-opening"[^>]*>\s*<style>)/u, (tag) => tag + cover);
  const palette = openingPalette(styles) + css;
  if (!stage) return shared.replace(/(<section id="public-opening"[^>]*>\s*<style>)/u, (tag) => tag + palette);
  const snapshot = join(root, "public/data/home.json");
  // 카탈로그를 생략한 부분 빌드에도 검색과 바로가기는 그대로 남긴다.
  const pick = existsSync(snapshot) ? openingPick(JSON.parse(readFileSync(snapshot, "utf8"))) : "";
  return stageAppResources(shared, palette, pick);
}
