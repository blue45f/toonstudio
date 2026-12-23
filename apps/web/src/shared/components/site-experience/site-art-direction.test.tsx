// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync, statSync } from "node:fs";

import { SiteCreationCompass } from "./SiteCreationCompass";

vi.mock("@/shared/lib/i18n", () => ({ useI18n: (selector: (state: { lang: string }) => unknown) => selector({ lang: "ko" }) }));
vi.mock("@/domains/creator/project/workspace-route", () => ({
  isStudioRoutePathname: (path: string) => path === "/studio" || path.startsWith("/studio/"),
  shouldPreserveStudioRouteLifecycle: () => true,
}));
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("public creative art direction", () => {
  it("provides local responsive assets within a 160 KB per-derivative budget", () => {
    for (const kind of ["world", "process", "materials"]) {
      for (const width of [640, 960]) expect(statSync(`apps/web/public/brand/atelier-${kind}-${width}.webp`).size).toBeLessThan(160_000);
    }
  });
  it("keeps artwork CSS inside the public frame, without motion and with contrast rules", () => {
    const css = readFileSync("apps/web/src/shared/components/site-experience/site-art-direction.css", "utf8");
    expect(css).toContain("[data-site-experience]");
    // 걷어 낸 '창작 연결' 띠·다음 작업 카드의 규칙이 다시 생기지 않는다.
    expect(css).not.toMatch(/site-creation-compass|site-next-steps/u);
    // 움직임을 켜는 선언이 하나도 없어야 한다. 멈추는 선언(animation-play-state)만 허용한다.
    expect(css).not.toMatch(/(?:transition|animation)(?:-name|-duration)?\s*:|@keyframes/u);
    expect(css).toContain("forced-colors: active");
    expect(css).not.toMatch(/(?:^|\n)(?:body|html|:root)[\s{]/u);
  });
});

describe("removed creation compass band", () => {
  it.each(["/learn", "/discover", "/calendar", "/community", "/showcase", "/help", "/sitemap", "/create", "/studio/comic"])("%s 아래에 '창작 연결' 띠를 그리지 않는다", (path) => {
    const result = render(<MemoryRouter initialEntries={[path]}><SiteCreationCompass /></MemoryRouter>);
    expect(result.container.innerHTML).toBe("");
  });
});
