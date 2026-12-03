import { readFileSync } from "node:fs";
import { matchRoutes } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { isAmbientRouteAllowed } from "@/shared/ambient/ambient-routes";
import { supportsPwaInstallPrompts } from "@/shared/components/site-public-routes";

import { appRoutes } from "./groups/app-routes";
import { resolveRouteStageDesign } from "./route-stage-design";
import { resolveRouteTitle } from "./route-titles";

const harmonyCss = readFileSync(
  new URL("../styles/responsive-device-harmony.css", import.meta.url),
  "utf8",
);
const appShellSource = readFileSync(new URL("../AppShell.tsx", import.meta.url), "utf8");
const mainSource = readFileSync(new URL("../main.tsx", import.meta.url), "utf8");

describe("스마트워치 컴패니언 라우트 및 5단 반응형 조화 계약", () => {
  it("/watch 라우트가 등록·시각분류·제목·PWA·앰비언트 가드를 일관되게 만족한다", () => {
    const matched = matchRoutes(appRoutes, "/watch")?.at(-1)?.route;
    expect(matched?.id).toBe("pwa-watch");

    const stage = resolveRouteStageDesign("/watch");
    expect(stage.matchedBy).toBe("site-family");
    expect(stage.artPlacement).toBe("none");

    const identityTranslate = ((key: string) => key) as unknown as Parameters<
      typeof resolveRouteTitle
    >[1];
    expect(resolveRouteTitle("/watch", identityTranslate)).toBe("스마트워치 컴패니언");
    expect(supportsPwaInstallPrompts("/watch")).toBe(false);
    expect(isAmbientRouteAllowed("/watch")).toBe(false);
  });

  it("responsive-device-harmony.css가 main.tsx에 연결되고 5단 토큰·OKLCH·<=280px 워치 적응을 보장한다", () => {
    expect(mainSource).toContain('import "./styles/responsive-device-harmony.css";');
    expect(appShellSource).toContain('data-watch-global-jump="true"');
    expect(appShellSource).toContain('href="/watch"');

    const rawColorRe = /#[0-9a-fA-F]{3,8}\b|\brgba?\s*\(|\bhsla?\s*\(/u;
    const transitionAllRe = /\btransition\s*:\s*all\b|\btransition-all\b/u;
    expect(rawColorRe.test(harmonyCss)).toBe(false);
    expect(transitionAllRe.test(harmonyCss)).toBe(false);

    for (const requiredToken of [
      "--icon-sm:",
      "--icon-md:",
      "--icon-lg:",
      "--media-thumb-radius:",
      "--page-gutter:",
      "--section-rhythm:",
      "overflow-x: clip",
      "@media (min-width: 1024px) and (max-width: 1279px)",
      "@media (min-width: 640px) and (max-width: 1023px)",
      "@media (min-width: 281px) and (max-width: 639px)",
      "@media (max-width: 280px)",
      '.watch-global-jump[data-watch-global-jump="true"]',
      "@media (prefers-reduced-motion: reduce)",
      "@media (forced-colors: active)",
    ]) {
      expect(harmonyCss, requiredToken).toContain(requiredToken);
    }
  });
});
