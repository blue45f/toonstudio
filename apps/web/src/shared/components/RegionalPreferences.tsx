import { useMemo } from "react";

import { LanguagePicker } from "./LanguagePicker";
import {
  REGION_COUNTRY_SUGGESTIONS,
  REGION_CURRENCY_SUGGESTIONS,
  REGION_TIMEZONE_SUGGESTIONS,
  resolveRegionPolicy,
  type RegionPolicy,
  type RegionSettings,
} from "@/shared/lib/region-settings";

type RegionField = "country" | "language" | "currency" | "timezone";
type RegionalPreferencesProps = {
  value: RegionSettings;
  disabled?: boolean;
  saved?: boolean;
  message?: string | null;
  onChange: (field: RegionField, nextValue: string) => void;
};

const REGION_POLICY_LABELS: Readonly<Record<RegionPolicy["key"], { readonly ko: string; readonly en: string }>> = {
  KR: { ko: "대한민국", en: "South Korea" },
  US: { ko: "미국", en: "United States" },
  JP: { ko: "일본", en: "Japan" },
  DEFAULT: { ko: "국제 기본", en: "global default" },
};

const SELECT_CLASS =
  "min-h-11 w-full rounded-lg border border-line bg-canvas px-3 text-sm text-fg outline-none transition-colors hover:border-line-strong focus-visible:ring-2 focus-visible:ring-accent/35 disabled:cursor-not-allowed disabled:opacity-55";

export function RegionalPreferences(props: RegionalPreferencesProps) {
  const { value, disabled, saved, message, onChange } = props;
  const korean = value.language.toLowerCase().startsWith("ko");
  const policy = resolveRegionPolicy(value);
  const policyRegionLabel = korean
    ? REGION_POLICY_LABELS[policy.key].ko
    : REGION_POLICY_LABELS[policy.key].en;
  const countryOptions = useMemo(
    () => [...new Set([value.country, ...REGION_COUNTRY_SUGGESTIONS])],
    [value.country],
  );
  const currencyOptions = useMemo(
    () => [...new Set([value.currency, ...REGION_CURRENCY_SUGGESTIONS])],
    [value.currency],
  );
  const timezoneOptions = useMemo(
    () => [...new Set([value.timezone, ...REGION_TIMEZONE_SUGGESTIONS])],
    [value.timezone],
  );

  return (
    <section className="rounded-2xl border border-line bg-panel/40 p-5 [word-break:keep-all]">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">
            {korean ? "지역 및 형식" : "Region & formats"}
          </h2>
        </div>
      </div>
      <p className="mt-1 text-sm text-fg-2">
        {korean
          ? "국가, 언어, 통화, 시간대를 각각 독립적으로 설정해요."
          : "Country, language, currency, and time zone are stored independently."}
      </p>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <label className="grid gap-1 text-sm">
          <span>{korean ? "국가/지역" : "Country / region"}</span>
          <select
            value={value.country}
            disabled={disabled}
            onChange={(event) => onChange("country", event.target.value)}
            className={SELECT_CLASS}
          >
            {countryOptions.map((country) => (
              <option key={country} value={country}>{country}</option>
            ))}
          </select>
        </label>
        <div className="grid gap-1 text-sm">
          <span>{korean ? "언어" : "Language"}</span>
          <LanguagePicker
            value={value.language}
            disabled={disabled}
            ariaLabel={korean ? "언어 선택" : "Choose language"}
            onChange={(nextLanguage) => onChange("language", nextLanguage)}
            triggerClassName="w-full justify-between rounded-lg bg-canvas text-sm font-normal"
            panelClassName="bottom-auto left-0 right-auto top-[calc(100%+0.5rem)]"
          />
        </div>
        <label className="grid gap-1 text-sm">
          <span>{korean ? "통화" : "Currency"}</span>
          <select
            value={value.currency}
            disabled={disabled}
            onChange={(event) => onChange("currency", event.target.value)}
            className={SELECT_CLASS}
          >
            {currencyOptions.map((currency) => (
              <option key={currency} value={currency}>{currency}</option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          <span>{korean ? "시간대" : "Time zone"}</span>
          <select
            value={value.timezone}
            disabled={disabled}
            onChange={(event) => onChange("timezone", event.target.value)}
            className={SELECT_CLASS}
          >
            {timezoneOptions.map((timezone) => (
              <option key={timezone} value={timezone}>{timezone}</option>
            ))}
          </select>
        </label>
      </div>
      <p className="mt-4 text-xs leading-relaxed text-fg-3 [word-break:keep-all]">
        {korean
          ? `선택한 지역(${policyRegionLabel})에 맞춰 개인정보·결제 세금·연령 확인 기준이 자동으로 맞춰졌어요.`
          : `Privacy, tax, and age-check standards automatically match your selected region (${policyRegionLabel}).`}
      </p>
      {message ? <p className="mt-1 text-xs text-fg-2 [word-break:keep-all]">{message}</p> : null}
      {saved ? <p className="mt-1 text-xs text-good [word-break:keep-all]">{korean ? "저장됨" : "Saved"}</p> : null}
    </section>
  );
}
