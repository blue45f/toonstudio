import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect as playwrightExpect } from "@playwright/test";

const expect = playwrightExpect.configure({ timeout: 20_000 });
const rows = [
  { createdAt: "2026-12-09T15:00:00.000Z", title: "달을 그린 날", text: "여백에 달을 그렸다." },
  { createdAt: "2026-12-09T14:59:59.000Z", title: "별을 그린 날", text: "연필로 그린 밤하늘\n별을 하나 더 그렸다." },
];

/** 제품 보드와 실제 다운로드를 확인한다. 재조회 결과와 권한 거절은 DEV 화면이 제공한다. */
export async function verifyBoard(page, key, result, output, capture) {
  const feed = page.getByTestId("board-feed");
  const button = (name) => feed.getByRole("button", { name, exact: true });
  const toggle = button("보드 검증");
  await toggle.click();
  await expect(feed.getByRole("article")).toHaveCount(3);
  await expect(feed.getByText("다른 그룹의 글", { exact: true })).toHaveCount(0);
  await button("갤러리").click();
  const date = feed.getByRole("combobox", { name: "게시일 (한국 시간)" });
  await date.selectOption("2026-12-10");
  await expect(feed.getByRole("link")).toHaveCount(2);
  await expect(feed.getByRole("link", { name: /달을 그린 날/u })).toHaveAttribute("href", "/community/post/second");
  await expect(feed.getByText("별을 그린 날", { exact: true })).toHaveCount(0);
  await expect(feed.getByText(/글 2 · 해당 글의 댓글 5/u)).toBeVisible();
  await date.selectOption("");
  await expect(feed.getByRole("link")).toHaveCount(3);
  await button("내 글 저장").click();
  const allMine = feed.getByRole("checkbox", { name: "내 글 모두 선택" });
  await expect(feed.getByRole("checkbox", { name: "친구의 글" })).toHaveCount(0);
  await allMine.check();
  await expect(feed.getByRole("checkbox", { checked: true })).toHaveCount(3);
  // 체크박스 자동 스크롤 뒤에도 전체 화면과 axe의 좌표 원점을 일치시킨다.
  await page.evaluate(async () => {
    await document.fonts.ready;
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await capture(page, key, "board", result);

  for (const format of ["json", "txt"]) {
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      button(`${format.toUpperCase()} 저장`).click(),
    ]);
    const file = join(output, `${key}-my-posts.${format}`);
    await download.saveAs(file);
    assert.equal(await download.failure(), null);
    assert.equal(download.suggestedFilename(), `my-board-posts.${format}`);
    const text = await readFile(file, "utf8");
    if (format === "json") assert.deepEqual(JSON.parse(text), rows);
    else assert.equal(text, rows.map((row) => [row.createdAt, row.title, "", row.text].join("\n")).join("\n\n—\n\n"));
  }
  const urlCount = () => page.evaluate(() => window.communityAttachmentObjectUrls.created.length);
  const before = await urlCount();
  await button("열람 권한 회수 모의").click();
  await button("TXT 저장").click();
  await expect(feed.getByRole("alert")).toContainText("저장하지 못했어요.");
  assert.equal(await urlCount(), before, "열람 권한 확인 실패 후 파일을 만들었습니다.");
  await toggle.click();
  await expect(feed.getByRole("link")).toHaveCount(0);
  result.actions.push({ action: "board-filter-export", dayBoundary: "Asia/Seoul", selectedPosts: 2,
    ownOnly: true, permissionDenial: "fixture", exactJson: true, exactText: true });
}
