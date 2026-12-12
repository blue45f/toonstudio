import { createHash } from "node:crypto";
import { buffer } from "node:stream/consumers";

import { expect, type Page, type TestInfo } from "@playwright/test";
import { unzipSync } from "fflate";

import { openStudioMainMenu } from "../../scripts/lib/studio-shell-interactions";

/** 편집기 화면과 별개로 실제 원고에 삽입한 래스터가 프로젝트에도 들어 있는지 확인한다. */
export async function verifyStageArtwork(page: Page, info: TestInfo, src: string, name: string) {
  const menu = await openStudioMainMenu(page, "file");
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 60_000 }),
    menu.locator('[data-studio-menu-item-id="export-archive"]').press("Enter"),
  ]);
  await download.saveAs(info.outputPath(name + ".toonproject.zip"));
  const stream = await download.createReadStream();
  if (!stream) throw new Error("프로젝트 파일을 읽지 못했어요.");
  const archive = await buffer(stream);
  const files = unzipSync(archive);
  const inline = "data:image/png;base64,";
  const digest = src.startsWith(inline)
    ? createHash("sha256").update(Buffer.from(src.slice(inline.length), "base64")).digest("hex")
    : /^studio-opfs-cas:sha256:([a-f0-9]{64})$/u.exec(src)?.[1];
  if (!digest) throw new Error("장면의 PNG 형식이나 원본 해시를 확인할 수 없습니다.");
  const png = files["assets/sha256/" + digest + ".png"];
  if (!png) throw new Error("저장한 프로젝트에서 삽입한 장면과 동일한 PNG를 찾지 못했어요.");
  expect(createHash("sha256").update(png).digest("hex")).toEqual(digest);
  expect(Buffer.from(png.subarray(0, 8)).toString("hex")).toBe("89504e470d0a1a0a");
  const pixels = Buffer.from(png);
  const width = pixels.readUInt32BE(16), height = pixels.readUInt32BE(20);
  expect(Math.max(width, height)).toBeGreaterThanOrEqual(1024);
  expect(Math.max(width, height)).toBeLessThanOrEqual(4096);
  await info.attach(name + "-size", { body: JSON.stringify({ width, height }), contentType: "application/json" });
  await info.attach(name, { body: pixels, contentType: "image/png" });
}
