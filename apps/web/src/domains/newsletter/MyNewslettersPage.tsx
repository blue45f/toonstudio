/**
 * 내 뉴스레터 구독 관리 페이지(`/newsletter`).
 *
 * 서버 구독(자체 창작자 계정)과 로컬 필명 구독(외부 카탈로그 작가)을
 * 출처를 표시해 병합해 보여준다. 서버 행의 주기 변경·해지는 서버가
 * 정본이고 로컬 미러는 성공 뒤에만 맞춘다. 게스트에게는 목록 대신
 * 로그인 유도를 보여준다(보호 동작 규칙).
 */

import { QueryInput } from "@/shared/components/QueryInput";
import { Compass, FileSpreadsheet, Headphones, LogIn, Mail, PenLine, Play, Search, UsersRound, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import { useAuthActorId } from "@/domains/auth/public/session/use-auth-actor-id";
import {
  NOTEBOOKLM_HORIZON_AUDIO_GUIDES_4,
  resolveAtelierHorizonHeroLocale,
} from "@/shared/audio/atelier-horizon-media-packs";
import { SceneEmpty } from "@/domains/community/public/SceneEmpty";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { Container } from "@/shared/components/section";
import { normalizeLocaleCode, useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import { buildMyNewslettersCsv } from "./my-newsletters-csv";
import {
  listMyNewsletterSubscriptions,
  mergeNewsletterSubscriptions,
  type MergedNewsletterSubscription,
} from "./newsletter-model";
import { useNewsletterHydrated, useNewsletterStore } from "./newsletter-store";
import {
  fetchMyNewsletterSubscriptions,
  unsubscribeFromAuthorNewsletter,
  updateAuthorNewsletterCadence,
  type ServerNewsletterSubscription,
} from "./newsletter-subscription-client";
import type { NewsletterCadence } from "./newsletter-types";

import { SceneHead } from "@/shared/components/scene/SceneHead";

const NEWSLETTER_AUDIO_GUIDE = NOTEBOOKLM_HORIZON_AUDIO_GUIDES_4[2];

export type NewsletterCadenceFilter = "all" | NewsletterCadence;

function parseCadenceFilter(raw: string | null): NewsletterCadenceFilter {
  return raw === "weekly" || raw === "instant" ? raw : "all";
}

export function MyNewslettersPage() {
  const t = useBilingual("newsletter");
  const lang = useI18n((state) => state.lang);
  const isKo = normalizeLocaleCode(lang) === "ko";
  const heroCopy = resolveAtelierHorizonHeroLocale("my-newsletters", lang);
  const [audioOpen, setAudioOpen] = useState(false);
  const dateLocale = isKo ? "ko-KR" : "en-US";
  const [searchParams, setSearchParams] = useSearchParams();
  const cadenceFilter = parseCadenceFilter(searchParams.get("cadence"));
  const searchQuery = searchParams.get("q") ?? "";

  const actorId = useAuthActorId();
  const hydrated = useNewsletterHydrated();
  const subscriptions = useNewsletterStore((state) => state.subscriptions);
  const unsubscribe = useNewsletterStore((state) => state.unsubscribe);
  const setCadence = useNewsletterStore((state) => state.setCadence);
  // null = 서버 목록 미확인(조회 전·실패). 이때는 로컬 미러를 그대로 둔다.
  const [serverSubscriptions, setServerSubscriptions] = useState<
    readonly ServerNewsletterSubscription[] | null
  >(null);
  const [serverUnavailable, setServerUnavailable] = useState(false);
  const [actionFailed, setActionFailed] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  useEffect(() => {
    if (!actorId) return;
    let cancelled = false;
    void (async () => {
      try {
        const mine = await fetchMyNewsletterSubscriptions();
        if (cancelled) return;
        setServerSubscriptions(mine);
        setServerUnavailable(false);
      } catch {
        if (!cancelled) setServerUnavailable(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [actorId]);

  const mySubscriptions = useMemo(
    () =>
      actorId
        ? mergeNewsletterSubscriptions(
            listMyNewsletterSubscriptions(subscriptions, actorId),
            serverSubscriptions,
          )
        : [],
    [actorId, subscriptions, serverSubscriptions],
  );

  const instantCount = useMemo(
    () => mySubscriptions.filter((sub) => sub.cadence === "instant").length,
    [mySubscriptions],
  );
  const weeklyCount = mySubscriptions.length - instantCount;

  const filteredSubscriptions = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    return mySubscriptions.filter((sub) => {
      if (cadenceFilter !== "all" && sub.cadence !== cadenceFilter) return false;
      if (needle && !sub.authorName.toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [cadenceFilter, mySubscriptions, searchQuery]);

  const updateParam = (key: "cadence" | "q", value: string) => {
    const next = new URLSearchParams(searchParams);
    if (!value || value === "all") next.delete(key);
    else next.set(key, value);
    setSearchParams(next, { replace: true });
  };

  const handleCadenceChange = async (
    sub: MergedNewsletterSubscription,
    cadence: NewsletterCadence,
  ) => {
    if (!actorId) return;
    if (!sub.authorId) {
      setCadence(sub.authorName, actorId, cadence);
      return;
    }
    setBusyKey(sub.key);
    setActionFailed(false);
    try {
      const updated = await updateAuthorNewsletterCadence(sub.authorId, cadence);
      setServerSubscriptions((current) =>
        current?.map((entry) =>
          entry.authorId === updated.authorId ? updated : entry,
        ) ?? current,
      );
      setCadence(sub.authorName, actorId, cadence, sub.authorId);
    } catch {
      setActionFailed(true);
    } finally {
      setBusyKey(null);
    }
  };

  const handleUnsubscribe = async (sub: MergedNewsletterSubscription) => {
    if (!actorId) return;
    if (!sub.authorId) {
      unsubscribe(sub.authorName, actorId);
      return;
    }
    setBusyKey(sub.key);
    setActionFailed(false);
    try {
      await unsubscribeFromAuthorNewsletter(sub.authorId);
      setServerSubscriptions((current) =>
        current?.filter((entry) => entry.authorId !== sub.authorId) ?? current,
      );
      unsubscribe(sub.authorName, actorId, sub.authorId);
    } catch {
      setActionFailed(true);
    } finally {
      setBusyKey(null);
    }
  };

  const handleBatchWeekly = () => {
    if (!actorId) return;
    for (const sub of mySubscriptions) {
      if (sub.cadence === "instant") {
        void handleCadenceChange(sub, "weekly");
      }
    }
  };

  const handleExportCsv = () => {
    if (filteredSubscriptions.length === 0) return;
    const csv = buildMyNewslettersCsv(filteredSubscriptions, isKo);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `toonstudio-newsletters-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 500);
  };

  return (
    <Container size="wide" className="py-10">
      <SceneHead scene="letters" size="strip" title={t("소식지", "Newsletter")} titleId="newsletter-title" className="mb-6"
        action={actorId
          ? { label: t("쓰기", "Write"), icon: PenLine, to: "/newsletter/compose" }
          : { label: t("로그인", "Sign in"), icon: LogIn, onSelect: () => requestAuthModalOpen({ reason: "protected-action", mode: "login" }) }}
        more={[
          { label: t("내 구독", "My subscriptions"), icon: Mail, to: "/newsletter", active: true },
          ...(actorId ? [] : [{ label: t("쓰기", "Write"), icon: PenLine, to: "/newsletter/compose" }]),
          { label: t("작가 둘러보기", "Browse authors"), icon: UsersRound, to: "/authors" },
          ...(actorId && instantCount > 0 ? [{ label: t("전체 주 1회 묶음으로 전환", "Switch all to weekly digest"), icon: Compass, onSelect: handleBatchWeekly }] : []),
          ...(actorId && mySubscriptions.length > 0 ? [{ label: t("구독 목록 CSV 저장", "Export CSV"), icon: FileSpreadsheet, onSelect: handleExportCsv, disabled: filteredSubscriptions.length === 0 }] : []),
        ]} moreLabel={t("더보기", "More")} />

      <div>
        <AtelierPageVisualHero
          {...heroCopy}
          testId="my-newsletters-atelier-hero"
          disclosureCount={2}
        >
          <div className="flex flex-col gap-3 rounded-xl border border-line bg-card p-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="m-0 flex items-center gap-1.5 text-xs font-semibold text-fg">
                <PenLine size={14} className="shrink-0 text-accent" aria-hidden="true" />
                {t("작가로 활동 중이신가요?", "Publishing your own work?")}
              </p>
              <p className="m-0 mt-1 text-xs text-fg-2">
                {t(
                  "내 구독자에게 새 화 소식 뉴스레터를 보낼 수 있어요.",
                  "Send a newsletter to your own subscribers when a new episode drops.",
                )}
              </p>
            </div>
            <Link
              href="/newsletter/compose"
              className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl bg-accent px-4 py-2 text-center text-xs font-semibold text-on-accent transition-opacity hover:opacity-90 [word-break:keep-all]"
            >
              {t("뉴스레터 보내기", "Send a newsletter")}
            </Link>
          </div>
          {NEWSLETTER_AUDIO_GUIDE ? (
            <div className="grid gap-2 rounded-xl border border-line bg-card p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-fg">
                  {t(NEWSLETTER_AUDIO_GUIDE.titleKo, NEWSLETTER_AUDIO_GUIDE.titleEn)}
                </span>
                <button
                  type="button"
                  data-testid="my-newsletters-audio-guide-toggle"
                  aria-pressed={audioOpen}
                  onClick={() => setAudioOpen((open) => !open)}
                  className={`inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all] ${
                    audioOpen
                      ? "border-accent bg-accent text-on-accent"
                      : "border-line bg-panel text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"
                  }`}
                >
                  {audioOpen ? <X size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
                  <Headphones size={14} aria-hidden="true" />
                  <span>
                    {audioOpen
                      ? t("오디오 브리핑 닫기", "Close audio briefing")
                      : t("한국어 오디오 브리핑 듣기", "Listen to Korean audio briefing")}
                  </span>
                </button>
              </div>
              {audioOpen ? (
                <audio
                  data-testid="my-newsletters-audio-guide-player"
                  controls
                  preload="none"
                  src={NEWSLETTER_AUDIO_GUIDE.src}
                  aria-label={t(NEWSLETTER_AUDIO_GUIDE.titleKo, NEWSLETTER_AUDIO_GUIDE.titleEn)}
                  className="w-full"
                >
                  <track
                    kind="captions"
                    src={NEWSLETTER_AUDIO_GUIDE.captionsSrc}
                    srcLang="ko"
                    label={t("한국어 오디오 브리핑 자막", "Korean audio briefing captions")}
                    default
                  />
                </audio>
              ) : null}
            </div>
          ) : null}
        </AtelierPageVisualHero>
      </div>

      {!actorId ? (
        <PageExtra><p className="m-0">{t(
          "구독·해지는 계정에 연동되며 작품 둘러보기는 로그인 없이 가능해요.",
          "Subscriptions sync to your account; browsing works without signing in.",
        )}</p></PageExtra>
      ) : !hydrated ? (
        <p role="status" className="text-sm text-fg-2">
          {t("구독 목록을 불러오는 중이에요…", "Loading your subscriptions…")}
        </p>
      ) : mySubscriptions.length === 0 && !serverUnavailable ? (
        <SceneEmpty scene="bell" text={t("아직 구독 중인 작가가 없어요", "No author subscriptions yet")}
          action={{ label: t("작가 둘러보기", "Browse authors"), to: "/authors" }} />
      ) : (
        <div className="space-y-4">
          {serverUnavailable ? (
            <p role="status" className="text-sm text-fg-2 [word-break:keep-all]">
              {t(
                "서버 구독 목록을 확인하지 못했어요. 이 기기의 기록만 보여드려요.",
                "Could not load server subscriptions. Showing this device's records only.",
              )}
            </p>
          ) : null}
          {actionFailed ? (
            <p role="alert" className="text-sm font-medium text-fg [word-break:keep-all]">
              {t(
                "서버 구독을 바꾸지 못했어요. 상태는 그대로예요. 잠시 뒤 다시 시도해 주세요.",
                "Could not update the server subscription. Nothing changed; please try again shortly.",
              )}
            </p>
          ) : null}
          <PageExtra>
          <SurfaceTelemetryAudioHud
            testId="my-newsletters-telemetry-hud"
            title={t("구독 발송 주기 분포", "Subscription cadence mix")}
            summaryBadge={t(`구독 ${mySubscriptions.length}명`, `${mySubscriptions.length} authors`)}
            locale={isKo ? "ko" : "en"}
            segments={[
              { id: "weekly", label: t("주 1회 묶음", "Weekly digest"), value: weeklyCount, tone: "good" },
              { id: "instant", label: t("새 화마다 바로", "Every new episode"), value: instantCount, tone: "accent" },
              { id: "shown", label: t("필터 표시", "Filtered"), value: filteredSubscriptions.length, tone: "cool" },
            ]}
          />
          </PageExtra>
          <div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div role="group" aria-label={t("발송 주기 필터", "Filter by cadence")} className="flex flex-wrap gap-1.5">
                {([
                  ["all", `${t("전체", "All")} (${mySubscriptions.length})`],
                  ["weekly", `${t("주 1회 묶음", "Weekly digest")} (${weeklyCount})`],
                  ["instant", `${t("새 화마다 바로", "Every new episode")} (${instantCount})`],
                ] as const).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    data-testid={`newsletter-filter-${key}`}
                    aria-pressed={cadenceFilter === key}
                    onClick={() => updateParam("cadence", key)}
                    className={`min-h-11 rounded-full border px-3 text-xs font-semibold transition-colors ${
                      cadenceFilter === key
                        ? "border-accent bg-accent text-on-accent"
                        : "border-line bg-card text-fg-2 hover:border-accent/45"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <label className="relative min-w-0 flex-1 sm:max-w-xs">
                <Search size={14} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-3" />
                <QueryInput
                  type="search"
                  data-testid="newsletter-author-search"
                  value={searchQuery}
                  onChange={(event) => updateParam("q", event.target.value)}
                  placeholder={t("구독 작가 이름 검색", "Search subscribed author")}
                  aria-label={t("구독 작가 이름 검색", "Search subscribed author")}
                  className="min-h-11 w-full rounded-xl border border-line bg-card pl-9 pr-3 text-xs text-fg"
                />
              </label>
              <span data-testid="newsletter-summary" className="text-xs text-fg-3">
                {t(
                  `표시 ${filteredSubscriptions.length} / ${mySubscriptions.length}명`,
                  `Showing ${filteredSubscriptions.length} of ${mySubscriptions.length}`,
                )}
              </span>
            </div>
          </div>

          {filteredSubscriptions.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-line bg-panel/35 p-6 text-center text-sm text-fg-3">
              {t("선택한 조건에 맞는 구독 작가가 없어요.", "No subscribed authors match these filters.")}
            </p>
          ) : (
            <ul className="flex flex-col gap-3">
              {filteredSubscriptions.map((sub) => {
                const displayName = sub.authorName || t("이름 없는 작가", "Unnamed author");
                return (
                <li
                  key={sub.key}
                  data-testid={`newsletter-item-${displayName}`}
                  data-source={sub.source}
                  className="flex flex-col gap-3 rounded-2xl border border-line bg-panel/50 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <Link
                      href={sub.authorId
                        ? `/u/${encodeURIComponent(sub.authorId)}`
                        : `/author/${encodeURIComponent(sub.authorName)}`}
                      className="inline-flex min-h-11 items-center text-base font-semibold text-fg transition-colors hover:text-accent"
                    >
                      {displayName}
                    </Link>
                    <p className="mt-0.5 text-xs text-fg-3">
                      {sub.subscribedAt
                        ? t(
                            `${new Date(sub.subscribedAt).toLocaleDateString(dateLocale)}부터 구독 중`,
                            `Subscribed since ${new Date(sub.subscribedAt).toLocaleDateString(dateLocale)}`,
                          )
                        : t("구독 중", "Subscribed")}
                      {" · "}
                      {sub.source === "server"
                        ? t("계정에 저장된 구독 · 발송 준비 중", "Saved to your account · sending in preparation")
                        : t("이 기기에만 저장된 표시", "Saved on this device only")}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="flex items-center gap-2 text-sm text-fg-2">
                      {t("발송 주기", "Cadence")}
                      <select
                        value={sub.cadence}
                        disabled={busyKey === sub.key}
                        onChange={(event) =>
                          void handleCadenceChange(sub, event.target.value as NewsletterCadence)
                        }
                        className="min-h-11 rounded-lg border border-line bg-card px-2 py-1.5 text-sm text-fg"
                      >
                        <option value="weekly">{t("주 1회 묶음", "Weekly digest")}</option>
                        <option value="instant">{t("새 화마다 바로", "Every new episode")}</option>
                      </select>
                    </label>
                    <button
                      type="button"
                      disabled={busyKey === sub.key}
                      onClick={() => void handleUnsubscribe(sub)}
                      className="min-h-11 rounded-lg border border-line px-3 py-1.5 text-sm text-fg-2 transition-colors hover:border-line-strong hover:text-fg disabled:opacity-60"
                    >
                      {t("구독 해지", "Unsubscribe")}
                    </button>
                  </div>
                </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

    </Container>
  );
}
