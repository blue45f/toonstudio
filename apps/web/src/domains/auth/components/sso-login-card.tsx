import { useState } from "react";

import type { OrganizationSsoDiscoverResult } from "@toonstudio/contracts/organization-sso";

import { apiFetch, apiPath } from "@/platform/api";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { getCurrentUiLocale, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

/**
 * 회사 계정(SSO) 로그인. 로그인 폼의 '회사 계정으로 로그인' 펼침 안에 그려져 제목은 펼침 줄이 맡는다. 회사 이메일로 SSO 제공자를 찾고,
 * 찾은 제공자의 로그인 시작으로 이동한다. 제공자가 없으면 안내만 한다.
 */
export function SsoLoginCard() {
  const bt = useBilingual("SsoLoginCard");
  const locale = getCurrentUiLocale();
  const [email, setEmail] = useState("");
  const [providers, setProviders] = useState<readonly OrganizationSsoDiscoverResult[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [ageConfirmed, setAgeConfirmed] = useState(false);

  const normalizedEmail = email.trim().toLowerCase();
  const emailValid = Boolean(normalizedEmail && normalizedEmail.includes("@"));
  const providerCount = providers?.length ?? 0;

  const discover = async () => {
    if (!emailValid) {
      setError(bt("회사 이메일 주소를 입력해 주세요.", "Enter your work email address."));
      return;
    }
    setBusy(true);
    setError("");
    setProviders(null);
    try {
      const response = await apiFetch(apiPath(`/auth/sso/discover?email=${encodeURIComponent(normalizedEmail)}`));
      if (!response.ok) throw new Error(`discover failed (${response.status})`);
      const result = (await response.json()) as { providers: readonly OrganizationSsoDiscoverResult[] };
      if (result.providers.length === 0) {
        setError(bt(
          "이 이메일로 로그인할 수 있는 회사 계정이 없어요. 조직 관리자에게 문의해 주세요.",
          "No company account matches this email. Contact your organization admin.",
        ));
        return;
      }
      if (result.providers.length === 1) {
        window.location.assign(apiPath(`/auth/sso/${encodeURIComponent(result.providers[0].providerId)}/start${ageConfirmed ? "?ageConfirmed=1" : ""}`));
        return;
      }
      setProviders(result.providers);
    } catch {
      setError(bt(
        "회사 계정 로그인을 확인하지 못했어요. 잠시 후 다시 시도해 주세요.",
        "Couldn't check company sign-in right now. Try again in a moment.",
      ));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-label={bt("회사 계정으로 로그인", "Sign in with a company account")}
    >
      <p className="text-xs leading-relaxed text-fg-3 [word-break:keep-all]">
        {bt(
          "회사 이메일을 입력하면 Google Workspace·Entra ID SSO 제공자를 자동 탐색해요.",
          "Enter your work email to discover Google Workspace or Entra ID SSO providers.",
        )}
      </p>
      <SurfaceTelemetryAudioHud
        className="mt-2.5"
        testId="sso-login-telemetry-hud"
        audioButtonTestId="sso-login-telemetry-audio-btn"
        locale={locale === "en" ? "en" : "ko"}
        title={bt("기업 SSO 연결 준비도", "Enterprise SSO readiness")}
        summaryBadge={busy ? bt("탐색 중", "Checking") : emailValid ? bt("도메인 확인", "Domain valid") : bt("입력 대기", "Awaiting email")}
        segments={[
          { id: "domain", label: bt("이메일 형식", "Email check"), value: emailValid ? 1 : 0, tone: emailValid ? "good" : "muted" },
          { id: "providers", label: bt("탐색 제공자", "Providers"), value: providerCount, tone: "accent" },
          { id: "alerts", label: bt("확인 필요", "Alerts"), value: error ? 1 : 0, tone: error ? "warn" : "cool" },
        ]}
      />
      <div className="mt-3 flex flex-wrap gap-2">
        <label className="sr-only" htmlFor="sso-login-email">
          {bt("회사 이메일", "Work email")}
        </label>
        <input
          id="sso-login-email"
          type="email"
          autoComplete="email"
          className="min-h-11 min-w-[12rem] flex-1 rounded-xl border border-line bg-canvas px-3 text-base sm:text-sm text-fg outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
          value={email}
          placeholder="name@company.com"
          inputMode="email"
          enterKeyHint="go"
          disabled={busy}
          onChange={(event) => setEmail(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing && !busy) {
              event.preventDefault();
              void discover();
            }
          }}
        />
        <button
          type="button"
          disabled={busy}
          onClick={() => void discover()}
          className="min-h-11 grow whitespace-nowrap rounded-xl border border-line-strong bg-raised px-4 text-sm font-semibold text-fg outline-none transition-colors hover:border-fg-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50"
        >
          {busy ? bt("찾는 중…", "Finding…") : bt("회사 계정 찾기", "Find company account")}
        </button>
      </div>
      <label className="mt-3 flex min-h-11 items-start gap-2.5 text-sm leading-6 text-fg-2">
        <input
          type="checkbox"
          className="mt-1 size-5 shrink-0"
          checked={ageConfirmed}
          onChange={(event) => setAgeConfirmed(event.target.checked)}
        />
        <span>
          {bt(
            "만 14세 이상이에요. 베타 기간에는 만 14세 미만 가입을 받지 않아요.",
            "I am 14 or older. During the beta, sign-ups under 14 are not accepted.",
          )}
        </span>
      </label>
      {error && <p role="alert" className="mt-2 text-xs leading-relaxed text-bad">{error}</p>}
      {providers && providers.length > 1 && (
        <ul className="mt-3 space-y-2">
          {providers.map((provider) => (
            <li key={provider.providerId}>
              <button
                type="button"
                onClick={() => window.location.assign(apiPath(`/auth/sso/${encodeURIComponent(provider.providerId)}/start${ageConfirmed ? "?ageConfirmed=1" : ""}`))}
                className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-line bg-raised px-3 py-2 text-sm font-bold text-fg outline-none transition-opacity hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <span className="min-w-0 text-center [overflow-wrap:anywhere]">
                  {bt(
                    `${provider.displayName}(${provider.issuerHost})로 계속하기`,
                    `Continue with ${provider.displayName} (${provider.issuerHost})`,
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
