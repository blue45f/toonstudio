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

async function stubLandmarkDetector(page: Page) {
  await page.route("**/mediapipe-vision-init-arbiter.ts*", route => route.fulfill({
    contentType: "text/javascript",
    body: 'export * from "/tools/browser-harnesses/studio-webcam-landmarks.ts"',
  }));
}

async function openCamera(page: Page, native = false) {
  if (!native) await stubLandmarkDetector(page);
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

// Native browser permissions and MediaStream; only the landmark detector is substituted.
// The dedicated project provides Chromium's built-in fake device, not a physical camera.
test("브라우저 실제 카메라 권한과 영상 트랙을 모델 교체와 재시작까지 확인한다", { tag: "@native-camera" }, async ({ page, context, browser }, info) => {
  test.skip(
    info.project.name !== "chromium-native-camera"
      || !info.project.use.launchOptions?.args?.includes("--use-fake-device-for-media-stream"),
    "내장 가상 카메라를 사용하는 전용 프로젝트에서만 실행합니다.",
  );
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await stubLandmarkDetector(page);
  await page.goto(harness);
  await expect(page.getByRole("button", { name: "시작" })).toBeVisible();
  const target = await context.newCDPSession(page);
  const { targetInfo } = await target.send("Target.getTargetInfo");
  const browserContextId = targetInfo.browserContextId;
  await target.detach();
  if (!browserContextId) throw new Error("독립 카메라 검사 컨텍스트가 필요합니다.");
  const session = await browser.newBrowserCDPSession();
  const origin = new URL(page.url()).origin;
  const readNative = () => page.evaluate(() => window.webcamSnapshot());
  const permission = async (setting: "granted" | "denied") => {
    await session.send("Browser.setPermission", { permission: { name: "camera" }, setting, origin, browserContextId });
    await expect.poll(() => page.evaluate(async () => (await navigator.permissions.query({ name: "camera" as PermissionName })).state))
      .toBe(setting);
    await expect(page.locator("output")).toHaveText(setting);
  };
  const stopped = async () => {
    await expect(page.getByRole("button", { name: "시작" })).toBeVisible();
    await expect.poll(readNative).toMatchObject({ attached: false, pose: null, frames: 0 });
  };
  const start = async () => {
    await click(page, "시작");
    await expect.poll(readNative).toMatchObject(live);
    await expect(page.getByRole("alert")).toBeEmpty();
    const first = await readNative();
    await expect.poll(async () => (await readNative()).frames).toBeGreaterThan(first.frames);
    const stream = await page.locator("video").evaluateHandle(node => {
      if (!(node instanceof HTMLVideoElement) || !(node.srcObject instanceof MediaStream)) {
        throw new Error("실제 영상 스트림이 없습니다.");
      }
      return node.srcObject;
    });
    expect(await stream.evaluate(value => ({
      video: value.getVideoTracks().map(track => track.readyState), audio: value.getAudioTracks().length,
    }))).toEqual({ video: ["live"], audio: 0 });
    return stream;
  };
  try {
    await permission("denied");
    await stopped();
    await click(page, "시작");
    await expect(page.getByRole("alert")).toContainText("권한");
    await stopped();

    await permission("granted");
    await stopped(); // Regrant alone must never start a request.
    const firstStream = await start();
    await click(page, "모델 교체");
    await stopped();
    await expect.poll(() => firstStream.evaluate(value => value.getVideoTracks().map(track => track.readyState)))
      .toEqual(["ended"]);
    await firstStream.dispose();

    await permission("denied");
    await stopped();
    await permission("granted");
    await stopped();
    const secondStream = await start();
    await click(page, "닫기");
    await expect.poll(() => secondStream.evaluate(value => value.getVideoTracks().map(track => track.readyState)))
      .toEqual(["ended"]);
    await expect.poll(readNative).toMatchObject({ attached: false });
    await secondStream.dispose();
    expect(errors).toEqual([]);
  } finally {
    await session.send("Browser.resetPermissions", { browserContextId });
    await session.detach();
  }
});

// The actual CharacterSculptReferenceDrawer, with a minimal host and the real session/permission hooks.
test("참고 도구 동의 취소와 사진 전환, 재시작과 닫기에서 실제 카메라 트랙을 해제한다", { tag: "@native-camera" }, async ({ page, context }, info) => {
  test.skip(
    info.project.name !== "chromium-native-camera"
      || !info.project.use.launchOptions?.args?.includes("--use-fake-device-for-media-stream"),
    "내장 가상 카메라를 사용하는 전용 프로젝트에서만 실행합니다.",
  );
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await stubLandmarkDetector(page);
  await page.goto(harness + "?drawer=1");
  await context.grantPermissions(["camera"], { origin: new URL(page.url()).origin });
  await expect.poll(() => page.evaluate(async () => (await navigator.permissions.query({ name: "camera" as PermissionName })).state))
    .toBe("granted");
  const drawer = page.locator("[data-character-shaper-drawer-body]");
  await expect(drawer).toHaveAttribute("data-character-shaper-drawer-body", "webcam");
  const readDrawer = () => page.evaluate(() => window.webcamSnapshot());
  const start = drawer.getByRole("button", { name: "트래킹 시작", exact: true });
  const agree = drawer.getByRole("button", { name: "동의하고 카메라 켜기", exact: true });
  const stopped = async () => {
    await expect(drawer.locator("video")).toHaveCount(0);
    await expect.poll(readDrawer).toMatchObject({ attached: false, pose: null, frames: 0 });
  };
  const stream = async () => {
    await expect.poll(readDrawer).toMatchObject(live);
    const first = await readDrawer();
    await expect.poll(async () => (await readDrawer()).frames).toBeGreaterThan(first.frames);
    const handle = await drawer.getByLabel("웹캠 미리 보기").evaluateHandle(node => {
      if (!(node instanceof HTMLVideoElement) || !(node.srcObject instanceof MediaStream)) {
        throw new Error("실제 영상 스트림이 없습니다.");
      }
      return node.srcObject;
    });
    expect(await handle.evaluate(value => ({
      video: value.getVideoTracks().map(track => track.readyState), audio: value.getAudioTracks().length,
    }))).toEqual({ video: ["live"], audio: 0 });
    return handle;
  };
  await stopped();
  expect(await page.evaluate(() => sessionStorage.getItem("studio_webcam_consent"))).toBeNull();
  await start.click();
  await expect(agree).toBeVisible();
  await stopped();
  await drawer.getByRole("button", { name: "취소", exact: true }).click();
  await expect(start).toBeVisible();
  await stopped();
  expect(await page.evaluate(() => sessionStorage.getItem("studio_webcam_consent"))).toBeNull();

  await start.click();
  await agree.click();
  const firstStream = await stream();
  expect(await page.evaluate(() => sessionStorage.getItem("studio_webcam_consent"))).toBe("true");
  await drawer.getByRole("button", { name: "카메라 없이 사진 포즈 사용", exact: true }).click();
  await expect(drawer).toHaveAttribute("data-character-shaper-drawer-body", "photo");
  await stopped();
  await expect.poll(() => firstStream.evaluate(value => value.getVideoTracks().map(track => track.readyState)))
    .toEqual(["ended"]);
  await firstStream.dispose();

  const photo = drawer.getByRole("button", { name: "사진 선택", exact: true });
  await expect(photo).toBeEnabled();
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), photo.click()]);
  expect(await chooser.element().getAttribute("accept")).toContain("image/png");
  await chooser.setFiles([]); // Cancel without reading an image or loading a photo model.

  await drawer.getByRole("tab", { name: "웹캠", exact: true }).click();
  await expect(start).toBeVisible();
  await stopped();
  await start.click(); // Consent is session-only; returning to the tab does not auto-start.
  const secondStream = await stream();
  await drawer.getByRole("button", { name: "참고 도구 닫기", exact: true }).click();
  await expect(drawer).toHaveCount(0);
  await expect.poll(() => secondStream.evaluate(value => value.getVideoTracks().map(track => track.readyState)))
    .toEqual(["ended"]);
  await expect.poll(readDrawer).toMatchObject({ attached: false });
  await secondStream.dispose();
  expect(errors).toEqual([]);
});

test("연속 사용 중 각 구간에 새 포즈가 들어오고 스트림은 하나만 남는다", { tag: "@soak" }, async ({ page }, info) => {
  test.skip(
    info.project.name === "chromium-mediapipe"
      && !info.project.use.launchOptions?.args?.includes("--use-fake-device-for-media-stream"),
    "실제 검출기 연속 검사는 가상 장치에서만 실행합니다.",
  );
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
