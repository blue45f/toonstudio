import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { deriveStudioReviewPageMapping } from "@toonstudio/studio-project-model";

import { submissionVisualFixture } from "../apps/web/src/domains/creator/production-hub/production-submission-visual-review.test-fixture";

import { closeDeskPanel } from "./fixtures/production-desk";

import type { StudioProjectRecord, StudioReviewSummary, StudioRevisionRecord } from "../apps/web/src/domains/creator/project-graph/studio-project-graph-contract";
import type { ProductionProjectAggregate } from "@toonstudio/contracts/production";

// 브라우저는 명시적인 API·이미지 fixture로 고정 버전 연결을 검사한다. 실제 저장·인가는 별도 DB HTTP 검증을 사용한다.
async function prepareProject(page: Page, mappingStatus: "mapped" | "unmapped" = "mapped") {
  const imageBytes = readFileSync(resolve(process.cwd(), "apps/web/public/brand/studio-canvas-previews/romance.webp"));
  const imageSha256 = createHash("sha256").update(imageBytes).digest("hex");
  const previewBlobRefs = [0, 1].map((ordinal) => ({ sha256: imageSha256, role: "preview" as const, ordinal }));
  const fixture = submissionVisualFixture();
  const sourceArtifact = fixture.project.artifacts.find((entry) => entry.id === "artifact");
  const sourceRevision = fixture.revisions.artifact.find((entry) => entry.id === "submitted-revision");
  const inputRevision = fixture.revisions.artifact.find((entry) => entry.id === "input-revision");
  const submissionReview = fixture.reviews.artifact.find((entry) => entry.id === "submission-review");
  const inputReview = fixture.reviews.artifact.find((entry) => entry.id === "input-review");
  if (!sourceArtifact || !sourceRevision || !inputRevision || !submissionReview || !inputReview) throw new Error("원고 검수 fixture가 없습니다.");
  // 실제 producer처럼 별도 작품 범위 artifact에 검수 스냅샷을 만들고 서버가 증명한 원본 연결만 내보낸다.
  const captureArtifact = { ...sourceArtifact, id: "capture-artifact", kind: "review-snapshot" as const,
    scope: { projectId: fixture.project.id }, headRevisionId: "capture-submitted" };
  const project: StudioProjectRecord = { ...fixture.project, artifacts: [...fixture.project.artifacts, captureArtifact] };
  const revisions: Record<string, readonly StudioRevisionRecord[]> = { artifact: fixture.revisions.artifact.map((entry) => ({ ...entry,
    kind: entry.id === "submitted-revision" ? "submission" : "checkpoint" })), "capture-artifact": [
    { ...sourceRevision, id: "capture-submitted", artifactId: captureArtifact.id, kind: "review-snapshot", blobRefs: previewBlobRefs },
    { ...inputRevision, id: "capture-input", artifactId: captureArtifact.id, kind: "review-snapshot", blobRefs: previewBlobRefs },
  ] };
  const reviews: Record<string, readonly StudioReviewSummary[]> = { artifact: [], "capture-artifact": [
    { ...submissionReview, artifactId: captureArtifact.id, revisionId: "capture-submitted", sourceRevision: {
      artifactId: sourceArtifact.id, revisionId: sourceRevision.id, rootGraphHash: sourceRevision.rootGraphHash, scope: sourceArtifact.scope,
    } },
    { ...inputReview, artifactId: captureArtifact.id, revisionId: "capture-input", sourceRevision: {
      artifactId: sourceArtifact.id, revisionId: inputRevision.id, rootGraphHash: inputRevision.rootGraphHash, scope: sourceArtifact.scope,
    } },
  ] };
  const aggregate = JSON.parse(JSON.stringify(fixture.aggregate).replaceAll('"sample-project"', '"production-project"')) as ProductionProjectAggregate;
  const actor = { id: "visual-browser-owner", name: "검수자", email: null, image: null, role: "user" };
  let record = { aggregate: { ...aggregate, parties: aggregate.parties.map((party) => ({ ...party, accountUserId: actor.id })) },
    access: { view: true, comment: true, edit: true, manage: true, owner: true, role: "owner" } };
  const previewRequests: string[] = [];
  const writes: unknown[] = [];
  await page.addInitScript((user) => sessionStorage.setItem("toonstudio-auth-session", JSON.stringify({ user })), actor);
  await page.route("**/__collaboration-fixture/*.webp", (route) => route.fulfill({ contentType: "image/webp",
    headers: { "Cross-Origin-Resource-Policy": "cross-origin", "Access-Control-Allow-Origin": "*" }, body: imageBytes }));
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path.endsWith("/auth/session")) return route.fulfill({ json: { authenticated: true, user: actor } });
    if (path.endsWith("/me")) return route.fulfill({ json: { profile: { ...actor, avatar: null, bio: null, regionSettings: null } } });
    if (path.endsWith("/production/projects/production-project/commands")) {
      const body = route.request().postDataJSON() as { mutationId: string; expectedRevision: number; command: { type: string; clarification: ProductionProjectAggregate["clarifications"][number] } };
      writes.push(body);
      if (writes.length === 1) {
        expect(body.command.type).toBe("upsert-clarification");
        record = { ...record, aggregate: { ...record.aggregate, revision: record.aggregate.revision + 1,
          clarifications: [...record.aggregate.clarifications, body.command.clarification] } };
        return route.abort("failed");
      }
      expect(body).toEqual(writes[0]);
      return route.fulfill({ json: record });
    }
    if (path.endsWith("/production/projects/production-project")) return route.fulfill({ json: record });
    if (path.endsWith(`/studio-project-graph/works/${aggregate.workId}/project`)) return route.fulfill({ json: project });
    const graphResource = path.match(/\/artifacts\/(artifact|capture-artifact)\/(revisions|reviews)$/u);
    if (graphResource) return route.fulfill({ json: (graphResource[2] === "revisions" ? revisions : reviews)[graphResource[1] ?? ""] });
    if (path.endsWith("/previews")) {
      previewRequests.push(url.href);
      const reviewId = path.match(/\/reviews\/([^/]+)\/previews$/u)?.[1];
      const review = reviews[captureArtifact.id]?.find((entry) => entry.id === reviewId);
      const revision = review ? revisions[captureArtifact.id]?.find((entry) => entry.id === review.revisionId
        && entry.artifactId === review.artifactId) : undefined;
      if (!review || !revision) throw new Error("선택한 고정 캡처의 검수·원고 버전 fixture가 없습니다.");
      const cursor = url.searchParams.get("cursor");
      const expectedCursor = `0.${imageSha256}`;
      expect(Object.fromEntries(url.searchParams)).toEqual({
        projectId: project.id, workId: aggregate.workId, artifactId: captureArtifact.id,
        revisionId: revision.id, rootGraphHash: revision.rootGraphHash,
        ...(cursor === null ? {} : { cursor: expectedCursor }),
      });
      const ordinal = cursor === null ? 0 : 1;
      const mapping = mappingStatus === "unmapped" ? { status: "unmapped", reason: "legacy-review" } : deriveStudioReviewPageMapping(
        { width: 800, pagesList: ["page-0", "page-1"].map((id) => ({ id, canvasH: 1200, elements: [] })) },
        { sourceServerRevision: 7, sourceContentDigest: revision.rootGraphHash, ordinal, renderWidth: 800, renderHeight: 1200 },
      );
      const subject = { schemaVersion: 1, projectId: project.id, workId: aggregate.workId,
        artifactId: review.artifactId, reviewId: review.id, revisionId: revision.id, rootGraphHash: revision.rootGraphHash };
      return route.fulfill({ json: { ok: true, subject,
        previews: [{ sha256: imageSha256, ordinal, mediaType: "image/webp", byteLength: imageBytes.byteLength,
          url: `https://collaboration-fixture.test/__collaboration-fixture/${revision.id}-${ordinal}.webp`,
          expiresAt: Date.now() + 60_000, mapping }],
        nextCursor: ordinal === 0 ? expectedCursor : null } });
    }
    if (path.endsWith("/health/capabilities")) return route.fulfill({ json: { status: "available", incidentId: null, retryAfterSeconds: null,
      checkedAt: new Date().toISOString(), capabilities: { publicCatalog: "available", authSession: "available", communityRead: "available",
        communityWrite: "available", marketplaceRead: "available", studioLocalEditing: "available", studioProjectRead: "available",
        studioCloudSave: "available", realtimeCollaboration: "available", publishing: "available", serverAi: "available" } } });
    return route.fulfill({ status: 404, json: { message: "이 브라우저 fixture 범위에 없는 API입니다." } });
  });
  return { previewRequests, writes, record: () => record };
}

test("실제 제출 이미지의 고정 버전·비교·모바일·접근성", async ({ page }, testInfo) => {
  const { previewRequests } = await prepareProject(page);
  await page.goto("/production/projects/production-project/review?task=target-task&episode=episode-12", { waitUntil: "domcontentloaded" });
  const panel = page.getByRole("region", { name: "고정 제출 원고 이미지", exact: true });
  await expect(panel).toBeVisible({ timeout: 120_000 });
  await expect(page.locator('[aria-hidden="true"][data-phase]')).toBeHidden();
  await panel.getByRole("button", { name: "제출 원고 이미지 열기", exact: true }).click();
  await expect(panel.getByRole("img", { name: "2차 제출본 · 1", exact: true })).toBeVisible();
  await panel.getByRole("combobox", { name: "비교 기준본", exact: true }).selectOption("input-revision");
  await expect(panel.getByRole("button", { name: "원고 나란히", exact: true })).toBeVisible();
  await panel.getByRole("combobox", { name: "이미지 순번", exact: true }).selectOption("1");
  await expect(panel.getByRole("img", { name: "2차 제출본 · 2", exact: true })).toBeVisible();
  await expect(panel.getByRole("img", { name: "2차 고정 입력본 · 2", exact: true })).toBeVisible();
  const submittedImage = panel.getByRole("img", { name: "2차 제출본 · 2", exact: true });
  const previousImage = panel.getByRole("img", { name: "2차 고정 입력본 · 2", exact: true });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(async () => {
      const [current, before, layout] = await Promise.all([
        submittedImage.boundingBox(), previousImage.boundingBox(),
        submittedImage.evaluate((image) => {
          const grid = image.closest("figure")?.parentElement;
          const style = grid ? getComputedStyle(grid) : null;
          return { viewport: window.innerWidth, display: style?.display, columns: style?.gridTemplateColumns };
        }),
      ]);
      const separated = current !== null && before !== null
        && current.width > 0 && current.height > 0 && before.width > 0 && before.height > 0
        && (width === 1440
          ? current.x < before.x && current.x + current.width <= before.x + 1
          : current.y < before.y && current.y + current.height <= before.y + 1);
      return { separated, current, before, layout };
    }, { message: `${width}px 제출본과 기준본이 올바른 축에 겹치지 않고 배치된다` }).toMatchObject({ separated: true });
    await panel.scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath(`submission-compare-${width}.png`) });
  }
  const details = panel.locator("details").filter({ hasText: "버전 정보" });
  await expect(details.locator("summary")).toBeVisible();
  await expect(details.getByText(/제출 정본 submitted-revision/u)).toBeHidden();
  await details.locator("summary").focus();
  await page.keyboard.press("Enter");
  await expect(details.getByText(/제출 정본 submitted-revision/u)).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(details.getByText(/제출 정본 submitted-revision/u)).toBeHidden();
  await panel.getByRole("button", { name: "원고 겹쳐 보기", exact: true }).click();
  await expect(panel.getByRole("slider", { name: "제출본 불투명도", exact: true })).toBeVisible();
  await expect(panel.getByRole("link", { name: "이 고정본에 핀 의견 남기기", exact: true })).toHaveAttribute("href", /revision=capture-submitted/u);
  expect(previewRequests).toHaveLength(4);
  expect(previewRequests.every((value) => !value.includes("newer-head"))).toBe(true);
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 1000 });
    await panel.scrollIntoViewIfNeeded();
    const comparisons = panel.getByRole("group", { name: "실제 원고 비교 방식" });
    await expect(comparisons.getByRole("button", { name: "원고 겹쳐 보기", exact: true })).toHaveAttribute("aria-pressed", "true");
    for (const button of await comparisons.getByRole("button").all()) {
      const target = await button.boundingBox();
      expect(target?.height ?? 0, `${width}px 비교 버튼 높이`).toBeGreaterThanOrEqual(44);
      expect(target?.width ?? 0, `${width}px 비교 버튼 너비`).toBeGreaterThanOrEqual(44);
    }
    const slider = await panel.getByRole("slider", { name: "제출본 불투명도", exact: true }).boundingBox();
    expect(slider?.height ?? 0, `${width}px 불투명도 조절 높이`).toBeGreaterThanOrEqual(44);
    const geometry = await panel.evaluate((element) => ({ width: element.clientWidth, scroll: element.scrollWidth }));
    expect(geometry.scroll).toBeLessThanOrEqual(geometry.width + 1);
    await page.screenshot({ path: testInfo.outputPath(`submission-images-${width}.png`) });
  }
  const result = await new AxeBuilder({ page }).include('[aria-label="고정 제출 원고 이미지"]')
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(result.violations.map((entry) => ({ id: entry.id, nodes: entry.nodes.map((node) => node.target) }))).toEqual([]);
});

test("모바일에서 클립보드 권한이 없으면 고정 검수 원고 주소를 직접 복사한다", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: () => Promise.reject(new DOMException("Denied", "NotAllowedError")) },
    });
  });
  await prepareProject(page);
  await page.goto("/production/projects/production-project/review?task=target-task&episode=episode-12", { waitUntil: "domcontentloaded" });
  const workspace = page.locator("[data-production-review-workspace]");
  // 같은 시점에 뜨는 첫 검수 화면 테스트처럼, 처음 컴파일되는 개발 서버를 기다린 뒤 버튼을 확인한다.
  await expect(workspace).toBeVisible({ timeout: 120_000 });
  const copy = workspace.getByRole("button", { name: "검수 링크 복사" });
  await expect(copy).toBeVisible();
  expect((await copy.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  await copy.click();
  await expect(workspace.getByText("자동으로 복사하지 못했어요.", { exact: false })).toBeVisible();
  await expect(workspace.getByText("고정 검수 링크를 복사했어요.", { exact: true })).toHaveCount(0);
  const field = workspace.getByRole("textbox", { name: "직접 복사할 고정 검수 링크" });
  const manualLink = new URL(await field.inputValue());
  expect(manualLink.searchParams.get("episode")).toBe("episode-12");
  // 검수 진입 URL은 캡처 파생본이 아니라 고정 제출본의 원본 리비전을 가리킨다.
  expect(manualLink.searchParams.get("revision")).toBe("submitted-revision");
  await field.focus();
  expect(await field.evaluate((element) => element instanceof HTMLInputElement && element.selectionStart === 0 && element.selectionEnd === element.value.length)).toBe(true);
  await page.goto(manualLink.href, { waitUntil: "domcontentloaded" });
  await expect(workspace).toHaveAttribute("data-review-revision-id", "submitted-revision");
});

test("예전 원고는 제출본과 기준본을 따로 선택하고 오버레이를 차단한다", async ({ page }) => {
  await prepareProject(page, "unmapped");
  await page.goto("/production/projects/production-project/review?task=target-task&episode=episode-12", { waitUntil: "domcontentloaded" });
  const panel = page.getByRole("region", { name: "고정 제출 원고 이미지", exact: true });
  await expect(panel).toBeVisible({ timeout: 120_000 });
  await expect(page.locator('[aria-hidden="true"][data-phase]')).toBeHidden();
  await panel.getByRole("button", { name: "제출 원고 이미지 열기", exact: true }).click();
  await expect(panel.getByRole("img", { name: "2차 제출본 · 1", exact: true })).toBeVisible();
  await panel.getByRole("combobox", { name: "비교 기준본", exact: true }).selectOption("input-revision");
  await panel.getByRole("combobox", { name: "이미지 순번", exact: true }).selectOption("1");
  await expect(panel.getByRole("img", { name: "2차 제출본 · 2", exact: true })).toBeVisible();
  await expect(panel.getByRole("img", { name: "2차 고정 입력본 · 1", exact: true })).toBeVisible();
  await expect(panel.getByRole("button", { name: "원고 겹쳐 보기", exact: true })).toBeDisabled();
  await panel.getByRole("combobox", { name: "기준본 이미지 순번", exact: true }).selectOption("1");
  await expect(panel.getByRole("img", { name: "2차 고정 입력본 · 2", exact: true })).toBeVisible();
  await expect(panel.getByRole("img", { name: "2차 제출본 · 2", exact: true })).toBeVisible();
  await expect(panel.getByRole("button", { name: "원고 겹쳐 보기", exact: true })).toBeDisabled();
});

test("응답 유실 후 새로고침해도 같은 요청으로 검수 질문을 한 번만 복구한다", async ({ page }) => {
  const fixture = await prepareProject(page);
  await page.goto("/production/projects/production-project/review?task=target-task&episode=episode-12", { waitUntil: "domcontentloaded" });
  const input = page.getByRole("textbox", { name: "검수 질문", exact: true });
  await expect(input).toBeEnabled({ timeout: 120_000 });
  await expect(page.locator('[aria-hidden="true"][data-phase]')).toBeHidden();
  await input.fill("응답 유실 후에도 보존할 실제 검수 질문");
  await page.getByRole("button", { name: "질문 추가", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "이전 저장 결과를 확인하지 못했어요" })).toBeVisible();
  expect(fixture.writes).toHaveLength(1);
  await expect(input).toHaveValue("응답 유실 후에도 보존할 실제 검수 질문");
  await page.reload({ waitUntil: "domcontentloaded" });
  // 주소로 다시 열면 비교·주석 판이 앞에 있다. 저장 결과 확인 단추는 그 뒤 화면 머리에 있다.
  const comparison = page.getByRole("dialog", { name: "원고 비교·주석", exact: true });
  await expect(comparison).toBeVisible({ timeout: 120_000 });
  await closeDeskPanel(page, comparison);
  await expect(page.getByRole("button", { name: "최신 상태 확인", exact: true })).toBeVisible({ timeout: 120_000 });
  await page.getByRole("button", { name: "최신 상태 확인", exact: true }).click();
  await expect.poll(() => fixture.writes.length).toBe(2);
  await expect(page.getByText(/응답을 받지 못했던 저장 결과를 확인했어요/u)).toBeVisible();
  expect(fixture.record().aggregate.clarifications.filter((entry) => entry.question === "응답 유실 후에도 보존할 실제 검수 질문")).toHaveLength(1);
});
