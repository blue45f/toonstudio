import { Loader2, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useId, useState } from "react";

import {
  GoogleIdentityButton,
  parseAuthProviderDiscovery,
  type AuthProviderDiscovery,
} from "@/domains/auth/public/connected-accounts";
import { api, apiPath } from "@/platform/api";
import { reauthenticateWithPassword } from "@/platform/me-client";
import { translateBilingualValueForActiveLocale } from "@/shared/lib/i18n-bilingual-copy";

import {
  responseErrorMessage,
  type ReauthProviderId,
} from "./reauthentication-flow";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("ReauthenticationPanel", ko, en);

export interface ReauthenticationAccounts {
  readonly password: boolean;
  readonly providers: readonly ReauthProviderId[];
}

const PROVIDER_LABELS: Record<ReauthProviderId, string> = {
  google: "Google",
  apple: "Apple",
  kakao: "카카오",
  naver: "네이버",
  github: "GitHub",
};

interface ReauthenticationPanelProps {
  /** 재인증 리다이렉트 복귀 경로(서버 허용 목록 안의 값). */
  readonly returnTo: string;
  /** 이미 불러온 연결 정보. 없으면 패널이 직접 조회한다. */
  readonly accounts?: ReauthenticationAccounts | null;
  readonly discovery?: AuthProviderDiscovery;
  /** 같은 화면에서 본인 확인이 끝났을 때 원래 동작을 재시도한다. */
  readonly onVerified?: () => void;
  /** 제공자 리다이렉트로 떠나기 직전 대기 동작을 저장한다. */
  readonly onBeforeRedirect?: () => void;
}

/**
 * 최근 본인 인증(step-up) 패널. 비밀번호가 있으면 비밀번호로,
 * 연결된 제공자가 있으면 제공자 재인증으로 최근 인증을 새로 받는다.
 * 비밀번호 없는 계정도 로그인 제공자로 다시 인증할 수 있다.
 */
export function ReauthenticationPanel({
  returnTo,
  accounts: accountsProp,
  discovery: discoveryProp,
  onVerified,
  onBeforeRedirect,
}: ReauthenticationPanelProps) {
  const passwordInputId = useId();
  const [accounts, setAccounts] = useState<ReauthenticationAccounts | null>(
    accountsProp ?? null,
  );
  const [discovery, setDiscovery] = useState<AuthProviderDiscovery>(
    discoveryProp ?? {},
  );
  const [loadFailed, setLoadFailed] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (accountsProp) setAccounts(accountsProp);
  }, [accountsProp]);
  useEffect(() => {
    if (discoveryProp) setDiscovery(discoveryProp);
  }, [discoveryProp]);

  useEffect(() => {
    if (accountsProp && discoveryProp) return;
    let active = true;
    void (async () => {
      try {
        const [accountResponse, providerResponse] = await Promise.all([
          api.raw(apiPath("/auth/accounts"), {
            method: "GET",
            cache: "no-store",
            throwHttpErrors: false,
          }),
          api.raw(apiPath("/auth/providers"), {
            method: "GET",
            cache: "no-store",
            throwHttpErrors: false,
          }),
        ]);
        const accountPayload = await accountResponse
          .json<ReauthenticationAccounts>()
          .catch(() => null);
        const providerPayload = await providerResponse
          .json<unknown>()
          .catch(() => null);
        if (!active) return;
        if (!accountResponse.ok || !accountPayload) {
          setLoadFailed(true);
          return;
        }
        if (!accountsProp) setAccounts(accountPayload);
        if (!discoveryProp) {
          setDiscovery(parseAuthProviderDiscovery(providerPayload));
        }
      } catch {
        if (active) setLoadFailed(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [accountsProp, discoveryProp]);

  const submitPassword = async () => {
    if (!password || busy) return;
    setBusy(true);
    setError(null);
    try {
      await reauthenticateWithPassword(password);
      setPassword("");
      onVerified?.();
    } catch (caught) {
      setError(caught instanceof Error
        ? caught.message
        : bi("본인 확인을 하지 못했어요.", "Could not verify your identity."));
    } finally {
      setBusy(false);
    }
  };

  const submitGoogleCredential = useCallback(async (
    credential: string,
    options: { signal: AbortSignal },
  ) => {
    setError(null);
    try {
      const response = await api.raw(
        apiPath("/auth/oauth/google/reauthenticate"),
        {
          method: "POST",
          throwHttpErrors: false,
          json: { idToken: credential },
          signal: options.signal,
        },
      );
      const payload = await response.json<unknown>().catch(() => null);
      if (!response.ok) {
        return {
          ok: false,
          error: responseErrorMessage(
            payload,
            bi("Google 본인 확인을 마치지 못했어요.", "Google verification did not finish."),
          ),
        };
      }
      return { ok: true, error: null };
    } catch (caught) {
      if (caught instanceof DOMException && caught.name === "AbortError") {
        return { ok: false, error: bi("Google 본인 확인이 취소됐어요.", "Google verification was cancelled.") };
      }
      return { ok: false, error: bi("본인 확인 서버에 접속하지 못했어요.", "Could not reach the verification server.") };
    }
  }, []);

  const startRedirectReauth = (provider: ReauthProviderId) => {
    setError(null);
    onBeforeRedirect?.();
    globalThis.location.assign(
      apiPath(
        `/auth/oauth/${provider}/reauth/start?returnTo=${encodeURIComponent(returnTo)}`,
      ),
    );
  };

  const linkedProviders = accounts?.providers ?? [];
  const googleDiscovery = discovery.google;
  const googleClientId = linkedProviders.includes("google")
    && googleDiscovery?.mode === "oauth"
    ? googleDiscovery.clientId
    : undefined;

  return (
    <div className="rounded-xl border border-line bg-panel/60 p-4">
      <p className="flex items-center gap-1.5 text-xs font-bold text-fg">
        <ShieldCheck size={14} aria-hidden />
        {bi("본인 확인", "Verify your identity")}
      </p>
      <p className="mt-1 text-xs leading-relaxed text-fg-3">
        {bi(
          "이 동작은 최근 본인 인증 뒤 10분 안에만 진행돼요. 비밀번호나 연결된 로그인 수단으로 확인해 주세요.",
          "This action requires identity verification within the last 10 minutes. Use your password or a linked sign-in method.",
        )}
      </p>

      {!accounts && !loadFailed ? (
        <p className="mt-3 flex items-center gap-2 text-xs text-fg-3" role="status">
          <Loader2 size={14} className="animate-spin" aria-hidden />
          {bi("로그인 수단 확인 중…", "Checking sign-in methods…")}
        </p>
      ) : null}
      {loadFailed ? (
        <p className="mt-3 text-xs leading-relaxed text-bad" role="alert">
          {bi(
            "로그인 수단을 불러오지 못했어요. 비밀번호가 있는 계정은 아래에서 확인할 수 있어요.",
            "Couldn't load your sign-in methods. Accounts with a password can verify below.",
          )}
        </p>
      ) : null}

      {accounts?.password || loadFailed ? (
        <div className="mt-3">
          <label htmlFor={passwordInputId} className="text-xs font-bold text-fg">
            {bi("본인 확인 비밀번호", "Password for identity check")}
          </label>
          <div className="mt-2 flex flex-wrap gap-2">
            <input
              id={passwordInputId}
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.currentTarget.value)}
              className="min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-panel px-3 py-2 text-sm text-fg"
            />
            <button
              type="button"
              onClick={() => { void submitPassword(); }}
              disabled={!password || busy}
              className="inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg transition-colors hover:bg-raised disabled:cursor-not-allowed disabled:opacity-45"
            >
              {busy
                ? bi("확인 중…", "Verifying…")
                : bi("본인 확인", "Verify identity")}
            </button>
          </div>
        </div>
      ) : null}

      {linkedProviders.length > 0 ? (
        <div className="mt-3 flex flex-col gap-2">
          {linkedProviders.map((provider) => {
            const info = discovery[provider];
            const canRedirect = info?.mode === "oauth" && info.redirectAvailable;
            if (provider === "google" && googleClientId) {
              return (
                <div key={provider} className="w-full max-w-72">
                  <GoogleIdentityButton
                    clientId={googleClientId}
                    submitCredential={submitGoogleCredential}
                    onSuccess={() => onVerified?.()}
                    onRedirectFallback={
                      canRedirect
                        ? () => startRedirectReauth("google")
                        : undefined
                    }
                  />
                </div>
              );
            }
            return (
              <button
                key={provider}
                type="button"
                disabled={!canRedirect}
                onClick={() => startRedirectReauth(provider)}
                className="inline-flex min-h-11 items-center justify-center rounded-lg border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg transition-colors hover:bg-raised disabled:cursor-not-allowed disabled:opacity-45"
              >
                {canRedirect
                  ? bi(
                      `${PROVIDER_LABELS[provider]} 계정으로 본인 확인`,
                      `Verify with ${PROVIDER_LABELS[provider]}`,
                    )
                  : bi(
                      `${PROVIDER_LABELS[provider]} 재인증을 사용할 수 없어요`,
                      `${PROVIDER_LABELS[provider]} verification is unavailable`,
                    )}
              </button>
            );
          })}
        </div>
      ) : null}

      {accounts && !accounts.password && linkedProviders.length === 0 ? (
        <p className="mt-3 text-xs leading-relaxed text-bad" role="alert">
          {bi(
            "사용할 수 있는 본인 확인 수단이 없어요. 다시 로그인한 뒤 시도해 주세요.",
            "No verification method is available. Sign in again and retry.",
          )}
        </p>
      ) : null}
      {error ? (
        <p className="mt-3 text-xs font-medium text-bad" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
