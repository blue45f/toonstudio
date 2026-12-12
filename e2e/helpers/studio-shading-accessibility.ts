import { expect, type Page } from "@playwright/test";

import { expectReadableControl } from "./expect-readable-control";

export async function expectNoShadingHorizontalOverflow(page: Page): Promise<void> {
  const { content, available } = await page.evaluate(() => {
    const root = document.documentElement;
    // Chromium은 scrollbar-gutter가 예약한 폭까지 clientWidth에 포함한다.
    const available = Math.min(root.clientWidth, innerWidth, Math.round(root.getBoundingClientRect().width));
    return { content: root.scrollWidth, available };
  });
  expect(content).toBeLessThanOrEqual(available);
}

type AxeIncomplete = Awaited<ReturnType<import("@axe-core/playwright").AxeBuilder["analyze"]>>["incomplete"];

/** Resolve only indeterminate contrast, using visible hit targets and real browser colors. */
export async function verifyShadingContrast(page: Page, incomplete: AxeIncomplete): Promise<string[]> {
  const measured: string[] = [];
  for (const rule of incomplete) {
    expect(rule.id).toBe("color-contrast");
    for (const node of rule.nodes) {
      const checks = [...node.any, ...node.all, ...node.none];
      expect(checks.map(check => check.id)).toEqual(["color-contrast"]);
      const detail: unknown = checks[0]?.data;
      const code = detail && typeof detail === "object" && "messageKey" in detail ? detail.messageKey : undefined;
      expect(["bgOverlap", "pseudoContent"]).toContain(code);
      expect(node.target).toHaveLength(1);
      const selector = node.target[0];
      if (typeof selector !== "string") throw new Error("대비를 확인할 글자의 위치가 없습니다.");
      const target = page.locator(selector);
      await target.evaluate(element => element.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" }));
      await expect(target).toBeInViewport();
      await expect.poll(() => target.evaluate(element => {
        const bounds = element.getBoundingClientRect();
        const hit = document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
        return hit !== null && element.contains(hit);
      })).toBe(true);
      await expectReadableControl(target);
      measured.push(selector);
    }
  }
  return measured;
}
