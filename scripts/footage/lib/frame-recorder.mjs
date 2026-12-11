// 스텝 캡처: 입력 몇 개 → 다음 프레임 두 번 기다림 → 스크린샷. 실시간 녹화가 아니라 프레임마다 상태를 만들어 찍으므로
// 기계 부하와 상관없이 같은 결과가 나온다. 각 장은 holdFrames 만큼 머문다(ffmpeg concat 목록).
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const FOOTAGE_FPS = 30;

export function createFrameRecorder(page, outDir, clip) {
  const framesDir = join(outDir, "frames");
  rmSync(framesDir, { recursive: true, force: true });
  mkdirSync(framesDir, { recursive: true });
  const list = [];
  let frameCount = 0;
  const twoFrames = () => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  return {
    clip,
    /** 지금까지 쌓인 길이(초) — 박자 시점을 이것으로 적는다. */
    get seconds() { return frameCount / FOOTAGE_FPS; },
    async shot(holdFrames = 1) {
      await twoFrames();
      const file = `f${String(list.length).padStart(4, "0")}.png`;
      await page.screenshot({ path: join(framesDir, file), clip, type: "png", animations: "allow", caret: "initial" });
      list.push({ file, frames: holdFrames });
      frameCount += holdFrames;
    },
    /** ffmpeg concat 목록을 쓰고 길이를 돌려준다. */
    finish() {
      let text = "";
      for (const { file, frames } of list) text += `file 'frames/${file}'\nduration ${(frames / FOOTAGE_FPS).toFixed(6)}\n`;
      if (list.length) text += `file 'frames/${list[list.length - 1].file}'\n`;
      writeFileSync(join(outDir, "frames.txt"), text);
      return { shots: list.length, frames: frameCount, durationSec: frameCount / FOOTAGE_FPS };
    },
  };
}

/** 찍기 전용 펜촉 커서(제품 코드가 아니다). 색은 원고 종이·먹·주홍 판과 같은 값을 그림 안에만 쓴다. */
export async function installPenCursor(page) {
  await page.evaluate(() => {
    const node = document.createElement("div");
    node.id = "__footage_pen";
    node.style.cssText = "position:fixed;left:0;top:0;width:28px;height:28px;z-index:2147483647;pointer-events:none;transform:translate(-200px,-200px);";
    node.innerHTML = "<svg viewBox=\"0 0 28 28\" width=\"28\" height=\"28\"><path d=\"M3 25 L7 14 L19 2 L26 9 L14 21 Z\" fill=\"oklch(0.955 0.012 85)\" stroke=\"oklch(0.17 0.01 60)\" stroke-width=\"1.6\" stroke-linejoin=\"round\"/><path d=\"M3 25 L7 14 L14 21 Z\" fill=\"oklch(0.17 0.01 60)\"/><circle cx=\"3.2\" cy=\"24.8\" r=\"1.6\" fill=\"oklch(0.645 0.195 36)\"/></svg>";
    document.body.appendChild(node);
  });
  return {
    move: (x, y, down = false) => page.evaluate(([px, py, pressed]) => {
      const node = document.getElementById("__footage_pen");
      if (node) node.style.transform = `translate(${px - 3}px, ${py - 25 + (pressed ? 1 : 0)}px)`;
    }, [x, y, down]),
    hide: () => page.evaluate(() => { const node = document.getElementById("__footage_pen"); if (node) node.style.display = "none"; }),
  };
}

/** CDP 로 펜 포인터를 보낸다(pointerType pen · 필압 force · 기울기). */
export async function createPenPointer(context, page) {
  const cdp = await context.newCDPSession(page);
  return (type, x, y, force, buttons) => cdp.send("Input.dispatchMouseEvent", {
    type, x, y,
    button: type === "mouseMoved" && !buttons ? "none" : "left",
    buttons: buttons ?? 0,
    clickCount: type === "mouseMoved" ? 0 : 1,
    pointerType: "pen", force, tiltX: 18, tiltY: -12,
  });
}

export const easeInOut = (t) => 0.5 - 0.5 * Math.cos(Math.PI * t);
