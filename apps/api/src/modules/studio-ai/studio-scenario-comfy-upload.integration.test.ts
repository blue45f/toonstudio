// @vitest-environment node
import { once } from "node:events";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

import { afterEach, describe, expect, it } from "vitest";

import { StudioScenarioRuntimeGateway } from "./studio-scenario-runtime-gateway";
import { fetchScenarioRuntime } from "./studio-scenario-runtime-network";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEUlEQVR4nGP4z8DwH4QZYAwAR8oH+WdZbrcAAAAASUVORK5CYII=", "base64");
const servers: Server[] = [];
async function server(handler: (req: IncomingMessage, res: ServerResponse) => void) {
  const instance = createServer(handler); servers.push(instance);
  instance.listen(0, "127.0.0.1"); await once(instance, "listening");
  const address = instance.address();
  if (!address || typeof address === "string") throw new Error("테스트 서버 주소가 없어요.");
  return `http://127.0.0.1:${address.port}`;
}
const runtimeEnv = (url: string) => ({ NODE_ENV: "test", STUDIO_ALLOW_LOCAL_INFERENCE: "true", STUDIO_COMFYUI_API_URL: url });
afterEach(async () => {
  for (const instance of servers.splice(0)) {
    const closed = new Promise<void>((resolve, reject) => instance.close((error) => error ? reject(error) : resolve()));
    instance.closeAllConnections(); await closed;
  }
});

describe("Comfy 이미지 업로드의 실제 HTTP 전송", () => {
  it("기본 전송기로 보낸 multipart의 바이트·파일명·유형과 제공자 영수증이 일치한다", async () => {
    let uploaded: { url?: string; contentType?: string; body?: Buffer } = {};
    const origin = await server((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", () => {
        uploaded = { url: req.url, contentType: req.headers["content-type"], body: Buffer.concat(chunks) };
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ name: "guide_proof.png", subfolder: "", type: "input" }));
      });
    });
    const gateway = new StudioScenarioRuntimeGateway();
    const receipt = await gateway.uploadComfyInputImage({ bytes: PNG, rawFileName: "guide.png", uniqueTag: "proof" }, runtimeEnv(origin));
    expect(receipt).toEqual({ savedName: "guide_proof.png", mime: "image/png", width: 2, height: 2, origin });
    expect(uploaded.url).toBe("/upload/image");
    expect(uploaded.contentType).toMatch(/^multipart\/form-data; boundary=/u);
    if (!uploaded.body || !uploaded.contentType) throw new Error("업로드 본문이 없어요.");
    const form = await new Response(new Uint8Array(uploaded.body), { headers: { "Content-Type": uploaded.contentType } }).formData();
    const file = form.get("image");
    if (!(file instanceof File)) throw new Error("이미지 파일이 없어요.");
    expect(file.name).toBe("guide_proof.png"); expect(file.type).toBe("image/png");
    expect(Buffer.from(await file.arrayBuffer())).toEqual(PNG);
    expect(form.get("type")).toBe("input"); expect(form.get("overwrite")).toBe("false");
  });
  it("multipart가 제출돼도 리다이렉트의 다음 목적지로 파일을 보내지 않는다", async () => {
    let redirected = 0; let uploads = 0;
    const destination = await server((_req, res) => { redirected += 1; res.end("{}"); });
    const origin = await server((_req, res) => { uploads += 1; res.writeHead(302, { Location: destination }); res.end(); });
    const form = new FormData(); form.set("image", new Blob([PNG], { type: "image/png" }), "guide.png");
    await expect(fetchScenarioRuntime(`${origin}/upload/image`, { method: "POST", body: form })).rejects.toThrow("http-rejected");
    expect(uploads).toBe(1); expect(redirected).toBe(0);
  });
  it("업로드 응답을 기다리는 중 취소하면 실제 HTTP 요청도 끝난다", async () => {
    let submitted: (() => void) | undefined;
    const received = new Promise<void>((resolve) => { submitted = resolve; });
    const origin = await server((req) => { req.resume(); req.once("end", () => submitted?.()); });
    const controller = new AbortController(); const gateway = new StudioScenarioRuntimeGateway();
    const request = gateway.uploadComfyInputImage({ bytes: PNG, rawFileName: "guide.png" }, runtimeEnv(origin), controller.signal);
    const rejected = expect(request).rejects.toMatchObject({ name: "AbortError" });
    await received; controller.abort(); await rejected;
  });
  it("실제 제공자의 실패와 잘못된 JSON을 재시도 가능한 서비스 오류로 전달한다", async () => {
    for (const mode of ["http", "json"] as const) {
      const origin = await server((req, res) => {
        req.resume(); req.once("end", () => { res.statusCode = mode === "http" ? 503 : 200; res.end("invalid-json"); });
      });
      const gateway = new StudioScenarioRuntimeGateway();
      await expect(gateway.uploadComfyInputImage({ bytes: PNG, rawFileName: "guide.png" }, runtimeEnv(origin))).rejects.toMatchObject({ status: 503 });
    }
  });
  it("JSON은 기존 2MiB, multipart는 래스터 16MB 상한을 넘으면 전송하지 않는다", async () => {
    let calls = 0;
    const origin = await server((_req, res) => { calls += 1; res.end("{}"); });
    await expect(fetchScenarioRuntime(`${origin}/prompt`, { method: "POST", body: "x".repeat(2 * 1024 * 1024 + 1) })).rejects.toThrow("request-too-large");
    const form = new FormData(); form.set("image", new Blob([new Uint8Array(16_000_001)]), "guide.png");
    await expect(fetchScenarioRuntime(`${origin}/upload/image`, { method: "POST", body: form })).rejects.toThrow("request-too-large");
    expect(calls).toBe(0);
  });
});
