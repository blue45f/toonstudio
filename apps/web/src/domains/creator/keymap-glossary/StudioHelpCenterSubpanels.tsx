import { Download } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";

import { studioSearchCopy } from "../planning/studio-command-search-copy";
import { engineAreaName, engineName } from "../workspace/help-center-names";
import {
  STUDIO_TERMINOLOGY_VENDOR_LABELS,
  filterStudioTerminologyRows,
  studioTerminologyRows,
  studioTerminologyVendorCounts,
} from "../workspace/terminology-dictionary";
import {
  loadStudioGeneratedNotice,
  studioEngineLicenseTable,
  type StudioGeneratedNoticeResult,
} from "../workspace/third-party-notices";

import type { StudioDiagnosticsReport } from "../workspace/device-diagnostics";

import { useI18n } from "@/shared/lib/i18n";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export function HelpCenterCallout({ tone, children }: { tone: "info" | "warn"; children: ReactNode }) {
  return (
    <p
      className={
        tone === "warn"
          ? "rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-xs leading-relaxed text-fg"
          : "rounded-lg border border-line bg-card px-3 py-2 text-xs leading-relaxed text-fg-3"
      }
    >
      {children}
    </p>
  );
}

export function HelpCenterSectionHeading({ children }: { children: ReactNode }) {
  return (
    <h3 className="mb-1.5 mt-4 text-xs font-semibold uppercase tracking-wider text-fg-3 first:mt-0">
      {children}
    </h3>
  );
}

export function HelpCenterTerminologyPanel({ emptyMessage }: { readonly emptyMessage: string }) {
  const bt = useBilingual("studio.helpCenter");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) =>
    formatI18nTemplate(bt(ko, en), values);
  const korean = useI18n((state) => state.lang).startsWith("ko");
  const [query, setQuery] = useState("");
  // 다른 앱의 한국어 이름은 한국어 화면에서만 뜻이 있다.
  const known = useMemo(
    () => studioTerminologyRows().filter(({ term }) => korean || !/[가-힣]/u.test(term)),
    [korean],
  );
  const counts = useMemo(() => studioTerminologyVendorCounts(known), [known]);
  const rows = useMemo(() => filterStudioTerminologyRows(query, "all", known), [known, query]);
  const vendorName = (vendor: string) =>
    vendor === "toonstudio" ? bt("이전 우리 이름", "Our earlier names") : STUDIO_TERMINOLOGY_VENDOR_LABELS[vendor] ?? vendor;
  const shown = rows.slice(0, 200);

  return (
    <div className="space-y-3 text-sm text-fg">
      <HelpCenterCallout tone="info">
        {bt("카탈로그에 등록된 다른 앱 용어 별칭은 ", "Terms from other apps we know: ")}
        <b className="tabular-nums">{say("{count}건", "{count}", { count: known.length })}</b>
        {bt("이에요. F1 통합 검색도 같은 색인을 써요. 여기서는 훑어보고, 검색창에서는 바로 찾을 수 있어요.", ". F1 search uses the same list. Browse here, or go straight to one from the search box.")}
      </HelpCenterCallout>
      <label className="block">
        <span className="sr-only">{bt("용어 검색", "Search terms")}</span>
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
          placeholder={bt("예: Paint Bucket, 스포이트, Inherit Alpha", "Try Paint Bucket, Eyedropper, or Inherit Alpha")}
          className="min-h-11 w-full rounded-lg border border-line bg-card px-3 text-sm text-fg outline-none placeholder:text-fg-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        />
      </label>
      <p className="text-xs text-fg-3">
        {Object.entries(counts).map(([vendor, count]) => `${vendorName(vendor)} ${count}`).join(" · ")}
      </p>
      {rows.length === 0 ? (
        <p className="text-xs text-fg-3">{emptyMessage}</p>
      ) : (
        <>
          <ul className="space-y-1">
            {shown.map((row) => (
              <li
                key={`${row.vendor}:${row.term}:${row.ourId}`}
                className="flex items-center justify-between gap-3 rounded-lg border border-line bg-card px-2.5 py-1.5"
              >
                <span className="min-w-0">
                  <span className="block truncate text-xs text-fg">
                    {row.term}
                    <span className="text-fg-3">
                      {" → "}
                      {bt(row.ourLabel, row.ourLabelEn ?? row.ourLabel)}
                    </span>
                  </span>
                  <span className="block truncate text-xs text-fg-3">
                    {vendorName(row.vendor)} · {studioSearchCopy(bt, row.location)}
                  </span>
                </span>
                {row.shortcut ? (
                  <kbd className="shrink-0 rounded border border-line bg-panel px-1.5 py-px text-xs text-fg-3">
                    {studioSearchCopy(bt, row.shortcut)}
                  </kbd>
                ) : null}
              </li>
            ))}
          </ul>
          {rows.length > shown.length ? (
            <p className="text-xs text-fg-3">
              {say("{total}건 중 {shown}건만 보여 드렸어요. 검색어를 좁혀 보세요.", "Showing {shown} of {total}. Try a narrower search.", { total: rows.length, shown: shown.length })}
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}

export function HelpCenterDiagnosticsReportView({ report }: { report: StudioDiagnosticsReport }) {
  return (
    <div className="space-y-3">
      {report.groups.map((group) => (
        <section key={group.id}>
          <HelpCenterSectionHeading>{group.label}</HelpCenterSectionHeading>
          <dl className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-card">
            {group.fields.map((entry) => (
              <div key={entry.id} className="flex gap-3 px-2.5 py-1.5">
                <dt className="w-36 shrink-0 text-xs text-fg-3">{entry.label}</dt>
                <dd className="min-w-0 flex-1 text-xs text-fg">
                  <span className={entry.measured ? "" : "text-fg-3 italic"}>
                    {entry.value}
                  </span>
                  {entry.detail ? (
                    <span className="mt-0.5 block text-xs text-fg-3">
                      {entry.detail}
                    </span>
                  ) : null}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}

export function HelpCenterLicensePanel() {
  const bt = useBilingual("studio.helpCenter");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) =>
    formatI18nTemplate(bt(ko, en), values);
  const locale = useI18n((state) => state.lang);
  const [notice, setNotice] = useState<StudioGeneratedNoticeResult | null>(null);
  const table = useMemo(() => studioEngineLicenseTable(), []);

  useEffect(() => {
    let cancelled = false;
    void loadStudioGeneratedNotice({
      baseUrl: import.meta.env.BASE_URL,
    }).then((result) => {
      if (!cancelled) setNotice(result);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="space-y-3 text-sm text-fg">
      <HelpCenterSectionHeading>{bt("생성 서드파티 고지", "Third-party notices")}</HelpCenterSectionHeading>
      {notice === null ? (
        <p className="text-xs text-fg-3">{bt("고지 파일을 확인하고 있어요…", "Checking the notices file…")}</p>
      ) : notice.status === "absent" ? (
        <HelpCenterCallout tone="warn">
          <code className="text-xs">{notice.url}</code>
          {say(" 를 불러오지 못했어요({reason}). 잠시 뒤 다시 열어 보세요.", " couldn't be loaded ({reason}). Try again in a moment.", { reason: notice.reason })}
        </HelpCenterCallout>
      ) : (
        <>
          <dl className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-card">
            {notice.summary.map((row) => (
              <div key={row.label} className="flex gap-3 px-2.5 py-1.5">
                <dt className="w-48 shrink-0 text-xs text-fg-3">{row.label}</dt>
                <dd className="min-w-0 flex-1 break-all text-xs text-fg">{row.value}</dd>
              </div>
            ))}
          </dl>
          <details className="rounded-lg border border-line bg-card">
            <summary className="flex min-h-11 cursor-pointer items-center px-3 py-2 text-xs tabular-nums text-fg">
              {say("전체 고지 원문 보기 ({count}자)", "Read the full notices ({count} characters)", { count: notice.text.length.toLocaleString(locale) })}
            </summary>
            <pre className="max-h-[40dvh] overflow-auto whitespace-pre-wrap break-words border-t border-line px-2.5 py-2 text-xs leading-relaxed text-fg-3">
              {notice.text}
            </pre>
          </details>
          <a href={notice.url} download className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-3 text-xs text-fg transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
            <Download size={13} aria-hidden />
            {bt("고지 파일 내려받기", "Download the notices")}
          </a>
        </>
      )}

      <HelpCenterSectionHeading>{bt("엔진 후보 라이선스 게이트", "Engine license check")}</HelpCenterSectionHeading>
      <HelpCenterCallout tone="info">
        {say("{count}개 후보의 SPDX 표기를 실제 ", "Engines checked against our license policy just now: {count}. ", { count: table.rows.length })}
        {locale.startsWith("ko") ? <code className="text-xs">evaluateLicenseGate()</code> : null}
        {say(" 정책에 넣어 지금 계산한 판정이에요. 번들 허용 {bundled}종 · 격리 허용 {isolated}종.", "Can be built in: {bundled} · must stay separate: {isolated}.", { bundled: table.bundleAllowed.length, isolated: table.isolatedAllowed.length })}
      </HelpCenterCallout>
      <ul className="space-y-1">
        {table.rows.map((row) => (
          <li
            key={row.id}
            className="flex items-center justify-between gap-3 rounded-lg border border-line bg-card px-2.5 py-1.5"
          >
            <span className="min-w-0">
              <span className="block truncate text-xs text-fg">
                {row.id} · {engineName(bt, row.name)}
              </span>
              <span className="block truncate text-xs text-fg-3">
                {engineAreaName(bt, row.id, row.area)} · {row.license}
              </span>
            </span>
            <span
              className={
                row.gate === "bundle"
                  ? "shrink-0 rounded-full border border-line bg-panel px-2 py-0.5 text-xs text-fg-3"
                  : "shrink-0 rounded-full border border-warn/40 bg-warn/10 px-2 py-0.5 text-xs text-fg"
              }
            >
              {row.gate === "bundle"
                ? bt("번들 가능", "Built in")
                : row.gate === "isolated"
                  ? bt("격리 필요", "Keep separate")
                  : bt("거부", "Rejected")}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
