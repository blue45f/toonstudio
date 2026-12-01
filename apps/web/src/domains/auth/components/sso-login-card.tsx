import { useState } from "react";
import { translateCurrentStaticSourceText } from "@/shared/lib/i18n-bilingual-copy";
import { apiFetch, apiPath } from "@/platform/api";
import type { OrganizationSsoDiscoverResult } from "@toonstudio/contracts/organization-sso";

function t(text: string): string {
  return translateCurrentStaticSourceText("domains.auth.components.auth.modal", "ko", text);
}

/**
 * 회사 계정(SSO) 로그인 카드. 회사 이메일로 SSO 제공자를 찾고,
 * 찾은 제공자의 로그인 시작으로 이동한다. 제공자가 없으면 안내만 한다.
 */
export function SsoLoginCard() {
  const [email, setEmail] = useState("");
  const [providers, setProviders] = useState<readonly OrganizationSsoDiscoverResult[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const discover = async () => {
    const normalized = email.trim().toLowerCase();
    if (!normalized || !normalized.includes("@")) {
      setError(t("회사 이메일 주소를 입력해 주세요."));
      return;
    }
    setBusy(true);
    setError("");
    setProviders(null);
    try {
      const response = await apiFetch(apiPath(`/auth/sso/discover?email=${encodeURIComponent(normalized)}`));
      if (!response.ok) throw new Error(`discover failed (${response.status})`);
      const result = (await response.json()) as { providers: readonly OrganizationSsoDiscoverResult[] };
      if (result.providers.length === 0) {
        setError(t("이 이메일로 로그인할 수 있는 회사 계정이 없어요. 조직 관리자에게 문의해 주세요."));
        return;
      }
      if (result.providers.length === 1) {
        window.location.assign(apiPath(`/auth/sso/${encodeURIComponent(result.providers[0].providerId)}/start`));
        return;
      }
      setProviders(result.providers);
    } catch {
      setError(t("회사 계정 로그인을 확인하지 못했어요. 잠시 후 다시 시도해 주세요."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label={t("회사 계정으로 로그인")} className="rounded-xl border border-line bg-card px-3.5 py-3">
      <h3 className="text-sm font-semibold text-fg-2">{t("회사 계정으로 로그인")}</h3>
      <p className="mt-1 text-[0.68rem] leading-relaxed text-fg-3">
        {t("구글 워크스페이스·Entra ID 같은 회사 계정으로 로그인해요. 회사 이메일을 입력하면 로그인할 수 있는 회사 계정을 찾아요.")}
      </p>
      <div className="mt-3 flex gap-2">
        <label className="sr-only" htmlFor="sso-login-email">{t("회사 이메일")}</label>
        <input
          id="sso-login-email"
          type="email"
          autoComplete="email"
          className="min-h-11 flex-1 rounded-xl border border-line bg-canvas px-3 text-sm text-fg outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
          value={email}
          placeholder={t("name@example.com")}
          onChange={(event) => setEmail(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void discover();
            }
          }}
        />
        <button
          type="button"
          disabled={busy}
          onClick={() => void discover()}
          className="min-h-11 rounded-xl bg-accent px-4 text-sm font-bold text-white outline-none transition-opacity hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50"
        >
          {t("회사 계정 찾기")}
        </button>
      </div>
      {error && <p role="alert" className="mt-2 text-xs leading-relaxed text-bad">{error}</p>}
      {providers && providers.length > 1 && (
        <ul className="mt-3 space-y-2">
          {providers.map((provider) => (
            <li key={provider.providerId}>
              <button
                type="button"
                onClick={() => window.location.assign(apiPath(`/auth/sso/${encodeURIComponent(provider.providerId)}/start`))}
                className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-line bg-raised px-3 text-sm font-bold text-fg outline-none transition-opacity hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                {t(`${provider.displayName}(${provider.issuerHost})로 계속하기`)}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
