/**
 * CreatorEarlyAccessPage.tsx
 *
 * 창작자용 얼리 액세스 정책 관리 (`/creator/early-access`).
 * 작품별 서포터 선공개 기간과 무료 미리보기 컷 구분선을 설정한다.
 */
import { ChevronDown, Eye, FileSpreadsheet, Headphones, LogIn, PenLine, Plus, Scissors, Search, Trash2, Zap } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

// paywall 키의 ko/en 사전을 등록한다. 빠지면 이 주소로 바로 들어왔을 때 "Title"·"Login" 같은 자리 표시 글자가 나온다.
import "../../monetization-i18n";

import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import { StatePicture } from "@/domains/auth/public/StatePicture";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { getLang, useT } from "@/shared/lib/i18n";
import { useStudioUiExperienceLevel } from "@/shared/lib/studio-ui-experience-level";
import { cn } from "@/shared/lib/utils";
import {
  ATELIER_ECOSYSTEM_PAGE_HEROES_24,
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4,
} from "@/shared/audio/atelier-ecosystem-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { Container } from "@/shared/components/section";
import { LoadingState } from "@/shared/components/LoadingState";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

import {
  DEFAULT_PREVIEW_CUT_COUNT,
  EARLY_ACCESS_DAYS_MAX,
  EARLY_ACCESS_DAYS_MIN,
  PREVIEW_CUT_COUNT_MAX,
  PREVIEW_CUT_COUNT_MIN,
  resolvePreviewCutCount,
  validateEarlyAccessPolicy,
  type EarlyAccessPolicy,
} from "../models/paywall-model";
import {
  deleteEarlyAccessPolicy,
  listEarlyAccessPolicies,
  subscribePaywallStore,
  upsertEarlyAccessPolicy,
} from "../models/paywall-store";
import { EarlyAccessReaderPreview } from "../components/EarlyAccessReaderPreview";
import { EarlyAccessTimelineVisualBar } from "../components/EarlyAccessTimelineVisualBar";
import { CreatorMonetizationNav } from "../../components/CreatorMonetizationNav";
import { buildEarlyAccessPoliciesCsv } from "./early-access-policies-csv";

const DAY_PRESETS = [7, 14, 21, 30] as const;
const EARLY_ACCESS_HERO = ATELIER_ECOSYSTEM_PAGE_HEROES_24["early-access"];
const EARLY_ACCESS_AUDIO_GUIDE =
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4.find((item) => item.id === "guide-production-serialization") ??
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4[0];
const HERO_MEDIA_BTN_CLASS =
  "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]";
export type EarlyAccessListFilter = "all" | "enabled" | "disabled";

export function CreatorEarlyAccessPage() {
  const t = useT();
  const isKo = getLang().startsWith("ko");
  const { data: session, ready, status } = useSession();
  const { level: experienceLevel, isExpert } = useStudioUiExperienceLevel();
  const [timelineOpen, setTimelineOpen] = useState(isExpert);
  const [policies, setPolicies] = useState<readonly EarlyAccessPolicy[]>([]);
  const [previewTitleId, setPreviewTitleId] = useState<string | null>(null);
  const [titleId, setTitleId] = useState("");
  const [titleName, setTitleName] = useState("");
  const [days, setDays] = useState("14");
  const [previewCuts, setPreviewCuts] = useState(String(DEFAULT_PREVIEW_CUT_COUNT));
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const [guideAudioOpen, setGuideAudioOpen] = useState(false);
  const [policyFilter, setPolicyFilter] = useState<EarlyAccessListFilter>(() => {
    if (typeof window === "undefined") return "all";
    const raw = new URLSearchParams(window.location.search).get("eapFilter");
    return raw === "enabled" || raw === "disabled" ? raw : "all";
  });
  const [policySearch, setPolicySearch] = useState(() =>
    typeof window === "undefined"
      ? ""
      : new URLSearchParams(window.location.search).get("eapQ") ?? "",
  );

  const creatorId = session?.user.id ?? null;
  const authenticated = ready && status === "authenticated" && Boolean(creatorId);

  const refresh = useCallback(() => {
    if (creatorId) setPolicies(listEarlyAccessPolicies(creatorId));
  }, [creatorId]);

  useEffect(() => {
    refresh();
    return subscribePaywallStore(refresh);
  }, [refresh]);

  useEffect(() => {
    setTimelineOpen(isExpert);
  }, [isExpert]);

  useDocumentTitle(t("paywall.creatorPage.documentTitle"));

  const syncWindowUrl = (nextFilter: EarlyAccessListFilter, nextQ: string) => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (nextFilter === "all") params.delete("eapFilter");
    else params.set("eapFilter", nextFilter);
    if (!nextQ.trim()) params.delete("eapQ");
    else params.set("eapQ", nextQ);
    const search = params.toString() ? `?${params.toString()}` : "";
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${search}${window.location.hash}`);
  };

  const filteredPolicies = useMemo(() => {
    const needle = policySearch.trim().toLowerCase();
    return policies.filter((policy) => {
      if (policyFilter === "enabled" && !policy.enabled) return false;
      if (policyFilter === "disabled" && policy.enabled) return false;
      if (needle && !`${policy.titleName} ${policy.titleId}`.toLowerCase().includes(needle)) {
        return false;
      }
      return true;
    });
  }, [policies, policyFilter, policySearch]);

  const loadPolicyIntoForm = (policy: EarlyAccessPolicy) => {
    setTitleName(policy.titleName);
    setTitleId(policy.titleId);
    setDays(String(policy.earlyAccessDays));
    setPreviewCuts(String(resolvePreviewCutCount(policy)));
    setPreviewTitleId(policy.titleId);
    setErrorKey(null);
  };

  const handleExportCsv = () => {
    if (filteredPolicies.length === 0) return;
    const csv = buildEarlyAccessPoliciesCsv(filteredPolicies, isKo);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `early-access-policies-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 500);
  };

  const handleSave = () => {
    if (!creatorId) return;
    const earlyAccessDays = Number(days.replace(/[^0-9]/g, "")) || 0;
    const trimmedCuts = previewCuts.trim();
    const parsedCuts = trimmedCuts === "" ? DEFAULT_PREVIEW_CUT_COUNT : Number(trimmedCuts);
    const previewCutCount = Number.isFinite(parsedCuts) ? Math.trunc(parsedCuts) : -1;
    const key = validateEarlyAccessPolicy({
      titleId,
      titleName,
      earlyAccessDays,
      previewCutCount,
    });
    if (key) {
      setErrorKey(key);
      return;
    }
    setErrorKey(null);
    setSaveFailed(false);
    try {
      upsertEarlyAccessPolicy({
        creatorId,
        titleId,
        titleName,
        enabled: true,
        earlyAccessDays,
        previewCutCount,
      });
    } catch {
      setSaveFailed(true);
      return;
    }
    setTitleId("");
    setTitleName("");
    setDays("14");
    setPreviewCuts(String(DEFAULT_PREVIEW_CUT_COUNT));
    refresh();
  };

  const toggleEnabled = (policy: EarlyAccessPolicy) => {
    setSaveFailed(false);
    try {
      upsertEarlyAccessPolicy({
        creatorId: policy.creatorId,
        titleId: policy.titleId,
        titleName: policy.titleName,
        enabled: !policy.enabled,
        earlyAccessDays: policy.earlyAccessDays,
        previewCutCount: resolvePreviewCutCount(policy),
      });
    } catch {
      setSaveFailed(true);
      return;
    }
    refresh();
  };

  if (!ready) {
    return (
      <Container data-ui-experience={experienceLevel} className="py-16 [word-break:keep-all]">
        <LoadingState label={t("paywall.creatorPage.loading")} />
      </Container>
    );
  }

  const pick = (ko: string, en: string) => (isKo ? ko : en);
  const earlyAccessHero = (
    <div className="mt-5">
      <AtelierPageVisualHero
        testId="creator-early-access-visual-hero"
        imageSrc={EARLY_ACCESS_HERO.src}
        imageAlt={pick(EARLY_ACCESS_HERO.altKo, EARLY_ACCESS_HERO.altEn)}
        eyebrow={pick(EARLY_ACCESS_HERO.eyebrowKo, EARLY_ACCESS_HERO.eyebrowEn)}
        title={pick(EARLY_ACCESS_HERO.titleKo, EARLY_ACCESS_HERO.titleEn)}
        subtitle={t("paywall.creatorPage.subtitle")}
        chips={EARLY_ACCESS_HERO.chips.map((chip) => ({
          label: pick(chip.labelKo, chip.labelEn),
          value: pick(chip.valueKo, chip.valueEn),
        }))}
        disclosureLabel={pick("선공개 운영 안내 · 오디오 브리핑", "Early-access notes & audio briefing")}
        disclosureCount={1}
      >
        <p className="m-0">{pick(EARLY_ACCESS_HERO.subtitleKo, EARLY_ACCESS_HERO.subtitleEn)}</p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            data-testid="eap-guide-audio-toggle"
            aria-pressed={guideAudioOpen}
            onClick={() => setGuideAudioOpen((open) => !open)}
            className={`${HERO_MEDIA_BTN_CLASS} ${
              guideAudioOpen
                ? "border-accent/60 bg-accent-soft text-accent"
                : "border-line bg-card text-fg hover:border-accent"
            }`}
          >
            <Headphones size={14} aria-hidden="true" />
            <span>{pick(EARLY_ACCESS_AUDIO_GUIDE.titleKo, EARLY_ACCESS_AUDIO_GUIDE.titleEn)}</span>
          </button>
        </div>
        {guideAudioOpen ? (
          <div className="rounded-xl bg-panel/60 p-2.5">
            <audio controls preload="none" src={EARLY_ACCESS_AUDIO_GUIDE.src} aria-label={pick(EARLY_ACCESS_AUDIO_GUIDE.titleKo, EARLY_ACCESS_AUDIO_GUIDE.titleEn)} className="w-full">
              <track kind="captions" src={EARLY_ACCESS_AUDIO_GUIDE.captionsSrc} srcLang="ko" label={pick("한국어 자막", "Korean captions")} default />
            </audio>
          </div>
        ) : null}
      </AtelierPageVisualHero>
    </div>
  );

  if (!authenticated) {
    return (
      <Container data-ui-experience={experienceLevel} className="py-4 sm:py-6 [word-break:keep-all]">
        <SceneHead
          scene="dial"
          size="strip"
          title={t("paywall.creatorPage.title")}
          corner={<CreatorMonetizationNav current="/creator/early-access" />}
          action={{ label: t("paywall.creatorPage.login"), icon: LogIn, onSelect: () => requestAuthModalOpen({ reason: "protected-action", source: "creator-early-access", mode: "login" }) }}
        />
        <StatePicture className="mt-8" art="key" title={isKo ? "로그인하면 선공개를 정할 수 있어요" : "Sign in to set early access"} />
        <PageExtra>
          <p className="m-0 text-sm leading-6 text-fg-2">{t("paywall.creatorPage.loginRequired")}</p>
        </PageExtra>
        {earlyAccessHero}
      </Container>
    );
  }

  const previewPolicy =
    policies.find((policy) => policy.titleId === previewTitleId) ?? policies[0] ?? null;

  return (
    <Container data-ui-experience={experienceLevel} className="py-4 sm:py-6 [word-break:keep-all]">
      <SceneHead
        scene="dial"
        size="strip"
        title={t("paywall.creatorPage.title")}
        corner={<CreatorMonetizationNav current="/creator/early-access" />}
        moreLabel={isKo ? "더보기" : "More"}
        more={policies.length > 0
          ? [{ id: "export-csv", label: isKo ? "CSV 받기" : "Download CSV", icon: FileSpreadsheet, onSelect: handleExportCsv, disabled: filteredPolicies.length === 0 }]
          : []}
      />
      {policies.length > 0 && (
        <p role="status" className="mt-3 inline-flex flex-wrap items-center gap-1.5 text-sm font-semibold tabular-nums text-fg [word-break:keep-all]">
          <Zap className="h-4 w-4 text-accent" aria-hidden />
          {t("paywall.creatorPage.statusSummary", {
            total: policies.length,
            active: policies.filter((policy) => policy.enabled).length,
          })}
          {" · "}
          {Math.min(...policies.map((policy) => policy.earlyAccessDays)) === Math.max(...policies.map((policy) => policy.earlyAccessDays))
            ? t("paywall.creatorPage.statusDaysSingle", { days: policies[0].earlyAccessDays })
            : t("paywall.creatorPage.statusDaysRange", {
                min: Math.min(...policies.map((policy) => policy.earlyAccessDays)),
                max: Math.max(...policies.map((policy) => policy.earlyAccessDays)),
              })}
        </p>
      )}

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <section aria-label={t("paywall.creatorPage.formTitle")} className="rounded-2xl border border-line p-4 sm:p-6">
            <h2 className="text-base font-bold text-fg">{t("paywall.creatorPage.formTitle")}</h2>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="eap-title-name" className="text-sm font-semibold text-fg">
                  {t("paywall.creatorPage.titleNameLabel")}
                </label>
                <input
                  id="eap-title-name"
                  type="text"
                  value={titleName}
                  onChange={(event) => setTitleName(event.target.value)}
                  placeholder={t("paywall.creatorPage.titleNamePlaceholder")}
                  className="mt-1 min-h-11 w-full rounded-xl border border-line bg-bg px-3 py-2 text-sm text-fg placeholder:text-fg-3/60 focus:border-accent focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="eap-title-id" className="text-sm font-semibold text-fg">
                  {t("paywall.creatorPage.titleIdLabel")}
                </label>
                <input
                  id="eap-title-id"
                  type="text"
                  value={titleId}
                  onChange={(event) => setTitleId(event.target.value)}
                  placeholder={t("paywall.creatorPage.titleIdPlaceholder")}
                  className="mt-1 min-h-11 w-full rounded-xl border border-line bg-bg px-3 py-2 text-sm text-fg placeholder:text-fg-3/60 focus:border-accent focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="eap-days" className="text-sm font-semibold text-fg">
                  {t("paywall.creatorPage.daysLabel")}
                </label>
                <input
                  id="eap-days"
                  type="text"
                  inputMode="numeric"
                  value={days}
                  onChange={(event) => setDays(event.target.value)}
                  className="mt-1 min-h-11 w-full rounded-xl border border-line bg-bg px-3 py-2 text-sm tabular-nums text-fg focus:border-accent focus:outline-none"
                />
                <div role="group" aria-label={isKo ? "선공개 일수 프리셋" : "Holdback day presets"} className="mt-2 flex flex-wrap gap-1.5">
                  {DAY_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      data-testid={`eap-preset-days-${preset}`}
                      aria-pressed={days === String(preset)}
                      onClick={() => setDays(String(preset))}
                      className={cn(
                        "min-h-11 rounded-full border px-3 text-xs font-semibold tabular-nums transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]",
                        days === String(preset)
                          ? "border-accent/60 bg-accent-soft text-accent"
                          : "border-line bg-panel text-fg-2 hover:border-accent/45",
                      )}
                    >
                      {isKo ? `${preset}일` : `${preset}d`}
                    </button>
                  ))}
                </div>
                <p className="mt-1 text-xs tabular-nums text-fg-3 [word-break:keep-all]">
                  {t("paywall.creatorPage.daysHint", { min: EARLY_ACCESS_DAYS_MIN, max: EARLY_ACCESS_DAYS_MAX })}
                </p>
              </div>
              <div>
                <label htmlFor="eap-preview-cuts" className="inline-flex items-center gap-1.5 text-sm font-semibold text-fg">
                  <Scissors className="h-3.5 w-3.5 text-accent" aria-hidden />
                  {isKo ? "무료 미리보기 컷 수" : "Free preview cuts"}
                </label>
                <input
                  id="eap-preview-cuts"
                  data-testid="eap-preview-cuts-input"
                  type="text"
                  inputMode="numeric"
                  value={previewCuts}
                  onChange={(event) => setPreviewCuts(event.target.value)}
                  className="mt-1 min-h-11 w-full rounded-xl border border-line bg-bg px-3 py-2 text-sm tabular-nums text-fg focus:border-accent focus:outline-none"
                />
                <p className="mt-1 text-xs tabular-nums text-fg-3 [word-break:keep-all]">
                  {isKo
                    ? `${PREVIEW_CUT_COUNT_MIN}~${PREVIEW_CUT_COUNT_MAX}컷 무료 후 구분선`
                    : `${PREVIEW_CUT_COUNT_MIN}–${PREVIEW_CUT_COUNT_MAX} free cuts before divider`}
                </p>
              </div>
            </div>

            <details
              data-testid="eap-timeline-disclosure"
              className="group/eap-timeline mt-4 border-t border-line pt-2"
              open={timelineOpen}
              onToggle={(event) => setTimelineOpen(event.currentTarget.open)}
            >
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg-2 transition-colors hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [&::-webkit-details-marker]:hidden [word-break:keep-all]">
                <span>{pick("실시간 공개 타임라인 · 구분선 신호음", "Live release timeline & cut-gate chime")}</span>
                <ChevronDown
                  size={16}
                  aria-hidden="true"
                  className="shrink-0 text-fg-2 transition-transform duration-150 group-open/eap-timeline:rotate-180 motion-reduce:transition-none"
                />
              </summary>
              <div className="pb-1">
                <EarlyAccessTimelineVisualBar daysRaw={days} previewCutsRaw={previewCuts} />
              </div>
            </details>

            {saveFailed && (
              <p role="alert" className="mt-4 rounded-xl border border-bad/40 bg-bad/10 px-3 py-2 text-sm text-fg">
                {isKo ? "저장하지 못했어요. 브라우저 저장 공간을 확인하고 다시 시도해 주세요." : "Could not save. Check browser storage and try again."}
              </p>
            )}
            {errorKey && (
              <p role="alert" className="mt-4 rounded-xl border border-bad/40 bg-bad/10 px-3 py-2 text-sm text-fg">
                {errorKey === "previewCutsOutOfRange"
                  ? isKo
                    ? `무료 미리보기 컷 수는 ${PREVIEW_CUT_COUNT_MIN}~${PREVIEW_CUT_COUNT_MAX}컷 사이로 입력해 주세요.`
                    : `Enter between ${PREVIEW_CUT_COUNT_MIN} and ${PREVIEW_CUT_COUNT_MAX} preview cuts.`
                  : t(`paywall.creatorPage.error.${errorKey}`)}
              </p>
            )}

            <button
              type="button"
              onClick={handleSave}
              className={cn(buttonClass({ variant: "solid" }), "mt-4 min-h-11 gap-1.5")}
            >
              <Plus className="h-4 w-4" aria-hidden />
              {t("paywall.creatorPage.save")}
            </button>
          </section>

          <section aria-label={t("paywall.creatorPage.listTitle")} className="space-y-3">
            {policies.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div role="group" aria-label={isKo ? "정책 상태 필터" : "Policy status filter"} className="flex flex-wrap gap-1.5">
                  {([
                    ["all", isKo ? "전체" : "All"],
                    ["enabled", isKo ? "활성" : "Enabled"],
                    ["disabled", isKo ? "비활성" : "Paused"],
                  ] as const).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      data-testid={`eap-filter-${key}`}
                      aria-pressed={policyFilter === key}
                      onClick={() => {
                        setPolicyFilter(key);
                        syncWindowUrl(key, policySearch);
                      }}
                      className={cn(
                        "min-h-11 rounded-full border px-3 text-xs font-semibold transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]",
                        policyFilter === key
                          ? "border-accent/60 bg-accent-soft text-accent"
                          : "border-line bg-card text-fg-2 hover:border-accent/45",
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <label className="relative min-w-0 flex-1 sm:max-w-xs">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-3" aria-hidden />
                  <input
                    type="search"
                    data-testid="eap-policy-search"
                    value={policySearch}
                    onChange={(event) => {
                      const next = event.target.value;
                      setPolicySearch(next);
                      syncWindowUrl(policyFilter, next);
                    }}
                    placeholder={isKo ? "작품명·ID 검색" : "Search title or ID"}
                    aria-label={isKo ? "작품명·ID 검색" : "Search title or ID"}
                    className="min-h-11 w-full rounded-xl border border-line bg-card pl-9 pr-3 text-xs text-fg"
                  />
                </label>
              </div>
            )}

            {policies.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-line p-10 text-center">
                <StatePicture art="wait" title={t("paywall.creatorPage.emptyTitle")} />
                <p className="mx-auto mt-1 max-w-md text-xs text-fg-3">{t("paywall.creatorPage.emptyBody")}</p>
              </div>
            ) : filteredPolicies.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-line p-6 text-center text-xs text-fg-3">
                {isKo ? "선택한 조건에 맞는 정책이 없어요." : "No policies match these filters."}
              </p>
            ) : (
              filteredPolicies.map((policy) => {
                const cutCount = resolvePreviewCutCount(policy);
                return (
                  <article key={policy.id} data-testid={`eap-card-${policy.titleId}`} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line p-4">
                    <div>
                      <h3 className="text-sm font-bold text-fg">{policy.titleName}</h3>
                      <p className="text-xs tabular-nums text-fg-3">
                        {t("paywall.creatorPage.policySummary", { days: policy.earlyAccessDays })}
                        {" · "}
                        {isKo ? `무료 미리보기 ${cutCount}컷` : `${cutCount} preview cuts`}
                        {" · "}
                        {policy.enabled ? t("paywall.creatorPage.enabled") : t("paywall.creatorPage.disabled")}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        data-testid={`eap-load-form-${policy.titleId}`}
                        onClick={() => loadPolicyIntoForm(policy)}
                        className={cn(buttonClass({ variant: "outline", size: "sm" }), "min-h-11 gap-1")}
                      >
                        <PenLine className="h-3.5 w-3.5" aria-hidden />
                        {isKo ? "폼에 불러오기" : "Edit in form"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewTitleId(policy.titleId)}
                        className={cn(buttonClass({ variant: "outline", size: "sm" }), "min-h-11 gap-1")}
                        aria-pressed={previewPolicy?.titleId === policy.titleId}
                      >
                        <Eye className="h-3.5 w-3.5" aria-hidden />
                        {t("paywall.creatorPage.preview")}
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleEnabled(policy)}
                        className={cn(buttonClass({ variant: "outline", size: "sm" }), "min-h-11")}
                        aria-pressed={policy.enabled}
                      >
                        {policy.enabled ? t("paywall.creatorPage.disable") : t("paywall.creatorPage.enable")}
                      </button>
                      <button
                        type="button"
                        onClick={() => { if (creatorId) { setSaveFailed(!deleteEarlyAccessPolicy(policy.id, creatorId)); refresh(); } }}
                        className={cn(buttonClass({ variant: "outline", size: "sm" }), "min-h-11 min-w-11 gap-1 text-bad")}
                        aria-label={t("paywall.creatorPage.delete", { name: policy.titleName })}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden />
                      </button>
                    </div>
                  </article>
                );
              })
            )}
          </section>
        </div>

        {previewPolicy ? (
          <EarlyAccessReaderPreview policy={previewPolicy} className="lg:sticky lg:top-6" />
        ) : null}
      </div>

      {earlyAccessHero}
    </Container>
  );
}
