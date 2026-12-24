import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { expect, type Page } from "@playwright/test";

import { openStudioLayerNavigator } from "../scripts/lib/studio-shell-interactions";

import { test } from "./fixtures/studio-durable-test";

const PICTURE = readFileSync("apps/web/public/assets/studio/cc0-20260906/previews/kenney-watercraft-boat-speed-b.png").toString("base64");

const rows = (page: Page) => page.locator('[data-studio-layer-row="true"]').filter({ visible: true });
const pictureRows = (page: Page) => rows(page).filter({ hasText: /이미지|boat/u });

async function openEditor(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto(`/studio/draft/picture-${randomUUID()}?uiMode=full`, { waitUntil: "domcontentloaded" });
  await expect(page.locator("[data-studio-canvas-viewport]").first())
    .toHaveAttribute("data-studio-canvas-input-state", "ready", { timeout: 90_000 });
  await openStudioLayerNavigator(page);
}

async function dropPictures(page: Page, names: readonly string[]): Promise<void> {
  await page.evaluate(({ files, picture }) => {
    const data = new DataTransfer();
    const bytes = Uint8Array.from(atob(picture), (letter) => letter.charCodeAt(0));
    for (const name of files) data.items.add(new File([bytes], name, { type: "image/png" }));
    const view = document.querySelector("[data-studio-canvas-viewport]")!;
    const box = view.getBoundingClientRect();
    const at = { clientX: box.x + box.width / 2, clientY: box.y + box.height * 0.7 };
    const target = document.elementFromPoint(at.clientX, at.clientY) ?? view;
    for (const type of ["dragenter", "dragover", "drop"]) {
      target.dispatchEvent(new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true, ...at }));
    }
  }, { files: [...names], picture: PICTURE });
}

test("그림 두 장을 함께 놓으면 둘 다 들어가고, 한 번에 되돌아간다", async ({ page }) => {
  test.setTimeout(180_000);
  await openEditor(page);
  await dropPictures(page, ["boat-1.png", "boat-2.png"]);
  await expect(pictureRows(page)).toHaveCount(2);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(rows(page)).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(pictureRows(page)).toHaveCount(2);
});

test("획을 긋고 바로 놓은 그림도 들어가고, 되돌리면 그림부터 사라진다", async ({ page }) => {
  test.setTimeout(180_000);
  await openEditor(page);
  const pen = page.locator('[data-studio-rail-tool-id="pen"]');
  if (await pen.getAttribute("aria-pressed") !== "true") await pen.click();
  await expect(pen).toHaveAttribute("aria-pressed", "true");
  const box = (await page.locator("[data-studio-canvas-viewport]").first().boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.46, box.y + box.height * 0.3);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.56, box.y + box.height * 0.4, { steps: 12 });
  await page.mouse.up();
  await dropPictures(page, ["boat.png"]);
  await expect(rows(page)).toHaveCount(2);
  await expect(pictureRows(page)).toHaveCount(1);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(pictureRows(page)).toHaveCount(0);
  await expect(rows(page)).toHaveCount(1);
});
