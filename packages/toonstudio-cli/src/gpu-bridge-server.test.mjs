import http from "node:http";

import { afterEach, describe, expect, it } from "vitest";

import {
  assertLoopbackOllamaBaseUrl,
  detectLocalGpu,
  isAllowedBridgeOrigin,
  probeLocalOllama,
  startGpuBridgeServer,
} from "./commands/gpu-bridge-server.mjs";
import { runCli } from "./index.mjs";

const activeClosers = [];

afterEach(async () => {
  while (activeClosers.length > 0) {
    const close = activeClosers.pop();
    await close();
  }
});

async function startMockOllamaServer(handler) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const close = () => new Promise((resolve) => {
    server.closeIdleConnections?.();
    server.close(() => resolve());
  });
  activeClosers.push(close);
  return { baseUrl, close };
}

async function execCli(argv, options = {}) {
  let stdout = "";
  let stderr = "";
  const exitCode = await runCli(argv, {
    ...options,
    stdout: (chunk) => {
      stdout += chunk;
    },
    stderr: (chunk) => {
      stderr += chunk;
    },
  });
  return { exitCode, stdout, stderr };
}

describe("local GPU & Ollama discovery", () => {
  it("parses NVIDIA nvidia-smi, macOS system_profiler, and falls back to CPU cleanly", () => {
    const nvidia = detectLocalGpu({
      platform: "linux",
      arch: "x64",
      execFileSyncImpl: () => "NVIDIA GeForce RTX 4090, 24564 MiB\n",
    });
    expect(nvidia.detected).toBe(true);
    expect(nvidia.source).toBe("nvidia-smi");
    expect(nvidia.vendor).toBe("nvidia");
    expect(nvidia.name).toBe("NVIDIA GeForce RTX 4090");
    expect(nvidia.vramMb).toBe(24564);

    const mac = detectLocalGpu({
      platform: "darwin",
      arch: "arm64",
      totalMemoryGb: 64,
      execFileSyncImpl: () => [
        "Graphics/Displays:",
        "    Apple M2 Max:",
        "      Chipset Model: Apple M2 Max",
        "      Total Number of Cores: 30",
        "      Vendor: Apple (0x106b)",
      ].join("\n"),
    });
    expect(mac.detected).toBe(true);
    expect(mac.source).toBe("system_profiler");
    expect(mac.vendor).toBe("apple");
    expect(mac.name).toBe("Apple M2 Max");
    expect(mac.gpuCores).toBe(30);
    expect(mac.unifiedMemoryGb).toBe(64);
    expect(mac.vramMb).toBeNull();

    const fallback = detectLocalGpu({
      platform: "linux",
      arch: "x64",
      execFileSyncImpl: () => {
        throw new Error("ENOENT");
      },
    });
    expect(fallback.detected).toBe(false);
    expect(fallback.source).toBe("cpu-fallback");
    expect(fallback.vendor).toBe("cpu");
  });

  it("probes local Ollama /api/tags, lists installed models, handles offline & timeout, and blocks non-loopback SSRF", async () => {
    const mockOllama = await startMockOllamaServer((req, res) => {
      if (req.url === "/api/tags") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({
          models: [
            { name: "llama3.2:latest", size: 2_048 * 1024 * 1024, details: { family: "llama", parameter_size: "3B" } },
            { name: "qwen2.5:7b", size: 4_700 * 1024 * 1024, details: { family: "qwen2", parameter_size: "7B" } },
            { name: "gemma2:9b", size: 5_400 * 1024 * 1024, details: { family: "gemma2", parameter_size: "9B" } },
          ],
        }));
        return;
      }
      res.writeHead(404);
      res.end();
    });

    const okResult = await probeLocalOllama({ baseUrl: mockOllama.baseUrl });
    expect(okResult.reachable).toBe(true);
    expect(okResult.modelNames).toEqual(["llama3.2:latest", "qwen2.5:7b", "gemma2:9b"]);
    expect(okResult.models[0]).toMatchObject({
      name: "llama3.2:latest",
      sizeMb: 2048,
      family: "llama",
      parameterSize: "3B",
    });

    const offline = await probeLocalOllama({
      baseUrl: "http://127.0.0.1:1",
      timeoutMs: 300,
    });
    expect(offline.reachable).toBe(false);
    expect(offline.models).toEqual([]);

    const slowServer = await startMockOllamaServer((_req, res) => {
      const timer = setTimeout(() => {
        if (!res.writableEnded) {
          res.writeHead(200);
          res.end("{}");
        }
      }, 400);
      res.on("close", () => clearTimeout(timer));
    });
    const timedOut = await probeLocalOllama({ baseUrl: slowServer.baseUrl, timeoutMs: 50 });
    expect(timedOut.reachable).toBe(false);
    expect(timedOut.error).toContain("시간 초과");

    expect(() => assertLoopbackOllamaBaseUrl("https://evil.example.com")).toThrow();
    expect(() => assertLoopbackOllamaBaseUrl("http://169.254.169.254")).toThrow();
    expect(() => assertLoopbackOllamaBaseUrl("http://127.0.0.1:11434/extra")).toThrow();
  });
});

describe("loopback GPU · Ollama bridge server security & real HTTP proxy", () => {
  it("enforces strict CORS origin allowlist and refuses non-loopback host binding", async () => {
    expect(isAllowedBridgeOrigin("https://www.toonstudio.cloud")).toBe(true);
    // 기본값은 프로덕션 도메인만 허용하고 개발 Origin은 --allow-dev-origins 명시 시에만 허용
    expect(isAllowedBridgeOrigin("http://localhost:5173")).toBe(false);
    expect(isAllowedBridgeOrigin("http://127.0.0.1:4173")).toBe(false);
    expect(isAllowedBridgeOrigin("http://localhost:5173", { allowDevOrigins: true })).toBe(true);
    expect(isAllowedBridgeOrigin("http://127.0.0.1:4173", { allowDevOrigins: true })).toBe(true);
    expect(isAllowedBridgeOrigin("https://evil.example.com")).toBe(false);
    expect(isAllowedBridgeOrigin("http://localhost.evil.com", { allowDevOrigins: true })).toBe(false);
    expect(isAllowedBridgeOrigin("https://www.toonstudio.cloud.evil.com")).toBe(false);
    expect(isAllowedBridgeOrigin("http://www.toonstudio.cloud")).toBe(false);
    expect(isAllowedBridgeOrigin("null")).toBe(false);

    await expect(
      startGpuBridgeServer({ host: "0.0.0.0", port: 0, pairingCode: "TS-ABCD-2345" }),
    ).rejects.toThrow(/127\.0\.0\.1/u);
    await expect(
      startGpuBridgeServer({
        port: 0,
        pairingCode: "TS-ABCD-2345",
        ollamaBaseUrl: "https://external.example.com",
      }),
    ).rejects.toThrow(/127\.0\.0\.1/u);
  });

  it("serves /v1/bridge/health without leaking pairToken and proxies JSON + streaming /v1/bridge/ollama/chat with strict token auth", async () => {
    let lastForwardedBody = null;
    const mockOllama = await startMockOllamaServer(async (req, res) => {
      if (req.method === "GET" && req.url === "/api/tags") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ models: [{ name: "qwen2.5:7b", size: 4_500_000_000 }] }));
        return;
      }
      if (req.method === "POST" && req.url === "/api/chat") {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        lastForwardedBody = body;

        if (body.stream === true) {
          res.writeHead(200, { "Content-Type": "application/x-ndjson" });
          res.write(`${JSON.stringify({ message: { role: "assistant", content: "첫 컷 " }, done: false })}\n`);
          res.write(`${JSON.stringify({ message: { role: "assistant", content: "대사 초안" }, done: true })}\n`);
          res.end();
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({
          model: body.model,
          message: { role: "assistant", content: "로컬 모델 응답 완료" },
          done: true,
        }));
        return;
      }
      res.writeHead(404);
      res.end();
    });

    const bridge = await startGpuBridgeServer({
      port: 0,
      pairingCode: "TS-WXYZ-7892",
      ollamaBaseUrl: mockOllama.baseUrl,
      allowDevOrigins: true,
      gpuDetector: () => ({
        detected: true,
        source: "nvidia-smi",
        vendor: "nvidia",
        name: "NVIDIA RTX 4080",
        vramMb: 16384,
        gpuCores: null,
        unifiedMemoryGb: null,
        gpus: [{ name: "NVIDIA RTX 4080", vramMb: 16384, vendor: "nvidia", gpuCores: null }],
      }),
    });
    activeClosers.push(bridge.close);

    // 1. Disallowed origin gets 403 without ACAO header
    const evilHealth = await fetch(`${bridge.baseUrl}/v1/bridge/health`, {
      headers: { Origin: "https://evil.example.com" },
    });
    expect(evilHealth.status).toBe(403);
    expect(evilHealth.headers.get("access-control-allow-origin")).toBeNull();

    // 2. Allowed origin preflight succeeds with Private Network Access header
    const preflight = await fetch(`${bridge.baseUrl}/v1/bridge/ollama/chat`, {
      method: "OPTIONS",
      headers: {
        Origin: "https://www.toonstudio.cloud",
        "Access-Control-Request-Private-Network": "true",
      },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-origin")).toBe("https://www.toonstudio.cloud");
    expect(preflight.headers.get("access-control-allow-private-network")).toBe("true");

    // 3a. Unauthenticated health endpoint hides pairingCode and installed model inventory (fingerprinting prevention)
    const unauthHealthRes = await fetch(`${bridge.baseUrl}/v1/bridge/health`, {
      headers: { Origin: "https://www.toonstudio.cloud" },
    });
    expect(unauthHealthRes.status).toBe(200);
    const unauthHealthText = await unauthHealthRes.text();
    expect(unauthHealthText).not.toContain(bridge.pairToken);
    expect(unauthHealthText).not.toContain("TS-WXYZ-7892");
    expect(unauthHealthText).not.toContain("qwen2.5:7b");
    const unauthHealth = JSON.parse(unauthHealthText);
    expect(unauthHealth).toMatchObject({
      ok: true,
      requiresAuth: true,
      zeroCost: true,
      gpuSummary: { detected: true, vendor: "nvidia" },
    });

    // 3b. Authenticated health endpoint returns pairingCode, GPU, Ollama models and NEVER leaks pairToken
    const healthRes = await fetch(`${bridge.baseUrl}/v1/bridge/health`, {
      headers: {
        Origin: "https://www.toonstudio.cloud",
        "X-ToonStudio-Pair-Token": bridge.pairToken,
      },
    });
    expect(healthRes.status).toBe(200);
    const healthText = await healthRes.text();
    expect(healthText).not.toContain(bridge.pairToken);
    const health = JSON.parse(healthText);
    expect(health).toMatchObject({
      ok: true,
      requiresAuth: false,
      tokenVerified: true,
      pairingCode: "TS-WXYZ-7892",
      zeroCost: true,
      gpu: { name: "NVIDIA RTX 4080", vramMb: 16384 },
      ollama: { reachable: true, modelNames: ["qwen2.5:7b"] },
    });

    // 4. Chat rejects missing or wrong X-ToonStudio-Pair-Token
    const unauth = await fetch(`${bridge.baseUrl}/v1/bridge/ollama/chat`, {
      method: "POST",
      headers: {
        Origin: "http://localhost:5173",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ model: "qwen2.5:7b", messages: [{ role: "user", content: "안녕" }] }),
    });
    expect(unauth.status).toBe(401);

    const wrongToken = await fetch(`${bridge.baseUrl}/v1/bridge/ollama/chat`, {
      method: "POST",
      headers: {
        Origin: "http://localhost:5173",
        "Content-Type": "application/json",
        "X-ToonStudio-Pair-Token": "wrong-token",
      },
      body: JSON.stringify({ model: "qwen2.5:7b", messages: [{ role: "user", content: "안녕" }] }),
    });
    expect(wrongToken.status).toBe(401);

    // 5. Valid token proxies JSON response and strips injected SSRF URL fields
    const chatRes = await fetch(`${bridge.baseUrl}/v1/bridge/ollama/chat`, {
      method: "POST",
      headers: {
        Origin: "https://www.toonstudio.cloud",
        "Content-Type": "application/json",
        "X-ToonStudio-Pair-Token": bridge.pairToken,
      },
      body: JSON.stringify({
        model: "qwen2.5:7b",
        stream: false,
        messages: [{ role: "user", content: "1컷 대사 다듬어줘" }],
        targetUrl: "http://169.254.169.254/latest/meta-data",
      }),
    });
    expect(chatRes.status).toBe(200);
    const chatJson = await chatRes.json();
    expect(chatJson.message.content).toBe("로컬 모델 응답 완료");
    expect(lastForwardedBody).not.toHaveProperty("targetUrl");

    // 6. Streaming NDJSON passthrough works cleanly
    const streamRes = await fetch(`${bridge.baseUrl}/v1/bridge/ollama/chat`, {
      method: "POST",
      headers: {
        Origin: "http://127.0.0.1:5173",
        "Content-Type": "application/json",
        "X-ToonStudio-Pair-Token": bridge.pairToken,
      },
      body: JSON.stringify({
        model: "qwen2.5:7b",
        stream: true,
        messages: [{ role: "user", content: "스트리밍 테스트" }],
      }),
    });
    expect(streamRes.status).toBe(200);
    expect(streamRes.headers.get("content-type")).toContain("application/x-ndjson");
    const ndjsonLines = (await streamRes.text()).trim().split("\n").map((line) => JSON.parse(line));
    expect(ndjsonLines.map((chunk) => chunk.message.content).join("")).toBe("첫 컷 대사 초안");
  });

  it("supports CLI `gpu-pair --check-ollama` and `gpu-pair --serve --port 0` with clean shutdown", async () => {
    const mockOllama = await startMockOllamaServer((req, res) => {
      if (req.url === "/api/tags") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ models: [{ name: "llama3.2:latest", size: 2_000_000_000 }] }));
        return;
      }
      res.writeHead(404);
      res.end();
    });

    const checkOk = await execCli(["gpu-pair", "--check-ollama", "--json"], {
      ollamaBaseUrl: mockOllama.baseUrl,
    });
    expect(checkOk.exitCode).toBe(0);
    const checkPayload = JSON.parse(checkOk.stdout);
    expect(checkPayload.ok).toBe(true);
    expect(checkPayload.ollama.modelNames).toEqual(["llama3.2:latest"]);

    const checkOffline = await execCli(["gpu-pair", "--check-ollama", "--json"], {
      ollamaProber: async () => ({
        reachable: false,
        endpoint: "http://127.0.0.1:11434",
        models: [],
        modelNames: [],
        error: "미실행",
      }),
    });
    expect(checkOffline.exitCode).toBe(1);
    expect(JSON.parse(checkOffline.stdout).ok).toBe(false);

    let stopServe;
    const serveStopPromise = new Promise((resolve) => {
      stopServe = resolve;
    });
    let verifiedHealth = null;
    const serveRes = await execCli(["gpu-pair", "--serve", "--port", "0", "--json"], {
      ollamaBaseUrl: mockOllama.baseUrl,
      serveStopPromise,
      onServerStarted: async (bridge) => {
        const res = await fetch(`${bridge.baseUrl}/v1/bridge/health`, {
          headers: {
            Origin: "https://www.toonstudio.cloud",
            "X-ToonStudio-Pair-Token": bridge.pairToken,
          },
        });
        verifiedHealth = await res.json();
        stopServe();
      },
    });
    expect(serveRes.exitCode).toBe(0);
    expect(verifiedHealth).toMatchObject({
      ok: true,
      zeroCost: true,
      tokenVerified: true,
      ollama: { reachable: true, modelNames: ["llama3.2:latest"] },
    });
    const startupJson = JSON.parse(serveRes.stdout);
    expect(startupJson.host).toBe("127.0.0.1");
    expect(startupJson.zeroCost).toBe(true);
  });
});
