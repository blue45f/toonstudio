import { EventEmitter } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";

import { describe, expect, it, onTestFinished, vi } from "vitest";

import {
  executeVarco3dCli, VARCO3D_DEFAULT_MCP_URL, VARCO3D_MCP_FLOW_TOOLS,
  VARCO3D_CLAUDE_APP_CONNECTOR_GUIDE,
} from "./varco3d-cli.mts";

function createTempDir() {
  const dir = mkdtempSync(join(tmpdir(), "model-connector-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const args = ["mcp-status", "--target", "codex"];
const privateText = "비공개_응답_표식";
const available = {
  name: "varco-3d",
  authStatus: "oAuth",
  httpOrigin: "https://3d.varco.ai",
  tools: {
    list_flow_sessions: { name: "list_flow_sessions", description: privateText },
    [privateText]: { name: privateText },
  },
};

class FakeCodex extends EventEmitter {
  readonly stdin = new PassThrough();
  readonly stdout = new PassThrough();
  readonly requests: unknown[] = [];
  readonly signals: NodeJS.Signals[] = [];
  readonly start = vi.fn(() => this);
  ignoreTermination = false;

  constructor() {
    super();
    this.stdin.setEncoding("utf8").on("data", (line: string) => this.requests.push(JSON.parse(line)));
  }

  kill(signal: NodeJS.Signals) {
    this.signals.push(signal);
    if (!this.ignoreTermination || signal === "SIGKILL") this.emit("close");
    return true;
  }

  reply(message: object) {
    this.stdout.write(JSON.stringify(message) + "\n");
  }

  inspect(data: unknown[]) {
    const result = executeVarco3dCli(args, { spawnCodex: this.start });
    this.reply({ id: 1, result: {} });
    this.reply({ id: 2, result: { data } });
    return result;
  }
}

describe("VARCO MCP의 Codex 연결 확인", () => {
  it("초기화 후 지정한 서버의 도구 목록만 조회하고 나머지 응답과 알림은 공개하지 않는다", async () => {
    const client = new FakeCodex();
    const check = executeVarco3dCli(args, { spawnCodex: client.start });
    expect(client.start).toHaveBeenCalledWith("codex", ["app-server", "--listen", "stdio://"]);
    expect(client.requests).toHaveLength(1);
    client.reply({ method: "알림", params: { text: privateText } });
    client.reply({ id: 2, result: { data: [] } });
    client.reply({ id: 1, result: { userAgent: privateText } });
    expect(client.requests).toEqual([
      {
        id: 1, method: "initialize",
        params: {
          clientInfo: { name: "toonstudio", version: expect.any(String) },
          capabilities: { experimentalApi: true, explicitGatewayOauth: true },
        },
      },
      { method: "initialized" },
      { id: 2, method: "mcpServerStatus/list", params: { serverName: "varco-3d", detail: "toolsAndAuthOnly" } },
    ]);
    const data = [{ name: privateText, tools: {} }, { ...available, runtimeStatus: null }];
    const response = Buffer.from(JSON.stringify({ id: 2, result: { data } }) + "\r\n");
    const split = response.indexOf(privateText) + 1;
    client.stdout.write(response.subarray(0, split));
    client.stdout.write(response.subarray(split));
    expect(await check).toEqual({
      exitCode: 0,
      output: {
        target: "codex", serverName: "varco-3d", authStatus: "oAuth", toolCount: 2,
        requiredTool: "list_flow_sessions", available: true,
      },
    });
    expect(client.requests).toHaveLength(3);
    expect(client.stdin.writableEnded).toBe(true);
    expect(client.stdout.destroyed).toBe(true);
    expect(client.signals).toEqual(["SIGTERM"]);
  });

  it.each([
    [{ content: [], structuredContent: { sessions: [{ flowId: privateText, name: privateText }] } }, 1],
    [{ content: [{ type: "text", text: JSON.stringify({ flows: [] }) }] }, 0],
    [{ content: [{ type: "text", text: privateText }] }, undefined],
  ] as const)("작업 목록을 요청할 때만 읽기 전용 세션에서 개수를 집계한다", async (response, expectedCount) => {
    const client = new FakeCodex();
    const result = executeVarco3dCli([...args, "--sessions"], { spawnCodex: client.start });
    client.reply({ id: 1, result: {} });
    client.reply({ id: 2, result: { data: [available] } });
    client.reply({ id: 3, result: { thread: { id: privateText } } });
    client.reply({ id: 4, result: response });
    expect(client.requests.slice(3)).toEqual([
      { id: 3, method: "thread/start", params: { ephemeral: true, approvalPolicy: "never", sandbox: "read-only" } },
      { id: 4, method: "mcpServer/tool/call", params: {
        threadId: privateText, server: available.name, tool: "list_flow_sessions", arguments: {},
      } },
    ]);
    const summary = await result;
    expect(summary).toMatchObject({ exitCode: 0, output: { available: true, sessionsRead: true } });
    expect(summary.output.sessionCount).toBe(expectedCount);
    expect(JSON.stringify(summary)).not.toContain(privateText);
  });

  it("연결 이전에는 세션을 조회하지 않고 원격 오류 원문을 숨긴다", async () => {
    const client = new FakeCodex();
    const check = executeVarco3dCli([...args, "--sessions"], { spawnCodex: client.start });
    client.reply({ id: 1, result: {} });
    client.reply({ id: 2, result: { data: [{ ...available, authStatus: "notLoggedIn" }] } });
    expect((await check).output.reason).toBe("login");
    expect(client.requests).toHaveLength(3);

    const connected = new FakeCodex();
    const failed = executeVarco3dCli([...args, "--sessions"], { spawnCodex: connected.start });
    connected.reply({ id: 1, result: {} });
    connected.reply({ id: 2, result: { data: [available] } });
    connected.reply({ id: 3, result: { thread: { id: privateText } } });
    connected.reply({ id: 4, result: { isError: true, content: [{ type: "text", text: privateText }] } });
    const summary = await failed;
    expect(summary).toMatchObject({ exitCode: 1, output: { reason: "sessions" } });
    expect(JSON.stringify(summary)).not.toContain(privateText);
  });

  it("명시한 클라이언트만 허용하고 사전 확인에서는 도구를 실행하지 않는다", async () => {
    const client = new FakeCodex();
    const plan = await executeVarco3dCli([...args, "--sessions", "--dry-run"], { spawnCodex: client.start });
    expect(plan.output.readOnlyTool).toBe("list_flow_sessions");
    await expect(executeVarco3dCli(["mcp-status", "--sessions"], { spawnCodex: client.start })).rejects.toThrow("--target");
    expect(client.start).not.toHaveBeenCalled();
  });

  it("미로그인과 빈 목록을 구분하고 Codex 등록 및 로그인 명령만 안내한다", async () => {
    const client = new FakeCodex();
    const result = await client.inspect([{ name: "varco-3d", authStatus: "notLoggedIn", tools: {} }]);
    expect(result).toMatchObject({
      exitCode: 1,
      output: {
        available: false, reason: "login", authStatus: "notLoggedIn", toolCount: 0,
        commands: {
          add: "codex mcp add varco-3d --url https://3d.varco.ai/api/mcp --oauth-resource https://3d.varco.ai/api/mcp",
          login: "codex mcp login varco-3d",
        },
      },
    });
    expect(client.start).toHaveBeenCalledTimes(1);
    expect(client.requests).toHaveLength(3);
  });

  it.each([
    ["미등록", [], "registration"],
    ["다른 서버의 도구", [{ ...available, name: privateText }], "registration"],
    ["등록된 주소 불일치", [{ ...available, httpOrigin: privateText }], "registration"],
    ["도구 없음", [{ ...available, tools: {} }], "missingTool"],
    ["설명에만 일치", [{ ...available, tools: { list_flow_sessions: { name: privateText, description: "list_flow_sessions" } } }], "missingTool"],
    ["로그인 만료", [{ ...available, authStatus: "notLoggedIn" }], "login"],
    ["재인증 필요", [{ ...available, runtimeStatus: "authenticationRequired" }], "login"],
    ["캐시된 도구", [{ ...available, runtimeStatus: "failed" }], "discovery"],
    ["도구 조회 실패", [{ ...available, toolsError: privateText }], "discovery"],
    ["잘못된 인증 상태", [{ ...available, authStatus: privateText }], "response"],
    ["손상된 목록", [{ ...available, tools: [] }], "response"],
  ] as const)("%s 상황을 성공으로 처리하지 않는다", async (_scenario, data, reason) => {
    const client = new FakeCodex();
    const result = await client.inspect([...data]);
    expect(result).toMatchObject({ exitCode: 1, output: { available: false, reason } });
    expect(JSON.stringify(result)).not.toContain(privateText);
    expect(client.signals).toEqual(["SIGTERM"]);
  });

  it("실행 실패, 조기 종료, 잘못된 응답과 RPC 오류를 그대로 출력하지 않는다", async () => {
    const failure = await executeVarco3dCli(args, { spawnCodex: () => { throw new Error(privateText); } });
    expect(failure.exitCode).toBe(1);
    expect(JSON.stringify(failure)).not.toContain(privateText);
    for (const event of ["error", "close", "malformed", "rpc", "pipe"]) {
      const client = new FakeCodex();
      const check = executeVarco3dCli(args, { spawnCodex: client.start });
      if (event === "malformed") client.stdout.write(privateText + "\n");
      else if (event === "rpc") client.reply({ id: 1, error: { message: privateText } });
      else if (event === "pipe") client.stdin.emit("error", new Error(privateText));
      else client.emit(event, new Error(privateText));
      const result = await check;
      expect(result.exitCode).toBe(1);
      expect(JSON.stringify(result)).not.toContain(privateText);
      expect(client.signals).toEqual(event === "close" ? [] : ["SIGTERM"]);
    }
  });

  it("응답이 멈추면 제한 시간에 종료하고 종료 신호가 무시되면 강제로 종료한다", async () => {
    vi.useFakeTimers();
    try {
      const client = new FakeCodex();
      client.ignoreTermination = true;
      const check = executeVarco3dCli([...args, "--timeout", "50"], { spawnCodex: client.start });
      client.reply({ id: 1, result: {} });
      await vi.advanceTimersByTimeAsync(50);
      expect(await check).toMatchObject({ exitCode: 1, output: { available: false, reason: "timeout" } });
      expect(client.signals).toEqual(["SIGTERM"]);
      await vi.advanceTimersByTimeAsync(250);
      expect(client.signals).toEqual(["SIGTERM", "SIGKILL"]);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("사전 확인과 잘못된 시간 지정은 클라이언트를 실행하지 않는다", async () => {
    const client = new FakeCodex();
    const dry = await executeVarco3dCli([...args, "--dry-run"], { spawnCodex: client.start });
    expect(dry).toMatchObject({ exitCode: 0, output: { dryRun: true, requiredTool: "list_flow_sessions" } });
    expect(dry.output).not.toHaveProperty("available");
    await expect(executeVarco3dCli([...args, "--timeout", "0"], { spawnCodex: client.start })).rejects.toThrow("--timeout");
    expect(client.start).not.toHaveBeenCalled();
  });
});

describe("모델 작업 도구 연결", () => {
  it("mcp-setup 및 catalog 명령이 Antigravity 설정과 Claude 앱 커넥터·Flow 도구 카탈로그를 반환한다", async () => {
    const home = createTempDir();
    const writeRes = await executeVarco3dCli(
      ["mcp-setup", "--target", "antigravity", "--write"],
      {
        env: {},
        cwd: home,
        repoRoot: home,
        homeDir: home,
      },
    );

    expect(writeRes.exitCode).toBe(0);
    expect(writeRes.output.updated).toBe(true);

    const configPath = join(home, ".gemini/config/mcp_config.json");
    const saved = JSON.parse(readFileSync(configPath, "utf8")) as {
      mcpServers: Record<string, { url: string }>;
    };
    expect(saved.mcpServers["varco-3d"]?.url).toBe(VARCO3D_DEFAULT_MCP_URL);

    const claudeDesktopRes = await executeVarco3dCli(
      ["mcp-setup", "--target", "claude-desktop", "--write"],
      { env: {}, cwd: home, repoRoot: home, homeDir: home },
    );
    expect(claudeDesktopRes.exitCode).toBe(0);
    expect(claudeDesktopRes.output.updated).toBe(true);
    const claudeDesktopPath = join(
      home,
      "Library/Application Support/Claude/claude_desktop_config.json",
    );
    const savedDesktop = JSON.parse(readFileSync(claudeDesktopPath, "utf8")) as {
      mcpServers: Record<string, { command: string; args: string[] }>;
    };
    expect(savedDesktop.mcpServers["varco-3d"]).toEqual({
      command: "npx",
      args: ["-y", "mcp-remote", VARCO3D_DEFAULT_MCP_URL],
    });

    const claudeAppRes = await executeVarco3dCli(
      ["mcp-setup", "--target", "claude-app"],
      { env: {}, cwd: home, repoRoot: home, homeDir: home },
    );
    expect(claudeAppRes.exitCode).toBe(0);
    expect(claudeAppRes.output.claudeDesktopAppConnector).toEqual(
      VARCO3D_CLAUDE_APP_CONNECTOR_GUIDE,
    );

    const catalogToolsRes = await executeVarco3dCli(
      ["catalog", "--section", "mcp-tools"],
      { env: {}, cwd: home, repoRoot: home, homeDir: home },
    );
    expect(catalogToolsRes.exitCode).toBe(0);
    expect(catalogToolsRes.output.tools).toEqual(VARCO3D_MCP_FLOW_TOOLS);
    expect(VARCO3D_MCP_FLOW_TOOLS.some((item) => item.name === "list_flow_sessions")).toBe(true);

    const quadAnimRes = await executeVarco3dCli(
      ["catalog", "--section", "animations", "--creature", "quadruped", "--category", "GALLOP"],
      { env: {}, cwd: home, repoRoot: home, homeDir: home },
    );
    expect(quadAnimRes.exitCode).toBe(0);
    expect(quadAnimRes.output.creature).toBe("quadruped");
    expect(quadAnimRes.output.categories).toHaveProperty("GALLOP");
  });

  it("bridge-import 명령이 기본 dry-run과 --confirm 시 로컬 DCC 브리지(/import) 전송을 수행한다", async () => {
    const dir = createTempDir();
    let importCalled = false;
    const fetchStub: typeof fetch = async (input, init) => {
      importCalled = true;
      const url = typeof input === "string" ? input : input.toString();
      expect(url).toBe("http://127.0.0.1:5324/import");
      expect(init?.method).toBe("POST");
      const parsedBody = JSON.parse(String(init?.body)) as { url: string; name: string };
      expect(parsedBody).toEqual({
        url: "https://cdn.3d.varco.ai/mock/knight.glb",
        name: "knight_mesh",
      });
      return new Response(JSON.stringify({ imported: true, dcc: "Blender" }), {
        status: 200,
      });
    };

    const dryRes = await executeVarco3dCli(
      [
        "bridge-import",
        "--dcc",
        "blender",
        "--url",
        "https://cdn.3d.varco.ai/mock/knight.glb",
        "--name",
        "knight_mesh",
      ],
      { env: {}, cwd: dir, repoRoot: dir, homeDir: dir, fetchImpl: fetchStub },
    );
    expect(dryRes.exitCode).toBe(0);
    expect(dryRes.output.dryRun).toBe(true);
    expect(importCalled).toBe(false);

    const confirmRes = await executeVarco3dCli(
      [
        "bridge-import",
        "--dcc",
        "blender",
        "--url",
        "https://cdn.3d.varco.ai/mock/knight.glb",
        "--name",
        "knight_mesh",
        "--confirm",
      ],
      { env: {}, cwd: dir, repoRoot: dir, homeDir: dir, fetchImpl: fetchStub },
    );
    expect(confirmRes.exitCode).toBe(0);
    expect(confirmRes.output.imported).toBe(true);
    expect(importCalled).toBe(true);
  });
});
