// S7 "매뉴얼 검색": /studio/manual 에서 `/` 로 검색칸을 잡고 "말풍선"(en: bubble)을 친 뒤 첫 결과 문서를 연다.
// 사람·견본 그림 없음. 왼쪽 앱 메뉴(베타 안내 링크가 있는 줄)는 찍는 칸 밖에 둔다.
import { easeInOut } from "../lib/frame-recorder.mjs";

export const scene = {
  id: "manual-search",
  exportName: "manualSearch",
  route: "/studio/manual → / → 말풍선 → 첫 결과 문서",
  label: { ko: "매뉴얼 검색 녹화", en: "Searching the manual, recorded" },
  sample: "사용자 매뉴얼 홈(사람·견본 그림 없음), 촬영 중 검색어 한 개를 쳐서 첫 결과 문서를 연다",
  /** 찍는 칸(CSS px, 2배 밀도). 16:10. */
  clipSize: { width: 720, height: 450 },
  /** 폰 판(4:5)은 찍는 칸 맨 위부터 자른다(CSS px). */
  mobileCropTop: 0,
};

/** 매뉴얼 본문·색인은 아직 한국어뿐이라(영어 화면도 "Article text is currently available in Korean") 두 언어 판 모두 같은 말을 친다. */
const QUERY = "말풍선";
const TYPE_FRAMES = 30;
let searchBox = null;

/** 찍기 전용 화살표 커서(제품 코드가 아니다). 누를 때 둘레 고리가 잠깐 보인다. 다른 장면도 이것을 쓴다. */
export async function installPointerCursor(page) {
  await page.evaluate(() => {
    const node = document.createElement("div");
    node.id = "__footage_pointer";
    node.style.cssText = "position:fixed;left:0;top:0;width:30px;height:30px;z-index:2147483647;pointer-events:none;transform:translate(-200px,-200px);";
    node.innerHTML = "<svg viewBox=\"0 0 30 30\" width=\"30\" height=\"30\" style=\"overflow:visible\"><circle id=\"__footage_ring\" cx=\"4\" cy=\"4\" r=\"0\" fill=\"none\" stroke=\"oklch(0.645 0.195 36)\" stroke-width=\"2.4\" opacity=\"0\"/><path d=\"M4 3 L4 24 L9.5 18.6 L13.4 27 L17 25.4 L13.2 17.2 L21 17.2 Z\" fill=\"oklch(0.985 0.006 85)\" stroke=\"oklch(0.17 0.01 60)\" stroke-width=\"1.7\" stroke-linejoin=\"round\"/></svg>";
    document.body.appendChild(node);
  });
  const move = (x, y) => page.evaluate(([px, py]) => {
    const node = document.getElementById("__footage_pointer");
    if (node) node.style.transform = `translate(${px - 4}px, ${py - 3}px)`;
  }, [x, y]);
  const ring = (radius, opacity) => page.evaluate(([r, o]) => {
    const node = document.getElementById("__footage_ring");
    if (node) { node.setAttribute("r", String(r)); node.setAttribute("opacity", String(o)); }
  }, [radius, opacity]);
  return {
    move,
    ring,
    hide: () => page.evaluate(() => { const node = document.getElementById("__footage_pointer"); if (node) node.style.display = "none"; }),
    /** from → to 를 frames 장에 걸쳐 옮기며 한 장씩 찍는다. */
    async glide(recorder, from, to, frames) {
      for (let i = 1; i <= frames; i += 1) {
        const t = easeInOut(i / frames);
        await move(from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t);
        await recorder.shot(1);
      }
      return to;
    },
    /** 누름 고리를 4장에 걸쳐 키우고 지운다. act 는 실제 클릭(고리 두 번째 장 뒤에 부른다). */
    async press(recorder, act) {
      await ring(6, 0.9); await recorder.shot(1);
      await ring(11, 0.75); await recorder.shot(1);
      await act();
      await ring(16, 0.45); await recorder.shot(1);
      await ring(20, 0); await recorder.shot(1);
    },
  };
}

/** 글자를 frames 장에 고르게 나눠 친다(언어마다 글자 수가 달라도 길이·박자가 같게). */
export async function typeAcross(page, recorder, text, frames) {
  const chars = [...text];
  let typed = 0;
  for (let f = 1; f <= frames; f += 1) {
    const due = Math.round((f / frames) * chars.length);
    while (typed < due) { await page.keyboard.type(chars[typed]); typed += 1; }
    await recorder.shot(1);
  }
}

let lang = "ko";

export async function openScene(page, base, log) {
  const started = Date.now();
  await page.goto(`${base}/studio/manual`, { waitUntil: "domcontentloaded", timeout: 180_000 });
  await page.waitForSelector("#manual-search", { timeout: 180_000 });
  lang = await page.evaluate(() => (document.documentElement.lang || "ko").startsWith("en") ? "en" : "ko");
  try { await page.waitForLoadState("networkidle", { timeout: 20_000 }); } catch { /* 열린 연결이 있어도 계속 */ }
  await page.waitForTimeout(2500);
  const openMs = Date.now() - started;
  log(`manual ${page.url()} lang=${lang} in ${openMs}ms`);
  return { openMs, url: page.url() };
}

export async function measureReopen(page, url, next) {
  const started = Date.now();
  await page.evaluate((value) => localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: value }, version: 0 })), next);
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 180_000 });
  await page.waitForSelector("#manual-search", { timeout: 180_000 });
  return Date.now() - started;
}

export async function prepareScene(page) {
  await page.evaluate(() => { window.scrollTo(0, 0); if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); });
  await page.mouse.move(4, 4);
  await page.waitForTimeout(400);
  const search = await page.locator("#manual-search").first().boundingBox();
  if (!search) throw new Error("매뉴얼 검색칸을 찾지 못했습니다.");
  const { width, height } = scene.clipSize;
  const vw = page.viewportSize()?.width ?? 1440;
  const x = Math.round(Math.max(0, Math.min(vw - width, search.x - 72)));
  const y = Math.round(Math.max(0, search.y - 150));
  const clip = { x, y, width, height };
  searchBox = { x: search.x, y: search.y, w: search.width, h: search.height };
  // box 는 폰 판(4:5) 자르기의 가운데를 정한다: 결과 제목이 붙는 왼쪽 단을 남긴다.
  const box = { x: clip.x, y: clip.y, w: Math.round((height * 4) / 5), h: height };
  return { box, clip };
}

export async function performScene({ page, recorder, log }) {
  const box = searchBox;
  const cursor = await installPointerCursor(page);
  const rest = [box.x + box.w * 0.55, box.y + 150];
  const beats = [{ at: 0, label: { ko: "매뉴얼", en: "Manual" } }];
  await cursor.move(rest[0], rest[1]);
  await recorder.shot(18);
  beats.push({ at: recorder.seconds, label: { ko: "/ 키로 검색", en: "Search with /" } });
  await page.keyboard.press("/");
  await recorder.shot(10);
  await typeAcross(page, recorder, QUERY, TYPE_FRAMES);
  // 결과가 그려질 때까지 기다리되, 기다린 만큼은 찍지 않는다(화면이 멈춰 있을 뿐).
  const first = page.locator(".manual-results a[href^='/studio/manual/'], [data-manual-result] a, main a[href^='/studio/manual/']").filter({ hasText: /\S/u });
  await page.waitForTimeout(500);
  beats.push({ at: recorder.seconds, label: { ko: "결과", en: "Results" } });
  await recorder.shot(24);
  const target = await page.evaluate(() => {
    const heading = [...document.querySelectorAll("h2,h3")].find((node) => /검색 결과|Search results|Results/u.test(node.textContent ?? ""));
    const scope = heading?.closest("section") ?? document;
    const link = [...scope.querySelectorAll("a[href*='/studio/manual/']")].find((node) => node.getBoundingClientRect().height > 30 && node.getBoundingClientRect().top > (heading?.getBoundingClientRect().top ?? 0));
    if (!link) return null;
    const rect = link.getBoundingClientRect();
    return { x: rect.left + Math.min(220, rect.width * 0.3), y: rect.top + rect.height / 2, href: link.getAttribute("href") };
  });
  if (!target) throw new Error(`검색 결과 링크를 찾지 못했습니다 (${await first.count()})`);
  log(`first result ${target.href}`);
  await cursor.glide(recorder, rest, [target.x, target.y], 16);
  await recorder.shot(4);
  await cursor.press(recorder, () => page.mouse.click(target.x, target.y));
  await page.waitForFunction((href) => location.pathname === href.split("?")[0], target.href, { timeout: 15_000 }).catch(() => {});
  await page.waitForTimeout(700);
  beats.push({ at: recorder.seconds, label: { ko: "문서", en: "Article" } });
  await cursor.hide();
  await recorder.shot(60);
  return { beats, savedSeen: null };
}
