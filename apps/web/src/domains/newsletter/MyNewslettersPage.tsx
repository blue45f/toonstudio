/**
 * 내 뉴스레터 구독 관리 페이지(`/newsletter`).
 *
 * 독자가 구독 중인 작가 목록, 발송 주기(주 1회 묶음/새 화마다) 변경,
 * 구독 해지를 한곳에서 처리한다. 메일 하단의 구독 해지 링크도 여기로 온다.
 * 게스트에게는 목록 대신 로그인 유도를 보여준다(보호 동작 규칙).
 */

import { FileSpreadsheet, Mail, PenLine, Search, Sparkles } from "lucide-react";
import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";

import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import { useAuthActorId } from "@/domains/auth/public/session/use-auth-actor-id";
import { ActionableEmptyState } from "@/shared/components/ActionableEmptyState";
import { Container } from "@/shared/components/section";
import { normalizeLocaleCode, useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import { listMyNewsletterSubscriptions } from "./newsletter-model";
import { useNewsletterHydrated, useNewsletterStore } from "./newsletter-store";
import type { NewsletterCadence, NewsletterSubscription } from "./newsletter-types";

export type NewsletterCadenceFilter = "all" | NewsletterCadence;

function parseCadenceFilter(raw: string | null): NewsletterCadenceFilter {
  return raw === "weekly" || raw === "instant" ? raw : "all";
}

function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildMyNewslettersCsv(
  rows: readonly NewsletterSubscription[],
  isKo: boolean,
): string {
  const header = isKo
    ? ["작가명", "발송 주기", "구독 시작일"]
    : ["Author", "Cadence", "Subscribed At"];
  const body = rows.map((sub) =>
    [
      sub.authorName,
      sub.cadence === "weekly"
        ? isKo ? "주 1회 묶음" : "Weekly digest"
        : isKo ? "새 화마다 바로" : "Every new episode",
      sub.subscribedAt,
    ]
      .map((cell) => escapeCsvCell(String(cell ?? "")))
      .join(","),
  );
  return `\uFEFF${[header.map(escapeCsvCell).join(","), ...body].join("\r\n")}`;
}

export function MyNewslettersPage() {
  const t = useBilingual("newsletter");
  const lang = useI18n((state) => state.lang);
  const isKo = normalizeLocaleCode(lang) === "ko";
  const dateLocale = isKo ? "ko-KR" : "en-US";
  const [searchParams, setSearchParams] = useSearchParams();
  const cadenceFilter = parseCadenceFilter(searchParams.get("cadence"));
  const searchQuery = searchParams.get("q") ?? "";

  const actorId = useAuthActorId();
  const hydrated = useNewsletterHydrated();
  const subscriptions = useNewsletterStore((state) => state.subscriptions);
  const unsubscribe = useNewsletterStore((state) => state.unsubscribe);
  const setCadence = useNewsletterStore((state) => state.setCadence);

  const mySubscriptions = useMemo(
    () => (actorId ? listMyNewsletterSubscriptions(subscriptions, actorId) : []),
    [actorId, subscriptions],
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

  const handleBatchWeekly = () => {
    if (!actorId) return;
    for (const sub of mySubscriptions) {
      if (sub.cadence === "instant") {
        setCadence(sub.authorName, actorId, "weekly");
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
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow flex items-center gap-1.5 text-accent">
            <Mail size={13} /> {t("뉴스레터", "NEWSLETTER")}
          </p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">
            {t("내 뉴스레터 구독", "My newsletter subscriptions")}
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-fg-2">
            {t(
              "구독한 작가의 새 화 소식을 이메일로 받아 봐요. 기본은 주 1회 묶음 발송이라 메일함이 붐비지 않아요.",
              "Get new-episode news from authors you subscribe to by email. The default is a weekly digest, so your inbox stays calm.",
            )}
          </p>
        </div>
        <nav aria-label={t("뉴스레터 메뉴", "Newsletter navigation")} className="flex flex-wrap gap-2">
          <Link
            href="/newsletter"
            aria-current="page"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-sm font-semibold text-on-accent"
          >
            <Mail size={15} aria-hidden />
            {t("내 구독 관리", "My subscriptions")}
          </Link>
          <Link
            href="/newsletter/compose"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 py-2 text-sm font-semibold text-fg-2 transition-colors hover:border-line-strong hover:text-fg"
          >
            <PenLine size={15} aria-hidden />
            {t("작가용 뉴스레터 발송", "Author compose")}
          </Link>
        </nav>
      </header>

      <img
        src="/images/hero-main.webp"
        alt=""
        loading="lazy"
        decoding="async"
        className="mb-8 h-36 w-full rounded-3xl object-cover sm:h-44"
      />

      {!actorId ? (
        <section className="rounded-2xl border border-line bg-panel/50 p-6">
          <h2 className="text-base font-semibold text-fg">
            {t("로그인하면 구독을 관리할 수 있어요", "Sign in to manage your subscriptions")}
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-fg-2">
            {t(
              "구독 목록과 해지는 내 계정에 묶여 있어요. 둘러보기는 로그인 없이 계속할 수 있어요.",
              "Your subscription list is tied to your account. You can keep browsing without signing in.",
            )}
          </p>
          <button
            type="button"
            onClick={() => requestAuthModalOpen({ reason: "protected-action", mode: "login" })}
            className="mt-4 inline-flex min-h-11 items-center rounded-xl bg-accent px-4 py-2.5 text-sm font-medium text-on-accent transition-opacity hover:opacity-90"
          >
            {t("로그인하기", "Sign in")}
          </button>
        </section>
      ) : !hydrated ? (
        <p role="status" className="text-sm text-fg-2">
          {t("구독 목록을 불러오는 중이에요…", "Loading your subscriptions…")}
        </p>
      ) : mySubscriptions.length === 0 ? (
        <ActionableEmptyState
          icon={Mail}
          title={t("아직 구독 중인 작가가 없어요", "No author subscriptions yet")}
          description={t(
            "작가 페이지나 작품 상세에서 '작가 뉴스레터 구독'을 누르면 새 화 소식을 메일로 받아 볼 수 있어요.",
            "Tap “Subscribe to the newsletter” on an author page or a title page to get new-episode news by email.",
          )}
          primary={{ href: "/authors", label: t("작가 둘러보기", "Browse authors") }}
          secondary={{ href: "/newsletter/compose", label: t("뉴스레터 보내기", "Send a newsletter") }}
          art="library"
        />
      ) : (
        <div className="space-y-4">
          <div className="rounded-2xl border border-line bg-panel/50 p-4">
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
              <div className="flex flex-wrap items-center gap-2">
                {instantCount > 0 && (
                  <button
                    type="button"
                    data-testid="newsletter-batch-weekly-btn"
                    onClick={handleBatchWeekly}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3 text-xs font-semibold text-fg-2 transition-colors hover:border-accent/45 hover:text-fg"
                  >
                    <Sparkles size={14} className="text-accent" aria-hidden />
                    {t("전체 주 1회 묶음으로 전환", "Switch all to weekly digest")}
                  </button>
                )}
                <button
                  type="button"
                  data-testid="newsletter-export-csv"
                  disabled={filteredSubscriptions.length === 0}
                  onClick={handleExportCsv}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3 text-xs font-semibold text-fg-2 transition-colors hover:border-accent/45 hover:text-fg disabled:opacity-45"
                >
                  <FileSpreadsheet size={14} aria-hidden />
                  {t("구독 목록 CSV 저장", "Export CSV")}
                </button>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <label className="relative min-w-0 flex-1 sm:max-w-xs">
                <Search size={14} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-3" />
                <input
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
              {filteredSubscriptions.map((sub) => (
                <li
                  key={`${sub.readerId}-${sub.authorName}`}
                  data-testid={`newsletter-item-${sub.authorName}`}
                  className="flex flex-col gap-3 rounded-2xl border border-line bg-panel/50 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <Link
                      href={`/author/${encodeURIComponent(sub.authorName)}`}
                      className="inline-flex min-h-11 items-center text-base font-semibold text-fg transition-colors hover:text-accent"
                    >
                      {sub.authorName}
                    </Link>
                    <p className="mt-0.5 text-xs text-fg-3">
                      {t(
                        `${new Date(sub.subscribedAt).toLocaleDateString(dateLocale)}부터 구독 중`,
                        `Subscribed since ${new Date(sub.subscribedAt).toLocaleDateString(dateLocale)}`,
                      )}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="flex items-center gap-2 text-sm text-fg-2">
                      {t("발송 주기", "Cadence")}
                      <select
                        value={sub.cadence}
                        onChange={(event) =>
                          setCadence(sub.authorName, actorId, event.target.value as NewsletterCadence)
                        }
                        className="min-h-11 rounded-lg border border-line bg-card px-2 py-1.5 text-sm text-fg"
                      >
                        <option value="weekly">{t("주 1회 묶음", "Weekly digest")}</option>
                        <option value="instant">{t("새 화마다 바로", "Every new episode")}</option>
                      </select>
                    </label>
                    <button
                      type="button"
                      onClick={() => unsubscribe(sub.authorName, actorId)}
                      className="min-h-11 rounded-lg border border-line px-3 py-1.5 text-sm text-fg-2 transition-colors hover:border-line-strong hover:text-fg"
                    >
                      {t("구독 해지", "Unsubscribe")}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {actorId && (
        <section className="mt-10 flex flex-col gap-3 rounded-2xl border border-line bg-panel/50 p-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-fg">
              <PenLine size={16} className="text-accent" />
              {t("작가로 활동 중이신가요?", "Publishing your own work?")}
            </h2>
            <p className="mt-1 text-sm text-fg-2">
              {t(
                "내 구독자에게 새 화 소식 뉴스레터를 보낼 수 있어요.",
                "Send a newsletter to your own subscribers when a new episode drops.",
              )}
            </p>
          </div>
          <Link
            href="/newsletter/compose"
            className="inline-flex min-h-11 items-center justify-center rounded-xl bg-accent px-4 py-2.5 text-center text-sm font-medium text-on-accent transition-opacity hover:opacity-90"
          >
            {t("뉴스레터 보내기", "Send a newsletter")}
          </Link>
        </section>
      )}
    </Container>
  );
}
