import { authRestStatusText } from "./auth-rest-status-i18n";
import { useEffect, useId, useRef, useState } from "react";

import { signInWithGoogleIdToken } from "@/domains/auth/public/session/auth-session-store";

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (config: {
            client_id: string;
            callback: (response: { credential?: string }) => void;
            auto_select?: boolean;
            cancel_on_tap_outside?: boolean;
            use_fedcm_for_button?: boolean;
          }) => void;
          renderButton: (
            parent: HTMLElement,
            options: {
              theme?: "outline" | "filled_blue" | "filled_black";
              size?: "large" | "medium" | "small";
              text?: "signin_with" | "signup_with" | "continue_with" | "signin";
              shape?: "rectangular" | "pill" | "circle" | "square";
              width?: number;
            },
          ) => void;
        };
      };
    };
  }
}

const GIS_SRC = "https://accounts.google.com/gsi/client";
const GIS_LOAD_TIMEOUT_MS = 12_000;
let gisLoader: Promise<void> | null = null;
let initializedClientId: string | null = null;
let activeCredentialHandler: ((credential?: string) => void) | null = null;

function loadGoogleIdentityServices(): Promise<void> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error(authRestStatusText("authRest.status.google.browserOnly", "Google 로그인은 브라우저에서만 사용할 수 있어요.")));
  }
  if (window.google?.accounts?.id) return Promise.resolve();
  if (gisLoader) return gisLoader;

  gisLoader = new Promise<void>((resolve, reject) => {
    let settled = false;
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${GIS_SRC}"]`);
    const script = existing ?? document.createElement("script");

    const cleanup = () => {
      window.clearTimeout(timeout);
      script.removeEventListener("load", onLoad);
      script.removeEventListener("error", onError);
    };
    const fail = () => {
      if (settled) return;
      settled = true;
      cleanup();
      if (!window.google?.accounts?.id) script.remove();
      gisLoader = null;
      reject(new Error(authRestStatusText("authRest.status.google.moduleLoadFailed", "Google 로그인 모듈을 불러오지 못했어요.")));
    };
    const onLoad = () => {
      if (!window.google?.accounts?.id) {
        fail();
        return;
      }
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };
    const onError = () => fail();
    const timeout = window.setTimeout(fail, GIS_LOAD_TIMEOUT_MS);

    script.addEventListener("load", onLoad, { once: true });
    script.addEventListener("error", onError, { once: true });
    if (!existing) {
      script.src = GIS_SRC;
      script.async = true;
      script.defer = true;
      script.referrerPolicy = "strict-origin-when-cross-origin";
      document.head.appendChild(script);
    }
  });

  return gisLoader;
}

function initializeGoogleIdentity(clientId: string): void {
  const api = window.google?.accounts?.id;
  if (!api) throw new Error(authRestStatusText("authRest.status.google.moduleNotReady", "Google 로그인 모듈이 준비되지 않았어요."));
  if (initializedClientId && initializedClientId !== clientId) {
    throw new Error(authRestStatusText("authRest.status.google.configChanged", "Google 로그인 설정이 변경되어 페이지를 새로고침해야 해요."));
  }
  if (initializedClientId === clientId) return;

  api.initialize({
    client_id: clientId,
    auto_select: false,
    cancel_on_tap_outside: true,
    // Studio의 cross-origin isolation에서도 popup opener 의존도를 낮추도록 FedCM 버튼을 우선한다.
    use_fedcm_for_button: true,
    callback: (response) => activeCredentialHandler?.(response.credential),
  });
  initializedClientId = clientId;
}

type GoogleIdentityButtonProps = {
  clientId: string;
  onSuccess: () => void;
  ageConfirmed?: boolean;
  submitCredential?: (
    credential: string,
    options: { signal: AbortSignal },
  ) => Promise<{ ok: boolean; error?: string | null }>;
  /** Signed-state authorization-code fallback, supplied only from verified discovery. */
  onRedirectFallback?: () => void;
};

type GoogleIdentityState =
  | { status: "loading" | "ready" | "submitting" | "redirecting" }
  | {
      status: "error";
      phase: "load" | "signin";
      message: string;
    };

export function GoogleIdentityButton({
  clientId,
  onSuccess,
  ageConfirmed = false,
  submitCredential,
  onRedirectFallback,
}: GoogleIdentityButtonProps) {
  const holderRef = useRef<HTMLDivElement | null>(null);
  const ageConfirmedRef = useRef(ageConfirmed);
  ageConfirmedRef.current = ageConfirmed;
  const redirectStartedRef = useRef(false);
  const credentialInFlightRef = useRef(false);
  const fallbackDescriptionId = useId();
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<GoogleIdentityState>({ status: "loading" });

  useEffect(() => {
    let active = true;
    let inFlight = false;
    let lastWidth = 0;
    let observer: ResizeObserver | null = null;
    const requestController = new AbortController();

    redirectStartedRef.current = false;
    credentialInFlightRef.current = false;
    setState({ status: "loading" });

    const fail = (phase: "load" | "signin", message: string) => {
      if (!active || redirectStartedRef.current) return;
      setState({ status: "error", phase, message });
    };

    const handleCredential = async (credential?: string) => {
      if (!active || inFlight || redirectStartedRef.current) return;
      if (!credential) {
        fail("signin", authRestStatusText("authRest.status.google.emptyResponse", "Google 로그인 응답이 비어 있어요. 다시 시도해 주세요."));
        return;
      }
      inFlight = true;
      credentialInFlightRef.current = true;
      setState({ status: "submitting" });
      try {
        const result = submitCredential
          ? await submitCredential(credential, { signal: requestController.signal })
          : await signInWithGoogleIdToken(credential, {
              signal: requestController.signal,
              ageConfirmed: ageConfirmedRef.current,
            });
        if (!active) return;
        if (result.ok) {
          onSuccess();
          return;
        }
        fail(
          "signin",
          result.error ?? authRestStatusText("authRest.status.google.accountCheckFailed", "Google 계정을 확인하지 못했어요. 다시 시도해 주세요."),
        );
      } catch {
        // Transport and custom account-link adapters may reject. Do not leave
        // the button submitting forever or expose credentials from raw errors.
        fail("signin", authRestStatusText("authRest.status.google.signInFailed", "Google 로그인을 완료하지 못했어요. 잠시 후 다시 시도해 주세요."));
      } finally {
        inFlight = false;
        if (active) credentialInFlightRef.current = false;
      }
    };

    const renderButton = () => {
      const holder = holderRef.current;
      const api = window.google?.accounts?.id;
      if (!holder || !api) return;
      const availableWidth = holder.parentElement?.clientWidth ?? 320;
      const width = Math.max(200, Math.min(400, Math.floor(availableWidth)));
      if (width === lastWidth && holder.childElementCount > 0) return;
      lastWidth = width;
      holder.replaceChildren();
      api.renderButton(holder, {
        theme: "outline",
        size: "large",
        width,
        text: "continue_with",
        shape: "rectangular",
      });
    };

    void loadGoogleIdentityServices()
      .then(() => {
        if (!active || redirectStartedRef.current) return;
        initializeGoogleIdentity(clientId);
        activeCredentialHandler = handleCredential;
        renderButton();
        if (typeof ResizeObserver !== "undefined" && holderRef.current?.parentElement) {
          observer = new ResizeObserver(renderButton);
          observer.observe(holderRef.current.parentElement);
        }
        setState({ status: "ready" });
      })
      .catch((error: unknown) => {
        const message =
          error instanceof Error
            ? error.message
            : authRestStatusText("authRest.status.google.loadFailed", "Google 로그인을 불러오지 못했어요. 다시 시도해 주세요.");
        fail("load", message);
      });

    return () => {
      active = false;
      credentialInFlightRef.current = false;
      requestController.abort();
      observer?.disconnect();
      if (activeCredentialHandler === handleCredential) activeCredentialHandler = null;
    };
  }, [attempt, clientId, onSuccess, submitCredential]);

  useEffect(() => {
    const restoreAfterBack = (event: PageTransitionEvent) => {
      if (!event.persisted || !redirectStartedRef.current) return;
      redirectStartedRef.current = false;
      setAttempt((value) => value + 1);
    };
    window.addEventListener("pageshow", restoreAfterBack);
    return () => window.removeEventListener("pageshow", restoreAfterBack);
  }, []);

  const startRedirect = () => {
    if (!onRedirectFallback || redirectStartedRef.current || credentialInFlightRef.current) return;
    redirectStartedRef.current = true;
    setState({ status: "redirecting" });
    try {
      onRedirectFallback();
    } catch {
      redirectStartedRef.current = false;
      setState({
        status: "error",
        phase: "signin",
        message: authRestStatusText("authRest.status.google.signInFailed", "Google 로그인을 완료하지 못했어요. 잠시 후 다시 시도해 주세요."),
      });
    }
  };

  const buttonVisible = state.status === "ready" || state.status === "submitting";
  const busy = state.status === "submitting" || state.status === "redirecting";

  return (
    <div className="min-h-11 w-full space-y-2">
      <div className="relative overflow-hidden rounded-xl" aria-busy={state.status === "loading" || busy}>
        <div
          ref={holderRef}
          hidden={!buttonVisible}
          className={state.status === "submitting" ? "pointer-events-none flex justify-center opacity-45" : "flex justify-center"}
        />
        {state.status === "loading" && (
          <div
            className="flex h-11 w-full items-center justify-center rounded-xl border border-line bg-panel text-xs text-fg-3"
            role="status"
          >
            {authRestStatusText("authRest.status.google.preparing", "Google 로그인 준비 중…")}
          </div>
        )}
        {state.status === "submitting" && (
          <div
            className="absolute inset-0 flex items-center justify-center rounded-xl bg-card/90 text-xs font-semibold text-fg-2"
            role="status"
          >
            {authRestStatusText("authRest.status.google.checkingAccount", "Google 계정 확인 중…")}
          </div>
        )}
        {state.status === "redirecting" && (
          <p className="py-3 text-center text-xs text-fg-2" role="status">
            {authRestStatusText("authRest.status.google.redirecting", "Google 로그인 페이지로 이동 중…")}
          </p>
        )}
        {state.status === "error" && (
          <div className="rounded-xl border border-bad/35 bg-bad/5 p-3 text-center">
            <p className="text-xs leading-relaxed text-bad" role="alert">
              {state.message}
            </p>
            <button
              type="button"
              onClick={() => setAttempt((value) => value + 1)}
              className="mt-2 min-h-11 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
            >
              {state.phase === "load"
                ? authRestStatusText("authRest.status.google.retryLoadModule", "Google 로그인 모듈 다시 불러오기")
                : authRestStatusText("authRest.status.google.retry", "Google로 다시 시도")}
            </button>
          </div>
        )}
      </div>
      {onRedirectFallback && (
        <div className="text-center">
          <button
            type="button"
            onClick={startRedirect}
            disabled={busy}
            aria-describedby={fallbackDescriptionId}
            className="min-h-11 w-full rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 disabled:cursor-wait disabled:opacity-50"
          >
            {authRestStatusText("authRest.status.google.redirectFallback", "다른 방식으로 Google 로그인")}
          </button>
          <p id={fallbackDescriptionId} className="mt-1 text-balance break-keep text-xs leading-relaxed text-fg-3">
            {authRestStatusText("authRest.status.google.redirectHint", "Google 버튼이 반응하지 않으면 로그인 페이지로 이동해 계속할 수 있어요.")}
          </p>
        </div>
      )}
    </div>
  );
}
