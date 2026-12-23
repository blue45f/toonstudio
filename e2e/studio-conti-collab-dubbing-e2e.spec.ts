import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Download, type Page } from "@playwright/test";

import { LAYERED_TEST_PNG, LAYERED_TEST_STATUS } from "../tests/fixtures/layered-stage";

import { openArtworkFiles } from "./fixtures/layered-stage-menu";
import { openFoldsAround } from "./fixtures/open-folds";

const E2E_ACTOR = {
  id: "e2e-wave-creator",
  name: "스튜디오 작가",
  email: "wave-creator@example.test",
  image: null,
  role: "creator",
};

const EMPTY_LIBRARY = {
  ratings: {},
  reads: {},
  subscriptions: {},
  reviews: {},
  likedReviews: {},
  collections: [],
};

async function readDownloadText(download: Download): Promise<string> {
  const stream = await download.createReadStream();
  if (!stream) {
    throw new Error("다운로드 스트림을 열지 못했어요.");
  }
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf-8");
}

async function assertNoHorizontalOverflow(page: Page): Promise<void> {
  const overflowPx = await page.evaluate(() =>
    Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
  );
  expect(overflowPx).toBeLessThanOrEqual(1);
}

async function installStudioE2eMocks(page: Page): Promise<{
  readonly getComfyPromptCount: () => number;
}> {
  let comfyPromptSeq = 0;
  const pngBuffer = Buffer.from(LAYERED_TEST_PNG, "base64");

  await page.addInitScript(({ user }) => {
    sessionStorage.setItem(
      "toonstudio-auth-session",
      JSON.stringify({ user }),
    );
  }, { user: E2E_ACTOR });

  await page.route("**/api/**", async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    let payload: unknown = {
      items: [],
      projects: [],
      models: [],
      assets: [],
      providers: [],
      hasMore: false,
      nextCursor: null,
    };
    if (pathname.endsWith("/auth/session")) {
      payload = { authenticated: true, user: E2E_ACTOR };
    } else if (pathname.endsWith("/me")) {
      payload = {
        ...EMPTY_LIBRARY,
        profile: {
          ...E2E_ACTOR,
          avatar: null,
          bio: null,
          regionSettings: null,
        },
      };
    } else if (pathname.endsWith("/me/merge")) {
      payload = { ...EMPTY_LIBRARY, collectionIdMap: {} };
    } else if (pathname.endsWith("/production/inbox")) {
      payload = {
        items: [],
        counts: {
          dueToday: 0,
          inProgress: 0,
          review: 0,
          ready: 0,
          waitingInput: 0,
          blockingOthers: 0,
        },
      };
    } else if (pathname.endsWith("/layered-stage/status")) {
      payload = { ...LAYERED_TEST_STATUS, configured: true };
    } else if (pathname.includes("/scenario-node/projects")) {
      payload = { projects: [] };
    }

    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(payload),
    });
  });

  await page.route("https://comfy-e2e.example/**", async (route) => {
    const reqUrl = new URL(route.request().url());
    if (reqUrl.pathname.endsWith("/prompt") && route.request().method() === "POST") {
      comfyPromptSeq += 1;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ prompt_id: `e2e-batch-${comfyPromptSeq}` }),
      });
      return;
    }
    const historyMatch = /\/history\/(e2e-batch-\d+)/u.exec(reqUrl.pathname);
    if (historyMatch) {
      const pid = historyMatch[1]!;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          [pid]: {
            outputs: {
              "9": {
                images: [{ filename: `${pid}.png`, subfolder: "", type: "output" }],
              },
            },
          },
        }),
      });
      return;
    }
    if (reqUrl.pathname.endsWith("/view")) {
      await route.fulfill({
        status: 200,
        contentType: "image/png",
        body: pngBuffer,
      });
      return;
    }
    await route.fulfill({ status: 404, body: "not found" });
  });

  const onboardingDialog = page
    .getByRole("dialog")
    .filter({
      has: page.getByRole("heading", {
        name: "나에게 맞는 작업 환경 만들기",
        exact: true,
      }),
    });
  await page.addLocatorHandler(onboardingDialog, async () => {
    await onboardingDialog.locator('button[aria-label="나중에 설정"]').click();
  });

  return {
    getComfyPromptCount: () => comfyPromptSeq,
  };
}

test.describe("스튜디오 5대 직교 고도화 실브라우저 통합 E2E (Desktop 1440 & Mobile 390 + WCAG AA)", () => {
  test("2D 투시 ControlNet 가이드·CSS 단일 클래스 팔레트·서명 협업 번들·순차 배치 큐·수율 역처방·모션 SRT 더빙이 무오류 폐루프로 동작한다", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        consoleErrors.push(msg.text());
      }
    });

    const mocks = await installStudioE2eMocks(page);
    await page.setViewportSize({ width: 1440, height: 900 });

    // 1) /studio/generate: 2D 투시·곡선 격자 + 말풍선 안전영역 ComfyUI 가이드 합성, .css 단일 클래스 팔레트, 서명된 협업 번들 검증
    await page.goto("/studio/generate", { waitUntil: "domcontentloaded" });
    const layeredWorkbench = page.locator("[data-layered-stage-workbench]");
    await expect(layeredWorkbench).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // 안전영역·투시 가이드와 내보내기는 "원고 더보기"에서 펼치는 자리에 있다.
    await openArtworkFiles(layeredWorkbench);
    await layeredWorkbench
      .getByTestId("layered-balloon-safezone-select")
      .selectOption("top-right-lead");

    await layeredWorkbench
      .getByTestId("layered-perspective-preset-select")
      .selectOption("two-point-curvilinear");
    await layeredWorkbench
      .getByTestId("layered-stage-perspective-comfy-guide-btn")
      .click();
    await expect(layeredWorkbench).toContainText(
      "2D 투시·안전영역 합성 가이드를 시나리오 워크벤치 ControlNet 슬롯으로 전송했어요",
    );

    const [cssDownload] = await Promise.all([
      page.waitForEvent("download"),
      layeredWorkbench.getByTestId("layered-export-css-class-palette-btn").click(),
    ]);
    const cssText = await readDownloadText(cssDownload);
    expect(cssDownload.suggestedFilename()).toMatch(/-palette\.css$/u);
    expect(cssText).toContain(".활성_펜_잉크");
    expect(cssText).toMatch(/color:\s*#[0-9a-f]{6};/iu);

    const [bundleDownload] = await Promise.all([
      page.waitForEvent("download"),
      layeredWorkbench.getByTestId("layered-export-collab-bundle-btn").click(),
    ]);
    const bundleText = await readDownloadText(bundleDownload);
    expect(bundleDownload.suggestedFilename()).toMatch(
      /\.collab-palette-recipe\.json$/u,
    );
    const parsedBundle = JSON.parse(bundleText) as {
      readonly schema: string;
      readonly integrityDigestHex: string;
      readonly cssClassPaletteText: string;
    };
    expect(parsedBundle.schema).toBe(
      "toonstudio.collab-palette-recipe-bundle/1",
    );
    expect(parsedBundle.integrityDigestHex).toMatch(/^[0-9a-f]{16}$/u);

    // 위변조된 번들 업로드 시 FNV-1a 무결성 다이제스트 불일치로 즉시 차단
    const tamperedBundle = bundleText.replace("#232128", "#ff00ff");
    await layeredWorkbench
      .getByTestId("layered-import-collab-bundle-input")
      .setInputFiles({
        name: "tampered.collab-palette-recipe.json",
        mimeType: "application/json",
        buffer: Buffer.from(tamperedBundle, "utf-8"),
      });
    await expect(layeredWorkbench.getByRole("alert")).toContainText(
      "FNV-1a 무결성 다이제스트가 일치하지 않아 복원을 차단했어요",
    );

    // 정상 번들을 열면 검토만 하고, 팔레트 저장은 명시적으로 실행한다.
    await layeredWorkbench
      .getByTestId("layered-import-collab-bundle-input")
      .setInputFiles({
        name: "valid.collab-palette-recipe.json",
        mimeType: "application/json",
        buffer: Buffer.from(bundleText, "utf-8"),
      });
    const bundlePreview = layeredWorkbench.getByRole("region", { name: "가져올 협업 내용" });
    await expect(bundlePreview).toBeVisible();
    await expect(bundlePreview.getByRole("button", { name: "일치하는 레시피 복원" })).toBeDisabled();
    const [reviewedCssDownload] = await Promise.all([
      page.waitForEvent("download"),
      bundlePreview.getByRole("button", { name: "검토한 색상 CSS 저장" }).click(),
    ]);
    expect(await readDownloadText(reviewedCssDownload)).toContain("color: #232128;");
    await expect(layeredWorkbench.getByRole("combobox", { name: "내보낼 팔레트" })).toHaveCount(0);
    await bundlePreview.getByRole("button", { name: "새 팔레트로 저장" }).click();
    const paletteChoice = layeredWorkbench.getByRole("combobox", { name: "내보낼 팔레트" });
    await expect(paletteChoice.getByRole("option").nth(1)).toHaveText(
      JSON.parse(bundleText).paletteName,
    );

    const layeredAxeResult = await new AxeBuilder({ page })
      .include("[data-layered-stage-workbench]")
      .withTags(["wcag2a", "wcag2aa"])
      .analyze();
    expect(
      layeredAxeResult.violations.filter(
        (v) => v.impact === "critical" || v.impact === "serious",
      ),
    ).toEqual([]);

    await page.setViewportSize({ width: 390, height: 844 });
    await assertNoHorizontalOverflow(page);
    await page.setViewportSize({ width: 1440, height: 900 });

    // 2) /studio/motion-webtoon: 스테이징된 2D 투시 가이드 수신 + 다중 씬 순차 배치 큐 + 2D 선화/채색 분리 집계 + 교정 3컷 콘티 시드 역처방 + 모션 .srt 더빙 내보내기
    await page.goto("/studio/motion-webtoon", { waitUntil: "domcontentloaded" });
    const scenarioWorkbench = page.getByTestId("studio-scenario-node-workbench");
    // 이야기로 만들기는 머리의 더보기에서 펼친다.
    await page.locator("main .scene-head__more").click();
    await page.locator(".more-menu__item").filter({ hasText: /^이야기로 만들기$/u }).click();
    await expect(scenarioWorkbench).toBeVisible();
    const expand = scenarioWorkbench.getByTestId("scenario-workbench-toggle");
    if (await expand.getAttribute("aria-expanded") === "false") await expand.click();
    await expect(expand).toHaveAttribute("aria-expanded", "true");
    await openFoldsAround(scenarioWorkbench.getByTestId("runtime-comfyui-url-input"));
    await assertNoHorizontalOverflow(page);

    // /studio/generate에서 합성해 보낸 2D 원호 투시 + 말풍선 안전영역 가이드가 브리지 카드에 수신됐는지 확인
    await expect(scenarioWorkbench).toContainText("2D 2점 투시 · 원호 보조선");

    await scenarioWorkbench
      .getByTestId("runtime-comfyui-url-input")
      .fill("https://comfy-e2e.example");

    const batchBtn = scenarioWorkbench.getByTestId(
      "runtime-exec-batch-comfyui-btn",
    );
    await expect(batchBtn).toContainText("미렌더 3개 씬 순차 배치 렌더링");
    await batchBtn.click();

    await expect(
      scenarioWorkbench.getByTestId("yield-kpi-onepass-rate"),
    ).toContainText("100% (3/3)");
    expect(mocks.getComfyPromptCount()).toBe(3);

    // 의도적 2D 선화 재작업 1회 + 채색 마감 보정 1회 역전송 -> 분리 집계 검증
    await scenarioWorkbench.getByTestId("conti-send-to-lineart-1").click();
    await scenarioWorkbench
      .getByRole("button", { name: "2D 03 채색으로 역전송" })
      .first()
      .click();
    await expect(
      scenarioWorkbench.getByTestId("yield-kpi-roundtrip-breakdown"),
    ).toContainText("선화 1 · 채색 1");

    // 수율·연속성 역처방 -> 교정 3컷 콘티 시드 즉시 생성 -> 상단 노드 그래프 인바운드 수신 -> 1클릭 임포트 폐루프
    await scenarioWorkbench
      .getByTestId("runtime-yield-stage-corrective-seed-btn")
      .click();
    await expect(
      scenarioWorkbench.getByTestId("runtime-yield-feedback-status"),
    ).toContainText("교정 콘티 시드를 상단 노드 그래프 수신함에 올렸어요");

    const incomingSeedBanner = scenarioWorkbench.getByTestId(
      "scenario-incoming-fresh-ideas-banner",
    );
    await expect(incomingSeedBanner).toBeVisible();
    await expect(incomingSeedBanner).toContainText("교정 콘티");

    await scenarioWorkbench
      .getByTestId("scenario-import-fresh-ideas-seed-btn")
      .click();
    await expect(
      scenarioWorkbench.getByTestId("scenario-workbench-status"),
    ).toContainText("5단계 시나리오 노드 그래프로 불러왔어요");

    // 모션 더빙 SubRip(.srt) 내보내기 다운로드 스트림 검증
    const [srtDownload] = await Promise.all([
      page.waitForEvent("download"),
      scenarioWorkbench.getByTestId("scenario-export-motion-srt-btn").click(),
    ]);
    const srtContent = await readDownloadText(srtDownload);
    expect(srtDownload.suggestedFilename()).toMatch(/-motion-dubbing\.srt$/u);
    expect(srtContent).toMatch(/^1\n00:00:00,\d{3} --> 00:00:\d{2},\d{3}\n\[/u);
    await expect(
      scenarioWorkbench.getByTestId("scenario-workbench-status"),
    ).toContainText("모션 더빙 SubRip(.srt) 자막");

    // WCAG 2.1 AA 핵심 접근성 위반 0건 점검 (시나리오 노드 워크벤치 영역)
    const axeResult = await new AxeBuilder({ page })
      .include('[data-testid="studio-scenario-node-workbench"]')
      .withTags(["wcag2a", "wcag2aa"])
      .analyze();
    const criticalOrSerious = axeResult.violations.filter(
      (v) => v.impact === "critical" || v.impact === "serious",
    );
    expect(criticalOrSerious).toEqual([]);

    // 모바일 뷰포트(390x844) 반응형 가로 스크롤 누수 0건 및 터치 액션 가시성 검증
    await page.setViewportSize({ width: 390, height: 844 });
    await assertNoHorizontalOverflow(page);
    await expect(
      scenarioWorkbench.getByTestId("scenario-quick-open-timeline-btn"),
    ).toBeVisible();

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
