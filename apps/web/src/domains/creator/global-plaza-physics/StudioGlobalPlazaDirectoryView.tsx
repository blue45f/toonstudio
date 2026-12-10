import { BadgeCheck, Clock, Coins, Handshake, Lock, Search, ShieldCheck } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  GLOBAL_TIMEZONE_REGIONS,
  PLAZA_CURRENCY_CODES,
  PLAZA_GUILD_ZONES,
  computeKstWorkOverlap,
  convertCutRateAndEscrow,
  formatPlazaCurrency,
  type GlobalRegionTimezoneId,
  type HybridCrowdFilterMode,
  type PlazaCurrencyCode,
  type PlazaFreelancerAvatar,
  type PlazaGuildZoneId,
} from "./mmorpg-global-outsourcing-plaza";
import {
  PLAZA_LANGUAGE_CODES,
  PLAZA_LANGUAGE_METADATA,
  type PlazaLanguageCode,
} from "./realtime-meeting-voice-chat-engine";

export interface GlobalFreelancerDirectoryViewProps {
  readonly freelancers: readonly PlazaFreelancerAvatar[];
  readonly selectedFreelancer: PlazaFreelancerAvatar | null;
  readonly guildZoneFilter: PlazaGuildZoneId | "all";
  readonly timezoneFilter: GlobalRegionTimezoneId | "all";
  readonly languageFilter: PlazaLanguageCode | "all";
  readonly presenceFilter: HybridCrowdFilterMode;
  readonly onlyImmediate: boolean;
  readonly maxRateKrw: number;
  readonly searchQuery: string;
  readonly targetCurrency: PlazaCurrencyCode;
  readonly calcCutCount: number;
  readonly onChangeGuildZone: (value: PlazaGuildZoneId | "all") => void;
  readonly onChangeTimezone: (value: GlobalRegionTimezoneId | "all") => void;
  readonly onChangeLanguage: (value: PlazaLanguageCode | "all") => void;
  readonly onChangePresenceFilter: (value: HybridCrowdFilterMode) => void;
  readonly onChangeOnlyImmediate: (value: boolean) => void;
  readonly onChangeMaxRateKrw: (value: number) => void;
  readonly onChangeSearchQuery: (value: string) => void;
  readonly onChangeTargetCurrency: (value: PlazaCurrencyCode) => void;
  readonly onChangeCalcCutCount: (value: number) => void;
  readonly onWalkAndNegotiate: (freelancer: PlazaFreelancerAvatar) => void;
}

const REGION_IDS: readonly GlobalRegionTimezoneId[] = [
  "KR-KST",
  "VN-ICT",
  "TH-ICT",
  "ID-WIB",
  "PH-PHT",
  "JP-JST",
  "US-PST",
];

/** 예시 프리랜서 목록 · 서울 기준 시차 겹침 · 6종 통화 단가 환산(모두 시드 예시). */
export function GlobalFreelancerDirectoryView({
  freelancers,
  selectedFreelancer,
  guildZoneFilter,
  timezoneFilter,
  languageFilter,
  presenceFilter,
  onlyImmediate,
  maxRateKrw,
  searchQuery,
  targetCurrency,
  calcCutCount,
  onChangeGuildZone,
  onChangeTimezone,
  onChangeLanguage,
  onChangePresenceFilter,
  onChangeOnlyImmediate,
  onChangeMaxRateKrw,
  onChangeSearchQuery,
  onChangeTargetCurrency,
  onChangeCalcCutCount,
  onWalkAndNegotiate,
}: GlobalFreelancerDirectoryViewProps) {
  const bt = useBilingual("StudioGlobalPlazaRecruitViews");
  const sampleRate = selectedFreelancer?.ratePerCutKrw ?? 14500;
  const escrowCalc = convertCutRateAndEscrow({
    ratePerCutKrw: sampleRate,
    cutCount: calcCutCount,
    targetCurrency,
  });
  const perCut = bt("컷", "cut");

  return (
    <div className="space-y-4" data-testid="gpp-directory-view">
      {/* 1. 서울(KST) 기준 겹치는 근무 시간 & 6종 통화 에스크로 계산기 */}
      <div className="grid gap-3 lg:grid-cols-2">
        <section className="gpp-card space-y-2.5" aria-label={bt("서울 KST 기준 동남아·글로벌 시차 겹침 계산기", "Shared work hours with Seoul (KST)")}>
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-sm font-bold text-fg">
              <Clock className="size-4 text-accent" aria-hidden="true" />
              <span>{bt("서울(KST 09:00~18:00) 동시 협업 시간표", "Shared hours with Seoul (KST 09:00–18:00)")}</span>
            </h3>
          </div>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {REGION_IDS.filter((id) => id !== "KR-KST").map((tzId) => {
              const overlap = computeKstWorkOverlap(9, 18, tzId, 9, 18);
              const region = GLOBAL_TIMEZONE_REGIONS[tzId];
              const tone =
                overlap.syncQuality === "prime"
                  ? "good"
                  : overlap.syncQuality === "good"
                    ? "accent"
                    : "warn";
              return (
                <div
                  key={tzId}
                  className="rounded-lg border border-line bg-canvas p-2 text-xs"
                  data-testid={`gpp-overlap-${tzId}`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-bold text-fg">
                      {bt(`${region.countryNameKo} (${region.cityLabelKo})`, `${region.countryNameEn} (${region.cityLabelEn})`)}
                    </span>
                    <span className="gpp-pill" data-tone={tone}>
                      {bt(`${overlap.overlapHours}시간 겹침`, `${overlap.overlapHours}h overlap`)}
                    </span>
                  </div>
                  <p className="mt-0.5 text-fg-2">
                    {bt(
                      `${overlap.offsetLabelKo} · ${overlap.overlapSummaryKo}`,
                      `${overlap.offsetLabelEn} · ${overlap.overlapSummaryEn}`,
                    )}
                  </p>
                </div>
              );
            })}
          </div>
        </section>

        <section className="gpp-card space-y-2.5" aria-label={bt("6종 통화 컷당 단가 및 3단계 에스크로 환산기", "Per-cut rate in 6 currencies with 3-step escrow")}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-sm font-bold text-fg">
              <Coins className="size-4 text-warn" aria-hidden="true" />
              <span>{bt("6종 통화 컷당 단가 · 3단계 에스크로 환산", "Per-cut rate in 6 currencies · 3-step escrow")}</span>
            </h3>
            <span className="gpp-pill" data-tone="accent">
              {bt("기준", "Base")} {formatPlazaCurrency(sampleRate, "KRW")}/{perCut}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-xs font-semibold text-fg">
              <span className="text-fg-2">{bt("지급 통화", "Pay in")}</span>
              <select
                aria-label={bt("에스크로 정산 통화 선택", "Payout currency")}
                data-testid="gpp-currency-select"
                value={targetCurrency}
                onChange={(event) => onChangeTargetCurrency(event.target.value as PlazaCurrencyCode)}
                className="min-h-11 rounded-lg border border-line bg-canvas px-2.5 text-xs text-fg"
              >
                {PLAZA_CURRENCY_CODES.map((code) => (
                  <option key={code} value={code}>
                    {code}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold text-fg">
              <span className="text-fg-2">{bt("발주 컷 수", "Cuts to order")}</span>
              <input
                type="number"
                min={1}
                max={120}
                value={calcCutCount}
                aria-label={bt("발주 컷 수", "Cuts to order")}
                data-testid="gpp-calc-cuts-input"
                onChange={(event) => onChangeCalcCutCount(Math.max(1, Number(event.target.value) || 1))}
                className="min-h-11 rounded-lg border border-line bg-canvas px-2.5 text-xs text-fg gpp-num"
              />
            </label>
          </div>

          <div className="grid grid-cols-3 gap-1.5 text-xs" data-testid="gpp-currency-grid">
            {PLAZA_CURRENCY_CODES.map((code) => (
              <div key={code} className="rounded-lg border border-line bg-canvas p-2">
                <span className="text-fg-2">{code}</span>
                <p className="gpp-num font-bold text-fg">{escrowCalc.allCurrencies[code].formattedPerCut}/{perCut}</p>
                <p className="gpp-num text-fg-2">{escrowCalc.allCurrencies[code].formattedNetTotal}</p>
              </div>
            ))}
          </div>

          <div className="rounded-lg border border-line bg-canvas p-2 text-xs">
            <p className="font-semibold text-fg">{bt("단계별 마일스톤 에스크로 지급 분할 (먹튀 방지):", "Escrow payout by milestone:")}</p>
            <ul className="mt-1 space-y-0.5 text-fg-2">
              {escrowCalc.milestones.map((m) => (
                <li key={m.stageKey} className="gpp-num flex justify-between gap-2">
                  <span>{bt(m.labelKo, m.labelEn)} ({m.ratioPct}%)</span>
                  <span className="font-semibold text-fg">{m.formattedLocal}</span>
                </li>
              ))}
            </ul>
            <p className="mt-1 text-fg-3">{bt(escrowCalc.rateNoticeKo, escrowCalc.rateNoticeEn)}</p>
          </div>
        </section>
      </div>

      {/* 2. 예시 프리랜서 검색 필터 */}
      <section className="gpp-card space-y-3" aria-label={bt("글로벌 프리랜서 검색 및 필터", "Search and filter freelancers")}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={bt("답하는 때로 거르기", "Filter by reply timing")}>
            {(
              [
                ["hybrid-all", bt("전체", "All")],
                ["live-only", bt("바로 답하는 사람", "Replies now")],
                ["async-verified-pool", bt("나중에 답하는 사람", "Replies later")],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                className="gpp-chip-btn"
                aria-pressed={presenceFilter === mode}
                data-testid={`gpp-presence-filter-${mode}`}
                onClick={() => onChangePresenceFilter(mode)}
              >
                {label}
              </button>
            ))}
          </div>
          <span className="gpp-example-sign" data-testid="gpp-filtered-count" data-result-count={freelancers.length}>
            {bt("예시 인물 목록", "Example people")}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
          <label className="relative flex items-center">
            <Search className="pointer-events-none absolute left-3 size-4 text-fg-3" aria-hidden="true" />
            <input
              type="search"
              value={searchQuery}
              onChange={(event) => onChangeSearchQuery(event.target.value)}
              placeholder={bt("이름·역할·국가 검색", "Search name, role, country")}
              aria-label={bt("글로벌 프리랜서 검색", "Search freelancers")}
              data-testid="gpp-freelancer-search"
              className="min-h-11 w-full rounded-lg border border-line bg-canvas pl-9 pr-3 text-xs text-fg"
            />
          </label>

          <select
            aria-label={bt("길드 존 필터", "Filter by field")}
            value={guildZoneFilter}
            onChange={(event) => onChangeGuildZone(event.target.value as PlazaGuildZoneId | "all")}
            className="min-h-11 rounded-lg border border-line bg-canvas px-2.5 text-xs text-fg"
          >
            <option value="all">{bt("전체 길드 존", "All fields")}</option>
            {PLAZA_GUILD_ZONES.map((zone) => (
              <option key={zone.id} value={zone.id}>
                {bt(zone.nameKo, zone.nameEn)}
              </option>
            ))}
          </select>

          <select
            aria-label={bt("국가 및 시간대 필터", "Filter by country and time zone")}
            data-testid="gpp-region-select"
            value={timezoneFilter}
            onChange={(event) => onChangeTimezone(event.target.value as GlobalRegionTimezoneId | "all")}
            className="min-h-11 rounded-lg border border-line bg-canvas px-2.5 text-xs text-fg"
          >
            <option value="all">{bt("전체 국가 (한국·동남아·글로벌)", "All countries")}</option>
            {REGION_IDS.map((id) => (
              <option key={id} value={id}>
                {`${bt(GLOBAL_TIMEZONE_REGIONS[id].countryNameKo, GLOBAL_TIMEZONE_REGIONS[id].countryNameEn)} (${GLOBAL_TIMEZONE_REGIONS[id].tzLabel})`}
              </option>
            ))}
          </select>

          <select
            aria-label={bt("소통 언어 필터", "Filter by language")}
            value={languageFilter}
            onChange={(event) => onChangeLanguage(event.target.value as PlazaLanguageCode | "all")}
            className="min-h-11 rounded-lg border border-line bg-canvas px-2.5 text-xs text-fg"
          >
            <option value="all">{bt("전체 언어 (6개국어)", "All languages (6)")}</option>
            {PLAZA_LANGUAGE_CODES.map((code) => (
              <option key={code} value={code}>
                {bt(PLAZA_LANGUAGE_METADATA[code].labelKo, PLAZA_LANGUAGE_METADATA[code].labelEn)}
              </option>
            ))}
          </select>

          <label className="flex min-h-11 items-center justify-between gap-2 rounded-lg border border-line bg-canvas px-3 text-xs font-semibold text-fg">
            <span>
              {bt("최대", "Max")} ₩{(maxRateKrw / 1000).toFixed(0)}k
            </span>
            <input
              type="range"
              min={9000}
              max={30000}
              step={1000}
              value={maxRateKrw}
              aria-label={bt("최대 컷당 단가 필터", "Max rate per cut")}
              onChange={(event) => onChangeMaxRateKrw(Number(event.target.value))}
              className="w-20"
            />
          </label>
        </div>

        <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-xs font-semibold text-fg">
          <input
            type="checkbox"
            checked={onlyImmediate}
            onChange={(event) => onChangeOnlyImmediate(event.target.checked)}
            className="size-4"
          />
          <span>{bt("즉시 투입 가능한 파트너만 보기", "Only people available now")}</span>
        </label>

        {/* 예시 프리랜서 카드 */}
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {freelancers.slice(0, 12).map((item) => {
            const overlap = computeKstWorkOverlap(9, 18, item.timezoneId);
            const rateLocal = convertCutRateAndEscrow({
              ratePerCutKrw: item.ratePerCutKrw,
              cutCount: 1,
              targetCurrency,
            }).formattedPerCutLocal;
            const rateKrw = formatPlazaCurrency(item.ratePerCutKrw, "KRW");
            const langBadges = item.languages.map((l) => PLAZA_LANGUAGE_METADATA[l].badge).join("/");

            return (
              <article
                key={item.id}
                className="flex flex-col justify-between gap-2.5 rounded-xl border border-line bg-canvas p-3 text-xs"
                data-testid={`gpp-freelancer-card-${item.id}`}
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <span className="font-bold text-fg">
                      {bt(item.displayName, item.displayNameEn)}{" "}
                      <span className="font-normal text-fg-2">({bt(item.countryNameKo, item.countryNameEn)})</span>
                    </span>
                    <span
                      className="gpp-pill"
                      data-tone={item.presenceKind === "live-online" ? "good" : "warn"}
                    >
                      <span className="gpp-pill-dot" />
                      {item.presenceKind === "live-online" ? bt("바로 답함", "Replies now") : bt("나중에 답함", "Replies later")}
                    </span>
                  </div>

                  <p className="font-semibold text-accent">
                    {bt(item.roleKo, item.roleEn)} · {rateKrw}/{perCut} ({rateLocal})
                  </p>
                  <p className="text-fg-2">
                    {bt(
                      `${item.availabilityLabelKo} · 평균 응답 ${item.responseMinutes}분 · KST 겹침 ${overlap.overlapHours}시간 · ${langBadges}`,
                      `${item.availabilityLabelEn} · replies in ~${item.responseMinutes} min · ${overlap.overlapHours}h KST overlap · ${langBadges}`,
                    )}
                  </p>

                  {/* 예시 신뢰·정산 조건 */}
                  <div className="space-y-1 rounded-lg border border-line bg-card p-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 font-bold text-good">
                        <BadgeCheck className="size-3.5" aria-hidden="true" />
                        {bt(item.trust.portfolioBadgeKo, item.trust.portfolioBadgeEn)}
                      </span>
                      <span className="gpp-num font-semibold text-fg">
                        {bt("납기 준수율", "On time")} {item.trust.onTimeDeliveryRatePct}%
                      </span>
                      <span className="text-fg-3">({bt("예시 프로필", "Example profile")})</span>
                    </div>
                    <p className="flex items-center gap-1 text-fg-2">
                      <ShieldCheck className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
                      <span>
                        {bt(
                          `단계별 마일스톤 에스크로: ${item.trust.escrowMilestonePlanKo}`,
                          `Milestone escrow: ${item.trust.escrowMilestonePlanEn}`,
                        )}
                      </span>
                    </p>
                    <p className="flex items-center gap-1 text-fg-2">
                      <Lock className="size-3.5 shrink-0 text-warn" aria-hidden="true" />
                      <span>
                        {bt(
                          `부분 컷 워터마크 열람 (Zero-Leak · 최대 ${item.trust.previewMaxWidthPx}px)`,
                          `Watermarked partial-cut preview (Zero-Leak · up to ${item.trust.previewMaxWidthPx}px)`,
                        )}
                      </span>
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  className="gpp-btn w-full"
                  data-variant="primary"
                  data-testid={`gpp-negotiate-btn-${item.id}`}
                  onClick={() => onWalkAndNegotiate(item)}
                >
                  <Handshake className="size-4" aria-hidden="true" />
                  <span>{bt("걸어가서 1:1 음성·단가 협의", "Walk over and talk rates")}</span>
                </button>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}
