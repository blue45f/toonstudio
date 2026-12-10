import { expect } from "@playwright/test";
import { BG3D_DIALOG, BG3D_VIEWPORT, openBg3dUiCamera, openBg3dUiEditor } from "./studio-bg3d-editor-ui-journey.mjs";
import { isBg3dComponentLowQualityRaster } from "./studio-bg3d-component-ui-contract.mjs";

/** 제품이 노출한 cap과 실제 WebGL drawing buffer를 함께 읽는다. 내부 상태를 변경하지 않는다. */
async function readQualityRaster(page) {
  return page.locator(BG3D_VIEWPORT).evaluate(viewport => {
    const canvas = viewport.querySelector("canvas");
    if (!(canvas instanceof HTMLCanvasElement)) throw new Error("저품질을 확인할 실제 canvas가 없어요.");
    const gl = canvas.getContext("webgl2");
    if (!gl) throw new Error("실제 WebGL2 context를 읽지 못했어요.");
    const bounds = canvas.getBoundingClientRect();
    return { recoveryQuality: viewport.getAttribute("data-bg3d-recovery-quality"),
      qualityDpr: Number(viewport.getAttribute("data-bg3d-quality-dpr")),
      adaptiveDprScale: Number(viewport.getAttribute("data-bg3d-adaptive-dpr-scale")),
      backend: "webgl2", contextLost: gl.isContextLost(), antialias: gl.getContextAttributes()?.antialias ?? null,
      cssWidth: bounds.width, cssHeight: bounds.height, canvasWidth: canvas.width, canvasHeight: canvas.height,
      drawingBufferWidth: gl.drawingBufferWidth, drawingBufferHeight: gl.drawingBufferHeight,
      widthRatio: canvas.width / bounds.width, heightRatio: canvas.height / bounds.height };
  });
}

async function observeQualityRaster(page, session, key, flush) {
  try {
    await expect.poll(async () => {
      session[key] = await readQualityRaster(page);
      return isBg3dComponentLowQualityRaster(session[key]);
    }, { timeout: 30_000, intervals: [100, 250, 500] }).toBe(true);
    return session[key];
  } finally { await flush(); }
}

/** default는 기존 journey를 그대로 사용한다. low는 두 실제 버튼을 누른 별도 증거를 요구한다. */
export async function openBg3dComponentDocument({ page, baseUrl, route, profile, role, record, flush }) {
  if (profile === "default") return openBg3dUiEditor(page, baseUrl, route);
  const session = { role, documentKey: null, precondition: null, actions: [], initialRaster: null, finalRaster: null };
  record.qualitySessions.push(session); await flush();
  await page.goto(new URL(route, baseUrl).href, { waitUntil: "domcontentloaded", timeout: 300_000 });
  const gate = page.getByTestId("bg3d-component-engine-precondition");
  await expect(gate).toHaveAttribute("data-status", /^(verified|failed)$/u, { timeout: 120_000 });
  session.precondition = {
    status: await gate.getAttribute("data-status"), store: await gate.getAttribute("data-store"),
    previous: await gate.getAttribute("data-previous"), readback: await gate.getAttribute("data-readback"),
  };
  session.documentKey = await gate.getAttribute("data-document-key"); await flush();
  if (session.precondition.status !== "verified" || session.precondition.store !== "sqlite-opfs" || session.precondition.readback !== "webgpu") {
    throw new Error(`실제 SQLite 엔진 preference 준비 실패: ${await gate.innerText()}`);
  }
  const dialog = page.locator(BG3D_DIALOG).filter({ visible: true });
  await dialog.waitFor({ state: "visible", timeout: 300_000 });
  const professional = dialog.getByRole("group", { name: "3D 편집 모드", exact: true })
    .getByRole("button", { name: /^정밀(?: 편집)?$/u }).filter({ visible: true });
  if (await professional.getAttribute("aria-pressed") !== "true") await professional.click();
  await expect(dialog).toHaveAttribute("data-studio-bg3d-experience", "pro");
  for (const testId of ["bg3d-engine-reopen-low-quality", "studio-bg3d-recovery-webgl2"]) {
    const control = dialog.getByTestId(testId).filter({ visible: true });
    await expect(control).toBeVisible({ timeout: 120_000 });
    const action = { testId, status: "started", startedAt: new Date().toISOString() };
    session.actions.push(action); await flush();
    await control.click(); action.status = "completed"; action.finishedAt = new Date().toISOString(); await flush();
    if (testId === "bg3d-engine-reopen-low-quality") {
      await expect(dialog.getByTestId("studio-bg3d-viewport")).toHaveAttribute("data-bg3d-recovery-quality", "low");
    }
  }
  await openBg3dUiCamera(dialog);
  await expect(dialog.getByTestId("studio-bg3d-engine-preference-webgl2")).toHaveAttribute("aria-pressed", "true");
  await expect(dialog.getByTestId("studio-bg3d-engine-active-backend")).toHaveText(/WebGL2 사용 중/u, { timeout: 120_000 });
  await expect(dialog.locator(`${BG3D_VIEWPORT} canvas`).first()).toBeVisible({ timeout: 120_000 });
  const cuts = dialog.getByTestId("scene3d-cut-panel").filter({ visible: true });
  if (await cuts.count() && await cuts.getAttribute("open") !== null) await cuts.locator(":scope > summary").click();
  await observeQualityRaster(page, session, "initialRaster", flush);
  return dialog;
}

export async function verifyBg3dComponentFinalQuality({ page, role, record, flush }) {
  const session = record.qualitySessions.find(entry => entry.role === role);
  if (!session) throw new Error("해당 페이지에서 실제 저품질 버튼을 선택한 기록이 없어요.");
  return observeQualityRaster(page, session, "finalRaster", flush);
}
