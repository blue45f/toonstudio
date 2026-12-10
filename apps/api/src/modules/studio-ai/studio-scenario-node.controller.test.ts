import { randomBytes } from "node:crypto";

import { Module, type INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { parseScenarioToNodeGraph } from "@toonstudio/contracts/scenario-node-pipeline";
import { TOONSPECTRUM_CSRF_HEADER, TOONSPECTRUM_CSRF_HEADER_VALUE } from "@toonstudio/contracts/security/csrf";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createCsrfProtectionMiddleware } from "../../csrf-middleware";
import { AUTH_SESSION_COOKIE_NAME } from "../../session-cookie";
import { sessionAuth } from "../../session-middleware";
import { signSession } from "../../server/session";
import { isSessionAllowed } from "../../server/user-lifecycle";
import { StudioScenarioNodeController } from "./studio-scenario-node.controller";
import { StudioScenarioNodeService } from "./studio-scenario-node.service";

vi.mock("../../server/user-lifecycle", () => ({ isSessionAllowed: vi.fn() }));
const service = {
  listProjects: vi.fn(async (userId: string) => ({ owner: userId, projects: [] })),
  getProject: vi.fn(async (userId: string, projectId: string) => ({ owner: userId, projectId })),
  saveProject: vi.fn(async (userId: string, projectId: string, body: unknown) => ({ owner: userId, projectId, body })),
  parseScenario: vi.fn(async (userId: string, body: unknown) => ({ owner: userId, body })),
  manageDirectorShotRetake: vi.fn(async (userId: string, body: unknown) => ({ owner: userId, body })),
  uploadComfyInputImage: vi.fn(async (userId: string, body: unknown, _signal: AbortSignal) => ({ owner: userId, body, savedName: "guide_nonce.png" })),
  dispatchComfyContiWorkflow: vi.fn(async (userId: string, body: unknown, key: string, _signal: AbortSignal) => ({ owner: userId, body, key })),
};
@Module({ controllers: [StudioScenarioNodeController], providers: [{ provide: StudioScenarioNodeService, useValue: service }] })
class ScenarioHttpModule {}

const graph = () => parseScenarioToNodeGraph({ title: "원고", rawScenarioText: "S#1. 역\n주은: 함께 가자." });
describe("시나리오 실제 HTTP 서명 세션·입력 검증·취소 경계", () => {
  let app: INestApplication; let base: string;
  beforeAll(async () => {
    vi.stubEnv("AUTH_SESSION_SECRET", randomBytes(32).toString("hex"));
    app = await NestFactory.create(ScenarioHttpModule, { logger: false });
    app.use(sessionAuth); app.use(createCsrfProtectionMiddleware()); app.setGlobalPrefix("api");
    await app.listen(0, "127.0.0.1"); base = await app.getUrl();
  });
  beforeEach(() => { vi.clearAllMocks(); vi.mocked(isSessionAllowed).mockImplementation(async (userId) => userId === "owner"); });
  afterAll(async () => { await app?.close(); vi.unstubAllEnvs(); });
  it("미인증·평문 actor·위조 서명·철회 계정으로 원고 목록을 읽을 수 없다", async () => {
    const signed = signSession("owner");
    for (const token of [undefined, "owner", `${signed.slice(0, -1)}!`, signSession("revoked")]) {
      const response = await fetch(`${base}/api/studio-ai/scenario-node/projects`, { headers: token ? { "x-user-id": token } : {} });
      expect(response.status).toBe(401); await response.body?.cancel();
    }
    expect(service.listProjects).not.toHaveBeenCalled();
  });
  it("검증된 세션 actor와 no-store를 사용해 저장·조회한다", async () => {
    const input = graph(); const headers = { "x-user-id": signSession("owner"), "content-type": "application/json" };
    const saved = await fetch(`${base}/api/studio-ai/scenario-node/projects/${input.projectId}`, { method: "PUT", headers, body: JSON.stringify({ graph: input, expectedRevision: 0 }) });
    expect(saved.status).toBe(200); expect(saved.headers.get("cache-control")).toContain("no-store");
    expect(await saved.json()).toMatchObject({ owner: "owner", projectId: input.projectId, body: { expectedRevision: 0 } });
    const loaded = await fetch(`${base}/api/studio-ai/scenario-node/projects/${input.projectId}`, { headers });
    expect(await loaded.json()).toEqual({ owner: "owner", projectId: input.projectId });
    expect(service.getProject).toHaveBeenCalledWith("owner", input.projectId);
  });
  it("본문의 계정 필드·string revision·잘못된 graph를 서비스 전에 거절한다", async () => {
    const input = graph();
    for (const body of [{ graph: input, expectedRevision: 0, userId: "other" }, { graph: input, expectedRevision: "0" }, { graph: { scenes: [] }, expectedRevision: 0 }]) {
      const response = await fetch(`${base}/api/studio-ai/scenario-node/projects/${input.projectId}`, { method: "PUT", headers: { "x-user-id": signSession("owner"), "content-type": "application/json" }, body: JSON.stringify(body) });
      expect(response.status).toBe(400); await response.body?.cancel();
    }
    expect(service.saveProject).not.toHaveBeenCalled();
  });
  it("리테이크의 숫자 coercion·누락 action·미지원 enum을 허용하지 않는다", async () => {
    for (const fields of [{ action: "select", versionIndex: "not-a-number" }, { action: "select", versionIndex: null }, { action: "delete" }, { variationNoteKo: "no action" }]) {
      const response = await fetch(`${base}/api/studio-ai/scenario-node/retake`, { method: "POST", headers: { "x-user-id": signSession("owner"), "content-type": "application/json" }, body: JSON.stringify({ projectId: "project", expectedRevision: 1, shotId: "shot", ...fields }) });
      expect(response.status).toBe(400); await response.body?.cancel();
    }
    expect(service.manageDirectorShotRetake).not.toHaveBeenCalled();
  });
  it("쿠키 인증의 PUT은 CSRF 증명 없이는 저장하지 않는다", async () => {
    const input = graph(); const headers = { cookie: `${AUTH_SESSION_COOKIE_NAME}=${signSession("owner")}`, "content-type": "application/json" }; const body = JSON.stringify({ graph: input, expectedRevision: 0 });
    const denied = await fetch(`${base}/api/studio-ai/scenario-node/projects/${input.projectId}`, { method: "PUT", headers, body });
    expect(denied.status).toBe(403); await denied.body?.cancel(); expect(service.saveProject).not.toHaveBeenCalled();
    const allowed = await fetch(`${base}/api/studio-ai/scenario-node/projects/${input.projectId}`, { method: "PUT", headers: { ...headers, origin: base, [TOONSPECTRUM_CSRF_HEADER]: TOONSPECTRUM_CSRF_HEADER_VALUE }, body });
    expect(allowed.status).toBe(200); await allowed.body?.cancel();
  });
  it("이미지 업로드 실제 route에서 서명 세션·입력·쿠키 CSRF를 검증한다", async () => {
    const url = `${base}/api/studio-ai/scenario-node/upload-comfy-input`;
    const input = { projectId: "project", expectedRevision: 1, fileName: "guide.png", imageBase64: "AQID" };
    const jsonHeaders = { "content-type": "application/json" };
    const unauthenticated = await fetch(url, { method: "POST", headers: jsonHeaders, body: JSON.stringify(input) });
    expect(unauthenticated.status).toBe(401); await unauthenticated.body?.cancel();
    const cookieHeaders = { ...jsonHeaders, cookie: `${AUTH_SESSION_COOKIE_NAME}=${signSession("owner")}` };
    const denied = await fetch(url, { method: "POST", headers: cookieHeaders, body: JSON.stringify(input) });
    expect(denied.status).toBe(403); await denied.body?.cancel();
    for (const invalid of [
      { ...input, userId: "other" }, { ...input, fileName: "../guide.png" },
      { ...input, fileName: "folder" + String.fromCharCode(92) + "guide.png" },
      { ...input, fileName: "guide" + String.fromCharCode(0) + ".png" },
      { ...input, fileName: "guide" + String.fromCharCode(0x85) + ".png" },
      { ...input, imageBase64: "not image" }, { ...input, expectedRevision: "1" },
    ]) {
      const response = await fetch(url, { method: "POST", headers: { ...jsonHeaders, "x-user-id": signSession("owner") }, body: JSON.stringify(invalid) });
      expect(response.status).toBe(400); await response.body?.cancel();
    }
    expect(service.uploadComfyInputImage).not.toHaveBeenCalled();
    const allowed = await fetch(url, { method: "POST", headers: { ...cookieHeaders, origin: base, [TOONSPECTRUM_CSRF_HEADER]: TOONSPECTRUM_CSRF_HEADER_VALUE }, body: JSON.stringify(input) });
    expect(allowed.status).toBe(200); expect(allowed.headers.get("cache-control")).toContain("no-store");
    expect(await allowed.json()).toMatchObject({ owner: "owner", savedName: "guide_nonce.png" });
    expect(service.uploadComfyInputImage).toHaveBeenCalledWith("owner", input, expect.any(AbortSignal));
  });
  it("생성 중 연결을 끊으면 정확한 actor·멱등키와 함께 전달한 signal을 중단한다", async () => {
    let signal: AbortSignal | undefined;
    service.dispatchComfyContiWorkflow.mockImplementationOnce((userId, body, key, received) => { signal = received; return new Promise((resolve) => received.addEventListener("abort", () => resolve({ owner: userId, body, key }), { once: true })); });
    const controller = new AbortController(); const body = { projectId: "project", expectedRevision: 1, cutId: "cut" };
    const request = fetch(`${base}/api/studio-ai/scenario-node/dispatch-comfy`, { method: "POST", headers: { "x-user-id": signSession("owner"), "content-type": "application/json", "idempotency-key": "http-scenario-key" }, body: JSON.stringify(body), signal: controller.signal });
    await vi.waitFor(() => expect(service.dispatchComfyContiWorkflow).toHaveBeenCalledTimes(1));
    expect(service.dispatchComfyContiWorkflow).toHaveBeenCalledWith("owner", body, "http-scenario-key", expect.any(AbortSignal));
    controller.abort(); await expect(request).rejects.toMatchObject({ name: "AbortError" }); await vi.waitFor(() => expect(signal?.aborted).toBe(true));
  });
});
