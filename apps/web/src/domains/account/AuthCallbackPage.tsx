import { FileSpreadsheet, Loader2, RotateCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import {
  buildOAuthCallbackReceiptCsv,
  sanitizeOAuthReturnPath,
  type OAuthCallbackMode,
} from "./oauth-callback-receipt";

import { completeOAuthLogin } from "@/domains/auth/public/session/auth-session-store";
import { api, apiPath } from "@/platform/api";
import { StatePicture } from "@/domains/auth/public/StatePicture";
import { Container } from "@/shared/components/section";
import { ToonStudioMark } from "@/shared/components/toonstudio-mark";
import { useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import { sanitizeAuthReturnPath } from "./auth-entry-audit";

const AUTH_RETURN_NEXT_STORAGE_KEY = "toonstudio:auth-return-next";

type Phase = "working" | "done" | "error";

type OAuthResult = { user?: { id?: string } | null; error?: string } | null;
type OAuthSessionResult = {
  authenticated?: boolean;
  user?: { id?: string } | null;
  error?: string;
} | null;

const ERROR_LABEL_KEYS: Record<string, string> = {
  bad_state: "auth.callback.error.badState",
  no_code: "auth.callback.error.noCode",
  oauth_failed: "auth.callback.error.oauthFailed",
  oauth_unavailable: "auth.callback.error.oauthFailed",
  unsupported: "auth.callback.error.unsupported",
  access_denied: "auth.callback.error.accessDenied",
  account_link_required: "auth.callback.error.oauthFailed",
  age_confirmation_required: "auth.callback.error.ageConfirmationRequired",
  sso_age_confirmation_required: "auth.callback.error.ageConfirmationRequired",
  account_blocked: "auth.callback.error.oauthFailed",
  identity_already_linked: "auth.callback.error.oauthFailed",
  provider_already_linked: "auth.callback.error.oauthFailed",
};

function parseHash(): Record<string, string> {
  const raw = typeof window !== "undefined" ? globalThis.location.hash.replace(/^#/, "") : "";
  return Object.fromEntries(new URLSearchParams(raw));
}

function consumeStoredReturnPath(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(AUTH_RETURN_NEXT_STORAGE_KEY);
    window.sessionStorage.removeItem(AUTH_RETURN_NEXT_STORAGE_KEY);
    return sanitizeAuthReturnPath(raw);
  } catch {
    return null;
  }
}

function parseQuery(): Record<string, string> {
  const raw = typeof window !== "undefined" ? globalThis.location.search.replace(/^\?/, "") : "";
  return Object.fromEntries(new URLSearchParams(raw));
}

function detectCallbackMode(params: Record<string, string>): OAuthCallbackMode {
  if (params.linked) return "linked";
  if (params.session === "1") return "session";
  if (params.t) return "exchange";
  if (params.demo === "google" || params.demo === "kakao" || params.demo === "naver") return "demo";
  return "invalid";
}

export function AuthCallbackPage() {
  const navigate = useNavigate();
  const [phase, setPhase] = useState<Phase>("working");
  const [messageKey, setMessageKey] = useState("auth.callback.message.working");
  const [demo, setDemo] = useState(false);
  const [slow, setSlow] = useState(false);
  const [checkedAtIso, setCheckedAtIso] = useState("");
  const ran = useRef(false); // 콜백 완료 요청은 한 번만 실행 — StrictMode 이중 실행 방지
  const redirectTimerRef = useRef<ReturnType<typeof globalThis.setTimeout> | undefined>(undefined);
  const t = useT();
  const bt = useBilingual("domains.account.AuthCallbackPage");

  const hashParams = parseHash();
  const queryParams = parseQuery();
  const safeNext = sanitizeOAuthReturnPath(queryParams.next ?? hashParams.next);
  const loginHref = safeNext ? `/auth/login?next=${encodeURIComponent(safeNext)}` : "/auth/login";
  const callbackMode = detectCallbackMode(hashParams);
  const resolvedDestination = hashParams.linked ? "/settings#account-security" : (safeNext ?? "/");
  const canRetry = phase === "error" && !hashParams.error && callbackMode !== "invalid";

  useEffect(() => () => {
    if (redirectTimerRef.current !== undefined) {
      globalThis.clearTimeout(redirectTimerRef.current);
      redirectTimerRef.current = undefined;
    }
  }, []);

  // 처리가 길어지면 멈춘 화면으로 남지 않게, 돌아갈 길을 상태 안에 함께 보여 준다.
  useEffect(() => {
    if (phase !== "working") return;
    const timer = globalThis.setTimeout(() => setSlow(true), 6000);
    return () => globalThis.clearTimeout(timer);
  }, [phase]);

  const runCallback = useCallback(async () => {
    const params = parseHash();
    const qParams = parseQuery();
    const nextPath = sanitizeOAuthReturnPath(qParams.next ?? params.next) ?? consumeStoredReturnPath();
    const defaultDestination = nextPath ?? "/";

    const finish = (
      user: { id?: string } | null | undefined,
      isDemo: boolean,
      destination = defaultDestination,
    ) => {
      setCheckedAtIso(new Date().toISOString());
      if (!user?.id) {
        setPhase("error");
        setMessageKey("auth.callback.error.noUser");
        return;
      }
      completeOAuthLogin(user as never);
      setDemo(isDemo);
      setPhase("done");
      setMessageKey(isDemo ? "auth.callback.message.doneDemo" : "auth.callback.message.done");
      if (redirectTimerRef.current !== undefined) {
        globalThis.clearTimeout(redirectTimerRef.current);
      }
      redirectTimerRef.current = globalThis.setTimeout(
        () => navigate(destination, { replace: true }),
        isDemo ? 1400 : 700,
      );
    };

    setSlow(false);
    setPhase("working");
    setMessageKey("auth.callback.message.working");

    if (params.error) {
      setCheckedAtIso(new Date().toISOString());
      setPhase("error");
      setMessageKey(ERROR_LABEL_KEYS[params.error] ?? "auth.callback.error.generic");
      return;
    }
    try {
      if (params.session === "1" || params.linked) {
        const res = await api.raw(apiPath("/auth/session"), {
          method: "GET",
          cache: "no-store",
          throwHttpErrors: false,
        });
        const data = await res.json<OAuthSessionResult>().catch(() => null);
        if (!res.ok || data?.authenticated !== true || !data.user) {
          throw new Error(data?.error ?? "session-failed");
        }
        finish(
          data.user,
          false,
          params.linked ? "/settings#account-security" : defaultDestination,
        );
        return;
      }
      if (params.t) {
        const res = await api.raw(apiPath("/auth/oauth/exchange"), {
          method: "POST",
          throwHttpErrors: false,
          json: { token: params.t },
        });
        const data = await res.json<OAuthResult>().catch(() => null);
        if (!res.ok || !data?.user) throw new Error(data?.error ?? "exchange-failed");
        finish(data.user, false, defaultDestination);
        return;
      }
      if (params.demo && (params.demo === "google" || params.demo === "kakao" || params.demo === "naver")) {
        const res = await api.raw(apiPath(`/auth/oauth/${params.demo}/demo`), {
          method: "POST",
          throwHttpErrors: false,
        });
        const data = await res.json<OAuthResult>().catch(() => null);
        if (!res.ok || !data?.user) throw new Error(data?.error ?? "demo-failed");
        finish(data.user, true, defaultDestination);
        return;
      }
      setCheckedAtIso(new Date().toISOString());
      setPhase("error");
      setMessageKey("auth.callback.error.invalidAccess");
    } catch {
      setCheckedAtIso(new Date().toISOString());
      setPhase("error");
      setMessageKey("auth.callback.error.failed");
    }
  }, [navigate]);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    void runCallback();
  }, [runCallback]);

  const handleExportReceiptCsv = () => {
    if (phase === "working") return;
    const nowIso = checkedAtIso || new Date().toISOString();
    const provider = hashParams.linked || hashParams.demo || "session";
    const csv = buildOAuthCallbackReceiptCsv({
      checkedAt: nowIso,
      phase,
      mode: callbackMode,
      provider,
      destination: resolvedDestination,
    });
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `toonstudio-oauth-callback-${nowIso.slice(0, 10)}.csv`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    globalThis.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <Container size="prose" className="py-24">
      <div className="mx-auto max-w-sm rounded-3xl border border-line-strong bg-panel p-7 text-center shadow-xl shadow-scrim/10 sm:p-8">
        <div className="flex items-center justify-center gap-2.5">
          <ToonStudioMark className="size-9 rounded-lg" />
          <p className="font-display text-base font-bold tracking-tight text-fg">ToonStudio</p>
        </div>
        <div className="mt-6 flex flex-col items-center gap-4">
          {phase === "working" && <Loader2 className="size-8 animate-spin text-accent" aria-hidden="true" />}
          {phase === "done" && <StatePicture art="stamp" />}
          {phase === "error" && <StatePicture art="lost" />}
          <div role={phase === "error" ? "alert" : "status"}>
            <h1 className="text-sm font-medium text-fg">{t(messageKey)}</h1>
          </div>
          {phase === "working" && slow && (
            <p className="max-w-xs text-xs leading-relaxed text-fg-3">
              {t("auth.callback.slowHelp")}{" "}
              <Link href={loginHref} className="inline-flex min-h-11 items-center font-semibold text-accent hover:underline">
                {t("auth.callback.backToLogin")}
              </Link>
            </p>
          )}
          {demo && (
            <p className="rounded-lg border border-line bg-card px-3 py-2 text-xs leading-relaxed text-fg-3">
              {t("auth.callback.demo.message")}
            </p>
          )}
          {phase === "error" && (
            <div className="flex w-full flex-col items-center gap-2.5">
              {canRetry && (
                <button
                  type="button"
                  data-testid="auth-callback-retry"
                  onClick={() => void runCallback()}
                  className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-line-strong bg-card px-4 text-sm font-semibold text-fg transition-colors hover:bg-raised"
                >
                  <RotateCw className="size-4" aria-hidden />
                  {bt("인증 확인 다시 시도", "Retry verification")}
                </button>
              )}
              <Link
                href={loginHref}
                className="inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-accent px-4 text-sm font-semibold text-on-accent transition-opacity hover:opacity-90"
              >
                {t("auth.callback.backToLogin")}
              </Link>
              <Link href="/" className="inline-flex min-h-11 items-center px-3 text-xs font-semibold text-accent hover:underline">
                {t("common.backToHome")}
              </Link>
            </div>
          )}
          {phase !== "working" && (
            <button
              type="button"
              data-testid="auth-callback-export-csv"
              onClick={handleExportReceiptCsv}
              className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-line bg-card px-4 text-xs font-semibold text-fg-2 transition-colors hover:border-accent/60 hover:text-fg"
            >
              <FileSpreadsheet className="size-4" aria-hidden />
              {bt("인증 처리 기록 CSV", "Export callback receipt CSV")}
            </button>
          )}
        </div>
      </div>
    </Container>
  );
}
