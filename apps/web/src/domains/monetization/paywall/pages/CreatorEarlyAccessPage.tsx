/**
 * CreatorEarlyAccessPage.tsx
 *
 * 창작자용 얼리 액세스 정책 관리 (`/creator/early-access`).
 * 작품별 서포터 선공개 기간과 무료 미리보기 컷 구분선을 설정한다.
 */
import { CalendarClock, Eye, Plus, Scissors, Trash2, Zap } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import { getLang, useT } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";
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
import { CreatorMonetizationNav } from "../../components/CreatorMonetizationNav";

export function CreatorEarlyAccessPage() {
  const t = useT();
  const isKo = getLang().startsWith("ko");
  const { data: session, ready, status } = useSession();
  const [policies, setPolicies] = useState<readonly EarlyAccessPolicy[]>([]);
  const [previewTitleId, setPreviewTitleId] = useState<string | null>(null);
  const [titleId, setTitleId] = useState("");
  const [titleName, setTitleName] = useState("");
  const [days, setDays] = useState("14");
  const [previewCuts, setPreviewCuts] = useState(String(DEFAULT_PREVIEW_CUT_COUNT));
  const [errorKey, setErrorKey] = useState<string | null>(null);

  const creatorId = session?.user.id ?? null;
  const authenticated = ready && status === "authenticated" && Boolean(creatorId);

  const refresh = useCallback(() => {
    if (creatorId) setPolicies(listEarlyAccessPolicies(creatorId));
  }, [creatorId]);

  useEffect(() => {
    refresh();
    return subscribePaywallStore(refresh);
  }, [refresh]);

  useDocumentTitle(t("paywall.creatorPage.documentTitle"));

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
    upsertEarlyAccessPolicy({
      creatorId,
      titleId,
      titleName,
      enabled: true,
      earlyAccessDays,
      previewCutCount,
    });
    setTitleId("");
    setTitleName("");
    setDays("14");
    setPreviewCuts(String(DEFAULT_PREVIEW_CUT_COUNT));
    refresh();
  };

  const toggleEnabled = (policy: EarlyAccessPolicy) => {
    upsertEarlyAccessPolicy({
      creatorId: policy.creatorId,
      titleId: policy.titleId,
      titleName: policy.titleName,
      enabled: !policy.enabled,
      earlyAccessDays: policy.earlyAccessDays,
      previewCutCount: resolvePreviewCutCount(policy),
    });
    refresh();
  };

  if (!ready) {
    return (
      <Container className="py-16">
        <LoadingState label={t("paywall.creatorPage.loading")} />
      </Container>
    );
  }

  if (!authenticated) {
    return (
      <Container className="py-10">
        <CreatorMonetizationNav current="/creator/early-access" />
        <div className="py-8 text-center">
          <CalendarClock className="mx-auto h-10 w-10 text-fg-3/50" aria-hidden />
          <h1 className="mt-3 text-xl font-bold text-fg">{t("paywall.creatorPage.title")}</h1>
          <p className="mx-auto mt-2 max-w-md text-sm text-fg-3">
            {t("paywall.creatorPage.loginRequired")}
          </p>
          <button
            type="button"
            onClick={() => requestAuthModalOpen({ reason: "protected-action", source: "creator-early-access", mode: "login" })}
            className={cn(buttonClass({ variant: "solid" }), "mt-4 min-h-11")}
          >
            {t("paywall.creatorPage.login")}
          </button>
        </div>
      </Container>
    );
  }

  const previewPolicy =
    policies.find((policy) => policy.titleId === previewTitleId) ?? policies[0] ?? null;

  return (
    <Container className="py-8">
      <CreatorMonetizationNav current="/creator/early-access" />
      <header>
        <h1 className="flex items-center gap-2 text-2xl font-bold text-fg">
          <CalendarClock className="h-6 w-6 text-accent" aria-hidden />
          {t("paywall.creatorPage.title")}
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-fg-3">{t("paywall.creatorPage.subtitle")}</p>
        {policies.length > 0 && (
          <p role="status" className="mt-3 inline-flex flex-wrap items-center gap-1.5 text-sm font-semibold text-fg">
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
      </header>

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
                <p className="mt-1 text-xs text-fg-3">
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
                <p className="mt-1 text-xs text-fg-3">
                  {isKo
                    ? `${PREVIEW_CUT_COUNT_MIN}~${PREVIEW_CUT_COUNT_MAX}컷 (일반 독자에게 무료 공개 후 구분선 표시)`
                    : `${PREVIEW_CUT_COUNT_MIN}–${PREVIEW_CUT_COUNT_MAX} cuts shown free before supporter divider`}
                </p>
              </div>
            </div>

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
            {policies.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-line p-10 text-center">
                <Zap className="mx-auto h-8 w-8 text-fg-3/50" aria-hidden />
                <p className="mt-2 text-sm font-semibold text-fg">{t("paywall.creatorPage.emptyTitle")}</p>
                <p className="mx-auto mt-1 max-w-md text-xs text-fg-3">{t("paywall.creatorPage.emptyBody")}</p>
              </div>
            ) : (
              policies.map((policy) => {
                const cutCount = resolvePreviewCutCount(policy);
                return (
                  <article key={policy.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line p-4">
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
                    <div className="flex gap-2">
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
                        onClick={() => { if (creatorId) { deleteEarlyAccessPolicy(policy.id, creatorId); refresh(); } }}
                        className={cn(buttonClass({ variant: "outline", size: "sm" }), "min-h-11 gap-1 text-bad")}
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
    </Container>
  );
}
