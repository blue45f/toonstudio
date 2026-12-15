import { createHash } from "node:crypto";

import { studioProjectDocumentStorageKey } from "../apps/web/src/domains/creator/project/project-document-store";
import { STUDIO_PROJECT_LIBRARY_STORAGE_KEY } from "../apps/web/src/domains/creator/project/project-library-store";
import { serializeStudioAutosave, studioAutosaveKey } from "../apps/web/src/domains/creator/studio-autosave";
import {
  STUDIO_BETA_NOTICE_REVISION,
  STUDIO_BETA_NOTICE_STORAGE_KEY,
} from "../apps/web/src/domains/creator/workspace/beta-notice-storage";
import {
  STUDIO_EXACT_RESUME_RESTORED_EVENT,
  studioExactResumeStorageKey,
} from "../apps/web/src/domains/creator/workspace/exact-resume-context";
import { readDurableStudioAutosaveDocument, resolveDurableStudioAutosaveModuleUrl, seedDurableStudioAutosaveDocument } from "../scripts/lib/studio-verify-durable-autosave.mjs";

import { expect, test } from "./fixtures/non-studio-test";
import { capturePageEvidence } from "./helpers/capture-page-evidence";

const PROJECT_ID = "exact-resume-project";
const DOCUMENT_ID = "episode-01";
const CREATED_AT = "2026-09-17T08:00:00.000Z";
const UPDATED_AT = "2026-09-17T09:00:00.000Z";

const projectLibrary = {
  schemaVersion: 1,
  projects: [{
    id: PROJECT_ID,
    title: "정확히 이어보는 작품",
    kind: "webtoon",
    status: "active",
    statusBeforeTrash: null,
    templateId: null,
    description: "Exact resume browser fixture",
    primaryLocale: "ko-KR",
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
    lastOpenedAt: UPDATED_AT,
    lastOpenedDocumentId: DOCUMENT_ID,
    thumbnailUrl: null,
  }],
  updatedAt: UPDATED_AT,
};

const projectDocuments = {
  schemaVersion: 1,
  projectId: PROJECT_ID,
  documents: [{
    id: DOCUMENT_ID,
    projectId: PROJECT_ID,
    title: "EP01 원고",
    kind: "webtoon",
    status: "active",
    statusBeforeTrash: null,
    defaultWorkspace: "comic",
    allowedWorkspaces: ["comic", "draw", "image", "localization", "review"],
    width: 720,
    height: 2_400,
    pageCount: 2,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
    lastOpenedAt: UPDATED_AT,
  }],
  updatedAt: UPDATED_AT,
};

const resumeContext = {
  schemaVersion: 1,
  projectId: PROJECT_ID,
  documentId: DOCUMENT_ID,
  workspace: "comic",
  pageId: "page-2",
  selectedElementIds: ["panel-page-2"],
  zoom: 1.6,
  scrollLeft: 120,
  scrollTop: 760,
  tool: "select",
  drawMode: "pen",
  focus: "cut:2",
  language: "ko-KR",
  sourceVersion: "draft-7",
  updatedAt: UPDATED_AT,
};

const autosave = serializeStudioAutosave({
  version: 2,
  savedAt: UPDATED_AT,
  currentPageId: "page-1",
  pagesList: [
    {
      id: "page-1",
      canvasH: 2_400,
      elements: [{
        id: "panel-page-1",
        type: "frame",
        x: 40,
        y: 80,
        width: 640,
        height: 700,
        bgColor: "#ffffff",
        stroke: "#111111",
      }],
    },
    {
      id: "page-2",
      canvasH: 2_400,
      elements: [{
        id: "panel-page-2",
        type: "frame",
        x: 70,
        y: 820,
        width: 580,
        height: 760,
        bgColor: "#ffffff",
        stroke: "#111111",
      }],
    },
  ],
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(({ payload, restoredEvent }) => {
    sessionStorage.setItem("toonstudio-compat-dismissed", "true");
    if (sessionStorage.getItem("exact-resume-fixture-seeded") !== "true") {
      localStorage.clear();
      localStorage.setItem(payload.projectLibraryKey, JSON.stringify(payload.projectLibrary));
      localStorage.setItem(payload.documentsKey, JSON.stringify(payload.projectDocuments));
      localStorage.setItem(payload.resumeKey, JSON.stringify(payload.resumeContext));
      sessionStorage.setItem("exact-resume-fixture-seeded", "true");
    }
    localStorage.setItem(payload.betaNoticeKey, payload.betaNoticeRevision);
    (window as Window & { __studioExactResumeEvents?: unknown[] }).__studioExactResumeEvents = [];
    window.addEventListener(restoredEvent, (event) => {
      (window as Window & { __studioExactResumeEvents?: unknown[] }).__studioExactResumeEvents?.push(
        (event as CustomEvent).detail,
      );
    });
  }, {
    payload: {
      projectLibraryKey: STUDIO_PROJECT_LIBRARY_STORAGE_KEY,
      projectLibrary,
      documentsKey: studioProjectDocumentStorageKey(PROJECT_ID),
      projectDocuments,
      resumeKey: studioExactResumeStorageKey(PROJECT_ID, DOCUMENT_ID),
      resumeContext,
      betaNoticeKey: STUDIO_BETA_NOTICE_STORAGE_KEY,
      betaNoticeRevision: STUDIO_BETA_NOTICE_REVISION,
    },
    restoredEvent: STUDIO_EXACT_RESUME_RESTORED_EVENT,
  });

  await page.route("**/api/**", async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    if (/\/auth\/session$/u.test(pathname)) {
      await route.fulfill({ status: 200, json: { authenticated: false, user: null } });
      return;
    }
    await route.fulfill({ status: 503, json: { message: "Deliberate offline fixture" } });
  });
  // Browser storage is compatibility data, not manuscript authority. Prepare the fixture
  // through the shipped OPFS writer and release its lease before mounting this document.
  await page.goto("/studio/draft/exact-resume-primer?workspace=draw", { waitUntil: "domcontentloaded" });
  await expect(page.locator("[data-studio-canvas-viewport]").first()).toBeVisible({ timeout: 60_000 });
  let moduleUrl: string | null = null;
  await expect.poll(async () => {
    moduleUrl = await resolveDurableStudioAutosaveModuleUrl(page);
    return moduleUrl;
  }).not.toBeNull();
  await page.goto("/studio");
  const key = studioAutosaveKey({ workId: DOCUMENT_ID });
  await seedDurableStudioAutosaveDocument(page, key, autosave, moduleUrl);
  const saved = await readDurableStudioAutosaveDocument(page, key, { moduleUrl });
  expect(saved?.pagesList.map((item) => item.id)).toEqual(["page-1", "page-2"]);
});

test("Local My work resumes the exact document context and keeps it after returning", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await page.goto("/studio", { waitUntil: "domcontentloaded" });
  const projectCard = page.getByRole("region", { name: "최근 작업 빠른 이어하기", exact: true }).filter({
    has: page.getByRole("heading", { name: "정확히 이어보는 작품", exact: true }),
  });
  await expect(projectCard).toHaveCount(1);
  await expect(projectCard).toBeVisible();
  await expect(projectCard).toHaveAttribute("data-recent-primary", "true");
  await expect(projectCard.getByRole("heading", { name: "정확히 이어보는 작품", exact: true })).toBeVisible();
  await expect(projectCard.locator("details").getByText("최근 페이지 · 확대 160% · 선택 1개", { exact: true })).toHaveCount(0);
  await expect(projectCard.getByText("최근 페이지 · 확대 160% · 선택 1개", { exact: true })).toBeVisible();

  const continueLink = projectCard.getByRole("link", { name: "이어서 작업: 정확히 이어보는 작품", exact: true });
  await expect(continueLink).toHaveAttribute(
    "href",
    `/studio/p/${PROJECT_ID}/d/${DOCUMENT_ID}?focus=cut%3A2&language=ko-KR&resume=latest&version=draft-7&workspace=comic`,
  );
  await continueLink.click();

  await expect(page).toHaveURL(new RegExp(`/studio/p/${PROJECT_ID}/d/${DOCUMENT_ID}\\?`));
  const restore = page.getByRole("button", { name: "이어서 그리기", exact: true });
  let explicitlyRestored = false;
  await expect.poll(async () => {
    // The durable source may hydrate directly. When recovery needs a decision,
    // use the actual action and preserve the pending context until that decision.
    if (!explicitlyRestored && await restore.isVisible()) {
      expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!),
        studioExactResumeStorageKey(PROJECT_ID, DOCUMENT_ID))).toMatchObject({ pageId: "page-2", zoom: 1.6 });
      await restore.click();
      explicitlyRestored = true;
    }
    // 시간 초과 시 원고나 오류 본문을 기록하지 않고 막힌 단계와 실제 표시 상태를 남긴다.
    return page.evaluate(({ key, clicked }) => {
      const count = (window as Window & { __studioExactResumeEvents?: unknown[] }).__studioExactResumeEvents?.length ?? 0;
      if (count === 1) return "restored";
      if (count > 1) return "duplicate";
      const canvas = document.querySelector("[data-studio-canvas-viewport]")?.getBoundingClientRect();
      const ready = Boolean(canvas && canvas.width > 0 && canvas.height > 0);
      const source = document.querySelector("[data-studio-canvas-input-state]")
        ?.getAttribute("data-studio-canvas-input-state") ?? "pending";
      const target: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
      const preserved = target !== null && typeof target === "object"
        && "pageId" in target && target.pageId === "page-2" && "zoom" in target && target.zoom === 1.6;
      return `canvas=${ready}, input=${source}, confirmed=${clicked}, preserved=${preserved}`;
    }, { key: studioExactResumeStorageKey(PROJECT_ID, DOCUMENT_ID), clicked: explicitlyRestored });
  }).toBe("restored");
  // 안내는 저장된 사용자 배율을 생략한다. 캔버스 HUD는 화면 배율을 곱한 실효 배율을 보여 준다.
  await expect(page.getByText("최근 작업 위치를 복원했어요. 최근 페이지 · 선택 1개", { exact: true })).toBeVisible();

  const viewport = page.locator("[data-studio-canvas-viewport]").first();
  const notice = page.locator("[data-studio-global-status-rail]").getByRole("status").filter({ hasText: "최근 작업 위치를 복원했어요" });
  const dismiss = notice.getByRole("button", { name: "알림 닫기" });
  const withNotice = (await viewport.boundingBox())!;
  const target = (await dismiss.boundingBox())!;
  expect(target.width).toBeGreaterThanOrEqual(44);
  expect(target.height).toBeGreaterThanOrEqual(44);
  expect(withNotice.width * withNotice.height / (390 * 900)).toBeGreaterThanOrEqual(0.82);
  await dismiss.focus();
  await page.keyboard.press("Enter");
  await expect(notice).toHaveCount(0);
  await expect.poll(() => viewport.boundingBox()).toEqual(withNotice);

  await expect.poll(async () => page.evaluate(() => (
    (window as Window & { __studioExactResumeEvents?: Array<{ pageId?: string; zoom?: number; selectedElementIds?: string[] }> })
      .__studioExactResumeEvents?.at(-1) ?? null
  ))).toMatchObject({
    pageId: "page-2",
    zoom: 1.6,
    selectedElementIds: ["panel-page-2"],
  });

  await expect.poll(async () => page.evaluate(({ key }) => {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  }, { key: studioExactResumeStorageKey(PROJECT_ID, DOCUMENT_ID) })).toMatchObject({
    pageId: "page-2",
    zoom: 1.6,
    selectedElementIds: ["panel-page-2"],
  });

  expect(await page.evaluate(() =>
    (window as Window & { __studioExactResumeEvents?: unknown[] }).__studioExactResumeEvents?.length
  )).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await capturePageEvidence(page, testInfo, "studio-exact-resume-editor-mobile");

  await page.goto("/studio", { waitUntil: "domcontentloaded" });
  await expect(projectCard).toHaveCount(1);
  await expect(projectCard.getByRole("heading", { name: "정확히 이어보는 작품", exact: true })).toBeVisible();
  await expect(continueLink).toHaveAttribute(
    "href",
    `/studio/p/${PROJECT_ID}/d/${DOCUMENT_ID}?focus=cut%3A2&language=ko-KR&resume=latest&version=draft-7&workspace=comic`,
  );
  await expect(projectCard.getByText("최근 페이지 · 확대 160% · 선택 1개", { exact: true })).toBeVisible();
  await capturePageEvidence(page, testInfo, "studio-exact-resume-library-mobile");
  expect(pageErrors).toEqual([]);
});

test("Local My work preserves the exact position while the OPFS checkpoint read is delayed", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/studio", { waitUntil: "domcontentloaded" });
  const continueLink = page.getByRole("link", { name: "이어서 작업: 정확히 이어보는 작품", exact: true });
  await expect(continueLink).toBeVisible();

  const autosaveKey = studioAutosaveKey({ workId: DOCUMENT_ID });
  const resumeKey = studioExactResumeStorageKey(PROJECT_ID, DOCUMENT_ID);
  const documentDigest = createHash("sha256").update(autosaveKey).digest("hex").slice(0, 48);
  const checkpointRead = await page.evaluateHandle(async (documentDirectory) => {
    const root = await navigator.storage.getDirectory();
    const autosaves = await root.getDirectoryHandle("toonstudio-studio-autosave-v3");
    const journals = await autosaves.getDirectoryHandle("recovery-journals");
    const journal = await journals.getDirectoryHandle(documentDirectory);
    const prototype = FileSystemFileHandle.prototype;
    const getFile = prototype.getFile;
    const { promise, resolve } = Promise.withResolvers<void>();
    let blocked = false;
    prototype.getFile = async function () {
      if (this.name.startsWith("cp-") && await journal.resolve(this) !== null) {
        blocked = true;
        await promise;
      }
      return getFile.call(this);
    };
    return {
      isBlocked: () => blocked,
      release: () => {
        prototype.getFile = getFile;
        resolve();
      },
    };
  }, `autosave-${documentDigest}`);

  try {
    await continueLink.click();
    await expect(page).toHaveURL(new RegExp(`/studio/p/${PROJECT_ID}/d/${DOCUMENT_ID}\\?`));
    await expect.poll(() => checkpointRead.evaluate((read) => read.isBlocked())).toBe(true);
    await expect(page.locator("[data-studio-canvas-input-state]")).toHaveAttribute(
      "data-studio-canvas-input-state", "recovery-error",
    );
    expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "null"), resumeKey))
      .toMatchObject({ pageId: "page-2", zoom: 1.6, selectedElementIds: ["panel-page-2"] });
  } finally {
    await checkpointRead.evaluate((read) => read.release());
    await checkpointRead.dispose();
  }

  await expect.poll(() => page.evaluate(() => (
    (window as Window & { __studioExactResumeEvents?: unknown[] }).__studioExactResumeEvents?.at(-1)
  ))).toMatchObject({ pageId: "page-2", zoom: 1.6, selectedElementIds: ["panel-page-2"] });
  const saved = await readDurableStudioAutosaveDocument(page, autosaveKey);
  expect(saved?.pagesList).toMatchObject([
    { id: "page-1", elements: [{ id: "panel-page-1" }] },
    { id: "page-2", elements: [{ id: "panel-page-2" }] },
  ]);
});
