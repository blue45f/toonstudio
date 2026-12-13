import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, isAbsolute, join } from "node:path";

import { probeLocalCliAvailability } from "./ai-credits-probes.mjs";

const HELP = [
  "toonstudio design-tools                      설치 여부만 확인합니다.",
  "toonstudio design-tools --brief              디자인 작업용 합성 예시를 출력합니다.",
  "toonstudio design-tools --image-dry-run --model <모델 ID>  이미지 요청을 오프라인 검증합니다.",
  "toonstudio design-tools --video-dry-run --model <모델 ID>  영상 요청을 오프라인 검증합니다.",
  "toonstudio design-tools --check gemini-docs  공개 문서 MCP의 도구 목록만 조회합니다.",
  "toonstudio design-tools --check flow         Flow의 공개 한도와 잔액 확인 위치를 안내합니다.",
  "toonstudio design-tools --check flow-credits  gflow 기본 프로필의 영상 크레딧만 조회합니다.",
  "toonstudio design-tools --check ai-studio    Gemini API 로컬 설정과 구독 확인 위치를 안내합니다.",
  "toonstudio design-tools --check claude       Claude Code 로그인 상태만 확인합니다.",
  "toonstudio design-tools --check meshy        Meshy 잔액을 조회합니다.",
  "toonstudio design-tools --check tripo        Tripo 개발자 지갑 잔액을 조회합니다.",
  "이 명령은 생성, 결제, 로그인, 패키지 설치를 실행하지 않습니다.",
].join("\n") + "\n";

const DOCS = "https://gemini-api-docs-mcp.dev";
const DOC_TOOLS = ["gemini_search_docs", "gemini_get_doc"];
const OFFLINE_URL = "https://preview.invalid";
const FLOW_URL = "https://labs.google/fx/tools/flow";
const AI_STUDIO_URL = "https://aistudio.google.com/";
const WEB_ACCOUNT = { accountVerified: false, loggedIn: null, plan: null, sourcesChecked: "2026-12-12" };

// 공개 한도표는 개인 잔액과 분리한다. 사용자의 웹 세션을 열거나 로그인을 추정하지 않는다.
const FLOW_GUIDE = {
  ...WEB_ACCOUNT, scope: "offline-guide", credits: null, remainingImages: null,
  links: {
    account: FLOW_URL, activity: "https://one.google.com/ai/activity",
    images: "https://support.google.com/flow/answer/16729550?hl=ko#imagequotas",
    credits: "https://support.google.com/flow/answer/16526234?hl=ko",
  },
  publishedLimits: {
    imageModel: "3세대 이미지 모델", imageCreditCost: 0, imageResetHoursFromFirstUse: 24,
    imagesPerDay: {
      free: { "1K": 20, "2K": "not_available" }, plusAndPro: { "1K": 150, "2K": 75 }, ultra: { "1K": 600, "2K": 300 },
    },
    dailyVideoCredits: 50, extraMonthlyVideoCredits: { plus: 200, pro: 1000, ultra5x: 10000, ultra20x: 25000 },
  },
  note: "공개 상한입니다. 미구독자는 기본 2K 생성을 사용할 수 없습니다. " +
    "Flow 오른쪽 위 프로필에서 크레딧을, 구독자는 활동 페이지에서 갱신일을 확인하세요. " +
    "이미지 한도는 동영상 크레딧과 별개입니다. 생성 전 설정에서 현재 비용을 확인하세요.",
};

const STUDIO_GUIDE = {
  ...WEB_ACCOUNT, scope: "local-config", localCredentialConfigured: null,
  apiVerified: false, apiCredits: null, remainingImages: null, imageMode: "dry-run-only", videoMode: "dry-run-only",
  links: {
    account: AI_STUDIO_URL, plans: "https://ai.google.dev/gemini-api/docs/google-ai-plans",
    billing: "https://aistudio.google.com/billing", apiLimits: "https://aistudio.google.com/rate-limit?timeRange=last-28-days",
    prices: "https://ai.google.dev/gemini-api/docs/pricing",
  },
  note: "웹 로그인과 구독은 AI Studio 계정 메뉴에서 확인하세요. 개인 Pro 구독에 3세대 이미지 모델 웹 사용이 포함됩니다. " +
    "같은 모델의 API에는 무료 구간이 없습니다. 결제 페이지에서 API 크레딧과 만료일만 확인하세요. " +
    "로컬 설정 파일만 점검하며 환경 변수와 운영체제의 키 저장소는 제외합니다.",
};

const BRIEF = {
  image: "섬마을 항구의 오전, 주황 바람막이를 입은 웹툰 작가와 흰 원고 한 장을 부리에 문 갈매기. " +
    "오른쪽에 인물과 갈매기를 모으고 왼쪽은 푸른 수평선과 여백으로 남긴 가로 그림. 먹선과 옅은 수채색, 글자 없음.",
  motion: "한 장면 안에서 바람이 종이 끝을 들어 올리고 갈매기가 작가의 손을 스쳐 난간에 내려앉는다. 카메라는 고정한다.",
  prop: "A painted low-poly fishing boat for an island harbor, a small cabin and orange lifebuoy, no lettering.",
  review: "작가가 원고를 빼앗긴 순간부터 되찾는 순간까지 네 컷의 순서가 대사 없이도 읽히는지 점검한다.",
};

function mediaPreview(target, model) {
  const video = target === "video";
  const size = video ? ["--resolution", "720p"] : ["--image-size", "1K"];
  return {
    file: "gemini-api",
    args: [target, video ? BRIEF.motion : BRIEF.image, "--model", model, "--aspect-ratio", "16:9", ...size,
      "--dry-run", "--server-url", OFFLINE_URL, "--no-interactive", "--no-retries", "--output-format", "json"],
    env: { GEMINI_NO_KEYRING: "true" },
  };
}

const COMMANDS = {
  // gflow credits list는 모든 계정을 조회한다. 기본 프로필만 읽고 갱신을 시도하지 않는다.
  "flow-credits": {
    file: "gflow",
    args: ["credits", "user", "--json"],
    env: { GFLOW_MCP_NO_SPEND: "1" },
  },
  "ai-studio": {
    file: "gemini-api",
    // CLI 안에서 출처만 추려 마스킹된 키, 계정과 프로젝트 식별자까지 출력에서 제외한다.
    args: ["whoami", "--dry-run", "--no-keyring", "--no-interactive",
      "--jq", '[.credentials["api-key"].source, .credentials["access-token"].source]'],
    env: { GEMINI_NO_KEYRING: "true" },
  },
  claude: {
    file: "claude",
    args: ["auth", "status"],
    env: { CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", DISABLE_AUTOUPDATER: "1" },
  },
  meshy: {
    file: "meshy",
    args: ["balance", "get", "--format", "json", "--no-update-check"],
    env: { MESHY_CATALOG: "embedded", MESHY_CLI_NO_BROWSER: "1" },
  },
  tripo: {
    file: "tripo",
    args: ["balance", "--json", "--no-open"],
    env: { TRIPO_ANALYTICS_ENABLED: "0", TRIPO_NO_UPDATE_CHECK: "1" },
  },
};

function inventory(env) {
  const files = ["codex", ...Object.values(COMMANDS).map(({ file }) => file)];
  return {
    cli: probeLocalCliAvailability(env, files),
    accountCheck: "not_requested",
    googleAiStudio: { url: AI_STUDIO_URL, apiCredits: null, imageMode: "dry-run-only", videoMode: "dry-run-only", check: "--check ai-studio" },
    googleFlow: { url: FLOW_URL, credits: null, check: "--check flow", balanceCheck: "--check flow-credits" },
    tripoStudio: { url: "https://studio.tripo3d.ai/", credits: null },
    note: "설치 여부와 로그인은 별개입니다. Flow 영상 잔액은 --check flow-credits 또는 Flow에서, 이미지 한도와 Tripo Studio 잔액은 각 서비스에서 확인하세요.",
  };
}

function readSummary(target, data, model) {
  if (target === "image" || target === "video") {
    const request = data?.request;
    const body = request?.body;
    const format = body?.response_format;
    if (data?.dry_run === true && request?.method === "POST" &&
        typeof request.url === "string" && request.url.startsWith(OFFLINE_URL + "/") &&
        body?.model === model && format?.type === target && format.aspect_ratio === "16:9") {
      if (target === "image" && body.input === BRIEF.image && format.image_size === "1K") {
        return { dryRun: true, model, aspectRatio: "16:9", imageSize: "1K" };
      }
      if (target === "video" && body.input === BRIEF.motion && format.resolution === "720p" &&
          body.background === true && body.stream === false) {
        return { dryRun: true, model, aspectRatio: "16:9", resolution: "720p" };
      }
    }
  }
  if (target === "ai-studio" && Array.isArray(data) && data.length === 2 &&
      data.every((source) => source === "config" || source === "unset")) {
    return { localCredentialConfigured: data.includes("config") };
  }
  // 결과에 포함될 수 있는 프로필 이름, 이메일, 결제 정보는 반환하지 않는다.
  if (target === "flow-credits" && data?.status === "ok" && data.authenticated === true &&
      data.error == null && Number.isSafeInteger(data.credits) && data.credits >= 0) {
    return { accountVerified: true, loggedIn: true, credits: data.credits };
  }
  if (target === "claude" && data?.loggedIn === true) return { loggedIn: true, apiCredits: null };
  if (target === "meshy" && data?.ok === true && data.command === "balance.get" &&
      Number.isSafeInteger(data.result?.balance) && data.result.balance >= 0) {
    return { wallet: "meshy", credits: data.result.balance };
  }
  if (target === "tripo" && Number.isFinite(data?.balance) && data.balance >= 0) {
    return { wallet: "tripo-developer", credits: data.balance };
  }
  throw new Error("진단 응답을 확인할 수 없습니다.");
}

// 고정된 명령과 인자만 실행한다. 계정 조회에만 기존 로그인 경로를 전달한다.
// 현재 프로젝트의 파일이나 설정을 읽지 않도록 빈 작업 폴더를 사용한다.
function checkCommand(target, env, run, model) {
  const preview = target === "image" || target === "video";
  const command = preview ? mediaPreview(target, model) : COMMANDS[target];
  const path = (env.PATH || env.Path || "").split(delimiter).filter(isAbsolute).join(delimiter);
  const dir = mkdtempSync(join(tmpdir(), "toonstudio-design-"));
  try {
    const childEnv = { PATH: path, ...command.env };
    if (env.SystemRoot) childEnv.SystemRoot = env.SystemRoot;
    if (preview) {
      childEnv.HOME = dir;
      childEnv.USERPROFILE = dir;
    } else {
      for (const name of ["HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "XDG_CONFIG_HOME"]) {
        if (env[name]) childEnv[name] = env[name];
      }
    }
    const result = run(command.file, [...command.args], {
      cwd: dir, env: childEnv, shell: false, windowsHide: true, encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"], timeout: 15_000, killSignal: "SIGKILL", maxBuffer: 128 * 1024,
    });
    if (result.error?.code === "ENOENT") {
      return { ok: false, error: "not_installed", message: command.file + " 실행 파일을 찾지 못했습니다. 설치 경로를 확인하세요." };
    }
    if (result.error || result.signal) throw new Error("진단을 완료하지 못했습니다.");
    if (target === "flow-credits" && result.status === 11) {
      return { ok: false, error: "profile_unavailable", message: "gflow 프로필이 사용 중이거나 설정을 확인해야 합니다. Flow에서 잔액을 직접 확인하세요." };
    }
    if ((target === "claude" && result.status === 1) ||
        ((target === "meshy" || target === "tripo" || target === "flow-credits") && result.status === 3)) {
      return { ok: false, error: "auth_required", message: "이 도구에 사용할 기존 로그인을 확인하세요." };
    }
    if (result.status !== 0) throw new Error("명령 실패");
    return { ok: true, ...readSummary(target, JSON.parse(result.stdout), model) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// 문서 서버는 JSON 또는 이벤트 스트림으로 응답한다. 도구 설명이나 세션 값은 출력하지 않는다.
async function readRpcResult(response, id) {
  const events = response.headers.get("content-type")?.startsWith("text/event-stream");
  const decoder = new TextDecoder();
  let size = 0;
  let buffer = "";
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > 256 * 1024) throw new Error("문서 응답 용량 초과");
    buffer += decoder.decode(chunk, { stream: true });
    if (!events) continue;
    const frames = buffer.split(/\r?\n\r?\n/u);
    buffer = frames.pop();
    for (const frame of frames) {
      const json = frame.split(/\r?\n/u).filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trimStart()).join("\n");
      if (!json) continue;
      const message = JSON.parse(json);
      if (message.id === id && message.jsonrpc === "2.0" && !message.error) return message.result;
    }
  }
  const message = JSON.parse(buffer + decoder.decode());
  if (events || message.id !== id || message.jsonrpc !== "2.0" || message.error) throw new Error("문서 응답 오류");
  return message.result;
}

async function checkDocs(fetchImpl) {
  const signal = AbortSignal.timeout(12_000);
  const headers = { "content-type": "application/json", accept: "application/json, text/event-stream" };
  async function send(message) {
    const response = await fetchImpl(DOCS, {
      method: "POST", credentials: "omit", redirect: "error", headers: { ...headers }, signal,
      body: JSON.stringify({ jsonrpc: "2.0", ...message }),
    });
    if (!response.ok) throw new Error("문서 MCP 연결 실패");
    return response;
  }
  const hello = await send({
    id: 1, method: "initialize",
    params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "toonstudio", version: "1" } },
  });
  const { protocolVersion, capabilities } = await readRpcResult(hello, 1);
  if (!["2025-03-26", "2025-06-18", "2025-11-25"].includes(protocolVersion) || !capabilities?.tools) {
    throw new Error("문서 MCP 호환성 오류");
  }
  headers["mcp-protocol-version"] = protocolVersion;
  const session = hello.headers.get("mcp-session-id");
  if (session) headers["mcp-session-id"] = session;
  const ready = await send({ method: "notifications/initialized" });
  await ready.body?.cancel();
  const listed = await send({ id: 2, method: "tools/list", params: {} });
  const { tools } = await readRpcResult(listed, 2);
  if (!Array.isArray(tools) || !DOC_TOOLS.every((name) => tools.some((tool) => tool?.name === name))) {
    throw new Error("문서 조회 도구 누락");
  }
  return { ok: true, tools: DOC_TOOLS };
}

export async function runDesignToolsCommand(argv, io, run = spawnSync) {
  const [mode, provider] = argv;
  const single = argv.length === 1;
  if (single && (mode === "--help" || mode === "-h")) {
    io.stdout(HELP);
    return 0;
  }
  function report(result) {
    io.stdout(JSON.stringify({ ...result, generationAllowed: false }, null, 2) + "\n");
    return result.ok ? 0 : 1;
  }
  if (!argv.length) return report({ ok: true, ...inventory(io.env) });
  if (single && mode === "--brief") return report({ ok: true, brief: BRIEF });
  const media = mode === "--image-dry-run" ? "image" : mode === "--video-dry-run" ? "video" : null;
  const preview = media && argv.length === 3 && provider === "--model" &&
    /^gemini-[a-z0-9][a-z0-9.-]{0,70}$/u.test(argv[2]);
  const check = argv.length === 2 && mode === "--check" &&
    ["gemini-docs", "flow", "flow-credits", "ai-studio", "claude", "meshy", "tripo"].includes(provider);
  if (!preview && !check) {
    io.stderr("지원하지 않는 옵션입니다. 아래 진단 명령 중 하나만 사용하세요.\n" + HELP);
    return 2;
  }
  const target = preview ? media : provider;
  if (target === "flow") return report({ target, ok: true, ...FLOW_GUIDE });
  const guide = target === "ai-studio" ? STUDIO_GUIDE : target === "flow-credits" ? {
    ...WEB_ACCOUNT, scope: "default-profile", wallet: "google-flow-video", credits: null,
    remainingImages: null, links: FLOW_GUIDE.links,
    note: "gflow는 독립 도구입니다. 영상 크레딧만 확인하며 이미지 생성 한도, 구독 혜택, 무료 사용 여부는 알 수 없습니다.",
  } : {};
  try {
    const result = target === "gemini-docs"
      ? await checkDocs(io.fetchImpl ?? fetch)
      : checkCommand(target, io.env, run, preview ? argv[2] : null);
    return report({ target, ...guide, ...result });
  } catch {
    return report({
      target, ...guide, ok: false, error: "unverified",
      message: "확인할 수 없습니다. 도구 버전과 연결 상태를 점검하세요. 잔액과 무료 사용 가능 여부는 미확인입니다.",
    });
  }
}
