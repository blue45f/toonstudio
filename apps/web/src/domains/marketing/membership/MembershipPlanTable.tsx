import type { MembershipPlanView } from "@/platform/membership-wallet-client";
import { normalizeLocaleCode, useI18n, useT } from "@/shared/lib/i18n";

import { COPY, TAB_COPY, formatBytes, formatLimit } from "./membership-copy";

type Translate = ReturnType<typeof useT>;

interface LimitRow {
  readonly id: string;
  readonly label: string;
  readonly value: (plan: MembershipPlanView) => string;
}

const ENGLISH_PLAN_DESCRIPTIONS: Readonly<Record<string, string>> = {
  free: "Starter tier for personal creative work and core community features.",
  creator: "Operational tier for individual creators regularly producing and publishing works.",
  pro: "Professional creator tier built for high-volume publishing and advanced collaboration.",
  team: "Studio and team tier for long-horizon production and multi-seat collaboration.",
};

function resolvePlanDescription(plan: MembershipPlanView, isEnglish: boolean): string {
  if (!isEnglish) return plan.description;
  return ENGLISH_PLAN_DESCRIPTIONS[plan.id] ?? plan.description;
}

/**
 * 등급별 자원 한도 비교 — 640px 이상에서는 등급별 비교표를, 모바일(<640px)에서는
 * 가로 스크롤 압착 없는 카드 스택을 보여 준다.
 * 수치는 정책 소스(packages/contracts)·서버 카탈로그에서만 가져오고 여기서 새로 만들지 않는다.
 */
export function MembershipPlanTable({ plans, formatter }: {
  readonly plans: readonly MembershipPlanView[];
  readonly formatter: Intl.NumberFormat;
}) {
  const t: Translate = useT();
  const language = useI18n((state) => state.lang);
  const isEnglish = (normalizeLocaleCode(language) ?? "").startsWith("en");
  const count = (value: number) => formatter.format(value);
  const rows: readonly LimitRow[] = [
    { id: "storage", label: t(COPY.statStorage), value: (plan) => formatBytes(Number(plan.entitlements["storage.bytes"]), formatter) },
    { id: "credit-monthly", label: t(COPY.statCreditMonthly), value: (plan) => `${count(Number(plan.entitlements["credit.monthlyIncluded"]))} C` },
    { id: "credit-daily", label: t(COPY.statCreditDaily), value: (plan) => `${count(Number(plan.entitlements["credit.dailyLimit"]))} C` },
    { id: "file-max", label: t(COPY.statFileMax), value: (plan) => formatBytes(Number(plan.entitlements["upload.file.maxBytes"]), formatter) },
    { id: "upload-daily", label: t(COPY.statUploadDaily), value: (plan) => formatBytes(Number(plan.entitlements["upload.daily.maxBytes"]), formatter) },
    {
      id: "collaborators",
      label: t(COPY.statCollaborators),
      value: (plan) => formatLimit(plan.entitlements["collaboration.members"] ?? 0, t, formatter, (n) => t(COPY.statCollaboratorsUnit, { count: count(n) })),
    },
    {
      id: "retention",
      label: t(COPY.statRetention),
      value: (plan) => formatLimit(plan.entitlements["retention.versionsDays"] ?? 0, t, formatter, (days) => t(COPY.statRetentionUnit, { days: count(days) })),
    },
    { id: "hi-res", label: t(COPY.statHighRes), value: (plan) => formatLimit(plan.entitlements["export.highResolution"] ?? false, t, formatter) },
  ];

  return (
    <div role="region" aria-label={t(TAB_COPY.tableCaption)}>
      <div className="grid gap-3 sm:hidden" data-testid="membership-plan-mobile-cards">
        {plans.map((plan) => (
          <article key={plan.id} className="rounded-2xl border border-line bg-panel p-4">
            <header className="border-b border-line pb-3">
              <span className="block text-xs font-bold uppercase tracking-[0.12em] text-accent">{plan.label}</span>
              <p className="mt-1 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
                {resolvePlanDescription(plan, isEnglish)}
              </p>
            </header>
            <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2.5 text-xs">
              {rows.map((row) => (
                <div key={row.id} className="min-w-0">
                  <dt className="text-fg-3 [word-break:keep-all]">{row.label}</dt>
                  <dd className="mt-0.5 text-sm font-bold tabular-nums text-fg">{row.value(plan)}</dd>
                </div>
              ))}
            </dl>
          </article>
        ))}
      </div>

      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 가로 스크롤 요금 비교표의 키보드 접근성(WCAG 2.1.1 / scrollable-region-focusable) 보장 */}
      <div tabIndex={0} role="region" aria-label={t(TAB_COPY.tableCaption)} className="hidden overflow-x-auto rounded-2xl sm:block focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" data-responsive-table-wrap="true">
        <table className="w-full min-w-[34rem] border-separate border-spacing-0 overflow-hidden rounded-2xl border border-line bg-panel text-sm">
          <caption className="sr-only">{t(TAB_COPY.tableCaption)}</caption>
          <thead>
            <tr>
              <th scope="col" className="sticky left-0 z-10 min-w-[7.5rem] border-b border-line bg-panel px-3 py-3 text-left text-xs font-bold text-fg-3">
                <span className="sr-only">{t(COPY.resourceTitle)}</span>
              </th>
              {plans.map((plan) => (
                <th key={plan.id} scope="col" className="min-w-[7.5rem] border-b border-line px-3 py-3 text-left align-top">
                  <span className="block text-xs font-bold uppercase tracking-[0.12em] text-accent">{plan.label}</span>
                  <span className="mt-1 block text-xs font-normal leading-5 text-fg-3 [word-break:keep-all]">
                    {resolvePlanDescription(plan, isEnglish)}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="[&:last-child>*]:border-b-0">
                <th scope="row" className="sticky left-0 z-10 border-b border-line/70 bg-panel px-3 py-3 text-left text-sm font-semibold text-fg-2 [word-break:keep-all]">{row.label}</th>
                {plans.map((plan) => (
                  <td key={plan.id} className="border-b border-line/70 px-3 py-3 font-bold tabular-nums text-fg">{row.value(plan)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
