import { useEffect, useId, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const HEALTH_URL = "http://127.0.0.1:48124/v1/bridge/health";
const TIMEOUT_MS = 4000;
type Health = { ok: true; tokenVerified?: boolean; gpu?: { name?: string }; ollama?: { reachable?: boolean; modelNames?: unknown[] }; };
type State = { status: "idle" | "checking" | "error" } | { status: "success"; health: Health };

/** A user-initiated health check, not a remote GPU connection or AI generation request. */
export function LocalBridgeHealthPanel() {
  const bt = useBilingual("studio.deviceGuide");
  const id = useId();
  const [token, setToken] = useState("");
  const [state, setState] = useState<State>({ status: "idle" });
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => { active.current?.abort(); active.current = null; }, []);

  async function check() {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    const timer = globalThis.setTimeout(() => controller.abort(), TIMEOUT_MS);
    setState({ status: "checking" });
    try {
      const headers: Record<string, string> = { Accept: "application/json" };
      if (token.trim()) headers["X-ToonStudio-Pair-Token"] = token.trim();
      const response = await fetch(HEALTH_URL, {
        method: "GET", headers, signal: controller.signal, credentials: "omit", redirect: "error", cache: "no-store",
      });
      if (!response.ok) throw new Error("bridge health request failed");
      const health = (await response.json()) as Health;
      if (health?.ok !== true) throw new Error("invalid bridge health response");
      if (active.current === controller) setState({ status: "success", health });
    } catch {
      if (active.current === controller) setState({ status: "error" });
    } finally {
      globalThis.clearTimeout(timer);
      if (active.current === controller) active.current = null;
    }
  }

  const verified = state.status === "success" && state.health.tokenVerified === true ? state.health : null;
  const models = verified && Array.isArray(verified.ollama?.modelNames) ? verified.ollama.modelNames.filter((name): name is string => typeof name === "string") : [];
  return (
    <details className="devices-fold">
      <summary>{bt("로컬 GPU 브리지 상태 확인", "Check local GPU bridge")}</summary>
      <div className="devices-fold__body space-y-3 text-sm text-fg-2">
        <p>{bt("내 PC에서 이미 실행 중인 로컬 브리지의 상태를 확인해요. AI를 실행하거나 원격 기기에 연결하지 않아요.", "Check the local bridge already running on your PC. This does not run AI or connect to a remote device.")}</p>
        <label htmlFor={id} className="block font-semibold text-fg">{bt("페어링 토큰 (선택)", "Pairing token (optional)")}</label>
        <div className="flex flex-wrap gap-2">
          <input id={id} type="password" autoComplete="off" value={token} onChange={(event) => { active.current?.abort(); active.current = null; setToken(event.target.value); setState({ status: "idle" }); }} className="min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-card px-3 text-fg" />
          <button type="button" disabled={state.status === "checking"} onClick={() => void check()} className="min-h-11 rounded-lg border border-line bg-card px-3 font-semibold text-fg focus-visible:ring-2 focus-visible:ring-accent">{bt("상태 확인", "Check status")}</button>
        </div>
        <p aria-live="polite">
          {state.status === "checking" ? bt("확인 중…", "Checking…") : state.status === "error" ? bt("로컬 브리지에 연결하지 못했어요. 실행 상태와 허용 도메인을 확인하세요.", "Could not reach the local bridge. Check that it is running and allows this domain.") : state.status === "success" ? verified ? bt("브리지 연결 및 토큰 확인 완료", "Bridge reachable; token verified") : state.health.tokenVerified === false ? bt("브리지 연결됨 · 토큰 불일치", "Bridge reachable; token not verified") : bt("브리지 연결됨 · 상세 정보는 토큰 필요", "Bridge reachable; token required for details") : null}
        </p>
        {verified ? <div className="space-y-1"><p>GPU: {typeof verified.gpu?.name === "string" ? verified.gpu.name : bt("정보 없음", "Unavailable")}</p><p>Ollama: {verified.ollama?.reachable === true ? bt("연결됨", "Reachable") : bt("연결되지 않음", "Not reachable")}</p>{models.length > 0 ? <p className="break-words">{models.join(", ")}</p> : null}</div> : null}
      </div>
    </details>
  );
}
