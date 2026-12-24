// 첫 묶음에 드는 작은 문. 설명과 막을 요청의 표는 `generative-ai-request-guard.ts`에 있다.
import { apiPath } from "@/platform/api";

import { GENERATIVE_READ_METHODS, mayBeGenerativeOwnWrite } from "./generative-ai-api-routes";
import { readStoredGenerativeAi } from "./generative-ai-stored-choice";

type Fetch = typeof globalThis.fetch;

export function writeRequest([input, init]: Parameters<Fetch>) {
  const request = typeof input === "object" && "url" in input ? input : null;
  const method = (init?.method ?? request?.method ?? "GET").toUpperCase();
  if (GENERATIVE_READ_METHODS.has(method)) return null;
  try {
    const url = new URL(request?.url ?? String(input), location.href);
    return { method, url, own: url.origin === location.origin || url.href.startsWith(apiPath("/")) };
  } catch {
    return null;
  }
}

const isOff = () => document.documentElement.dataset.generativeAi === "off" || readStoredGenerativeAi() === false;

export function installGenerativeAiRequestGate(load = () => import("./generative-ai-request-guard")): void {
  const send = globalThis.fetch;
  let guarded: Fetch | null = null;
  const prepare = async () => (guarded ??= (await load()).guardGenerativeAiRequests(send));
  globalThis.fetch = (...args) => {
    if (guarded) return guarded(...args);
    const write = writeRequest(args);
    if (!write || (write.own && !mayBeGenerativeOwnWrite(write.method, write.url.pathname)) || write.url.pathname.replace(/\/+$/u, "").endsWith("/cancel") || !isOff()) return Reflect.apply(send, globalThis, args);
    return prepare().then((guard) => guard(...args));
  };
  // 받지 못해도 붙잡은 요청이 다시 받는다.
  const prepareAhead = () => { prepare().catch(() => undefined); };
  if (isOff()) {
    document.documentElement.dataset.generativeAi = "off";
    prepareAhead();
  } else setTimeout(prepareAhead, 1_000);
}
