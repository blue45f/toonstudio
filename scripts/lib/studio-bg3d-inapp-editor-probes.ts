import { openStudioBg3dEnginePanel, selectStudioBg3dTaskTab } from "./studio-bg3d-ui-interactions";
import { visibleStudioControl } from "./studio-shell-interactions";

import type { readNativeTouchScrollGeometry } from "./studio-inapp-bg3d-native-touch";
import type { Page } from "playwright";

/** The minimum comfortable touch target this repository holds mobile controls to. */
export const MIN_TOUCH_TARGET_PX = 44;
export const INAPP_CONTEXT_OPTIONS = Object.freeze({ deviceScaleFactor: 2, isMobile: true, hasTouch: true });

export interface InAppProfile {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  readonly userAgent: string;
  /** Engine the admission policy must land on inside this host. */
  readonly expectedBackendLabel: string;
}

export const PROFILES: readonly InAppProfile[] = Object.freeze([
  {
    id: "kakaotalk-android-360",
    width: 360,
    height: 640,
    userAgent:
      "Mozilla/5.0 (Linux; Android 14; SM-S918N Build/UP1A.231005.007; wv) AppleWebKit/537.36 "
      + "(KHTML, like Gecko) Version/4.0 Chrome/126.0.6478.71 Mobile Safari/537.36 KAKAOTALK 10.4.3",
    expectedBackendLabel: "WebGL2",
  },
  {
    id: "instagram-ios-390",
    width: 390,
    height: 720,
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 "
      + "(KHTML, like Gecko) Mobile/21E236 Instagram 320.0.0.0.0 (iPhone15,3; iOS 17_4; ko_KR)",
    expectedBackendLabel: "WebGL2",
  },
  {
    id: "naver-android-412",
    width: 412,
    height: 760,
    userAgent:
      "Mozilla/5.0 (Linux; Android 14; SM-S918N Build/UP1A.231005.007; wv) AppleWebKit/537.36 "
      + "(KHTML, like Gecko) Version/4.0 Chrome/126.0.6478.71 Mobile Safari/537.36 "
      + "NAVER(inapp; search; 2000; 12.9.6)",
    expectedBackendLabel: "WebGL2",
  },
]);

export interface NativeTouchEventSample {
  type: string;
  target: string;
  onHandle: boolean;
  trusted: boolean;
  defaultPrevented: boolean;
  x: number | null;
  y: number | null;
  scrollTop: number | null;
  timestamp: number;
}

export interface NativeTouchScrollDiagnostics {
  phase: "not-started" | "measure" | "reset-input" | "reset-wait" | "reset-measure"
    | "drag-input" | "drag-wait" | "complete";
  initialGeometry: Awaited<ReturnType<typeof readNativeTouchScrollGeometry>> | null;
  finalGeometry: Awaited<ReturnType<typeof readNativeTouchScrollGeometry>> | null;
  events: NativeTouchEventSample[];
  observationErrors: string[];
}

export interface ProfileResult {
  readonly id: string;
  readonly opened: boolean;
  readonly canvas: {
    readonly cssWidth: number;
    readonly cssHeight: number;
    readonly distinctColors: number;
  };
  readonly engine: {
    readonly badge: string | null;
    readonly status: string | null;
    readonly smallestTouchTargetPx: number | null;
  };
  readonly horizontalOverflowPx: number;
  readonly touchScroll: {
    readonly handleWidth: number;
    readonly handleHeight: number;
    readonly scrollTopBefore: number;
    readonly scrollTopAfter: number;
    readonly touchStartTarget: string;
    readonly trustedTouchStart: boolean;
  } | null;
  readonly touchScrollDiagnostics: NativeTouchScrollDiagnostics;
  /** Visible notice/control intersections; each overlap also fails the profile. */
  readonly overlayOverlaps: readonly string[];
  /** Observation: does the left tool rail expose a 3D background entry at this width? */
  readonly railEntryVisible: boolean;
  readonly pageErrors: readonly string[];
  readonly consoleErrors: readonly string[];
  readonly failedHttpResponses: readonly {
    readonly url: string;
    readonly status: number;
    readonly method: string;
    readonly resourceType: string;
  }[];
  readonly failures: readonly string[];
}

export interface FramingProfileResult {
  readonly id: string;
  readonly fitMeanPixelDelta: number | null;
  readonly undoMeanPixelDelta: number | null;
  readonly guideAspectRatio: number | null;
  readonly pageErrors: readonly string[];
  readonly failures: readonly string[];
}

export interface FramingFrame {
  readonly png: Buffer;
  readonly controls: readonly { x: number; y: number; width: number; height: number }[];
}

export async function compareCompositedFrames(page: Page, left: FramingFrame, right: FramingFrame): Promise<number> {
  return page.evaluate(async ({ leftUrl, rightUrl, controls }) => {
    const pixels = async (url: string) => {
      const bitmap = await createImageBitmap(await (await fetch(url)).blob());
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) throw new Error("Could not decode framing evidence");
      context.drawImage(bitmap, 0, 0);
      bitmap.close();
      return { width: canvas.width, height: canvas.height, data: context.getImageData(0, 0, canvas.width, canvas.height).data };
    };
    const [first, second] = await Promise.all([pixels(leftUrl), pixels(rightUrl)]);
    if (first.width !== second.width || first.height !== second.height) {
      throw new Error("Camera command changed the canvas dimensions during the comparison");
    }
    // Element screenshots include overlaid DOM controls. Undo correctly enables Redo, whose
    // large mobile button otherwise looks like a camera regression. Compare only scene pixels.
    const excluded = new Uint8Array(first.width * first.height);
    for (const rect of controls) {
      const x0 = Math.max(0, Math.floor(rect.x * first.width));
      const x1 = Math.min(first.width, Math.ceil((rect.x + rect.width) * first.width));
      const y0 = Math.max(0, Math.floor(rect.y * first.height));
      const y1 = Math.min(first.height, Math.ceil((rect.y + rect.height) * first.height));
      for (let y = y0; y < y1; y += 1) excluded.fill(1, y * first.width + x0, y * first.width + x1);
    }
    let delta = 0;
    let compared = 0;
    for (let index = 0; index < first.data.length; index += 4) {
      if (excluded[index / 4]) continue;
      compared += 1;
      delta += Math.abs(first.data[index] - second.data[index]);
      delta += Math.abs(first.data[index + 1] - second.data[index + 1]);
      delta += Math.abs(first.data[index + 2] - second.data[index + 2]);
    }
    if (compared < first.width * first.height * 0.2) throw new Error("Too little unobscured scene remains for a camera comparison");
    return delta / (compared * 3);
  }, { leftUrl: `data:image/png;base64,${left.png.toString("base64")}`,
    rightUrl: `data:image/png;base64,${right.png.toString("base64")}`, controls: [...left.controls, ...right.controls] });
}

/** 빠른 시작·모바일 안내의 닫힘은 SQLite/OPFS, UI 밀도는 앱 설정이 정해 예전 localStorage 시드는 효력이 없다. */
export async function prepareStudioPage(page: Page): Promise<void> {
  // tsx names nested helpers with __name when serializing this file's page callbacks.
  await page.addInitScript("globalThis.__name ??= (target) => target;");
}

export async function dismissQuickStart(page: Page): Promise<void> {
  const quickStart = page.locator('[data-studio-creative-starter="true"]');
  const mounted = await quickStart
    .waitFor({ state: "visible", timeout: 8_000 })
    .then(() => true)
    .catch(() => false);
  if (!mounted) return;
  // Since 4583af11 the coach is non-modal and no longer yields to a foreign modal. On the routed
  // `/studio/bg3d` entry the editor dialog is already stacked above it, so a click on the card's
  // close button only ever hits the dialog and times out. The card underneath changes nothing this
  // verifier measures, so leave it and drive the dialog; on a plain `/studio/canvas` visit it still closes.
  const editorOpen = await page
    .locator('[data-testid="studio-bg3d-dialog"]')
    .isVisible()
    .catch(() => false);
  if (editorOpen) return;
  await quickStart
    .locator('[data-studio-quickstart-dismiss="true"]')
    .click({ timeout: 10_000 })
    .catch(() => undefined);
  await quickStart.waitFor({ state: "detached", timeout: 5_000 }).catch(() => undefined);
}

/**
 * Reads the rendered canvas back so a blank or never-painted viewport cannot pass.
 */
export async function readCanvasSignal(page: Page): Promise<ProfileResult["canvas"]> {
  const dialog = page.locator('[data-testid="studio-bg3d-dialog"]');
  await dialog.waitFor({ state: "visible", timeout: 45_000 });
  const canvas = dialog.locator("canvas").first();
  await canvas.waitFor({ state: "visible", timeout: 45_000 });
  // Two paint boundaries: R3F mounts its View and the scene hydrates from the SceneDocument.
  await page.waitForTimeout(1_500);

  const box = await canvas.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return { cssWidth: Math.round(rect.width), cssHeight: Math.round(rect.height) };
  });
  const shot = await canvas.screenshot({ type: "png" });
  const distinctColors = await page.evaluate(async (dataUrl) => {
    const bitmap = await createImageBitmap(await (await fetch(dataUrl)).blob());
    const probe = document.createElement("canvas");
    probe.width = Math.min(96, bitmap.width || 1);
    probe.height = Math.min(64, bitmap.height || 1);
    const context = probe.getContext("2d");
    if (!context) return 0;
    context.drawImage(bitmap, 0, 0, probe.width, probe.height);
    const { data } = context.getImageData(0, 0, probe.width, probe.height);
    const seen = new Set<number>();
    for (let index = 0; index < data.length; index += 4) {
      seen.add(((data[index] ?? 0) << 16) | ((data[index + 1] ?? 0) << 8) | (data[index + 2] ?? 0));
    }
    return seen.size;
  }, `data:image/png;base64,${shot.toString("base64")}`);

  return { ...box, distinctColors };
}

/**
 * Notices must have a readable surface and leave actual viewport controls unobscured.
 */
export async function readOverlayLegibility(page: Page): Promise<{
  readonly failures: readonly string[];
  readonly overlaps: readonly string[];
}> {
  return page.evaluate(() => {
    const dialog = document.querySelector('[data-testid="studio-bg3d-dialog"]');
    if (!dialog) return { failures: [], overlaps: [] };
    interface VisibleRect { left: number; top: number; right: number; bottom: number }
    const clipsOverflow = (overflow: string) => /^(?:auto|scroll|hidden|clip|overlay)$/u.test(overflow);
    const visibleRects = (element: Element): VisibleRect[] => {
      const style = getComputedStyle(element);
      if (style.visibility === "hidden" || style.visibility === "collapse") return [];
      const clip: VisibleRect = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
      for (let ancestor: Element | null = element; ancestor; ancestor = ancestor.parentElement) {
        const ancestorStyle = getComputedStyle(ancestor);
        if (ancestorStyle.display === "none" || ancestorStyle.contentVisibility === "hidden"
          || Number(ancestorStyle.opacity) === 0) return [];
        if (ancestor === element) continue;
        const clipX = clipsOverflow(ancestorStyle.overflowX);
        const clipY = clipsOverflow(ancestorStyle.overflowY);
        if (!clipX && !clipY) continue;
        const box = ancestor.getBoundingClientRect();
        // client bounds exclude borders and scrollbars; preserve CSS scaling in the screen rect.
        const scaleX = ancestor instanceof HTMLElement && ancestor.offsetWidth > 0
          ? box.width / ancestor.offsetWidth : 1;
        const scaleY = ancestor instanceof HTMLElement && ancestor.offsetHeight > 0
          ? box.height / ancestor.offsetHeight : 1;
        const left = box.left + ancestor.clientLeft * scaleX;
        const top = box.top + ancestor.clientTop * scaleY;
        if (clipX) {
          clip.left = Math.max(clip.left, left);
          clip.right = Math.min(clip.right, left + ancestor.clientWidth * scaleX);
        }
        if (clipY) {
          clip.top = Math.max(clip.top, top);
          clip.bottom = Math.min(clip.bottom, top + ancestor.clientHeight * scaleY);
        }
      }
      return [...element.getClientRects()].map((box) => ({
        left: Math.max(box.left, clip.left), top: Math.max(box.top, clip.top),
        right: Math.min(box.right, clip.right), bottom: Math.min(box.bottom, clip.bottom),
      })).filter((box) => box.right > box.left && box.bottom > box.top);
    };
    const controls = [...dialog.querySelectorAll(
      '[data-testid="studio-bg3d-viewport"] :is(button, input, select, textarea, a[href], [role="button"], [role="slider"])',
    )].map((element) => ({
      label: element.getAttribute("aria-label") || element.getAttribute("title")
        || element.textContent?.trim() || element.tagName.toLowerCase(),
      rects: visibleRects(element),
    })).filter((control) => control.rects.length > 0);
    const notices = [
      ["empty-scene guide", '[data-testid="studio-bg3d-empty-scene-guide"] > :is(span, div)'],
      ["shared-character status", '[data-testid="studio-bg3d-shared-characters-status"]'],
      ["shared-stage status", '[data-testid="studio-bg3d-shared-stage-status"]'],
      ["measurement status", '[data-testid="bg3d-measurement-status"]'],
      ["surface-snap status", '[data-testid="bg3d-surface-snap-status"]'],
    ] as const;
    const failures: string[] = [];
    const overlaps: string[] = [];
    for (const [label, selector] of notices) {
      for (const notice of dialog.querySelectorAll(selector)) {
        // A linked stage message is text inside the character card already checked above.
        if (label === "shared-stage status"
          && notice.closest('[data-testid="studio-bg3d-shared-characters-status"]')) continue;
        const boxes = visibleRects(notice);
        if (boxes.length === 0) continue;
        const background = getComputedStyle(notice).backgroundColor;
        const slashAlpha = /\/\s*([\d.]+)(%)?\s*\)$/u.exec(background);
        const rgbaAlpha = /rgba?\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*(?:,\s*([\d.]+)\s*)?\)/u.exec(background);
        const alpha = slashAlpha
          ? Number(slashAlpha[1]) / (slashAlpha[2] ? 100 : 1)
          : Number(rgbaAlpha?.[1] ?? "1");
        if (background === "transparent" || alpha < 0.85) {
          failures.push(`${label} paints no readable surface (background ${background});`
            + " controls behind it show through the text");
        }
        for (const control of controls) {
          let intersection: { width: number; height: number } | null = null;
          for (const box of boxes) {
            for (const other of control.rects) {
              const width = Math.min(box.right, other.right) - Math.max(box.left, other.left);
              const height = Math.min(box.bottom, other.bottom) - Math.max(box.top, other.top);
              if (width > 1 && height > 1) intersection = { width, height };
            }
          }
          if (!intersection) continue;
          const message = `${label} obscures viewport control "${control.label}" by `
            + `${Math.round(intersection.width)}x${Math.round(intersection.height)}px`;
          overlaps.push(message);
          failures.push(message);
        }
      }
    }
    return { failures, overlaps };
  });
}

/** Opens the editor's 보기 tab and reads the engine card the artist would actually see. */
export async function readEnginePanel(page: Page): Promise<ProfileResult["engine"]> {
  const dialog = page.getByTestId("studio-bg3d-dialog");
  await openStudioBg3dEnginePanel(dialog, 15_000);
  const badge = await visibleStudioControl(dialog.getByTestId("studio-bg3d-engine-active-backend"), "3D 활성 엔진", 10_000);
  const status = dialog.getByTestId("studio-bg3d-engine-status");

  let smallest: number | null = null;
  for (const option of ["webgpu", "webgl2"]) {
    const button = await visibleStudioControl(dialog.getByTestId(`studio-bg3d-engine-preference-${option}`), `3D 엔진 ${option}`, 5_000);
    await button.scrollIntoViewIfNeeded({ timeout: 5_000 });
    const box = await button.boundingBox();
    if (!box) continue;
    const shortest = Math.min(box.width, box.height);
    smallest = smallest === null ? shortest : Math.min(smallest, shortest);
  }
  return {
    badge: await badge.textContent().catch(() => null),
    status: await status.textContent().catch(() => null),
    smallestTouchTargetPx: smallest,
  };
}

/** Selects the WebGL2 engine the way an artist inside this host has to. */
export async function selectWebGl2Engine(page: Page): Promise<void> {
  const dialog = page.getByTestId("studio-bg3d-dialog");
  const recovery = dialog.getByTestId("studio-bg3d-recovery-webgl2").filter({ visible: true });
  const compactInspector = dialog.getByTestId("studio-unified-stage-inspector").filter({ visible: true });
  const expand = dialog.getByTestId("unified-stage-open-full-pro-tabs").filter({ visible: true });
  const selectedTab = dialog.locator('[id^="bg3d-tab-"][role="tab"][aria-selected="true"]').filter({ visible: true });
  // The recovery surface can be the first visible control (especially on mobile), before any
  // professional inspector tabs exist. Keep the explicit WebGL2 selection before entering them.
  await recovery.or(expand).or(selectedTab).first().waitFor({ state: "visible", timeout: 30_000 });
  if (await recovery.count() > 0) {
    await (await visibleStudioControl(recovery, "WebGL2로 계속")).click();
  }
  await expand.or(selectedTab).first().waitFor({ state: "visible", timeout: 30_000 });
  const previousCompactStage = await expand.count() > 0
    ? await (await visibleStudioControl(compactInspector, "3D 기존 간편 인스펙터")).getAttribute("data-active-stage")
    : null;
  if (await expand.count() > 0) {
    if (!previousCompactStage) throw new Error("3D 기존 간편 인스펙터 단계가 없습니다.");
    await (await visibleStudioControl(expand, "3D 세부 도구 열기")).click();
    await dialog.getByTestId("unified-stage-return-streamlined-btn").waitFor({ state: "visible", timeout: 30_000 });
  }
  const previousTab = await visibleStudioControl(selectedTab, "3D 기존 작업 탭", 30_000);
  const previousTabId = await previousTab.getAttribute("id");
  const previousViewSection = dialog.locator('[id^="bg3d-view-tab-"][aria-selected="true"]').filter({ visible: true });
  const previousViewSectionId = await previousViewSection.count() > 0
    ? await (await visibleStudioControl(previousViewSection, "3D 기존 보기 설정")).getAttribute("id")
    : null;
  await openStudioBg3dEnginePanel(dialog, 30_000);
  const webgl2Selector = '[data-testid="studio-bg3d-engine-preference-webgl2"]';
  const webgl2 = await visibleStudioControl(dialog.locator(webgl2Selector), "WebGL2 엔진 선택", 15_000);
  if ((await webgl2.getAttribute("aria-pressed")) !== "true") {
    // Both preference buttons stay disabled while the capability probe is still running.
    await page.waitForFunction((selector) => {
      const button = document.querySelector<HTMLButtonElement>(selector);
      return button !== null && !button.disabled;
    }, webgl2Selector, { timeout: 30_000 });
    await webgl2.click();
  }
  await page.waitForFunction(() => (
    document
      .querySelector('[data-testid="studio-bg3d-engine-active-backend"]')
      ?.textContent
      ?.includes("WebGL2 사용 중") ?? false
  ), null, { timeout: 60_000 });

  if (previousTabId && previousTabId !== "bg3d-tab-view") {
    await selectStudioBg3dTaskTab(dialog, previousTabId.replace(/^bg3d-tab-/u, ""));
  } else if (previousViewSectionId && previousViewSectionId !== "bg3d-view-tab-camera") {
    await dialog.locator(`#${previousViewSectionId}`).click();
    await dialog.locator(`#${previousViewSectionId}[aria-selected="true"]`).waitFor({ state: "visible" });
  }
  if (previousCompactStage) {
    const back = dialog.getByTestId("unified-stage-return-streamlined-btn");
    await (await visibleStudioControl(back, "3D 간편 인스펙터 복귀")).click();
    await compactInspector.and(dialog.locator(`[data-active-stage="${previousCompactStage}"]`))
      .waitFor({ state: "visible", timeout: 30_000 });
  }
}

/** Opens the 3D background editor through the surface the router actually owns. */
export async function openBackground3d(page: Page, baseUrl: string): Promise<void> {
  await page.goto(`${baseUrl}/studio/bg3d`, { waitUntil: "domcontentloaded" });
  await dismissQuickStart(page);
  // 딥링크는 간편 모드('장면 도우미')로 열린다. 보기 탭·엔진 선택은 헤더의 '정밀 편집'(좁은 폭은 '정밀')에만 있다.
  await page.getByRole("group", { name: "3D 편집 모드", exact: true })
    .getByRole("button", { name: /^정밀(?: 편집)?$/u }).click();
  await page.getByRole("dialog", { name: "정밀 3D 편집", exact: true }).waitFor({ state: "visible", timeout: 5_000 });
}

/** Records whether the left tool rail offers a 3D background entry at this width. */
export async function probeRailEntryVisible(page: Page, baseUrl: string): Promise<boolean> {
  await page.goto(`${baseUrl}/studio/canvas`, { waitUntil: "domcontentloaded" });
  await dismissQuickStart(page);
  const dock = page.locator('[data-studio-mobile-editing-dock="true"]');
  const docked = await dock
    .waitFor({ state: "visible", timeout: 30_000 })
    .then(() => true)
    .catch(() => false);
  if (!docked) return false;
  const expand = page.getByRole("button", { name: "Expand workspace tools" }).first();
  if (await expand.isVisible().catch(() => false)) {
    await expand.click();
    await page.waitForTimeout(800);
  }
  return page
    .locator('[data-studio-rail-tool-id="bg3d"]')
    .first()
    .isVisible()
    .catch(() => false);
}
