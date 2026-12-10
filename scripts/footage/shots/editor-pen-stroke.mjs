// S1 "원고 그리기": 새 빈 원고(사람·견본 그림 없음)를 열고 펜으로 S자 한 획을 긋는다. 자동 저장이 "이 기기에 저장됨"을 띄우면 끝.
import { createPenPointer, easeInOut, installPenCursor } from "../lib/frame-recorder.mjs";

export const scene = {
  id: "editor-pen-stroke",
  exportName: "editorPenStroke",
  route: "/studio → 바로 그리기(새 원고)",
  label: { ko: "원고 그리기 녹화", en: "Drawing on a page, recorded" },
  /** 찍는 칸(CSS px, 2배 밀도). 16:10. */
  clipSize: { width: 720, height: 450 },
  /** 폰 판(4:5)은 머리줄·도구 줄 아래 원고만 자른다(CSS px). */
  mobileCropTop: 88,
};

const SAVED_TEXT = /이 기기에 저장됨|Saved on this device/u;

/** 첫 방문 작품함의 "바로 그리기"로 새 원고를 연다. 언어와 상관없는 data 속성을 누른다. */
export async function openScene(page, base, log) {
  const started = Date.now();
  await page.goto(`${base}/studio`, { waitUntil: "domcontentloaded", timeout: 180_000 });
  const quickDraw = page.locator("[data-studio-library-quick-draw]").first();
  await quickDraw.waitFor({ state: "visible", timeout: 180_000 });
  await quickDraw.click({ timeout: 30_000 });
  await page.waitForSelector("canvas", { timeout: 180_000 });
  try { await page.waitForLoadState("networkidle", { timeout: 30_000 }); } catch { /* 열린 연결이 있어도 계속 */ }
  await page.waitForTimeout(6000);
  const openMs = Date.now() - started;
  log(`editor ${page.url()} in ${openMs}ms`);
  return { openMs, url: page.url() };
}

/** 같은 문맥에서 언어만 바꿔 같은 편집기 주소를 다시 열 때 걸리는 시간(측정만, 촬영에는 쓰지 않는다). */
export async function measureReopen(page, url, lang) {
  const started = Date.now();
  await page.evaluate((next) => localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: next }, version: 0 })), lang);
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 180_000 });
  await page.waitForSelector("canvas", { timeout: 180_000 });
  try { await page.waitForLoadState("networkidle", { timeout: 30_000 }); } catch { /* 계속 */ }
  await page.waitForTimeout(6000);
  return Date.now() - started;
}

/** 그리는 면(보이는 가장 큰 canvas)과 찍는 칸. */
async function locateSurface(page) {
  return page.evaluate(() => {
    const shown = (node) => { const r = node.getBoundingClientRect(); const s = getComputedStyle(node); return r.width > 40 && r.height > 40 && s.visibility !== "hidden" && s.display !== "none"; };
    return [...document.querySelectorAll("canvas")].filter(shown).map((node) => {
      const r = node.getBoundingClientRect();
      const x = Math.max(0, r.left); const y = Math.max(0, r.top);
      return { x, y, w: Math.min(innerWidth, r.right) - x, h: Math.min(innerHeight, r.bottom) - y };
    }).filter((r) => r.w > 40 && r.h > 40).sort((a, b) => b.w * b.h - a.w * a.h)[0] ?? null;
  });
}

export async function prepareScene(page) {
  await page.keyboard.press("b").catch(() => {});
  await page.waitForTimeout(600);
  let surface = await locateSurface(page);
  for (let tries = 0; !surface && tries < 20; tries += 1) {
    await page.waitForTimeout(1000);
    surface = await locateSurface(page);
  }
  if (!surface) throw new Error("그리는 면(canvas)을 찾지 못했습니다.");
  // 찍는 칸은 왼쪽 위(저장 상태가 보이는 머리줄 · 펜이 켜진 도구 줄)에 고정하고, 획은 그 칸 안의 원고 위에 긋는다.
  const { width, height } = scene.clipSize;
  const clip = { x: 0, y: 0, width, height };
  const left = Math.max(surface.x + 40, 120);
  const top = Math.max(surface.y + 40, 190);
  const box = { x: left, y: top, w: Math.max(160, Math.min(280, width - left - 30)), h: Math.min(200, height - top - 40) };
  await page.evaluate(() => { if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); });
  return { surface, box, clip };
}

/** 획을 찍고 박자를 돌려준다. recorder 는 createFrameRecorder 결과. */
export async function performScene({ page, context, recorder, box, viewport, log }) {
  const cursor = await installPenCursor(page);
  const pointer = await createPenPointer(context, page);
  const curve = [[0.06, 0.78], [0.32, -0.05], [0.62, 1.08], [0.95, 0.22]];
  const at = (t) => {
    const u = 1 - t;
    const k = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
    return [box.x + k.reduce((sum, c, i) => sum + c * curve[i][0], 0) * box.w, box.y + k.reduce((sum, c, i) => sum + c * curve[i][1], 0) * box.h];
  };
  // 필압: 들어가며 차오르고 끝에서 빠진다.
  const pressure = (t) => (t < 0.35 ? 0.12 + (t / 0.35) * 0.76 : t < 0.8 ? 0.88 - ((t - 0.35) / 0.45) * 0.28 : 0.6 - ((t - 0.8) / 0.2) * 0.55);
  const [sx, sy] = at(0);
  const rest = [sx - 90, sy + 70];

  const beats = [{ at: 0, label: { ko: "펜", en: "Pen" } }];
  await cursor.move(rest[0], rest[1]);
  await recorder.shot(15);
  for (let i = 1; i <= 12; i += 1) {
    const t = easeInOut(i / 12);
    const x = rest[0] + (sx - rest[0]) * t; const y = rest[1] + (sy - rest[1]) * t;
    await pointer("mouseMoved", x, y, 0, 0);
    await cursor.move(x, y);
    await recorder.shot(1);
  }
  beats.push({ at: recorder.seconds, label: { ko: "한 획", en: "One stroke" } });
  const STROKE_FRAMES = 54; const SUB = 4;
  await pointer("mousePressed", sx, sy, pressure(0), 1);
  for (let f = 1; f <= STROKE_FRAMES; f += 1) {
    let last = [sx, sy];
    for (let s = 1; s <= SUB; s += 1) {
      const raw = ((f - 1) * SUB + s) / (STROKE_FRAMES * SUB);
      last = at(easeInOut(raw));
      await pointer("mouseMoved", last[0], last[1], pressure(raw), 1);
    }
    await cursor.move(last[0], last[1], true);
    await recorder.shot(1);
  }
  const [ex, ey] = at(1);
  await pointer("mouseReleased", ex, ey, 0, 0);
  for (let i = 1; i <= 10; i += 1) {
    const t = easeInOut(i / 10);
    await pointer("mouseMoved", ex + 70 * t, ey + 60 * t, 0, 0);
    await cursor.move(ex + 70 * t, ey + 60 * t);
    await recorder.shot(1);
  }
  // 펜을 든 상태: 커서를 숨기고 제품의 펜 호버 표시도 원고 밖으로 비켜 둔다(포스터에 점이 남지 않게).
  await cursor.hide();
  await pointer("mouseMoved", 6, viewport.height - 6, 0, 0);
  await recorder.shot(15);
  const savedSeen = await page.waitForFunction((source) => {
    const pattern = new RegExp(source, "u");
    return [...document.querySelectorAll("body *")].some((node) => node.childElementCount === 0 && pattern.test(node.textContent ?? "") && node.getBoundingClientRect().height > 0);
  }, SAVED_TEXT.source, { timeout: 15_000 }).then(() => true, () => false);
  log(`saved indicator ${savedSeen ? "seen" : "not seen"}`);
  await page.waitForTimeout(400);
  beats.push({ at: recorder.seconds, label: { ko: "이 기기에 저장됨", en: "Saved on this device" } });
  await recorder.shot(30);
  return { beats, savedSeen };
}
