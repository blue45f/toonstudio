import { AI_TRANSMISSION_POLICY_VERSION, openRouterRegionForBaseUrl, type OpenRouterPrivacySettings } from "@toonstudio/contracts/studio-ai-transmission-policy";

import { useT } from "@/shared/lib/i18n";

import { isOpenRouterConnection } from "./ai-data-transfer-policy";
import "./ai-data-transfer-i18n";

const INPUT = "min-h-11 w-full rounded-lg border border-line bg-panel p-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent";
const PROVIDER_EXAMPLES = ["google-vertex", "deepinfra"] as const;

export function AiDataTransferPolicyFields({ baseUrl, keyLabel, keyAvailable, value, onChange }: {
  readonly baseUrl: string;
  readonly keyLabel: string;
  readonly keyAvailable: boolean;
  readonly value?: OpenRouterPrivacySettings;
  readonly onChange: (value: OpenRouterPrivacySettings) => void;
}) {
  const t = useT();
  if (!isOpenRouterConnection(baseUrl)) return null;
  const region = openRouterRegionForBaseUrl(baseUrl);
  const current: OpenRouterPrivacySettings = value ?? {
    policyVersion: AI_TRANSMISSION_POLICY_VERSION,
    confirmed: false,
    allowedProviders: [],
    region: region ?? "global",
  };
  const confirmed = current.confirmed
    && current.policyVersion === AI_TRANSMISSION_POLICY_VERSION
    && current.region === region;

  const normalizedProviders = current.allowedProviders.map((provider) => provider.trim()).filter(Boolean);
  const toggleProviderExample = (providerId: string) => {
    const next = normalizedProviders.includes(providerId)
      ? normalizedProviders.filter((provider) => provider !== providerId)
      : [...normalizedProviders, providerId];
    onChange({ ...current, allowedProviders: next, confirmed: false });
  };

  return (
    <fieldset className="min-w-0 space-y-3 rounded-lg border border-line p-3 [word-break:keep-all] md:col-span-full">
      <legend className="px-1 text-sm font-semibold">{keyLabel} · {t("shared.aiTransfer.settings.title", "OpenRouter 데이터 처리 확인")}</legend>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line/70 bg-card/60 px-3 py-2 text-xs text-fg-2">
        <span className="font-semibold tabular-nums">{t("shared.aiTransfer.settings.version", "적용 정책")} {AI_TRANSMISSION_POLICY_VERSION} · {t(`shared.aiTransfer.region.${region ?? "invalid"}`, "공식 API 주소 확인 필요")}</span>
        <span className={`rounded-full border px-2 py-0.5 font-bold ${confirmed ? "border-good/35 bg-good/10 text-good" : "border-warn/35 bg-warn/10 text-warn"}`}>
          {confirmed ? t("shared.aiTransfer.settings.confirmedBadge", "직접 확인됨") : t("shared.aiTransfer.settings.pendingBadge", "확인 필요")}
        </span>
      </div>
      <p className="text-sm leading-6 text-fg-2">{t("shared.aiTransfer.settings.manualVerification", "이 키가 속한 OpenRouter 계정에서 아래 설정을 직접 확인해 주세요. 이 체크는 사용자의 확인 기록이며, ToonStudio가 계정 상태를 자동 검증한 결과는 아니에요.")}</p>
      <ul className="space-y-1.5 rounded-lg border border-line/70 bg-card/50 px-3 py-2.5 text-sm leading-6 text-fg-2">
        <li className="flex items-start gap-2"><span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-fg-3" /><span>{t("shared.aiTransfer.settings.training", "OpenRouter 자체의 입출력 제품 개선 사용에 동의하지 않았고, 유료·무료 제공자 모두 학습 사용을 허용하지 않아요.")}</span></li>
        <li className="flex items-start gap-2"><span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-fg-3" /><span>{t("shared.aiTransfer.settings.zdr", "Google과 그 밖의 제공자 모두 ZDR only로 설정하고 Safety Retention을 허용하지 않아요.")}</span></li>
        <li className="flex items-start gap-2"><span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-fg-3" /><span>{t("shared.aiTransfer.settings.storage", "프롬프트·대화 로그, 임시 생성물 보관, Response Cache와 Broadcast를 껐어요.")}</span></li>
        <li className="flex items-start gap-2"><span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-fg-3" /><span>{t("shared.aiTransfer.settings.plugins", "웹 검색과 모든 플러그인·도구를 껐고, 조직에서 강제하는 설정도 확인했어요.")}</span></li>
        <li className="flex items-start gap-2"><span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-fg-3" /><span>{t("shared.aiTransfer.settings.providers", "아래에 적은 제공자의 처리 지역과 학습·보관 조건을 확인했어요.")}</span></li>
      </ul>
      <div className="flex flex-wrap gap-3 text-sm">
        <a className="inline-flex min-h-11 items-center text-accent underline" href="https://openrouter.ai/settings/privacy" target="_blank" rel="noopener noreferrer">{t("shared.aiTransfer.settings.openPrivacy", "OpenRouter 개인정보 설정")}</a>
        <a className="inline-flex min-h-11 items-center text-accent underline" href="https://openrouter.ai/data-processing-agreement" target="_blank" rel="noopener noreferrer">{t("shared.aiTransfer.settings.openDpa", "데이터 처리 조건 보기")}</a>
      </div>
      <div className="space-y-2">
        <div role="group" aria-label={t("shared.aiTransfer.settings.providerExamples", "허용 제공자 예시")} className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs font-semibold text-fg-3">{t("shared.aiTransfer.settings.addExample", "예시 추가")}</span>
          {PROVIDER_EXAMPLES.map((providerId) => {
            const active = normalizedProviders.includes(providerId);
            return (
              <button
                key={providerId}
                type="button"
                aria-pressed={active}
                onClick={() => toggleProviderExample(providerId)}
                className={`min-h-11 rounded-full border px-3 font-mono text-xs font-semibold transition-[transform,border-color,background-color,color] duration-150 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transform-none motion-reduce:transition-none ${active ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg"}`}
              >
                {providerId}
              </button>
            );
          })}
        </div>
        <label className="block space-y-1 text-sm">
          <span>{t("shared.aiTransfer.settings.allowlist", "직접 확인한 제공자 ID (쉼표로 구분)")}</span>
          <input className={INPUT} autoComplete="off" spellCheck={false} maxLength={3000} value={current.allowedProviders.join(", ")} onChange={(event) => onChange({ ...current, allowedProviders: event.target.value.split(",").map((provider) => provider.trim()), confirmed: false })} />
        </label>
      </div>
      <p className="text-xs leading-5 text-fg-2">{t("shared.aiTransfer.settings.scope", "개인정보·민감정보가 없는 공개 텍스트나 미공개 창작 텍스트만 요청마다 검토해 전송해요. 제공자 ID가 비어 있거나 조건을 확인하지 못하면 이 연결은 사용하지 않아요.")}</p>
      <label className="flex min-h-11 items-start gap-2 text-sm leading-6">
        <input type="checkbox" className="mt-1.5 size-4 shrink-0" checked={confirmed} disabled={!keyAvailable || !region || !normalizedProviders.length} onChange={(event) => onChange({ ...current, policyVersion: AI_TRANSMISSION_POLICY_VERSION, region: region ?? "global", confirmed: event.target.checked })} />
        <span>{t("shared.aiTransfer.settings.confirm", "이 키의 계정 설정과 허용 제공자를 직접 확인했어요. 키·주소·허용 제공자가 바뀌면 다시 확인할게요.")}</span>
      </label>
    </fieldset>
  );
}
