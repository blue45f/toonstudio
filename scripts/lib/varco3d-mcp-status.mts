import { spawn } from "node:child_process";

import { VARCO3D_DEFAULT_MCP_URL } from "./varco3d-catalog.mts";

import type { Readable, Writable } from "node:stream";

const serverName = "varco-3d";
const requiredTool = "list_flow_sessions";
const target = { target: "codex", serverName, requiredTool };
const commands = {
  add: `codex mcp add ${serverName} --url ${VARCO3D_DEFAULT_MCP_URL} --oauth-resource ${VARCO3D_DEFAULT_MCP_URL}`,
  login: `codex mcp login ${serverName}`,
};

interface CodexClient {
  readonly stdin: Writable;
  readonly stdout: Readable;
  once(event: "close" | "error", callback: () => void): unknown;
  kill(signal: NodeJS.Signals): boolean;
}

export type SpawnCodexClient = (file: string, args: readonly string[]) => CodexClient;

const startClient: SpawnCodexClient = (file, args) =>
  spawn(file, args, { stdio: ["pipe", "pipe", "ignore"], windowsHide: true, shell: false });

const failures = {
  client: "Codex CLI를 실행할 수 없습니다. 설치 상태와 버전을 확인하세요.",
  timeout: "Codex가 제한 시간 안에 응답하지 않았습니다. 연결을 확인한 뒤 다시 시도하세요.",
  response: "Codex에서 VARCO MCP 상태를 확인할 수 없습니다. 등록 상태와 Codex 버전을 확인하세요.",
  registration: "VARCO MCP 등록을 확인할 수 없습니다. 미등록 상태라면 add로 등록한 뒤 login으로 로그인하세요.",
  login: "Codex에서 login 명령으로 VARCO 로그인을 완료한 뒤 다시 확인하세요.",
  discovery: "VARCO MCP 도구 조회에 실패했습니다. 등록 상태와 로그인을 확인하세요.",
  sessions: "작업 목록을 읽을 수 없습니다. 연결 상태와 작업 공간 접근 권한을 확인하세요.",
  missingTool: "VARCO MCP 도구 목록에 list_flow_sessions가 없습니다. 등록 상태와 로그인을 확인하세요.",
};

function failure(reason: keyof typeof failures, status?: { authStatus: string; toolCount: number }) {
  return {
    exitCode: 1 as const,
    output: { ...target, ...status, available: false, reason, note: failures[reason], commands },
  };
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function summarize(result: Record<string, unknown>) {
  if (!Array.isArray(result.data)) return failure("response");
  const matches = result.data.map(record).filter((entry) => entry?.name === serverName);
  const server = matches[0];
  if (matches.length !== 1 || !server ||
    (server.httpOrigin !== undefined && server.httpOrigin !== new URL(VARCO3D_DEFAULT_MCP_URL).origin)) {
    return failure("registration");
  }

  // 다른 서버·사용자 정보, 오류 본문, 도구 설명은 출력에 포함하지 않는다.
  const { authStatus, runtimeStatus } = server;
  const tools = record(server.tools);
  if (!tools || typeof authStatus !== "string" ||
    !["unknown", "unsupported", "notLoggedIn", "bearerToken", "oAuth"].includes(authStatus)) {
    return failure("response");
  }
  const entries = Object.values(tools);
  const status = { authStatus, toolCount: entries.length };
  if (authStatus === "notLoggedIn" || runtimeStatus === "authenticationRequired") return failure("login", status);
  if (server.toolsError != null || (runtimeStatus != null && runtimeStatus !== "connected")) {
    return failure("discovery", status);
  }
  if (!entries.some((tool) => record(tool)?.name === requiredTool)) return failure("missingTool", status);
  return { exitCode: 0 as const, output: { ...target, ...status, available: true } };
}

/** Flow 이름, ID, 편집자 정보와 오류 원문은 진단 출력에 싣지 않는다. */
function countSessions(result: Record<string, unknown>): number | undefined {
  const candidates = [result.structuredContent];
  if (Array.isArray(result.content)) {
    for (const item of result.content) {
      const text = record(item)?.text;
      if (typeof text === "string" && /^\s*[[{]/u.test(text)) {
        try { candidates.push(JSON.parse(text)); }
        catch { continue; }
      }
    }
  }
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) return candidate.length;
    const fields = record(candidate);
    const sessions = fields?.sessions ?? fields?.flows;
    if (Array.isArray(sessions)) return sessions.length;
  }
  return undefined;
}

export async function inspectCodexMcpStatus({
  spawnClient = startClient, dryRun, timeoutMs, readSessions = false,
}: {
  spawnClient?: SpawnCodexClient;
  readSessions?: boolean;
  dryRun: boolean;
  timeoutMs: number;
}) {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60_000) {
    throw new Error("--timeout은 1~60000 사이의 정수로 지정하세요. 단위는 밀리초입니다.");
  }
  if (dryRun) return { exitCode: 0, output: { ...target, dryRun, timeoutMs, method: "mcpServerStatus/list", ...(readSessions ? { readOnlyTool: requiredTool } : {}) } };

  let client: CodexClient;
  try {
    client = spawnClient("codex", ["app-server", "--listen", "stdio://"]);
  } catch {
    return failure("client");
  }

  return new Promise<ReturnType<typeof summarize>>((resolve) => {
    let pending = "";
    let expectedId = 1;
    let discovery: ReturnType<typeof summarize> | undefined;
    let finished = false;
    let closed = false;
    let escalation: ReturnType<typeof setTimeout> | undefined;
    const deadline = setTimeout(() => finish(failure("timeout")), timeoutMs);

    function finish(report: ReturnType<typeof summarize>) {
      if (finished) return;
      finished = true;
      clearTimeout(deadline);
      client.stdin.end();
      client.stdout.destroy();
      if (!closed) {
        escalation = setTimeout(() => client.kill("SIGKILL"), 250);
        client.kill("SIGTERM");
      }
      resolve(report);
    }

    function send(message: object) {
      if (!finished) client.stdin.write(JSON.stringify(message) + "\n");
    }

    function receive(line: string) {
      const message = record(JSON.parse(line));
      if (!message || message.method !== undefined || message.id !== expectedId) return;
      const result = record(message.result);
      if (message.error || !result) return finish(failure(expectedId >= 3 ? "sessions" : "response"));
      if (expectedId === 2) {
        discovery = summarize(result);
        if (!readSessions || discovery.exitCode !== 0) return finish(discovery);
        const server = Array.isArray(result.data)
          ? result.data.map(record).find((item) => item?.name === serverName)
          : undefined;
        if (server?.httpOrigin !== new URL(VARCO3D_DEFAULT_MCP_URL).origin) return finish(failure("registration"));
        expectedId = 3;
        send({ id: 3, method: "thread/start", params: { ephemeral: true, approvalPolicy: "never", sandbox: "read-only" } });
        return;
      }
      if (expectedId === 3) {
        const threadId = record(result.thread)?.id;
        if (typeof threadId !== "string" || !threadId) return finish(failure("sessions"));
        expectedId = 4;
        send({ id: 4, method: "mcpServer/tool/call", params: {
          threadId, server: serverName, tool: requiredTool, arguments: {},
        } });
        return;
      }
      if (expectedId === 4) {
        if (discovery?.exitCode !== 0 || result.isError || !Array.isArray(result.content) ||
          (!result.content.length && result.structuredContent == null)) return finish(failure("sessions"));
        const sessionCount = countSessions(result);
        const output = { ...discovery.output, sessionsRead: true, ...(sessionCount !== undefined ? { sessionCount } : {}) };
        return finish({ exitCode: 0, output });
      }
      expectedId = 2;
      send({ method: "initialized" });
      send({ id: 2, method: "mcpServerStatus/list", params: { serverName, detail: "toolsAndAuthOnly" } });
    }

    client.once("close", () => {
      closed = true;
      clearTimeout(escalation);
      finish(failure("client"));
    });
    const unavailable = () => finish(failure("client"));
    client.once("error", unavailable);
    client.stdin.on("error", unavailable);
    client.stdout.on("error", unavailable);
    client.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      pending += chunk;
      if (pending.length > 4 * 1024 * 1024) return finish(failure("response"));
      try {
        let end: number;
        while (!finished && (end = pending.indexOf("\n")) !== -1) {
          const line = pending.slice(0, end).trim();
          pending = pending.slice(end + 1);
          if (line) receive(line);
        }
      } catch {
        finish(failure("response"));
      }
    });
    send({
      id: 1, method: "initialize",
      params: {
        clientInfo: { name: "toonstudio", version: "1.0.0" },
        capabilities: { experimentalApi: true, explicitGatewayOauth: true },
      },
    });
  });
}
