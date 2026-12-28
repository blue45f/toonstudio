import { expect, test, type Page } from "@playwright/test";

import type { snapshot } from "../apps/web/tools/browser-harnesses/studio-webcam";

const harness = "/tools/browser-harnesses/studio-webcam.html";

function installCamera(native: boolean) {
  const streams: MediaStream[] = [];
  const permission = Object.assign(new EventTarget(), { state: "granted" as PermissionState });
  const canvas = document.createElement("canvas");
  canvas.width = 320;
  canvas.height = 240;
  let up = false;
  let requests = 0;
  const devices = navigator.mediaDevices;
  const capture = devices.getUserMedia.bind(devices);
  if (!native) {
    Object.defineProperty(navigator, "permissions", { value: { query: async ({ name }: PermissionDescriptor) => {
      if (name !== "camera") throw new Error(name);
      return permission;
    } } });
    const context = canvas.getContext("2d");
    if (!context) throw new Error("가상 카메라를 만들 수 없습니다.");
    let tick = 0;
    setInterval(() => {
      context.fillStyle = up ? "white" : "black";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.fillStyle = "red";
      context.fillRect(tick++ % canvas.width, 0, 2, 2);
    }, 50);
  }
  devices.getUserMedia = async constraints => {
    if (constraints?.audio !== false || !constraints.video) throw new Error("영상만 요청해야 합니다.");
    requests++;
    if (permission.state === "denied") throw new DOMException("denied", "NotAllowedError");
    const stream = native ? await capture(constraints) : canvas.captureStream(20);
    streams.push(stream);
    return stream;
  };
  const camera = {
    arm(value: boolean) { up = value; },
    change(state: PermissionState) {
      permission.state = state;
      permission.dispatchEvent(new Event("change"));
    },
    visible(value: boolean) {
      Object.defineProperty(document, "hidden", { configurable: true, value: !value });
      document.dispatchEvent(new Event("visibilitychange"));
    },
    state: () => ({ requests, tracks: streams.flatMap(s => s.getTracks().map(t => t.readyState)) }),
  };
  window.camera = camera;
  return camera;
}

declare global {
  interface Window {
    webcamSnapshot: typeof snapshot;
    camera: ReturnType<typeof installCamera>;
  }
}

async function openCamera(page: Page, native = false) {
  if (!native) {
    await page.route("**/mediapipe-vision-init-arbiter.ts*", route => route.fulfill({
      contentType: "text/javascript",
      body: 'export * from "/tools/browser-harnesses/studio-webcam-landmarks.ts"',
    }));
  }
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(installCamera, native);
  await page.goto(harness);
  await expect(page.getByRole("button", { name: "시작" })).toBeVisible();
  return errors;
}

const read = (page: Page) => page.evaluate(() => ({ ...window.webcamSnapshot(), ...window.camera.state() }));
const click = (page: Page, name: string) => page.getByRole("button", { name }).click();
const live = { attached: true, playing: true, pose: { bodyDetected: true } };

test("영상에서 읽은 팔 각도와 손가락 잠금을 회전과 탭 복귀 뒤에도 유지한다", async ({ page }) => {
  const errors = await openCamera(page);
  await click(page, "시작");
  await expect.poll(() => read(page)).toMatchObject({ ...live, pose: {
    bodyDetected: true, bones: { leftUpperArm: expect.any(Array) }, fingers: { leftIndexProximal: expect.any(Array) },
  } });
  const before = await read(page);
  const down = before.pose?.bones.rightUpperArm?.[2];
  if (down === undefined) throw new Error("오른팔 회전이 없습니다.");
  await click(page, "잠금");
  const locked = async () => {
    const { pose } = await read(page);
    return Boolean(pose?.bodyDetected && pose.fingers?.leftMiddleProximal && !pose.fingers.leftIndexProximal
      && !pose.bones.leftUpperArm && pose.bones.rightUpperArm);
  };
  await expect.poll(locked).toBe(true);
  await page.setViewportSize({ width: 812, height: 375 });
  await page.evaluate(() => window.camera.arm(true));
  await expect.poll(async () => Math.abs(((await read(page)).pose?.bones.rightUpperArm?.[2] ?? NaN) - down))
    .toBeGreaterThan(0.5);
  await expect.poll(locked).toBe(true);
  expect(await read(page)).toMatchObject({ ...live, requests: 1, tracks: ["live"] });

  await page.evaluate(() => window.camera.visible(false));
  await expect.poll(() => read(page)).toMatchObject({ attached: false, tracks: ["ended"], frames: 0, pose: null });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.evaluate(() => { window.camera.arm(false); window.camera.visible(true); });
  await expect.poll(() => read(page)).toMatchObject({ ...live, requests: 2, tracks: ["ended", "live"] });
  await expect.poll(locked).toBe(true);
  await expect.poll(async () => (await read(page)).pose?.bones.rightUpperArm?.[2]).toBeCloseTo(down);
  await click(page, "잠금");
  await expect.poll(async () => (await read(page)).pose).toMatchObject({
    bones: { leftUpperArm: expect.any(Array) }, fingers: { leftIndexProximal: expect.any(Array) },
  });
  await click(page, "닫기");
  await expect.poll(() => read(page)).toMatchObject({ attached: false, tracks: ["ended", "ended"] });
  expect(errors).toEqual([]);
});

test("숨긴 사이 권한을 철회하면 복귀 시 멈추고 다시 허용해도 직접 시작할 때까지 기다린다", async ({ page }) => {
  const errors = await openCamera(page);
  await click(page, "시작");
  await expect.poll(() => read(page)).toMatchObject(live);
  await page.evaluate(() => window.camera.visible(false));
  await expect.poll(() => read(page)).toMatchObject({ tracks: ["ended"] });
  await page.evaluate(() => window.camera.change("denied"));
  await expect(page.locator("output")).toHaveText("denied");
  await page.evaluate(() => window.camera.visible(true));
  await expect(page.getByRole("alert")).toContainText("권한");
  await page.evaluate(() => window.camera.change("granted"));
  await expect(page.locator("output")).toHaveText("granted");
  expect(await read(page)).toMatchObject({ requests: 2, tracks: ["ended"], pose: null, attached: false });
  await click(page, "시작");
  await expect.poll(() => read(page)).toMatchObject({ ...live, requests: 3, tracks: ["ended", "live"] });
  await expect(page.getByRole("alert")).toBeEmpty();
  await click(page, "중지");
  await expect.poll(() => read(page)).toMatchObject({ pose: null, attached: false, tracks: ["ended", "ended"] });
  expect(errors).toEqual([]);
});

test("연속 사용 중 각 구간에 새 포즈가 들어오고 스트림은 하나만 남는다", { tag: "@soak" }, async ({ page }, info) => {
  const seconds = Number(process.env.STUDIO_WEBCAM_SECONDS ?? 60);
  if (!Number.isSafeInteger(seconds) || seconds < 60) throw new Error("60초 이상으로 설정하세요.");
  test.setTimeout(seconds * 1000 + 90_000);
  const errors = await openCamera(page, info.project.name === "chromium-mediapipe");
  await click(page, "시작");
  await expect.poll(() => read(page), { timeout: 45_000 }).toMatchObject(live);
  const first = await read(page);
  expect(first.pose?.bones.leftUpperArm).toEqual(expect.any(Array));
  await click(page, "잠금");
  let previous = first.frames;
  const start = Date.now();
  while (Date.now() - start < seconds * 1000) {
    await new Promise(resolve => setTimeout(resolve, 5000));
    const current = await read(page);
    expect(current).toMatchObject({ ...live, requests: 1, tracks: ["live"] });
    expect(current.pose?.bones.leftUpperArm).toBeUndefined();
    expect(current.frames).toBeGreaterThan(previous);
    expect(current.pose?.bones.rightUpperArm?.every(Number.isFinite)).toBe(true);
    previous = current.frames;
  }
  const elapsedMs = Date.now() - start;
  console.log(`${info.project.name} ${elapsedMs}ms 동안 ${previous - first.frames}프레임 추적`);
  await page.setViewportSize({ width: 812, height: 375 });
  await page.evaluate(() => window.camera.visible(false));
  await expect.poll(() => read(page)).toMatchObject({ attached: false, tracks: ["ended"], pose: null });
  await page.evaluate(() => window.camera.visible(true));
  await expect.poll(() => read(page)).toMatchObject({ ...live, requests: 2, tracks: ["ended", "live"] });
  expect((await read(page)).pose?.bones.leftUpperArm).toBeUndefined();
  await click(page, "잠금");
  await expect.poll(async () => (await read(page)).pose?.bones.leftUpperArm).toEqual(expect.any(Array));
  await click(page, "중지");
  await expect.poll(() => read(page)).toMatchObject({ attached: false, tracks: ["ended", "ended"], pose: null });
  expect(errors).toEqual([]);
});
