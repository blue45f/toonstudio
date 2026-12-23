import {
  Cloud,
  Database,
  Globe2,
  HardDrive,
  HeartHandshake,
  Server,
} from "lucide-react";
import { useEffect, useState } from "react";

import type {
  PublicSupporterWallEntry,
  SupporterFundingSummary,
} from "@toonstudio/contracts/supporter-payment";

import {
  getPublicSupporters,
  getSupporterFundingSummary,
} from "./supporter-payment-api";

import { useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const formatWon = (amount: number) => `₩${amount.toLocaleString("ko-KR")}`;

const COST_ITEMS = [
  { icon: Server, title: "supportUs.funding.costHosting", body: "supportUs.funding.costHostingBody" },
  { icon: Database, title: "supportUs.funding.costDatabase", body: "supportUs.funding.costDatabaseBody" },
  { icon: HardDrive, title: "supportUs.funding.costStorage", body: "supportUs.funding.costStorageBody" },
  { icon: Cloud, title: "supportUs.funding.costApi", body: "supportUs.funding.costApiBody" },
  { icon: Globe2, title: "supportUs.funding.costDomain", body: "supportUs.funding.costDomainBody" },
] as const;

export function SupporterTransparencyPanel() {
  const t = useT();
  const bi = useBilingual("SupporterTransparencyPanel");
  const [summary, setSummary] = useState<SupporterFundingSummary | null>(null);
  const [supporters, setSupporters] = useState<PublicSupporterWallEntry[]>([]);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(false);
    Promise.all([getSupporterFundingSummary(), getPublicSupporters()])
      .then(([nextSummary, nextSupporters]) => {
        if (cancelled) return;
        setSummary(nextSummary);
        setSupporters(nextSupporters);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadTick]);

  const progress = Math.max(0, Math.min(100, summary?.progressPercent ?? 0));

  return (
    <section
      className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(320px,0.72fr)]"
      aria-labelledby="supporter-funding-title"
    >
      <div className="rounded-lg border border-line bg-card p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="supporter-funding-title" className="mt-1 text-xl font-bold text-fg">
              {t("supportUs.funding.title")}
            </h2>
          </div>
          {summary?.mode === "test" ? (
            <span className="rounded-full border border-line bg-panel px-3 py-1 text-xs font-bold text-fg-3">
              {t("supportUs.checkout.testBadge")}
            </span>
          ) : null}
        </div>

        {summary && summary.goalAmount > 0 ? (
          <div className="mt-6 rounded-2xl border border-accent/25 bg-accent-soft/35 p-5">
            <div className="flex items-end justify-between gap-4">
              <div>
                <p className="text-xs font-semibold text-fg-3">
                  {summary.month} · {t("supportUs.funding.monthlyGoal")}
                </p>
                <p className="mt-1 text-2xl font-bold text-fg">
                  {formatWon(summary.supportedAmount)}
                  <span className="ml-2 text-sm font-medium text-fg-3">
                    / {formatWon(summary.goalAmount)}
                  </span>
                </p>
              </div>
              <span className="text-sm font-bold text-accent">{summary.progressPercent}%</span>
            </div>
            <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-panel">
              <div
                className="h-full rounded-full bg-accent transition-[width]"
                style={{ width: `${progress}%` }}
              />
            </div>
            <p className="mt-3 text-xs leading-5 text-fg-3">
              {t("supportUs.funding.supporterCount").replace("{count}", String(summary.supporterCount))}
            </p>
          </div>
        ) : null}

        <ul className="mt-5 flex flex-wrap gap-2">
          {COST_ITEMS.map(({ icon: Icon, title }) => (
            <li key={title} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-panel px-3 text-sm font-bold text-fg">
              <Icon size={18} className="text-accent" aria-hidden="true" />{t(title)}
            </li>
          ))}
        </ul>
        <details className="legal-fold mt-4">
          <summary>{bi("자세히 보기", "Details")}</summary>
          <div className="legal-doc-fold__body space-y-3 text-sm leading-6 text-fg-2">
            <p>{t("supportUs.funding.description")}</p>
            <dl className="space-y-2">
              {COST_ITEMS.map(({ title, body }) => (
                <div key={title}><dt className="font-bold text-fg">{t(title)}</dt><dd className="m-0">{t(body)}</dd></div>
              ))}
            </dl>
            <p>{t("supportUs.funding.freePromise")}</p>
          </div>
        </details>
        {error ? (
          <p
            role="alert"
            className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-bad"
          >
            <span>{t("supportUs.funding.loadError")}</span>
            <button
              type="button"
              onClick={() => setReloadTick((tick) => tick + 1)}
              className="font-bold text-accent underline underline-offset-2"
            >
              {t("common.retry")}
            </button>
          </p>
        ) : null}
      </div>

      <aside className="rounded-lg border border-line bg-card p-4 sm:p-5">
        <div className="flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-xl border border-line bg-panel text-accent">
            <HeartHandshake size={20} aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-lg font-bold text-fg">{t("supportUs.wall.title")}</h2>
          </div>
        </div>
        <p className="mt-3 text-sm leading-6 text-fg-2">{t("supportUs.wall.description")}</p>

        {loading ? (
          <p
            role="status"
            className="mt-5 rounded-xl border border-line bg-panel/55 p-4 text-sm text-fg-3"
          >
            {t("supportUs.wall.loading")}
          </p>
        ) : error ? (
          <p className="mt-5 rounded-xl border border-line bg-panel/55 p-4 text-sm text-fg-3">
            {t("supportUs.wall.loadError")}
          </p>
        ) : summary?.publicWallEnabled === false ? (
          <p className="mt-5 rounded-xl border border-line bg-panel/55 p-4 text-sm text-fg-3">
            {t("supportUs.wall.disabled")}
          </p>
        ) : supporters.length > 0 ? (
          <div className="mt-5 space-y-3">
            {supporters.map((supporter, index) => (
              <article
                key={`${supporter.supportedAt}-${index}`}
                className="rounded-2xl border border-line bg-panel/55 p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold text-fg">{supporter.displayName}</p>
                  {supporter.amount != null ? (
                    <span className="text-xs font-bold text-accent">
                      {formatWon(supporter.amount)}
                    </span>
                  ) : null}
                </div>
                {supporter.message ? (
                  <p className="mt-2 text-sm leading-6 text-fg-2">{supporter.message}</p>
                ) : null}
                <p className="mt-2 text-xs text-fg-3">
                  {new Date(supporter.supportedAt).toLocaleDateString(document.documentElement.lang || undefined)}
                </p>
              </article>
            ))}
          </div>
        ) : (
          <p className="mt-5 rounded-xl border border-line bg-panel/55 p-4 text-sm text-fg-3">
            {t("supportUs.wall.empty")}
          </p>
        )}
      </aside>
    </section>
  );
}
