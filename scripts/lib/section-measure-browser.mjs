import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { expect } from "@playwright/test";

/** 구역 하나의 그림·글자·단추 크기와 대비를 실제 화면에서 재고 사진을 남긴다. */
export async function measure(page, section, output, label, controls) {
  await expect(section).toBeVisible({ timeout: 25000 });
  await section.scrollIntoViewIfNeeded();
  await page.evaluate(() => document.fonts.ready);
  const figures = section.locator("img:visible");
  for (const image of await figures.all()) {
    await image.scrollIntoViewIfNeeded();
    await expect.poll(() => image.evaluate((node) => node.complete && node.naturalWidth > 0)).toBe(true);
  }
  const report = await section.evaluate((root, selector) => {
    const px = document.createElement("canvas");
    px.width = px.height = 1;
    const ctx = px.getContext("2d", { willReadFrequently: true });
    const luminance = (color) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, alpha] = ctx.getImageData(0, 0, 1, 1).data;
      if (alpha !== 255) return null;
      const linear = (v) => v / 255 <= .04045 ? v / 3294.6 : ((v / 255 + .055) / 1.055) ** 2.4;
      return .2126 * linear(r) + .7152 * linear(g) + .0722 * linear(b);
    };
    // 고정 스크롤바 여백은 콘텐츠가 아니다. 실제로 가로 스크롤할 수 있는 거리만 측정한다.
    const viewport = document.documentElement.clientWidth;
    const actions = [...root.querySelectorAll(selector)].filter((element) => element.checkVisibility()).map((element) => {
      const rect = element.getBoundingClientRect();
      const css = getComputedStyle(element);
      const fg = luminance(css.color);
      const bg = css.backgroundImage === "none" ? luminance(css.backgroundColor) : null;
      const contrast = fg === null || bg === null || !element.textContent.trim()
        ? null : Number(((Math.max(fg, bg) + .05) / (Math.min(fg, bg) + .05)).toFixed(2));
      return {
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        edge: rect.left < -.5 || rect.right > viewport + .5,
        contrast,
      };
    });
    return { width: innerWidth, height: innerHeight, viewport, overflow: Math.max(0, document.documentElement.scrollWidth - viewport), actions };
  }, controls);
  await section.screenshot({ scale: "css", path: `${output}/folio-${label}.png`, animations: "disabled" });
  await writeFile(`${output}/folio-${label}.json`, JSON.stringify(report, null, 2));
  console.log(`UI ${label} ${JSON.stringify(report)}`);
  assert.equal(report.overflow, 0, label + " 가로 넘침");
  assert(report.actions.length > 0, label + " 주요 동작이 보이지 않음");
  for (const action of report.actions) {
    assert(!action.edge && action.width >= 44 && action.height >= 44, label + " 버튼 가장자리·크기");
    if (action.contrast !== null) assert(action.contrast >= 4.5, label + " 단색 버튼 대비 " + action.contrast);
  }
}
