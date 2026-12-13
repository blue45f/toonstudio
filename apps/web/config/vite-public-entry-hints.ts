import { preparePublicOpening } from "./vite-public-opening";

import type { Plugin } from "vite";


const BOOTSTRAP = '<script src="/bootstrap-theme.js"';

/**
 * 정적 HTML을 공유하는 두 공개 경로의 파일명만 전달한다. 링크는 현재 주소가 맞을 때만
 * 부팅 스크립트에서 만든다. 다른 화면, 전이 의존성, 사용자 데이터는 이 목록에 넣지 않는다.
 */
export function attachPublicEntryHints(html: string, outputs: readonly string[]): string {
  if (!html.includes(BOOTSTRAP) || /data-first-(?:home|discover)=/u.test(html)) return html;
  const home = new Set<string>();
  const discover = new Set<string>();
  for (const file of outputs) {
    const match = /^assets\/(UnifiedHomePage|CreatorHomeExperience|DiscoverHubPage)-[\w-]{6,64}\.(?:js|css)$/u.exec(file);
    if (!match) continue;
    const group = match[1] === "DiscoverHubPage" ? discover : home;
    group.add("/" + file);
  }
  const hints = [
    home.size ? ` data-first-home="${[...home].sort().join(" ")}"` : "",
    discover.size ? ` data-first-discover="${[...discover].sort().join(" ")}"` : "",
  ].join("");
  return hints ? html.replace(BOOTSTRAP, BOOTSTRAP + hints) : html;
}

/** 파일명이 바뀌는 빌드와 주소 목록을 같은 HTML에 담아 별도 캐시의 옛 주소를 참조하지 않는다. */
export function publicEntryHintsPlugin(webRoot: string): Plugin {
  return {
    name: "toonstudio-public-entry-hints",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(html, context) {
        return preparePublicOpening(attachPublicEntryHints(html, Object.keys(context.bundle ?? {})), webRoot);
      },
    },
  };
}
