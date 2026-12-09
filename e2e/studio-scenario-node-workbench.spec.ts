import { readFileSync } from "node:fs";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Download, type Locator, type Page, type TestInfo } from "@playwright/test";
import { parseScenarioToNodeGraph, scenarioNodeGraphDocumentSchema } from "@toonstudio/contracts/scenario-node-pipeline";

import { LAYERED_TEST_PNG } from "../tests/fixtures/layered-stage";

test.beforeEach(async ({ page }) => {
  // 실제 인증·DB 저장은 Nest/PostgreSQL 통합 검증, 이 화면 검사는 명시한 격리 응답만 사용한다.
  await page.route("**/api/**", (route) =>
    route.fulfill({
      status: 404,
      json: { message: "등록하지 않은 테스트 API" },
    })
  );
  // 배포 빌드의 페이지 방문 수집도 격리된 명시 응답을 사용한다.
  await page.route("**/api/analytics/traffic/page-view", async (route) => {
    expect(route.request().method()).toBe("POST");
    await route.fulfill({ status: 202, json: { accepted: true } });
  });
  await page.route("**/api/auth/session", (route) =>
    route.fulfill({ json: { authenticated: false, user: null } })
  );
  await page.route("**/api/health/capabilities", (route) =>
    route.fulfill({
      json: {
        status: "available",
        incidentId: null,
        retryAfterSeconds: null,
        checkedAt: new Date().toISOString(),
        capabilities: {
          publicCatalog: "available",
          authSession: "available",
          communityRead: "available",
          communityWrite: "available",
          marketplaceRead: "available",
          studioLocalEditing: "available",
          studioProjectRead: "available",
          studioCloudSave: "available",
          realtimeCollaboration: "available",
          publishing: "available",
          serverAi: "available",
        },
      },
    })
  );
});

async function expectFitsViewport(page: Page): Promise<void> {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1
    )
  ).toBe(true);
  expect(
    await page
      .getByTestId("studio-scenario-node-workbench")
      .locator("img")
      .evaluateAll((images) =>
        images.every(
          (image) =>
            image instanceof HTMLImageElement &&
            image.complete &&
            image.naturalWidth > 0
        )
      )
  ).toBe(true);
  const accessibility = await new AxeBuilder({ page })
    .include('[data-testid="studio-scenario-node-workbench"]')
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(accessibility.violations).toEqual([]);
}

test.describe("시나리오 노드 제작과 모션 타임라인 연결", () => {
  test("선택한 씬만 편집하고 문체·리테이크 계획·원본 대사를 보존한다", async ({
    page,
  }, testInfo) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    await page.goto("/studio/motion-webtoon#scenario-node-studio");
    await expect(
      page.getByTestId("studio-scenario-node-workbench")
    ).toBeVisible();
    const overview = page.getByText("장면 한눈에", { exact: true });
    if (!await overview.evaluate((node) => node.closest("details")?.open === true)) await overview.click();
    const firstDialogue = await page
      .getByTestId("scene-node-dialogue-1")
      .textContent();
    const thirdDialogue = await page
      .getByTestId("scene-node-dialogue-3")
      .textContent();
    await page
      .getByTestId("scenario-scoped-chat-input")
      .fill(
        "3씬 배경 밤으로 바꿔줘, 좀 더 어둡고 불안한 느낌으로, 대사는 그대로"
      );
    await page.getByTestId("scenario-scoped-chat-submit").click();
    await expect(
      page.getByTestId("scenario-chat-mutation-badge")
    ).toHaveText("수정 완료 · 씬 3. 유지한 장면: #1, #2");
    await expect(page.getByTestId("scene-node-dialogue-1")).toHaveText(
      firstDialogue ?? ""
    );
    await expect(page.getByTestId("scene-node-dialogue-3")).toHaveText(
      thirdDialogue ?? ""
    );

    await page.getByTestId("scenario-tab-writer").click();
    await page.getByTestId("writer-tone-file-input").setInputFiles({
      name: "검증문체.ton",
      mimeType: "application/json",
      buffer: Buffer.from(
        JSON.stringify({
          fileName: "검증문체.ton",
          labelKo: "검증용 서정 문체",
          sentenceCadence: "lyrical-descriptive",
          endingRegister: "polite-warm",
          sensoryDensity: 0.8,
          signatureDirectivesKo: "비의 온도를 자세히 표현한다.",
        })
      ),
    });
    await expect(page.getByTestId("writer-tone-select")).toHaveValue(
      /custom-ton-/u
    );
    await page.getByTestId("writer-batch-generate-btn").click();
    await expect(page.getByTestId("writer-beat-prose-3")).not.toBeEmpty();
    await page
      .getByTestId("writer-beat-prose-3")
      .fill("내가 직접 남긴 씬 3의 문장.");
    await page
      .getByTestId("scenario-scoped-chat-input")
      .fill("3씬 카메라 가까이, 대사는 그대로");
    await page.getByTestId("scenario-scoped-chat-submit").click();
    await expect(page.getByTestId("writer-beat-prose-3")).toHaveValue(
      "내가 직접 남긴 씬 3의 문장."
    );

    await page.getByTestId("scenario-tab-director").click();
    const indicator = page.getByTestId("director-retake-indicator-3");
    const before = Number(
      (await indicator.innerText()).match(/\/\s*(\d+)/u)?.[1]
    );
    expect(Number.isSafeInteger(before)).toBe(true);
    await page.getByTestId("director-retake-add-3").click();
    await expect(indicator).toHaveText(`테이크 ${before + 1} / ${before + 1}`);
    await page.getByTestId("director-retake-prev-3").click();
    await expect(indicator).toHaveText(`테이크 ${before} / ${before + 1}`);
    await expectFitsViewport(page);
    await page.screenshot({
      path: testInfo.outputPath("scenario-planning.png"),
      fullPage: true,
    });
    await page.getByTestId("director-open-motion-timeline-btn").click();
    await expect(page.getByPlaceholder("회차 제목")).toHaveValue(
      "마지막 열차의 기록"
    );
    expect(errors).toEqual([]);
  });

  test("실제 PNG와 MP4 디코딩 후 콘티·영상에 연결하고 접기·테이크 비교에서 결과를 유지한다", async ({
    page,
  }, testInfo) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    const submitted: string[] = [];
    const video = readFileSync("tests/fixtures/scenario-runtime-video.mp4");
    await page.route(
      /^https:\/\/(comfy|llm|video)\.example\//u,
      async (route) => {
        const url = new URL(route.request().url());
        const headers = {
          "access-control-allow-origin": "*",
          "access-control-allow-headers": "*",
          "access-control-allow-methods": "GET, POST, OPTIONS",
        };
        if (route.request().method() === "OPTIONS") {
          await route.fulfill({ status: 204, headers });
          return;
        }
        const json = async (value: unknown): Promise<void> =>
          route.fulfill({
            headers,
            contentType: "application/json",
            body: JSON.stringify(value),
          });
        if (url.pathname === "/object_info")
          return json({
            CheckpointLoaderSimple: {
              input: { required: { ckpt_name: [["studio.safetensors"]] } },
            },
          });
        if (url.pathname === "/v1/models")
          return json({ data: [{ id: "studio-writer" }] });
        if (url.pathname === "/health") return json({ configured: true });
        if (url.pathname === "/v1/chat/completions")
          return json({
            choices: [
              { message: { content: "브라우저에서 검증한 본문 결과." } },
            ],
          });
        if (url.pathname === "/prompt") {
          submitted.push("comfy");
          return json({ prompt_id: "browser-job-1" });
        }
        if (url.pathname === "/history/browser-job-1")
          return json({
            "browser-job-1": {
              outputs: {
                "15": {
                  images: [
                    { filename: "cut.png", subfolder: "", type: "output" },
                  ],
                },
              },
            },
          });
        if (url.pathname === "/view") {
          await route.fulfill({
            headers,
            contentType: "image/png",
            body: Buffer.from(LAYERED_TEST_PNG, "base64"),
          });
          return;
        }
        if (url.pathname === "/videos/generations") {
          submitted.push("video");
          await route.fulfill({
            headers,
            contentType: "video/mp4",
            body: video,
          });
          return;
        }
        await route.fulfill({ status: 404, headers });
      }
    );
    await page.goto("/studio/motion-webtoon#scenario-node-studio");
    await expect(
      page.getByTestId("studio-scenario-node-workbench")
    ).toBeVisible();
    await page
      .getByTestId("runtime-comfyui-url-input")
      .fill("https://comfy.example");
    await page
      .getByTestId("runtime-llm-url-input")
      .fill("https://llm.example/v1");
    await page
      .getByTestId("runtime-t2v-url-input")
      .fill("https://video.example");
    await page.getByTestId("runtime-probe-all-btn").click();
    await expect(page.getByTestId("runtime-t2v-probe-msg")).toContainText(
      "연결 확인됨"
    );
    await page.getByTestId("runtime-exec-llm-btn").click();
    await expect(page.getByTestId("writer-beat-prose-1")).toHaveValue(
      "브라우저에서 검증한 본문 결과."
    );
    await page.getByTestId("runtime-exec-comfyui-btn").click();
    await expect(page.getByTestId("conti-cut-preview-1")).toHaveAttribute(
      "src",
      `data:image/png;base64,${LAYERED_TEST_PNG}`
    );
    await page.getByTestId("runtime-exec-t2v-btn").click();
    const clip = page.getByTestId("director-shot-video-1");
    await expect(clip).toBeVisible();
    await expect
      .poll(() =>
        clip.evaluate(
          (element) =>
            element instanceof HTMLVideoElement &&
            element.videoWidth === 16 &&
            element.readyState >= 2
        )
      )
      .toBe(true);
    await page.getByTestId("scenario-workbench-toggle").click();
    await expect(clip).toBeHidden();
    await page.getByTestId("scenario-workbench-toggle").click();
    await expect(clip).toBeVisible();
    await page.getByTestId("director-retake-add-1").click();
    await expect(clip).toHaveCount(0);
    await page.getByTestId("director-retake-prev-1").click();
    await expect(clip).toBeVisible();
    await expectFitsViewport(page);
    await page.screenshot({
      path: testInfo.outputPath("scenario-runtime.png"),
      fullPage: true,
    });
    await page.getByTestId("scenario-quick-open-timeline-btn").click();
    await expect(page.getByPlaceholder("회차 제목")).toHaveValue(
      "마지막 열차의 기록"
    );
    expect(submitted).toEqual(["comfy", "video"]);
    expect(errors).toEqual([]);
  });
});


// 아래 두 case는 인증 API만 격리하고, 실제 DedicatedWorker·SQLite/OPFS로 기기 저장을 검증한다.
const SCENARIO_LOCAL_DATABASE_WORKER = "toonstudio-studio-local-database";
const SCENARIO_OPFS_DIRECTORY = "toonstudio-studio-sqlite";
const LEGACY_READ_PROBE = "e2e:scenario-legacy-reads";

async function authenticatedScenarioApi(page: Page, actorId: string) {
  const user = { id: actorId, name: "기기 저장 작가", email: actorId + "@example.test", image: null, role: "creator" };
  const library = { ratings: {}, reads: {}, subscriptions: {}, reviews: {}, likedReviews: {}, collections: [] };
  const serverWrites: string[] = [];
  await page.addInitScript((actor) => {
    sessionStorage.setItem("toonstudio-auth-session", JSON.stringify({ user: actor }));
  }, user);
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/health/capabilities") || path.endsWith("/analytics/traffic/page-view")) {
      await route.fallback();
      return;
    }
    if (path.includes("/scenario-node/projects") && route.request().method() !== "GET") {
      serverWrites.push(route.request().method() + " " + path);
      await route.fulfill({ status: 409, json: { message: "이 검증에서는 서버 원고를 저장하지 않습니다." } });
      return;
    }
    let body: unknown = { items: [], projects: [], models: [], assets: [], providers: [], hasMore: false, nextCursor: null };
    if (path.endsWith("/auth/session")) body = { authenticated: true, user };
    else if (path === "/api/studio-ai/scenario-node/projects") body = { projects: [] };
    else if (path.endsWith("/me")) body = { ...library, profile: { ...user, avatar: null, bio: null, regionSettings: null } };
    else if (path.endsWith("/me/merge")) body = { ...library, collectionIdMap: {} };
    else if (path.endsWith("/production/inbox")) body = { items: [], counts: { dueToday: 0, inProgress: 0, review: 0, ready: 0, waitingInput: 0, blockingOthers: 0 } };
    await route.fulfill({ status: 200, json: body });
  });
  const onboarding = page.getByRole("dialog").filter({
    has: page.getByRole("heading", { name: "나에게 맞는 작업 환경 만들기", exact: true }),
  });
  await page.addLocatorHandler(onboarding, async () => {
    await onboarding.locator('button[aria-label="나중에 설정"]').click();
  });
  return serverWrites;
}

function scenarioErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  return errors;
}

async function readyAuthenticatedScenario(page: Page): Promise<Locator> {
  const workbench = page.getByTestId("studio-scenario-node-workbench");
  await expect(workbench).toBeVisible();
  // 인증된 actor 경로와 원고·문체의 비동기 hydration 완료를 함께 확인한다.
  await expect(workbench.getByRole("button", { name: "서버 저장", exact: true })).toBeEnabled();
  return workbench;
}

async function expectDeviceSaved(workbench: Locator): Promise<void> {
  await expect(workbench.getByRole("status").filter({ hasText: "기기에 저장됨" })).toBeVisible();
  await expect(workbench.getByRole("alert")).toHaveCount(0);
  await expect(workbench.getByRole("button", { name: "기기 저장 다시 확인", exact: true })).toHaveCount(0);
}

async function expectNativeScenarioStorage(page: Page): Promise<void> {
  // 빌드의 hash .js / 개발 .ts URL에 의존하지 않고 실제 Worker의 고정 이름을 읽는다.
  await expect.poll(async () =>
    Promise.all(page.workers().map((worker) => worker.evaluate(() => self.name)))
  ).toContain(SCENARIO_LOCAL_DATABASE_WORKER);
  const directory = await page.evaluate(async (name) => {
    const root = await navigator.storage.getDirectory();
    const sqlite = await root.getDirectoryHandle(name, { create: false });
    return { name: sqlite.name, kind: sqlite.kind, locks: typeof navigator.locks.request === "function" };
  }, SCENARIO_OPFS_DIRECTORY);
  expect(directory).toEqual({ name: SCENARIO_OPFS_DIRECTORY, kind: "directory", locks: true });
}

async function scenarioFiles(page: Page): Promise<Locator> {
  const details = page.getByTestId("studio-scenario-node-workbench").locator("details").filter({
    has: page.locator("summary").filter({ hasText: "파일·사본" }),
  });
  await expect(details).toHaveCount(1);
  const summary = details.locator("summary").filter({ hasText: "파일·사본" });
  if (!(await details.evaluate((node) => node instanceof HTMLDetailsElement && node.open))) await summary.click();
  await expect(details).toHaveAttribute("open", "");
  return details;
}

async function downloadedJson(download: Download): Promise<unknown> {
  const stream = await download.createReadStream();
  if (!stream) throw new Error("다운로드한 파일의 실제 데이터 스트림이 없어요.");
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
}

async function downloadScenarioGraph(page: Page) {
  const files = await scenarioFiles(page);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    files.getByRole("button", { name: "원고 JSON 다운로드", exact: true }).click(),
  ]);
  // 이미지 생성이 없는 두 case의 공개 다운로드 계약은 plain graph이다.
  const graph = scenarioNodeGraphDocumentSchema.parse(await downloadedJson(download));
  expect(download.suggestedFilename()).toBe(graph.projectId + ".json");
  return graph;
}

async function downloadScenarioTone(page: Page): Promise<unknown> {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("studio-scenario-node-workbench").getByRole("button", { name: ".ton 내보내기", exact: true }).click(),
  ]);
  return downloadedJson(download);
}

async function seedLegacyScenarioOnce(page: Page, entries: readonly (readonly [string, string])[]): Promise<void> {
  await page.addInitScript(({ values, probe }) => {
    const nativeGet = Storage.prototype.getItem;
    const nativeSet = Storage.prototype.setItem;
    // 같은 page.reload에서 원본을 다시 쓰지 않아 삭제·변조 결함을 가리지 않는다.
    if (nativeGet.call(sessionStorage, "e2e:scenario-legacy-seeded") !== "1") {
      for (const [key, value] of values) nativeSet.call(localStorage, key, value);
      nativeSet.call(sessionStorage, "e2e:scenario-legacy-seeded", "1");
    }
    nativeSet.call(sessionStorage, probe, "");
    // legacy 키 읽기만 관찰한다. 반환값과 실제 저장소 동작은 native 메서드에 위임한다.
    Storage.prototype.getItem = function (key: string): string | null {
      if (this === localStorage && values.some(([target]) => target === key)) {
        const previous = nativeGet.call(sessionStorage, probe) ?? "";
        nativeSet.call(sessionStorage, probe, previous + key + "\n");
      }
      return nativeGet.call(this, key);
    };
  }, { values: entries, probe: LEGACY_READ_PROBE });
}

async function expectLegacySources(page: Page, entries: readonly (readonly [string, string])[]): Promise<void> {
  expect(await page.evaluate((values) =>
    values.map(([key]) => [key, localStorage.getItem(key)]), entries
  )).toEqual(entries);
}

async function expectImportButtonsAcrossThemes(page: Page, testInfo: TestInfo): Promise<void> {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const workbench = page.getByTestId("studio-scenario-node-workbench");
  for (const theme of ["light", "dark", "contrast"] as const) {
    await page.evaluate((preference) => localStorage.setItem("toonstudio-theme", JSON.stringify({
      state: { preference, studioPreference: "inherit" }, version: 0,
    })), theme);
    await page.reload();
    await readyAuthenticatedScenario(page);
    const files = await scenarioFiles(page);
    const targets = [
      workbench.locator("summary").filter({ hasText: "파일·사본" }),
      files.getByRole("button", { name: "이전 기기 원고 가져오기", exact: true }),
      files.getByRole("button", { name: "이전 기기 문체 가져오기", exact: true }),
    ];
    await expect(page.locator("html")).toHaveAttribute("data-design-theme", theme);
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme === "light" ? "light" : "dark");
    await expect(page.locator("html")).toHaveAttribute("data-contrast", theme === "contrast" ? "more" : "standard");
    for (const width of [1440, 375]) {
      await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
      for (const target of targets) {
        await expect(target).toBeVisible();
        await target.scrollIntoViewIfNeeded();
        const box = await target.boundingBox();
        const parent = await files.boundingBox();
        if (!box || !parent) throw new Error("파일·사본 메뉴와 가져오기 버튼의 실제 경계를 읽을 수 없어요.");
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect(box.x).toBeGreaterThanOrEqual(Math.max(0, parent.x) - 1);
        expect(box.x + box.width).toBeLessThanOrEqual(Math.min(width, parent.x + parent.width) + 1);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      await files.screenshot({ path: testInfo.outputPath("scenario-import-" + theme + "-" + width + ".png") });
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

test.describe("시나리오 실제 SQLite/OPFS 기기 저장", () => {
  test("SQLite/OPFS: 인증한 작가의 원고와 custom .ton을 새로고침 뒤 복원한다", async ({ page }) => {
    const errors = scenarioErrors(page);
    const actorId = "scenario-opfs-reload";
    const serverWrites = await authenticatedScenarioApi(page, actorId);
    const toneFile = {
      fileName: "기기복원검증.ton",
      labelKo: "기기 복원 검증 문체",
      sentenceCadence: "lyrical-descriptive",
      endingRegister: "polite-warm",
      sensoryDensity: 0.73,
      signatureDirectivesKo: "빗소리 사이에 남은 말의 간격을 그대로 보존한다.",
    };
    await page.goto("/studio/motion-webtoon#scenario-node-studio");
    let workbench = await readyAuthenticatedScenario(page);
    await workbench.getByLabel("작품 제목", { exact: true }).fill("기기에 남긴 마지막 열차");
    await page.getByTestId("scenario-tab-writer").click();
    await page.getByTestId("writer-tone-file-input").setInputFiles({
      name: toneFile.fileName, mimeType: "application/json", buffer: Buffer.from(JSON.stringify(toneFile)),
    });
    const toneSelect = page.getByTestId("writer-tone-select");
    await expect(toneSelect).toHaveValue(/custom-ton-/u);
    const toneId = await toneSelect.inputValue();
    const prose = "다시 연 원고에도 남아 있어야 할, 작가가 직접 고친 세 번째 장면.";
    await workbench.getByRole("combobox", { name: "장면", exact: true }).selectOption("3");
    await page.getByTestId("writer-beat-prose-3").fill(prose);
    await expectDeviceSaved(workbench);
    await expectNativeScenarioStorage(page);
    const before = await downloadScenarioGraph(page);
    expect(await downloadScenarioTone(page)).toEqual(toneFile);

    // 동일 origin의 SQLite owner는 하나다. 두 번째 탭 대신 같은 page를 새로고침한다.
    await page.reload();
    workbench = await readyAuthenticatedScenario(page);
    await expect(workbench.getByLabel("작품 제목", { exact: true })).toHaveValue(before.title);
    await page.getByTestId("scenario-tab-writer").click();
    await workbench.getByRole("combobox", { name: "장면", exact: true }).selectOption("3");
    await expect(page.getByTestId("writer-beat-prose-3")).toHaveValue(prose);
    await expect(page.getByTestId("writer-tone-select").locator("option", { hasText: toneFile.labelKo })).toHaveAttribute("value", toneId);
    // 선택 UI는 기본 문체로 시작하므로 저장된 custom option을 명시적으로 다시 선택한다.
    await page.getByTestId("writer-tone-select").selectOption(toneId);
    expect(await downloadScenarioTone(page)).toEqual(toneFile);
    await expectDeviceSaved(workbench);
    expect(await downloadScenarioGraph(page)).toEqual(before);
    await expectNativeScenarioStorage(page);
    expect(await page.evaluate((id) => [
      localStorage.getItem("ts_scenario_node_graph_doc:" + encodeURIComponent(id)),
      localStorage.getItem("ts_scenario_custom_tone_profiles:" + encodeURIComponent(id)),
    ], actorId)).toEqual([null, null]);
    expect(serverWrites).toEqual([]);
    expect(errors).toEqual([]);
  });

  test("SQLite/OPFS: 이전 기기 원고·문체는 명시적 가져오기로만 복원하고 원본을 보존한다", async ({ page }, testInfo) => {
    const errors = scenarioErrors(page);
    const actorId = "scenario-opfs-legacy";
    const serverWrites = await authenticatedScenarioApi(page, actorId);
    const legacyGraph = parseScenarioToNodeGraph({
      title: "이전 기기에 남긴 장면",
      rawScenarioText: "S#1. 오래된 작업실, 새벽\n창틀에 빗방울이 고인다.\n작가: 이 문장과 장면은 그대로 가져와 주세요.",
      genre: "modern-thriller",
    });
    const legacyTone = {
      id: "custom-legacy-rain",
      fileName: "이전기기문체.ton",
      labelKo: "이전 기기의 비 오는 문체",
      sentenceCadence: "lyrical-descriptive",
      endingRegister: "plain-narrative",
      sensoryDensity: 0.61,
      signatureDirectivesKo: "창틀에 닿는 빗방울의 높낮이를 묘사한다.",
    };
    const graphKey = "ts_scenario_node_graph_doc:" + encodeURIComponent(actorId);
    const toneKey = "ts_scenario_custom_tone_profiles:" + encodeURIComponent(actorId);
    const entries = [
      [graphKey, JSON.stringify({ version: 1, graph: legacyGraph, revision: 7, dirty: true, writerId: "legacy-fixture" })],
      [toneKey, JSON.stringify([legacyTone])],
    ] as const;
    await seedLegacyScenarioOnce(page, entries);
    await page.goto("/studio/motion-webtoon#scenario-node-studio");
    let workbench = await readyAuthenticatedScenario(page);
    await expect(workbench.getByLabel("작품 제목", { exact: true })).toHaveValue("마지막 열차의 기록");
    await page.getByTestId("scenario-tab-writer").click();
    await expect(page.getByTestId("writer-tone-select").locator("option", { hasText: legacyTone.labelKo })).toHaveCount(0);
    expect(await page.evaluate((key) => sessionStorage.getItem(key), LEGACY_READ_PROBE)).toBe("");
    await page.getByTestId("scenario-tab-project").click();
    await expectImportButtonsAcrossThemes(page, testInfo);

    let files = await scenarioFiles(page);
    const importDraft = files.getByRole("button", { name: "이전 기기 원고 가져오기", exact: true });
    await expect(importDraft).toBeEnabled();
    await importDraft.click();
    await expect(workbench.getByLabel("작품 제목", { exact: true })).toHaveValue(legacyGraph.title + " 가져온 사본");
    await expectDeviceSaved(workbench);
    const imported = await downloadScenarioGraph(page);
    expect(imported.projectId).not.toBe(legacyGraph.projectId);
    expect(imported).toEqual({ ...legacyGraph, projectId: imported.projectId, title: legacyGraph.title + " 가져온 사본" });

    files = await scenarioFiles(page);
    const importTones = files.getByRole("button", { name: "이전 기기 문체 가져오기", exact: true });
    await expect(importTones).toBeEnabled();
    await importTones.click();
    await page.getByTestId("scenario-tab-writer").click();
    await expect(page.getByTestId("writer-tone-select").locator("option", { hasText: legacyTone.labelKo })).toHaveAttribute("value", legacyTone.id);
    expect(await page.evaluate((key) => sessionStorage.getItem(key), LEGACY_READ_PROBE)).toBe(graphKey + "\n" + toneKey + "\n");
    await expectLegacySources(page, entries);
    await expectNativeScenarioStorage(page);

    await page.reload();
    workbench = await readyAuthenticatedScenario(page);
    await expect(workbench.getByLabel("작품 제목", { exact: true })).toHaveValue(imported.title);
    await expectDeviceSaved(workbench);
    expect(await downloadScenarioGraph(page)).toEqual(imported);
    await page.getByTestId("scenario-tab-writer").click();
    await expect(page.getByTestId("writer-tone-select").locator("option", { hasText: legacyTone.labelKo })).toHaveAttribute("value", legacyTone.id);
    await page.getByTestId("writer-tone-select").selectOption(legacyTone.id);
    const { id: _legacyId, ...legacyToneFile } = legacyTone;
    expect(await downloadScenarioTone(page)).toEqual(legacyToneFile);
    expect(await page.evaluate((key) => sessionStorage.getItem(key), LEGACY_READ_PROBE)).toBe("");
    await expectLegacySources(page, entries);
    await expectNativeScenarioStorage(page);
    expect(serverWrites).toEqual([]);
    expect(errors).toEqual([]);
  });
});
