import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

import ts from "typescript";
import { describe, expect, it, vi } from "vitest";

import { STUDIO_DRAFT_CANVAS_PATHNAME } from "../apps/web/src/domains/creator/project/workspace-route";
import { resolveStudioRoute } from "../apps/web/src/domains/creator/studio-router/studio-route-manifest";

import {
  installStudioCollaborationPreviewSession,
  studioOwnedPreviewSessionEndpoint,
} from "./lib/studio-collaboration-preview-session";

import type { Route } from "playwright";

const source = readFileSync("scripts/verify-studio-collaboration-sync.mts", "utf8");
const drawingCaptureSource = readFileSync("scripts/lib/studio-collaboration-drawing-capture.ts", "utf8");

function drawingViewFixture(inputState = "ready", fontsLoaded = true, clarityZoomMenu = false) {
  const calls: string[] = [];
  const state = { inputState, stageWidth: 72, documentWidth: 1600, fonts: { status: fontsLoaded ? "loaded" : "loading" } };
  const pending: Array<{ check: () => boolean; resolve: () => void; reject: (error: Error) => void }> = [];
  const stage = { getBoundingClientRect: () => ({ width: state.stageWidth }) };
  const viewport = { clientWidth: 1377,
    closest: (selector: string) => selector === "[data-studio-logical-w]"
      ? { dataset: { studioLogicalW: String(state.documentWidth) } }
      : null,
    getAttribute: (name: string) => name === "data-studio-canvas-input-state" ? state.inputState : null,
    querySelector: (selector: string) => selector === ".konvajs-content" ? stage : null };
  const fit = { click: vi.fn(async () => { calls.push("fit-width"); }) };
  const zoomMenuFit = { click: vi.fn(async () => { calls.push("zoom-menu-fit"); }) };
  const zoomTrigger = {
    isVisible: vi.fn(async () => clarityZoomMenu),
    click: vi.fn(async () => { calls.push("zoom-trigger"); }),
  };
  const getByRole = vi.fn(() => fit);
  const page = {
    locator: vi.fn((selector: string) => {
      if (selector === '[data-studio-clarity-entry="true"]') return { isVisible: async () => false };
      if (selector === '[data-studio-zoom-menu-trigger="true"]:visible') return zoomTrigger;
      if (selector === '[data-studio-zoom-menu="true"] [data-studio-zoom-menu-item="fit"]') return zoomMenuFit;
      return { getByRole };
    }),
    waitForFunction: vi.fn(async <T>(predicate: (arg: T) => boolean, arg: T, _options: { timeout: number }) => {
      const check = () => predicate(arg);
      if (!check()) await new Promise<void>((resolve, reject) => pending.push({ check, resolve, reject }));
    }),
  };
  const functionSource = source.slice(source.indexOf("async function enableBrushTool("), source.indexOf("async function canvasFingerprint("));
  const compiled = ts.transpileModule(functionSource, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const prepare: unknown = runInNewContext(compiled + "\nenableBrushTool", {
    document: { fonts: state.fonts, querySelector: (selector: string) => selector === '[data-studio-canvas-viewport="true"]' ? viewport : null },
    dismissOverlays: async () => { calls.push("overlays"); },
    selectStudioCollaborationPen: async () => { calls.push("pen"); },
  });
  if (typeof prepare !== "function") throw new Error("enableBrushTool fixture is not callable");
  const poll = () => {
    for (const waiter of [...pending]) if (waiter.check()) { pending.splice(pending.indexOf(waiter), 1); waiter.resolve(); }
  };
  return { page, state, calls, pending, fit, zoomTrigger, zoomMenuFit, getByRole, prepare: async () => { await prepare(page); }, poll };
}

describe("협업 픽셀 측정 전 실제 보기 맞춤 준비", () => {
  it.each(["ready", "follower"])("%s 상태를 바꾸지 않고 정상 맞춤 클릭 뒤 Stage 너비 반영을 기다린다", async (inputState) => {
    const f = drawingViewFixture(inputState), done = vi.fn();
    const preparing = f.prepare().then(done);
    await vi.waitFor(() => expect(f.pending).toHaveLength(1));
    expect(f.calls).toEqual(["overlays", "pen", "fit-width"]);
    expect(f.page.locator).toHaveBeenCalledWith('[data-studio-status-bar="true"]:visible');
    expect(f.getByRole).toHaveBeenCalledWith("button", { name: "맞춤", exact: true });
    expect(f.fit.click).toHaveBeenCalledExactlyOnceWith();
    expect(done).not.toHaveBeenCalled();
    const minimumFittedWidth = 1377 - 2 * 24 - 2; // 양쪽 여백과 2px 반올림 오차
    f.state.stageWidth = minimumFittedWidth - 1;
    f.poll();
    expect(f.pending).toHaveLength(1);
    f.state.stageWidth = minimumFittedWidth;
    f.poll();
    await preparing;
    expect(done).toHaveBeenCalledOnce();
    expect(f.state.inputState).toBe(inputState);
    expect(f.page.waitForFunction.mock.calls.map((call) => call[2])).toEqual([{ timeout: 20_000 }, { timeout: 20_000 }]);
  });

  it("글꼴이 준비되기 전에 보기 맞춤으로 측정 기준을 정하지 않는다", async () => {
    const f = drawingViewFixture("follower", false);
    const preparing = f.prepare();
    await vi.waitFor(() => expect(f.pending).toHaveLength(1));
    expect(f.fit.click).not.toHaveBeenCalled();
    f.state.fonts.status = "loaded"; f.poll();
    await vi.waitFor(() => expect(f.fit.click).toHaveBeenCalledOnce());
    f.state.stageWidth = 1377 - 2 * 24; f.poll(); await preparing;
  });

  it("데스크톱 배율 메뉴가 보이면 상태 막대 대신 배율 메뉴의 너비 맞춤을 호출한다", async () => {
    const f = drawingViewFixture("ready", true, true);
    f.state.documentWidth = 800;
    const preparing = f.prepare();
    await vi.waitFor(() => expect(f.pending).toHaveLength(1));
    expect(f.calls).toEqual(["overlays", "pen", "zoom-trigger", "zoom-menu-fit"]);
    expect(f.zoomTrigger.click).toHaveBeenCalledExactlyOnceWith();
    expect(f.zoomMenuFit.click).toHaveBeenCalledExactlyOnceWith();
    expect(f.fit.click).not.toHaveBeenCalled();
    f.state.stageWidth = 1377; f.poll();
    expect(f.pending).toHaveLength(1);
    f.state.stageWidth = 800; f.poll(); await preparing;
  });

  it("맞춤 클릭 실패나 계속 좁은 Stage를 준비 성공으로 바꾸지 않는다", async () => {
    const click = drawingViewFixture(), clickError = new Error("fit control obstructed");
    click.fit.click.mockRejectedValueOnce(clickError);
    await expect(click.prepare()).rejects.toBe(clickError);
    expect(click.page.waitForFunction).toHaveBeenCalledOnce();
    const narrow = drawingViewFixture(), timeout = new Error("Stage width not ready");
    const rejected = expect(narrow.prepare()).rejects.toBe(timeout);
    await vi.waitFor(() => expect(narrow.pending).toHaveLength(1));
    const waiter = narrow.pending[0];
    if (!waiter) throw new Error("Stage width waiter was not registered");
    waiter.reject(timeout); await rejected;
    expect(narrow.state.stageWidth).toBe(72);
  });
});

describe("collaboration browser entry contract", () => {
  it("opens the canonical editor rather than the non-editor Studio home", () => {
    expect(STUDIO_DRAFT_CANVAS_PATHNAME).toBe("/studio/canvas");
    expect(resolveStudioRoute({ pathname: STUDIO_DRAFT_CANVAS_PATHNAME })).toMatchObject({ kind: "editor" });
    expect(resolveStudioRoute({ pathname: "/studio" })).toMatchObject({ kind: "invalid" });
    expect(source).toContain("pageA.goto(`${origin}${STUDIO_DRAFT_CANVAS_PATHNAME}`");
    expect(source).toContain("fetch(`${origin}${STUDIO_DRAFT_CANVAS_PATHNAME}`)");
    expect(source).not.toContain("pageA.goto(`${origin}/studio`,");
  });

  it("keeps duplicate-tab identity isolation and bidirectional pixel convergence mandatory", () => {
    expect(source).toContain("Date.now() + 30_000");
    expect(source).toContain("canvas surface unavailable after 30 seconds at ${page.url()}");
    expect(source).not.toContain('canvas.waitFor({ state: "visible", timeout: 1 })');
    expect(source).toContain('context.waitForEvent("page")');
    expect(source).toContain('window.open(url, "_blank")');
    expect(source).not.toContain("pageB.goto(roomUrl");
    expect(source).toContain('"duplicated tab reused the source client instance id"');
    expect(source).toContain("\"duplicated tab retained the source tab's room-owner receipt\"");
    expect(source).toContain("pageC.goto(roomUrl");
    expect(source).toContain('waitForCanvasChange(pageB, blankB, "A -> B remote stroke")');
    expect(source).toContain('waitForCanvasChange(pageA, beforeSecondA, "B -> A remote stroke")');
    expect(source).toContain("late joiner did not restore converged ink");
    expect(source).toContain(`page.locator('[data-studio-post-processing-scope=""]')`);
    expect(source).toContain("const screenshot = await page.screenshot({");
    expect(source).toContain("await page.bringToFront();");
    expect(source).toContain("fingerprintStudioCompositedPng");
    expect(source).not.toContain('querySelectorAll<HTMLCanvasElement>(".konvajs-content canvas")');
    expect(source).not.toContain("documentSurface.screenshot({");
  });

  it("혼자 있는 첫 탭에서 독을 기다리지 않고 두 탭이 입장한 뒤 양쪽 준비 상태를 확인한다", () => {
    const peerJoined = source.indexOf("await waitForCanvasSurface(pageB)");
    expect(peerJoined).toBeGreaterThan(0);
    for (const tab of ["A", "B"]) {
      expect(source.indexOf(`waitForDocumentLane(page${tab}, attached${tab}.diagnostics)`)).toBeGreaterThan(peerJoined);
    }
  });

  it("획을 플로팅 크롬이 아닌 실제 캔버스 띠에 그리고, 가린 경로는 캔버스 판정 전에 실패시킨다", () => {
    const stroke = source.slice(
      source.indexOf("async function strokePathObstructions("),
      source.indexOf("async function peerCount("),
    );
    expect(drawingCaptureSource).toContain("export async function drawableCanvasBand(");
    expect(drawingCaptureSource).toContain("hit instanceof HTMLCanvasElement");
    expect(stroke).toContain("hit instanceof HTMLCanvasElement");
    expect(stroke).toContain("const band = await drawableCanvasBand(");
    expect(stroke).toContain("const obstructions = await strokePathObstructions(page, path);");
    expect(stroke).toContain("does not reach the drawing canvas");
    expect(stroke).not.toContain("const y = bounds.y + bounds.height * verticalFraction;");
    expect(source).toContain("await parkStudioCollaborationCursors(page);");
    expect(drawingCaptureSource).toContain("await peer.mouse.move(x, band.top + 24)");
    expect(drawingCaptureSource).toContain("await peer.mouse.move(8, 8)");
  });

  it("acknowledges the current beta notice before collaboration input begins", () => {
    expect(source).toContain("STUDIO_BETA_NOTICE_STORAGE_KEY");
    expect(source).toContain("STUDIO_BETA_NOTICE_REVISION");
    expect(source).toContain("localStorage.setItem(betaStorageKey, betaRevision)");
    expect(source).toContain("await waitForStudioDrawingReady(page, { timeoutMs: 20_000 })");
    const drawingReadiness = readFileSync("scripts/lib/studio-drawing-readiness.ts", "utf8");
    expect(drawingReadiness).toContain("page.locator('[data-site-beta-notice=\"true\"]')");
  });

  it("문서 준비 helper로 늦은 안내를 닫고 보이는 dock의 허용 phase를 요구한다", () => {
    const readiness = source.slice(source.indexOf("async function waitForDocumentLane("),
      source.indexOf("async function enableBrushTool("));
    expect(readiness).toContain("await waitForStudioCollaborationDocumentLane(page, READY_PHASES)");
    expect(readiness).toContain("READY_PHASES.has(phase)");
    const earlyDismiss = source.slice(source.indexOf("async function dismissOverlays("),
      source.indexOf("async function waitForCanvasSurface("));
    expect(earlyDismiss).not.toContain("cinematicWelcome");
    const helper = readFileSync("scripts/lib/studio-collaboration-readiness.ts", "utf8");
    expect(helper).toContain('name: "시작 안내 닫기", exact: true');
    expect(helper).toContain("Date.now() + timeoutMs");
    expect(helper).toContain("await dock.isVisible() && !(await welcome.isVisible())");
  });

  it("captures the failed page location and screenshot for future navigation regressions", () => {
    expect(source).toContain("failure-tab-${index}.png");
    expect(source).toContain("url: page.url()");
    expect(source).toContain('report.status = "FAIL"');
  });

  it("declares its fixture boundary before navigation and never assumes an unmounted panel is local", () => {
    const configured = source.indexOf("await installStudioCollaborationPreviewSession(context, ownedOrigin)");
    expect(configured).toBeGreaterThan(0);
    expect(configured).toBeLessThan(source.indexOf("await attachPage(context, \"A\")"));
    expect(source).toContain("report.sessionBoundary");
    expect(source).not.toContain("uses the same-origin collaboration fallback");
    expect(source).not.toContain("ensureLocalPreviewTransport");
  });
});

describe("static preview signed-out session boundary", () => {
  it("never intercepts a caller-supplied live server", async () => {
    const route = vi.fn();
    expect(await installStudioCollaborationPreviewSession({ route }, "")).toBe("live-session-endpoint");
    expect(route).not.toHaveBeenCalled();
  });

  it.each([
    "https://www.toonstudio.cloud",
    "http://example.com:4173",
    "http://user:password@127.0.0.1:4173",
    "http://127.0.0.1:4173/api",
    "http://127.0.0.1:4173?override=1",
    "http://127.0.0.1:4173#override",
  ])("rejects an unowned fixture scope: %s", (origin) => {
    expect(() => studioOwnedPreviewSessionEndpoint(origin)).toThrow();
  });

  it("stubs only a GET signed-out session, leaving tickets, rooms, storage and other origins real", async () => {
    let matches: ((url: URL) => boolean) | null = null;
    let respond: ((route: Route) => Promise<void>) | null = null;
    const route = vi.fn(async (matcher: unknown, handler: unknown) => {
      matches = matcher as (url: URL) => boolean;
      respond = handler as (route: Route) => Promise<void>;
      return { dispose: async () => undefined, [Symbol.asyncDispose]: async () => undefined };
    });
    expect(await installStudioCollaborationPreviewSession({ route }, "http://127.0.0.1:4173"))
      .toBe("static-preview-signed-out-session-fixture");
    expect(route).toHaveBeenCalledTimes(1);
    const match = matches as unknown as (url: URL) => boolean;
    const handle = respond as unknown as (route: Route) => Promise<void>;
    expect(match(new URL("http://127.0.0.1:4173/api/auth/session"))).toBe(true);
    for (const url of [
      "https://www.toonstudio.cloud/api/auth/session",
      "http://127.0.0.1:9999/api/auth/session",
      "http://127.0.0.1:4173/api/creator/studio-live/auth-ticket",
      "http://127.0.0.1:4173/api/studio-realtime/tickets",
      "http://127.0.0.1:4173/api/creator/works/room",
      "http://127.0.0.1:4173/studio-live",
    ]) expect(match(new URL(url)), url).toBe(false);

    const fulfill = vi.fn(), passthrough = vi.fn();
    await handle({ request: () => ({ method: () => "GET" }), fulfill, continue: passthrough } as unknown as Route);
    expect(fulfill).toHaveBeenCalledWith({
      status: 200,
      contentType: "application/json",
      headers: { "Cache-Control": "no-store" },
      body: '{"authenticated":false,"user":null}',
    });
    expect(passthrough).not.toHaveBeenCalled();
    fulfill.mockClear();
    await handle({ request: () => ({ method: () => "POST" }), fulfill, continue: passthrough } as unknown as Route);
    expect(fulfill).not.toHaveBeenCalled();
    expect(passthrough).toHaveBeenCalledTimes(1);
  });
});
