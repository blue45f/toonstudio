import { readFileSync } from "node:fs";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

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
    ).toContainText("씬 #3 단독 수정 완료");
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
