import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

import { expect, test, type Page, type TestInfo } from "@playwright/test";

import { openStudioMainMenu } from "../scripts/lib/studio-shell-interactions";

import { assertDrawingNetwork, installDrawingNetwork } from "./helpers/studio-ai-drawing-layer-fixture";
import { activateDrawingControl } from "./helpers/studio-ai-drawing-layer-ui";
import { openDrawingEditor } from "./helpers/studio-canvas-entry";
import { changedArea, checkStageAssistantLayout, checkStudioToolLayout, frameSample, renderedStageSample, waitForStageAssistant } from "./helpers/studio-stage-journey";

test.afterEach(async ({ page }, info) => { await assertDrawingNetwork(page, info); });

// 공개 배역 미리보기에서 같은 헤어의 정면·뒷면·옆면을 한 칸씩 읽는다.
async function actorPhoto(page: Page, side: "front" | "back" | "profile") {
  const bytes = await readFile("apps/web/public/assets/3d/characters/thumbnails/performance/hero-academy-female-blazer-hair-" + side + ".webp");
  const png = await page.evaluate(async data => {
    const file = new Blob([Uint8Array.from(atob(data), char => char.charCodeAt(0))], { type: "image/webp" });
    const photo = await createImageBitmap(file, 0, 0, 160, 200);
    const canvas = document.createElement("canvas");
    canvas.width = photo.width;
    canvas.height = photo.height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("배역 미리보기를 열지 못했습니다.");
    context.drawImage(photo, 0, 0);
    photo.close();
    return canvas.toDataURL().split(",")[1];
  }, bytes.toString("base64"));
  return { name: side + ".png", mimeType: "image/png", buffer: Buffer.from(png, "base64") };
}

async function openModelPanel(page: Page) {
  const menu = await openStudioMainMenu(page, "ai");
  await activateDrawingControl(menu.locator('[data-studio-menu-item-id="ai-assist"]'));
  const advanced = page.locator('[data-studio-advanced-ai-tools="true"]');
  await expect(advanced).toBeAttached({ timeout: 45_000 });
  if (await advanced.getAttribute("open") === null) await activateDrawingControl(advanced.locator(":scope > summary"));
  await activateDrawingControl(advanced.getByRole("tab", { name: /AI 3D/u }));
  return advanced;
}

async function expectStageHistory(page: Page, info: TestInfo) {
  const dialog = page.getByTestId("studio-bg3d-dialog").filter({ visible: true });
  const assistant = await waitForStageAssistant(dialog, activateDrawingControl);
  const undo = assistant.getByRole("button", { name: "장면 실행 취소" });
  const redo = assistant.getByRole("button", { name: "장면 다시 실행" });
  await expect(undo).toBeEnabled({ timeout: 90_000 });
  const canvas = assistant.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first();
  const inserted = await renderedStageSample(canvas);
  await page.screenshot({ path: info.outputPath("model-on-floor.png") });
  await activateDrawingControl(undo);
  await expect(redo).toBeEnabled();
  await expect.poll(async () => changedArea(inserted, await frameSample(canvas)), { timeout: 45_000 }).toBeGreaterThan(0.01);
  const undone = await frameSample(canvas);
  await activateDrawingControl(redo);
  const restored = await renderedStageSample(canvas, undefined, 45_000);
  expect(changedArea(undone, restored)).toBeGreaterThan(0.01);
  await page.screenshot({ path: info.outputPath("model-restored.png") });
  await checkStageAssistantLayout(page, info, "model-restored");
}

for (const [width, height] of [[1440, 900], [375, 812]] as const) {
  test.describe(width + "px 생성 모델을 현재 원고에 배치", () => {
    test.use({ viewport: { width, height }, isMobile: width < 768, hasTouch: width < 768 });
    test("멀티뷰의 필수 방향과 품질을 미리 확인하고 제출 전에는 사진을 전송하지 않는다", async ({ page }, info) => {
      test.setTimeout(240_000);
      await installDrawingNetwork(page);
      const generation: string[] = [];
      await page.route("**/api/studio-ai/3d/**", async route => {
        const method = route.request().method();
        if (method !== "GET") generation.push(method);
        await route.fulfill({ json: [] });
      });
      await openDrawingEditor(page);
      const advanced = await openModelPanel(page);
      await activateDrawingControl(advanced.getByRole("button", { name: "3D 생성용 키 연결" }));
      await expect(advanced.getByRole("combobox", { name: "키 발급 서비스" })).toHaveValue("varcoApiKey");
      const credential = advanced.getByLabel("API 키", { exact: true });
      await expect(credential).toHaveAccessibleDescription(/GLB를 가져올 때는 키가 필요 없어요/u);
      await credential.fill("model-fixture-only");
      await activateDrawingControl(advanced.getByRole("button", { name: "현재 화면에 적용" }));
      await expect(credential).toHaveCount(0);
      await expect(advanced.getByTestId("studio-ai-3d-provider-select")).toHaveValue("varco-3d");
      await activateDrawingControl(advanced.getByRole("radio", { name: "VARCO Studio" }));
      await activateDrawingControl(advanced.getByRole("tab", { name: "멀티뷰 → 3D" }));
      const submit = advanced.getByRole("button", { name: "3D 생성 시작" });
      await advanced.getByLabel("정면", { exact: true }).setInputFiles(await actorPhoto(page, "back"));
      await expect(advanced.getByText("정면과 뒷면 사진이 모두 필요해요.")).toBeVisible();
      await expect(submit).toBeDisabled();
      await advanced.getByLabel("왼쪽", { exact: true }).setInputFiles(await actorPhoto(page, "profile"));
      await advanced.getByLabel("뒷면", { exact: true }).setInputFiles(await actorPhoto(page, "front"));
      await expect(submit).toBeEnabled();
      const inputs = advanced.getByRole("tabpanel", { name: "멀티뷰 → 3D" });
      await activateDrawingControl(inputs.getByRole("button", { name: "앞뒤 바꾸기" }));
      await activateDrawingControl(inputs.getByRole("button", { name: "좌우 바꾸기" }));
      await expect(inputs.getByRole("button", { name: "왼쪽 사진 빼기" })).toHaveCount(0);
      await expect(inputs.getByRole("button", { name: "오른쪽 사진 빼기" })).toBeEnabled();
      await expect(inputs.locator("label [title]")).toHaveText(["front.png", "back.png", "profile.png"]);
      const quality = inputs.getByLabel("출력 품질");
      await quality.selectOption("character");
      await expect(quality).toHaveValue("character");
      await expect.poll(async () => inputs.locator("img").evaluateAll(nodes => nodes.filter(img => img.naturalWidth > 0).length)).toBe(3);
      await inputs.getByLabel("정면", { exact: true }).evaluate(node =>
        node.closest("label")?.parentElement?.parentElement?.scrollIntoView({ block: "center" }));
      await page.screenshot({ path: info.outputPath("character-views.png") });
      await checkStudioToolLayout(page, info, "character-views", '[role="tabpanel"][aria-labelledby$="multiview-to-3d"]');
      const sizes = await inputs.locator('input[type="file"], button, select').evaluateAll(nodes =>
        nodes.map(node => Math.min(node.getBoundingClientRect().width, node.getBoundingClientRect().height)));
      expect(Math.min(...sizes)).toBeGreaterThanOrEqual(44);
      await activateDrawingControl(inputs.getByRole("button", { name: "뒷면 사진 빼기" }));
      await expect(submit).toBeDisabled();
      await expect(inputs.getByRole("alert")).toContainText("뒷면");
      expect(generation).toEqual([]);
      expect(await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth))).toBe(0);
    });

    test("로그인 없이 기기의 GLB를 배경 크기로 배치하고 생성 서버에 보내지 않는다", async ({ page }, info) => {
      test.setTimeout(360_000);
      await installDrawingNetwork(page);
      await page.route("**/auth/session*", route => route.fulfill({ json: { authenticated: false, user: null } }));
      await openDrawingEditor(page);
      const advanced = await openModelPanel(page);
      await expect(advanced.getByRole("link", { name: "VARCO 3D 열기" })).toHaveAttribute("href", "https://3d.varco.ai/");
      const input = advanced.getByLabel("이 기기의 GLB 파일");
      const insert = advanced.getByRole("button", { name: "이 컷의 무대에 놓기" });
      await input.setInputFiles({ name: "unreadable.glb", mimeType: "model/gltf-binary", buffer: Buffer.alloc(24) });
      await expect(advanced.getByText("GLB 파일을 읽지 못했어요.", { exact: false })).toBeVisible();
      await expect(insert).toHaveCount(0);
      await input.setInputFiles("apps/web/public/assets/3d/webtoon-scenes/mint-mobile.glb");
      await activateDrawingControl(advanced.getByRole("button", { name: "배경", exact: true }));
      const field = advanced.getByRole("spinbutton", { name: "전체 높이 (cm)" });
      await expect(field).toHaveValue("300");
      await field.fill("1201");
      await expect(insert).toBeDisabled();
      await field.fill("290");
      await expect(insert).toBeEnabled();
      await insert.scrollIntoViewIfNeeded();
      await expect(insert).toBeInViewport({ ratio: 0.98 });
      await page.screenshot({ path: info.outputPath("device-size.png") });
      await activateDrawingControl(insert);
      await expectStageHistory(page, info);
      await expect(page.getByRole("alert").filter({ hasText: "GLB 파일을 읽지 못했어요." })).toHaveCount(0);
      expect(await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth))).toBe(0);
    });

    test("개인 키 없이 완성한 모델을 가져와 바닥에 놓고 한 번에 취소·재실행한다", async ({ page }, info) => {
      test.setTimeout(360_000);
      await installDrawingNetwork(page);
      // 공급자 재호출 없이 확인할 수 있게 서버의 완료 내역과 응답만 대체한다.
      // 미리보기·해시 대조·GLB 검증·장면 로딩과 렌더링에는 실제 파일과 제품 코드를 쓴다.
      const bytes = await readFile("apps/web/public/assets/3d/webtoon-scenes/eunha-mobile.glb");
      const sha = createHash("sha256").update(bytes).digest("hex");
      const id = "3djob_" + sha.slice(0, 24);
      const revision = "3drev_" + sha.slice(0, 24);
      const requests: string[] = [];
      const rejectedRequests: string[] = [];
      const job = {
        id, state: "ready", generation: 5, estimatedCredits: 1, createdAtMs: 1, updatedAtMs: 3, deadlineAtMs: 100_000,
        request: {
          mode: "image-to-3d", provider: "varco-3d", model: "VARCO", tier: "standard", seed: 73, transport: "byok",
        },
        artifactRevision: {
          id: revision, modelId: "eunha", contentHashSha256: sha, byteLength: bytes.length,
          mimeType: "model/gltf-binary", createdAtMs: 3, sourceJobId: id,
        },
      };
      await page.route("**/api/studio-ai/3d/**", async route => {
        const request = route.request();
        const path = new URL(request.url()).pathname.split("/studio-ai/3d/")[1];
        requests.push(request.method() + " " + path);
        const headers = request.headers();
        if (request.method() !== "GET" || "x-studio-3d-provider-key" in headers
          || request.postData() !== null || headers["x-user-id"] !== "123e4567-e89b-42d3-a456-000000000061") {
          rejectedRequests.push(request.method() + " " + path);
          await route.fulfill({ status: 403 });
        } else if (path === "jobs") {
          await route.fulfill({ json: [job] });
        } else if (path === "artifacts/" + revision) {
          await route.fulfill({ contentType: job.artifactRevision.mimeType, body: bytes });
        } else {
          await route.fulfill({ status: 404 });
        }
      });
      await openDrawingEditor(page);
      const advanced = await openModelPanel(page);
      // 이전 완료 목록은 키 없이 사용자가 직접 요청한 뒤에만 읽는다.
      expect(requests).toEqual([]);
      await activateDrawingControl(advanced.getByRole("button", { name: "내가 완성한 3D 모델 불러오기" }));
      await activateDrawingControl(advanced.getByRole("button", { name: /이미지 → 3D · 사용 준비 완료/u }));
      // 개발 서버의 StrictMode는 첫 목록 effect를 정리·중단한 뒤 한 번 재실행한다.
      // 실제 서버는 한 번 읽는 것도 허용하지만, 목록 외 요청이나 세 번째 조회는 허용하지 않는다.
      const historyReads = [...requests];
      expect(historyReads.length).toBeGreaterThanOrEqual(1);
      expect(historyReads.length).toBeLessThanOrEqual(2);
      expect(historyReads).toEqual(historyReads.map(() => "GET jobs"));
      expect(rejectedRequests).toEqual([]);
      await activateDrawingControl(advanced.getByRole("button", { name: "모델 미리보기" }));
      const views = new Set<string>();
      for (const angle of [0, 90, 180, -90]) {
        if (angle !== 0) await activateDrawingControl(advanced.getByRole("button", { name: "오른쪽으로 90° 돌리기" }));
        const image = advanced.getByRole("img", { name: `모델 배치 방향 ${angle}°` });
        await expect(image).toBeVisible({ timeout: 90_000 });
        await image.scrollIntoViewIfNeeded();
        await expect(image).toBeInViewport({ ratio: 0.95 });
        const pixels = await image.evaluate(async (node: HTMLImageElement) => {
          await node.decode();
          const canvas = document.createElement("canvas");
          canvas.width = 96;
          canvas.height = 54;
          const ctx = canvas.getContext("2d");
          if (!ctx) throw new Error("모델 방향을 확인할 수 없어요.");
          ctx.drawImage(node, 0, 0, 96, 54);
          return canvas.toDataURL();
        });
        views.add(createHash("sha256").update(pixels).digest("hex"));
        if (angle === 90) await page.screenshot({ path: info.outputPath("generated-side.png") });
      }
      expect(views.size).toBe(4);
      expect(requests).toEqual([...historyReads, "GET artifacts/" + revision]);
      expect(rejectedRequests).toEqual([]);
      await activateDrawingControl(advanced.getByRole("button", { name: "원래 방향으로 되돌리기" }));
      await expect(advanced.getByRole("img", { name: "모델 배치 방향 0°" })).toBeVisible();
      await activateDrawingControl(advanced.getByRole("button", { name: "인물", exact: true }));
      const field = advanced.getByRole("spinbutton", { name: "전체 높이 (cm)" });
      await expect(field).toHaveValue("170");
      await field.fill("165");
      const insert = advanced.getByRole("button", { name: "장면에 삽입" });
      await insert.scrollIntoViewIfNeeded();
      await expect(insert).toBeInViewport({ ratio: 0.98 });
      await page.screenshot({ path: info.outputPath("model-size.png") });
      await activateDrawingControl(insert);
      await expectStageHistory(page, info);
      expect(requests).toEqual([...historyReads, "GET artifacts/" + revision]);
      expect(rejectedRequests).toEqual([]);
      expect(await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth))).toBe(0);
    });
  });
}
