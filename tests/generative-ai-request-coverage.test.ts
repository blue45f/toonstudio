/**
 * 새 AI 길이 생겼는데 «생성형 AI 쓰기»를 껐을 때 막을지 정하지 않으면 실패한다.
 * 서버의 쓰기 길, 브라우저가 연결할 수 있는 주소, fal 모델 이름을 소스에서 읽어 정한 표와 맞춰 본다.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  GENERATIVE_API_PREFIXES,
  GENERATIVE_API_ROUTES,
  GENERATIVE_PROVIDER_HOSTS,
  generativeRequest,
  RECOGNITION_FAL_MODELS,
} from "@/shared/ai/generative-ai-request-policy";

const ROOT = path.resolve(import.meta.dirname, "..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");
const sources = (directory: string) => readdirSync(path.join(ROOT, directory), { recursive: true, encoding: "utf8" })
  .filter((file) => /\.tsx?$/u.test(file) && !/\.test\.tsx?$/u.test(file))
  .map((file) => `${directory}/${file}`);
/** 다른 서버로 보내는 쓰기 요청을 막는지. */
const blocks = (url: string) => generativeRequest({ method: "POST", url: new URL(url), own: false }) !== null;
const normalize = (route: string) => route.replace(/:\w+/gu, ":id");
const decided = new Set(Object.values(GENERATIVE_API_ROUTES).flat().map(normalize));

const serverFiles = sources("apps/api/src").map((file) => [file, read(file)] as const);
/** 길을 상수로 빼 둔 컨트롤러도 읽는다. */
const serverConstants = new Map(serverFiles.flatMap(([, code]) =>
  [...code.matchAll(/\bconst ([A-Z][A-Z0-9_]*)\s*=\s*["'`]([^"'`]*)["'`]/gu)].map(([, name = "", text = ""]) => [name, text] as const)));

/** 장식자의 인자에 적힌 길. 비어 있으면 빈 길이고, 읽을 수 없는 모양이면 놓치지 않게 실패시킨다. */
function writtenPaths(argument: string, where: string): string[] {
  const parts = argument.replace(/[[\]]/gu, "").split(",").map((part) => part.trim()).filter(Boolean);
  return parts.length === 0 ? [""] : parts.map((part) => {
    const text = /^["'`]([^"'`$]*)["'`]$/u.exec(part)?.[1] ?? serverConstants.get(part);
    expect(text, `${where}: ${part}가 가리키는 길을 읽지 못했어요`).toBeDefined();
    return text ?? "";
  });
}

/** 서버의 컨트롤러에서 «방법 길»을 읽는다. */
function serverWriteRoutes(): string[] {
  const routes: string[] = [];
  for (const [file, code] of serverFiles) {
    const controllers = [...code.matchAll(/@Controller\(([^)]*)\)/gu)];
    for (const [index, controller] of controllers.entries()) {
      const body = code.slice(controller.index, controllers[index + 1]?.index);
      for (const base of writtenPaths(controller[1] ?? "", file)) {
        for (const [, verb = "", argument = ""] of body.matchAll(/@(Post|Put|Patch|All)\(([^)]*)\)/gu)) {
          for (const leaf of writtenPaths(argument, file)) {
            routes.push(`${verb.toUpperCase()} /${[base, leaf].join("/").split("/").filter(Boolean).join("/")}`);
          }
        }
      }
    }
  }
  return routes;
}

describe("서버의 쓰기 길", () => {
  const routes = serverWriteRoutes();
  const underAi = routes.filter((route) => GENERATIVE_API_PREFIXES.some((prefix) => `${route} `.includes(` ${prefix}/`) || route.endsWith(` ${prefix}`)));

  it("AI 접두사 아래의 길을 실제로 읽었다", () => {
    expect(routes.length).toBeGreaterThan(100);
    expect(underAi).toContain("POST /studio-ai/chat");
    expect(underAi).toContain("POST /creator-intelligence/glb/preflight");
    expect(underAi).toContain("POST /studio-music/generate");
  });

  it("AI 접두사 아래의 길은 모두 막을지 열지 정해 두었다", () => {
    // 실패하면 `generative-ai-request-policy.ts`의 GENERATIVE_API_ROUTES에 그 길을 적는다.
    expect(underAi.filter((route) => !decided.has(normalize(route)))).toEqual([]);
  });

  it("표에 적은 길은 서버에 실제로 있다", () => {
    const existing = new Set(routes.map(normalize));
    expect([...decided].filter((route) => !existing.has(route))).toEqual([]);
  });
});

/** 연결은 되지만 생성형 AI가 아닌 주소. 새 주소를 허용할 때 생성형 AI인지 정해 여기나 정책 표에 적는다. */
const NOT_GENERATIVE_HOSTS = new Set([
  "fonts.googleapis.com", "fonts.gstatic.com", "cdn.jsdelivr.net", "cloudflareinsights.com",
  // 자료 찾기
  "api.artic.edu", "openaccess-api.clevelandart.org", "commons.wikimedia.org", "ko.wikipedia.org", "api.open-meteo.com",
  "api.unsplash.com", "images.unsplash.com",
  // 로그인, 개인 저장소, 공유, 결제
  "accounts.google.com", "www.googleapis.com", "graph.microsoft.com", "openidconnect.googleapis.com", "api.dropboxapi.com",
  "content.dropboxapi.com", "1drv.com", "*.1drv.com", "storage.live.com", "*.storage.live.com", "onedrive.live.com",
  "*.onedrive.live.com", "sharepoint.com", "*.sharepoint.com", "sharepoint-df.com", "*.sharepoint-df.com", "kapi.kakao.com",
  "*.tosspayments.com",
  // 다 만든 결과 내려받기
  "fal.media", "*.fal.media", "storage.googleapis.com",
  // 함께 그리기
  "toonspectrum-realtime.toonspectrum-realtime.workers.dev", "realtime.toonstudio.cloud",
]);

describe("브라우저가 연결할 수 있는 주소", () => {
  const headers = JSON.parse(read("config/http-response-headers.json")) as { headers: { headers: { key: string; value: string }[] }[] };
  const policies = headers.headers.flatMap((entry) => entry.headers).filter((header) => header.key === "Content-Security-Policy");
  const allowed = new Set(policies.flatMap((policy) => /connect-src ([^;]*)/u.exec(policy.value)?.[1]?.split(/\s+/u) ?? [])
    .filter((source) => /^(?:https|wss):\/\//u.test(source)));

  it("보안 머리말에서 주소를 실제로 읽었다", () => {
    expect(allowed.has("https://queue.fal.run")).toBe(true);
    expect(allowed.has("https://api.openai.com")).toBe(true);
  });

  it("모두 생성형 AI인지 아닌지 정해 두었다", () => {
    const providers = new Set(Object.values(GENERATIVE_PROVIDER_HOSTS).flat());
    const undecided = [...allowed].filter((source) => {
      const [, host = "", rest = ""] = /^[a-z]+:\/\/([^/]+)(\/.*)?$/u.exec(source) ?? [];
      if (NOT_GENERATIVE_HOSTS.has(host)) return false;
      // 길까지 좁혀 허용한 주소는 그 길이 받아쓰기처럼 읽기만 하는지 본다.
      if (rest && !blocks(source)) return false;
      return !providers.has(host);
    });
    expect(undecided).toEqual([]);
  });

  it("생성형 AI가 아니라고 적은 주소로 가는 요청은 실제로 막지 않는다", () => {
    const blocked = [...NOT_GENERATIVE_HOSTS].filter((host) => blocks(`https://${host.replaceAll("*", "a")}/v1/upload`));
    expect(blocked).toEqual([]);
  });
});

/** 생성으로 정한 fal 모델. 새 모델을 더하면 여기 적고, 읽기만 하는 모델이면 정책의 RECOGNITION_FAL_MODELS에 적는다. */
const GENERATIVE_FAL_MODELS = new Set([
  "bytedance/seedance-2.0/fast/image-to-video", "bytedance/seedance-2.0/fast/reference-to-video",
  "fal-ai/bytedance/seedream/v4.5/edit", "fal-ai/bytedance/seedream/v4.5/text-to-image", "fal-ai/clarity-upscaler",
  "fal-ai/florence-2-large/more-detailed-caption", "fal-ai/flux-lora", "fal-ai/flux-lora-fast-training",
  "fal-ai/flux-lora/image-to-image", "fal-ai/flux-pro/v1/fill", "fal-ai/image-apps-v2/outpaint", "fal-ai/kling-video",
  "fal-ai/kling-video/ai-avatar/v2/pro", "fal-ai/kling-video/ai-avatar/v2/standard", "fal-ai/kling-video/v3/pro/image-to-video",
  "fal-ai/ltx-2.3-quality/inpaint", "fal-ai/ltx-2.3/extend-video", "fal-ai/minimax/speech-2.8-turbo", "fal-ai/qwen-image-layered",
  "fal-ai/sync-lipsync/v2/pro", "fal-ai/veo3.1/fast/first-last-frame-to-video", "fal-ai/veo3.1/fast/image-to-video",
]);

describe("fal 모델", () => {
  // 모델 이름은 `fal-ai/…`나 `회사/…`로 적는다. fal의 큐를 부르는 파일에서는 회사 이름으로 시작하는 것도 읽는다.
  const models = new Set<string>();
  for (const file of sources("apps/web/src")) {
    const code = read(file);
    for (const [, model = ""] of code.matchAll(/["'`](?:https:\/\/queue\.fal\.run\/)?(fal-ai\/[a-z0-9][\w./-]*)["'`]/gu)) models.add(model);
    if (!code.includes("fal-ai/")) continue;
    for (const [, model = ""] of code.matchAll(/["'`]([a-z][\w-]*\/[\w.-]+\/[\w./-]*(?:to-video|to-image|to-speech|edit|fill))["'`]/gu)) models.add(model);
  }

  it("소스에서 모델 이름을 실제로 읽었다", () => {
    expect(models.has("fal-ai/wizper")).toBe(true);
    expect(models.has("bytedance/seedance-2.0/fast/reference-to-video")).toBe(true);
  });

  it("모두 생성인지 읽기인지 정해 두었고, 정한 대로 막거나 연다", () => {
    const recognition = new Set<string>(RECOGNITION_FAL_MODELS);
    expect([...models].filter((model) => !GENERATIVE_FAL_MODELS.has(model) && !recognition.has(model))).toEqual([]);
    for (const model of models) {
      expect(blocks(`https://queue.fal.run/${model}`), model).toBe(!recognition.has(model));
    }
  });
});

describe("앱 시작", () => {
  it("다른 fetch 겹과 첫 화면보다 먼저 요청 차단을 씌운다", () => {
    const main = read("apps/web/src/app/main.tsx");
    const boot = main.slice(main.indexOf("function bootApplication(): void {"));
    const gate = boot.indexOf("installGenerativeAiRequestGate();");
    expect(gate).toBeGreaterThan(0);
    for (const later of ["installStaticCatalog();", "createRoot("]) expect(boot.indexOf(later)).toBeGreaterThan(gate);
  });
});
