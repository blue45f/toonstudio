import { expect, test } from "@playwright/test";

import { openStudioMainMenu } from "../scripts/lib/studio-shell-interactions";

test("390px 원고는 44px 도구와 안전 여백을 지키며 도크 위에 작업 면적을 확보한다", async ({ page, browserName }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/studio/draft/mobile-workspace-size?uiMode=full", { waitUntil: "domcontentloaded" });
  // 시작 안내를 읽고 닫은 뒤 실제 작업 상태에서 면적을 측정한다.
  const betaNotice = page.getByRole("region", { name: /베타 테스트 중/ });
  await betaNotice.getByRole("button", { name: "확인", exact: true }).click();
  await expect(betaNotice).toBeHidden();
  const editor = page.locator('[data-studio-editor][data-studio-drawing-clarity-mobile="true"]');
  const header = editor.locator(".studio-drawing-clarity-mobile-header");
  const dock = editor.locator('[data-studio-mobile-editing-dock="true"]');
  await expect(header).toBeVisible({ timeout: 60_000 });
  await expect(dock).toBeVisible();
  const read = () => editor.evaluate(node => {
    const canvas = node.querySelector<HTMLElement>("[data-studio-canvas-viewport]")?.getBoundingClientRect();
    const toolbar = node.querySelector<HTMLElement>("[data-studio-mobile-editing-dock]")?.getBoundingClientRect();
    if (!canvas || !toolbar) throw new Error("원고와 모바일 도구가 필요합니다.");
    const controls = [...node.querySelectorAll<HTMLElement>(".studio-drawing-clarity-mobile-header button, [data-studio-mobile-editing-dock] :is(button,summary)")]
      .map(button => button.getBoundingClientRect()).filter(rect => rect.width > 0 && rect.height > 0);
    return {
      usable: canvas.width * (Math.min(canvas.bottom, toolbar.top) - canvas.top) / (innerWidth * innerHeight),
      buttonCount: controls.length,
      minimumWidth: Math.min(...controls.map(rect => rect.width)),
      minimumHeight: Math.min(...controls.map(rect => rect.height)),
      leftmost: Math.min(...controls.map(rect => rect.left)),
      rightmost: Math.max(...controls.map(rect => rect.right)),
      topmost: Math.min(...controls.map(rect => rect.top)),
      bottommost: Math.max(...controls.map(rect => rect.bottom)),
    };
  });
  // 상단은 뒤로·제목·내보내기 세 개. 펼칠 편집 행은 없고, 공유는 하단 더보기 시트 맨 위 줄, 모든 명령 검색은 그 시트 맨 끝에 있다.
  await expect(header.getByRole("button")).toHaveCount(3);
  await expect(editor.getByRole("button", { name: "편집", exact: true })).toHaveCount(0);
  await editor.locator('[data-studio-mobile-editing-dock="true"] [data-studio-clarity-more-trigger="true"]').click();
  const quickRow = page.getByRole("group", { name: "자주 쓰는 작업" });
  await expect(quickRow.getByRole("button", { name: "공유", exact: true })).toBeVisible();
  // 모든 명령 검색은 같은 시트 맨 끝 한 줄이다(검색어 없이도 보인다).
  await expect(page.getByRole("button", { name: "모든 명령에서 찾기", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(quickRow).toBeHidden();
  for (const label of ["펜", "지우개", "되돌리기"]) {
    await expect(editor.getByRole("button", { name: label, exact: true }).filter({ visible: true }).first()).toBeVisible();
  }
  const redo = dock.getByRole("button", { name: "다시 하기", exact: true });
  // 되돌린 것이 없을 때도 자리를 지키고 흐리게만 보인다. 나타나며 옆 단추를 밀지 않는다.
  await expect(redo).toBeVisible();
  await expect(redo).toBeDisabled();
  const viewport = editor.locator("[data-studio-canvas-viewport]");
  await expect(viewport).toHaveAttribute("data-studio-canvas-input-state", "ready");
  const canvas = await viewport.boundingBox();
  if (!canvas) throw new Error("원고 작업 영역이 없습니다.");
  await page.mouse.move(canvas.x + canvas.width * 0.48, canvas.y + canvas.height * 0.43);
  await page.mouse.down();
  await page.mouse.move(canvas.x + canvas.width * 0.56, canvas.y + canvas.height * 0.53, { steps: 12 });
  await page.mouse.up();
  const undo = dock.getByRole("button", { name: "되돌리기", exact: true });
  await undo.click();
  await expect(redo).toBeEnabled();
  const normal = await read();
  expect(normal.usable).toBeGreaterThanOrEqual(0.82);
  expect(normal.buttonCount).toBeGreaterThanOrEqual(10);
  expect(normal.minimumWidth).toBeGreaterThanOrEqual(44);
  expect(normal.minimumHeight).toBeGreaterThanOrEqual(44);
  expect(normal.leftmost).toBeGreaterThanOrEqual(0);
  expect(normal.rightmost).toBeLessThanOrEqual(390);
  await redo.click();
  await expect(redo).toBeDisabled();
  await expect(undo).toBeEnabled();
  if (browserName === "chromium") {
    const cdp = await page.context().newCDPSession(page);
    try {
      await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 24, bottom: 34 } });
      await expect.poll(async () => (await read()).topmost).toBeGreaterThanOrEqual(24);
      await expect.poll(async () => (await read()).bottommost).toBeLessThanOrEqual(844 - 34);
    } finally {
      await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: {} });
      await cdp.detach();
    }
  }
});

test("휴대폰·태블릿의 핵심 도구 6개는 확대와 안전 여백에서도 서로 가리지 않는다", async ({ page, browserName }, info) => {
  test.setTimeout(160_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/studio/draft/mobile-primary-actions?uiMode=full", { waitUntil: "domcontentloaded" });
  await page.getByRole("region", { name: /베타 테스트 중/ })
    .getByRole("button", { name: "확인", exact: true }).click({ timeout: 90_000 });
  const dock = page.locator('[data-studio-mobile-editing-dock="true"]');
  const coreActions = dock.locator("[data-studio-mobile-primary-actions]");
  await expect(coreActions.getByRole("button", { name: "펜", exact: true })).toBeVisible();
  const cdp = browserName === "chromium" ? await page.context().newCDPSession(page) : null;
  try {
    for (const [width, height, doubleText, bottom] of [
      [320, 640, false, 0], [390, 844, true, 34], [195, 422, false, 0],
      [844, 390, false, 21],
    ] as const) {
      await page.setViewportSize({ width, height });
      await cdp?.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: bottom ? 24 : 0, bottom } });
      await page.evaluate(double => { document.documentElement.style.fontSize = double ? "200%" : ""; }, doubleText);
      if (width === 320 && height === 640) {
        const canvas = await page.locator("[data-studio-canvas-viewport]").first().boundingBox();
        const dockBounds = await dock.boundingBox();
        if (!canvas || !dockBounds) throw new Error("모바일 원고와 하단 도구가 필요합니다.");
        expect(canvas.width * (dockBounds.y - canvas.y) / (width * height)).toBeGreaterThanOrEqual(.82);
        await expect(dock.getByRole("button", { name: "되돌리기", exact: true })).toBeVisible();
      }
      if (width === 195) {
        const header = page.locator("[data-studio-drawing-clarity-mobile-header]");
        const title = header.locator("[data-studio-mobile-document-trigger]");
        const exportButton = header.locator("[data-studio-clarity-export-btn]");
        await expect(title).toBeVisible();
        for (const target of [title, exportButton]) {
          expect(await target.evaluate(button => {
            const rect = button.getBoundingClientRect();
            return [0.1, 0.5, 0.9].every(x => [0.15, 0.5, 0.85].every(y =>
              button.contains(document.elementFromPoint(rect.x + x * rect.width, rect.y + y * rect.height)),
            ));
          })).toBe(true);
        }
      }
      await expect.poll(async () => coreActions.evaluate(node => {
        const controls = [...node.querySelectorAll<HTMLElement>("button,summary,select")]
          .map(element => ({ element, rect: element.getBoundingClientRect() })).filter(({ rect }) => rect.width > 0);
        return controls.filter(({ element, rect }) => rect.width >= 44 && rect.height >= 44
          && rect.left >= 0 && rect.right <= innerWidth + 0.5 && rect.top >= 0 && rect.bottom <= innerHeight + 0.5
          && element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))).length;
      })).toBe(7);
      if (cdp) {
        await expect.poll(async () => coreActions.evaluate(node => Math.max(...[...node.querySelectorAll("button,summary,select")].map(e => e.getBoundingClientRect().bottom))))
          .toBeLessThanOrEqual(height - bottom + 0.5);
      }
      await info.attach(`그리기 도구 ${width}x${height}${doubleText ? " 글꼴 200%" : ""}`, { body: await page.screenshot(), contentType: "image/png" });
    }
    await cdp?.send("Emulation.setSafeAreaInsetsOverride", { insets: {} });
    await page.evaluate(() => { document.documentElement.style.fontSize = ""; });
    for (const [tabletW, tabletH, label] of [
      [768, 1024, "태블릿 세로 768x1024"],
      [1024, 768, "태블릿 가로 1024x768"],
    ] as const) {
      await page.setViewportSize({ width: tabletW, height: tabletH });
      await expect(dock).toBeHidden();
      await expect(page.locator('[data-studio-drawing-clarity-header]:visible')).toBeVisible();
      await info.attach(label, { body: await page.screenshot(), contentType: "image/png" });
    }
  } finally {
    await cdp?.detach();
  }
});

test.describe("작업공간 복원을 지연시킨 모바일 원고", () => {
  // SW 캐시가 응답하면 Playwright가 런타임 요청을 잡을 수 없어 의도한 지연을 재현하지 못한다.
  test.use({ serviceWorkers: "block" });

test("모바일 도구 메뉴는 복원 중에도 브러시 관리자를 열고 원본 보존 필터를 적용한다", async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 390, height: 844 });
  let resumeWorkspace!: () => void;
  const layoutGate = new Promise<void>(resolve => { resumeWorkspace = resolve; });
  let workspaceRequested = false;
  await page.route(/\/(?:studio-)?workspace-sqlite-runtime[^/]*\.(?:js|ts)(?:\?|$)/u, async route => {
    workspaceRequested = true;
    await layoutGate;
    await route.continue();
  });
  await page.goto("/studio/draft/mobile-dock-brush-and-filter?uiMode=full", { waitUntil: "domcontentloaded" });
  const beta = page.getByRole("region", { name: /베타 테스트 중/ });
  const more = page.getByLabel("더보기 · 도구와 도움말", { exact: true });
  const taskDialog = page.getByRole("dialog", { name: "원고 도구", exact: true });
  const manager = page.getByRole("dialog", { name: "내 브러시 관리", exact: true });
  try {
    await beta.getByRole("button", { name: "확인", exact: true }).click({ timeout: 90_000 });
    await expect(more).toBeVisible();
    await expect.poll(() => workspaceRequested).toBe(true);
    await more.click();
    await taskDialog.getByRole("searchbox", { name: "원고 명령 검색" }).fill("브러시");
    await taskDialog.getByRole("button", { name: "내 브러시 관리", exact: true }).click();
    await expect(manager).toBeVisible();
  } finally {
    resumeWorkspace();
  }
  await expect(page.locator("[data-studio-editor]")).toHaveAttribute("data-studio-workspace-layout-source", /^(default|current)$/u, { timeout: 30_000 });
  await expect(manager).toBeVisible();
  await manager.getByRole("button", { name: "브러시 관리 닫기" }).click();
  await expect(more).toBeFocused();
  const canvas = await page.locator("[data-studio-canvas-viewport]").first().boundingBox();
  if (!canvas) throw new Error("원고 캔버스가 표시되지 않았습니다.");
  await page.mouse.move(canvas.x + canvas.width * 0.45, canvas.y + canvas.height * 0.34);
  await page.mouse.down();
  await page.mouse.move(canvas.x + canvas.width * 0.58, canvas.y + canvas.height * 0.48, { steps: 12 });
  await page.mouse.up();
  const openMobileFilterSelect = async () => {
    await more.click();
    await expect(taskDialog).toBeVisible();
    await taskDialog.getByText("모든 원고 도구", { exact: true }).click();
    await taskDialog.getByRole("button", { name: "그리기 도구", exact: true }).click();
    const select = taskDialog.getByRole("combobox", { name: "필터 선택", exact: true });
    await expect(select).toBeVisible();
    return select;
  };
  const galleryFilter = await openMobileFilterSelect();
  expect(await galleryFilter.locator("option:not([disabled])").count()).toBeGreaterThanOrEqual(55);
  await galleryFilter.selectOption("filter-gallery");
  const gallery = page.getByRole("dialog", { name: "필터 갤러리", exact: true });
  await expect(gallery).toBeVisible({ timeout: 45_000 });
  await gallery.getByRole("button", { name: "취소", exact: true }).click();
  await expect(gallery).toBeHidden();
  const mosaicFilter = await openMobileFilterSelect();
  await mosaicFilter.selectOption("mosaic");
  const mosaic = page.getByRole("dialog", { name: "모자이크 / 픽셀화", exact: true });
  await expect(mosaic).toBeVisible({ timeout: 45_000 });
  await mosaic.getByRole("button", { name: "적용", exact: true }).click();
  await expect(mosaic).toBeHidden({ timeout: 45_000 });
  await expect(page.getByRole("status").filter({ hasText: "원본을 보존한 페이지 필터 레이어를 추가했어요" }).first()).toBeVisible();
});
});

test("휴대폰 가로에서 창 메뉴의 캔버스만 보기를 열어 그리고 복원 버튼으로 같은 원고에 돌아온다", async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto("/studio/draft/mobile-canvas-only?uiMode=full", { waitUntil: "domcontentloaded" });
  const editor = page.locator("[data-studio-editor]");
  const dock = editor.locator("[data-studio-mobile-editing-dock]");
  await expect(dock).toBeVisible({ timeout: 100_000 });
  const pen = dock.getByRole("button", { name: "펜", exact: true });
  if (await pen.getAttribute("aria-pressed") !== "true") await pen.click();
  const url = page.url();
  const stage = editor.locator("[data-studio-canvas-viewport] .konvajs-content");
  const canvasPixels = () => stage.evaluate(node =>
    [...node.querySelectorAll("canvas")].map(canvas => canvas.toDataURL()).join("|"),
  );
  const normalBlank = await canvasPixels();

  const windowMenu = await openStudioMainMenu(page, "window");
  await windowMenu.locator('[data-studio-menu-item-id="canvas-only"]').click();
  await expect(page.locator("html")).toHaveAttribute("data-studio-canvas-only", "true");
  await expect(dock).toBeHidden();
  const restore = page.getByRole("button", { name: /도구막대 복원/u });
  await expect(restore).toBeVisible();
  const hit = await restore.boundingBox();
  expect(hit?.height).toBeGreaterThanOrEqual(44);
  expect(hit?.width).toBeGreaterThanOrEqual(44);
  const viewport = editor.locator("[data-studio-canvas-viewport]");
  await expect(viewport).toHaveAttribute("data-studio-canvas-input-state", "ready");
  const canvas = await viewport.boundingBox();
  const paper = await stage.boundingBox();
  if (!canvas || !paper) throw Error("캔버스만 보기에서 원고를 찾을 수 없습니다.");
  const x = Math.floor(canvas.x + canvas.width * .48);
  const y = Math.floor(canvas.y + canvas.height * .47);
  expect(await stage.evaluate((node, point) => node.contains(document.elementFromPoint(point.x, point.y)), { x, y })).toBe(true);
  // 도구막대나 편집 기록을 열어도 같은 원고의 같은 부분만 비교한다. 커서는 검사 영역 밖으로 옮긴다.
  const offset = { x: x + 8 - paper.x, y: y - paper.y };
  const strokePixels = async () => {
    const box = await stage.boundingBox();
    if (!box) throw Error("획을 확인할 원고가 닫혔습니다.");
    return page.screenshot({ clip: { x: Math.round(box.x + offset.x), y: Math.round(box.y + offset.y), width: 24, height: 18 } });
  };
  await page.mouse.move(x - 50, y - 30);
  const blank = await strokePixels();
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 40, y + 20, { steps: 8 });
  await page.mouse.up();
  await page.mouse.move(x - 50, y - 30);
  await expect.poll(async () => (await strokePixels()).equals(blank)).toBe(false);

  await restore.click();
  await expect(page.locator("html")).not.toHaveAttribute("data-studio-canvas-only", "true");
  await expect(editor.locator("[data-studio-drawing-clarity-header]")).toBeVisible();
  await expect(dock).toBeVisible();
  const undo = dock.getByRole("button", { name: "되돌리기", exact: true });
  await expect(undo).toBeEnabled();
  await expect.poll(canvasPixels).not.toBe(normalBlank);
  const normalDrawn = await canvasPixels();
  await undo.click();
  // 캔버스만 보기 전후는 각각 레이아웃이 다르므로, 도구가 복원된 상태끼리 픽셀을 비교한다.
  await expect.poll(canvasPixels).toBe(normalBlank);
  const redo = dock.getByRole("button", { name: "다시 하기", exact: true });
  await expect(redo).toBeEnabled();
  await redo.click();
  await expect.poll(canvasPixels).toBe(normalDrawn);
  expect(page.url()).toBe(url);
});

test("휴대폰에서 2D 백킹 스토어 초기화 뒤 원고와 펜선이 같은 배율로 복귀한다", async ({ browser, baseURL }) => {
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    hasTouch: true,
    isMobile: true,
    locale: "ko-KR",
  });
  try {
    const page = await context.newPage();
    // 정적 미리보기에는 API가 없으므로 기존 모바일 검증과 같은 명시적 게스트 응답을 사용한다.
    await page.route("**/api/auth/session", async route => {
      if (route.request().method() !== "GET") { await route.fallback(); return; }
      await route.fulfill({ json: { authenticated: false, user: null } });
    });
    await page.route("**/api/health/ready", async route => {
      await route.fulfill({ json: { ready: true } });
    });
    await page.goto("/studio/canvas", { waitUntil: "domcontentloaded" });
    await page.getByRole("region", { name: /베타 테스트 중/ })
      .getByRole("button", { name: "확인", exact: true }).click();
    await expect(page.locator("[data-studio-canvas-viewport]").first()).toHaveAttribute("data-studio-canvas-input-state", "ready");
    const stage = page.locator(".konvajs-content").first();
    await expect(stage).toBeVisible();
    const box = await stage.boundingBox();
    if (!box) throw new Error("원고 작업 영역이 없습니다.");
    await page.mouse.move(box.x + box.width * .3, box.y + box.height * .3);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * .65, box.y + box.height * .65, { steps: 15 });
    await page.mouse.up();

    const readPaper = () => stage.evaluate(node => {
      const paper = node.querySelector("canvas");
      if (!paper) throw new Error("종이 레이어가 없습니다.");
      const ctx = paper.getContext("2d");
      if (!ctx) throw new Error("종이 2D 컨텍스트가 없습니다.");
      const ratio = ctx.getTransform().a;
      const sample = (x: number, y: number) =>
        Array.from(ctx.getImageData(Math.floor(paper.width * x), Math.floor(paper.height * y), 1, 1).data);
      return { ratio, corners: [sample(.1, .1), sample(.9, .1), sample(.1, .9), sample(.9, .9)] };
    });
    const expectedPaper = { ratio: 3, corners: Array.from({ length: 4 }, () => [255, 255, 255, 255]) };
    await expect.poll(readPaper).toEqual(expectedPaper);
    const readInk = async () => {
      const png = await stage.screenshot();
      return page.evaluate(async base64 => {
        const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(base64), character => character.charCodeAt(0))], { type: "image/png" }));
        try {
          const scratch = document.createElement("canvas");
          scratch.width = bitmap.width;
          scratch.height = bitmap.height;
          const ctx = scratch.getContext("2d");
          if (!ctx) throw new Error("표시 픽셀을 읽을 수 없습니다.");
          ctx.drawImage(bitmap, 0, 0);
          // 획 중간을 넉넉히 감싸되, 화면 상단의 안내·도구 영역은 포함하지 않는다.
          const x = Math.round(bitmap.width * .45), y = Math.round(bitmap.height * .45);
          const w = Math.round(bitmap.width * .06), h = Math.round(bitmap.height * .06);
          const pixels = ctx.getImageData(x, y, w, h).data;
          let dark = 0;
          for (let i = 0; i < pixels.length; i += 4) {
            if (pixels[i] < 100 && pixels[i + 1] < 100 && pixels[i + 2] < 100 && pixels[i + 3] === 255) dark += 1;
          }
          return dark;
        } finally { bitmap.close(); }
      }, png.toString("base64"));
    };
    await expect.poll(readInk).toBeGreaterThan(10);
    // 실제 모바일 OS의 메모리 회수를 강제하지 않고, 동일하게 픽셀과 변환을 초기화하는
    // width 재할당으로 재현한다. contextrestored 이벤트가 없는 복귀 경로를 검사한다.
    await stage.evaluate(node => {
      for (const canvas of node.querySelectorAll("canvas")) canvas.setAttribute("width", String(canvas.width));
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    });
    await expect.poll(readPaper).toEqual(expectedPaper);
    await expect.poll(readInk).toBeGreaterThan(10);
  } finally {
    await context.close();
  }
});

test("모바일 터치 획을 누르고 움직이는 동안 종이 배경과 펜선이 함께 표시된다", async ({ browser, browserName, baseURL }) => {
  test.skip(browserName !== "chromium", "Android Chrome의 CDP 터치 입력 경로를 검증합니다.");
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 412, height: 783 },
    deviceScaleFactor: 2.625,
    hasTouch: true,
    isMobile: true,
    locale: "ko-KR",
  });
  try {
    const page = await context.newPage();
    await page.route("**/api/auth/session", async route => {
      if (route.request().method() !== "GET") { await route.fallback(); return; }
      await route.fulfill({ json: { authenticated: false, user: null } });
    });
    await page.route("**/api/health/ready", route => route.fulfill({ json: { ready: true } }));
    await page.goto("/studio/draft/mobile-active-touch-ink?uiMode=full", { waitUntil: "domcontentloaded" });
    await page.getByRole("region", { name: /베타 테스트 중/ })
      .getByRole("button", { name: "확인", exact: true }).click();
    const viewport = page.locator("[data-studio-canvas-viewport]").first();
    await expect(viewport).toHaveAttribute("data-studio-canvas-input-state", "ready");
    const stage = page.locator(".konvajs-content").first();
    await expect(stage).toBeVisible();
    const cdp = await context.newCDPSession(page);
    const measure = async () => {
      const paper = await stage.evaluate(node => {
        const canvas = node.querySelector("canvas");
        const ctx = canvas?.getContext("2d");
        if (!canvas || !ctx) throw new Error("종이 레이어가 없습니다.");
        return [.1, .9].flatMap(x => [.1, .9].map(y => Array.from(ctx.getImageData(
          Math.floor(canvas.width * x), Math.floor(canvas.height * y), 1, 1,
        ).data)));
      });
      const png = await stage.screenshot();
      const surface = await page.evaluate(async base64 => {
        const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(base64), character => character.charCodeAt(0))], { type: "image/png" }));
        try {
          const scratch = document.createElement("canvas");
          scratch.width = bitmap.width;
          scratch.height = bitmap.height;
          const ctx = scratch.getContext("2d");
          if (!ctx) throw new Error("표시 픽셀을 읽을 수 없습니다.");
          ctx.drawImage(bitmap, 0, 0);
          // 도구와 종이 가장자리를 제외한 넓은 원고 영역에서 검은 배경과 실제 획을 구분한다.
          const w = Math.floor(bitmap.width * .7), h = Math.floor(bitmap.height * .7);
          const pixels = ctx.getImageData(Math.floor(bitmap.width * .15), Math.floor(bitmap.height * .15), w, h).data;
          let white = 0, ink = 0;
          for (let i = 0; i < pixels.length; i += 4) {
            if (pixels[i] > 240 && pixels[i + 1] > 240 && pixels[i + 2] > 240 && pixels[i + 3] === 255) white++;
            if (pixels[i] < 100 && pixels[i + 1] < 100 && pixels[i + 2] < 100 && pixels[i + 3] === 255) ink++;
          }
          return { white: white / (w * h), ink };
        } finally { bitmap.close(); }
      }, png.toString("base64"));
      return { paper, ...surface };
    };
    const whitePaper = Array.from({ length: 4 }, () => [255, 255, 255, 255]);
    const verify = (sample: Awaited<ReturnType<typeof measure>>) => {
      expect(sample.paper).toEqual(whitePaper);
      expect(sample.white).toBeGreaterThan(.9);
    };
    const touch = async (type: "touchStart" | "touchMove" | "touchEnd", x = 0, y = 0) => cdp.send("Input.dispatchTouchEvent", {
      type, touchPoints: type === "touchEnd" ? [] : [{ x, y, id: 1, force: .7, radiusX: 3, radiusY: 3 }],
    });
    try {
      for (const [brush, y] of [["펜", .30], ["픽셀 펜", .55]] as const) {
        if (brush === "픽셀 펜") {
          // 간결 모드에서 전체 도구를 열고 실제 모바일 도크의 펜 설정을 사용한다.
          const allTools = page.getByRole("button", { name: "모든 도구 보기", exact: true });
          if (await allTools.isVisible()) await allTools.click();
          await page.getByRole("button", { name: "펜", exact: true }).filter({ visible: true }).last().click();
          const pixelPen = page.getByRole("button", { name: "픽셀 펜", exact: true });
          await pixelPen.click();
          await expect(pixelPen).toHaveAttribute("aria-pressed", "true");
          await page.getByRole("button", { name: "브러시 설정 닫기", exact: true }).click();
        }
        const rect = await stage.boundingBox();
        if (!rect) throw new Error("원고 작업 영역이 없습니다.");
        const before = await measure();
        verify(before);
        await touch("touchStart", rect.x + rect.width * .32, rect.y + rect.height * y);
        try {
          for (let i = 1; i <= 12; i++) {
            await touch("touchMove", rect.x + rect.width * (.32 + i * .025), rect.y + rect.height * (y + i * .012));
            if (i === 3 || i === 8) verify(await measure());
          }
          // touchEnd 이전의 실제 합성 픽셀을 확인해야 순간적인 검은 화면을 놓치지 않는다.
          let activeFailure: unknown = null;
          await expect.poll(async () => {
            const active = await measure();
            try {
              verify(active);
            } catch (error) {
              activeFailure = error;
              return before.ink + 11;
            }
            return active.ink;
          }).toBeGreaterThan(before.ink + 10);
          if (activeFailure) throw activeFailure;
        } finally { await touch("touchEnd"); }
        let settledFailure: unknown = null;
        await expect.poll(async () => {
          const settled = await measure();
          try {
            verify(settled);
          } catch (error) {
            settledFailure = error;
            return before.ink + 11;
          }
          return settled.ink;
        }).toBeGreaterThan(before.ink + 10);
        if (settledFailure) throw settledFailure;
      }
    } finally { await cdp.detach(); }
  } finally { await context.close(); }
});
