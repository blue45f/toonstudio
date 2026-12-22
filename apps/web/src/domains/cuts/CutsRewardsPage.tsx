/**
 * 컷츠 리워드 펀드 정산 대시보드 (`/cuts/rewards`).
 *
 * 작가가 자기 몫을 확인하는 화면이다. 진행 중인 달은 예상 정산액,
 * 지난 달은 확정액으로 보여주고, 어떤 클립의 어떤 조회가 얼마가 됐는지
 * 클립별 내역까지 펼친다. 팬 리믹스가 번 조회에서 원작자에게 돌아온
 * 30%도 같은 내역에 구분돼 찍힌다.
 */

import { ArrowLeft, Check, Clapperboard, Coins, Copy, FileSpreadsheet, RefreshCw } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

import Link from "@/shared/navigation/router-link";
import { ATELIER_HORIZON_PAGE_HEROES_24 } from "@/shared/audio/atelier-horizon-media-packs";
import { ActionableEmptyState } from "@/shared/components/ActionableEmptyState";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { LoadingState } from "@/shared/components/LoadingState";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { SiteContextualSubNav } from "@/shared/components/site-contextual-subnav";
import { useI18n } from "@/shared/lib/i18n-core";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import { useAuthActorId } from "@/domains/auth/public/session/use-auth-actor-id";

import {
  createLocalCutsRewardsApi,
  formatKrw,
  formatSharePercent,
  selectRecipientSettlement,
  type RewardClipBreakdown,
  type RewardPeriod,
  type RewardSettlement,
} from "./cuts-rewards";
import { buildCutsRewardsCsv } from "./cuts-rewards-csv";
import { buildSeedClips } from "./cuts-seed";
import { formatCutsCount, useCutsStore } from "./cuts-store";

import "./cuts.css";

type LoadState = "loading" | "ready" | "error";
type RoleFilterId = "all" | RewardClipBreakdown["role"];

const ROLE_FILTER_IDS: ReadonlySet<RoleFilterId> = new Set([
  "all",
  "original",
  "remix-original",
  "remix-creator",
]);
const CUTS_REWARDS_HERO = ATELIER_HORIZON_PAGE_HEROES_24["cuts-rewards"];

function parseRoleFilter(raw: string | null): RoleFilterId {
  return raw && ROLE_FILTER_IDS.has(raw as RoleFilterId) ? (raw as RoleFilterId) : "all";
}

function periodLabel(period: RewardPeriod, t: (ko: string, en: string) => string): string {
  const [year, month] = period.id.split("-");
  return t(`${year}년 ${Number(month)}월`, `${year}-${month}`);
}

function roleLabel(role: RewardClipBreakdown["role"], t: (ko: string, en: string) => string): string {
  if (role === "remix-original") return t("팬 리믹스의 원작", "Original of a fan remix");
  if (role === "remix-creator") return t("내가 만든 리믹스", "My fan remix");
  return t("내 작품", "My title");
}

export function CutsRewardsPage() {
  const t = useBilingual("cuts");
  const lang = useI18n((state) => state.lang);
  const isKo = lang.startsWith("ko");
  const [searchParams, setSearchParams] = useSearchParams();
  const clips = useCutsStore((state) => state.clips);
  const viewEvents = useCutsStore((state) => state.viewEvents);
  const publishClip = useCutsStore((state) => state.publishClip);
  const actorId = useAuthActorId();

  const api = useMemo(
    () => createLocalCutsRewardsApi({ clips, userEvents: viewEvents }),
    [clips, viewEvents],
  );

  const requestedPeriodParam = searchParams.get("period");
  const roleFilter = parseRoleFilter(searchParams.get("role"));

  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const [periods, setPeriods] = useState<readonly RewardPeriod[]>([]);
  const [settlements, setSettlements] = useState<ReadonlyMap<string, RewardSettlement>>(new Map());
  const [periodId, setPeriodId] = useState<string | null>(requestedPeriodParam);
  const [recipientChoice, setRecipientChoice] = useState<string | null>(null);
  const [payoutModel, setPayoutModel] = useState<"toonstudio-70-30" | "tiktok-creator-rewards" | "youtube-shorts-rpm" | "webtoon-superlike">("toonstudio-70-30");
  const [retentionTier, setRetentionTier] = useState<"qualified-50" | "completion-75" | "loop-100">("qualified-50");
  const [copiedSummary, setCopiedSummary] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const ensureSeeded = () => {
      if (useCutsStore.getState().clips.length === 0) {
        [...buildSeedClips()].reverse().forEach((clip) => publishClip(clip));
      }
    };
    if (useCutsStore.persist.hasHydrated()) {
      ensureSeeded();
      return undefined;
    }
    return useCutsStore.persist.onFinishHydration(ensureSeeded);
  }, [publishClip]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const list = await api.listPeriods();
        const results = await Promise.all(list.map((period) => api.getSettlement(period.id)));
        if (cancelled) return;
        const byPeriod = new Map(results.map((settlement) => [settlement.period.id, settlement]));
        setPeriods(list);
        setSettlements(byPeriod);
        setPeriodId((previous) => {
          if (previous && byPeriod.has(previous)) return previous;
          return list[0]?.id ?? null;
        });
        setRefreshFailed(false);
        setLoadState("ready");
      } catch {
        if (!cancelled) {
          setLoadState((previous) => {
            if (previous === "ready") {
              setRefreshFailed(true);
              return previous;
            }
            return "error";
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [api, reloadTick]);

  const selectPeriod = (nextId: string) => {
    setPeriodId(nextId);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (periods[0]?.id === nextId) next.delete("period");
        else next.set("period", nextId);
        return next;
      },
      { replace: true },
    );
  };

  const selectRoleFilter = (nextRole: RoleFilterId) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (nextRole === "all") next.delete("role");
        else next.set("role", nextRole);
        return next;
      },
      { replace: true },
    );
  };

  const recipients = useMemo(() => {
    const totals = new Map<string, { displayName: string; amountKrw: number }>();
    for (const settlement of settlements.values()) {
      for (const entry of settlement.entries) {
        const current = totals.get(entry.recipientKey);
        totals.set(entry.recipientKey, {
          displayName: entry.displayName,
          amountKrw: (current?.amountKrw ?? 0) + entry.amountKrw,
        });
      }
    }
    return [...totals.entries()]
      .map(([key, value]) => ({ key, ...value }))
      .sort((a, b) => b.amountKrw - a.amountKrw);
  }, [settlements]);

  const selectedPeriod = periods.find((period) => period.id === periodId) ?? null;
  const selectedSettlement = periodId ? settlements.get(periodId) ?? null : null;
  const firstSettlement = periods[0] ? settlements.get(periods[0].id) ?? null : null;
  const autoRecipientKey =
    (actorId
      ? firstSettlement?.entries.find((entry) => entry.recipientKey === `creator:${actorId}`)
      : undefined)?.recipientKey ??
    firstSettlement?.entries[0]?.recipientKey ??
    null;
  const recipientKey = recipientChoice ?? autoRecipientKey;
  const mySettlement =
    selectedSettlement && recipientKey
      ? selectRecipientSettlement(selectedSettlement, recipientKey)
      : null;

  const filteredClips = !mySettlement
    ? []
    : roleFilter === "all"
      ? mySettlement.clips
      : mySettlement.clips.filter((row) => row.role === roleFilter);
  const originalViews = filteredClips.filter((row) => row.role === "original").reduce((acc, row) => acc + row.qualifiedViews, 0);
  const remixOriginalViews = filteredClips.filter((row) => row.role === "remix-original").reduce((acc, row) => acc + row.qualifiedViews, 0);
  const remixCreatorViews = filteredClips.filter((row) => row.role === "remix-creator").reduce((acc, row) => acc + row.qualifiedViews, 0);

  const handleExportCsv = () => {
    if (!selectedPeriod || !mySettlement) return;
    const csv = buildCutsRewardsCsv(selectedPeriod, mySettlement.displayName, filteredClips);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = `toonstudio-cuts-rewards-demo-${selectedPeriod.id}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  };

  const handleCopySummary = async () => {
    if (!selectedPeriod || !mySettlement) return;
    const summaryText = `[Cuts Rewards demo · no actual payout ${selectedPeriod.id}] ${mySettlement.displayName} · ${formatKrw(mySettlement.amountKrw)} (${formatCutsCount(mySettlement.qualifiedViews)} views)`;
    try {
      await navigator.clipboard.writeText(summaryText);
      setCopiedSummary(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedSummary(false), 2200);
    } catch {
      setCopiedSummary(false);
    }
  };

  return (
    <div className="cuts-rewards">
      <SiteContextualSubNav pathnameOverride="/cuts/rewards" className="mb-4" />
      <nav className="flex flex-wrap items-center gap-2" aria-label={t("컷츠 및 정산 이동", "Cuts and settlement navigation")}>
        <Link href="/cuts" className="cuts-button cuts-button--ghost">
          <ArrowLeft size={16} aria-hidden="true" /> {t("피드로 돌아가기", "Back to feed")}
        </Link>
        <Link href="/cuts/studio" className="cuts-button cuts-button--ghost">
          <Clapperboard size={16} aria-hidden="true" /> {t("클립 만들기", "Create a clip")}
        </Link>
        <Link href="/creator/revenue" className="cuts-button cuts-button--ghost">
          {t("창작자 수익·정산 대시보드", "Creator revenue dashboard")}
        </Link>
      </nav>
      <h1 className="[word-break:keep-all]">
        <Coins size={24} aria-hidden="true" /> {t("리워드 펀드 정산", "Reward fund settlement")}
      </h1>

      <div className="my-4">
        <AtelierPageVisualHero
          testId="cuts-rewards-atelier-visual-hero"
          imageSrc={CUTS_REWARDS_HERO.src}
          imageAlt={t(CUTS_REWARDS_HERO.altKo, CUTS_REWARDS_HERO.altEn)}
          eyebrow={t(CUTS_REWARDS_HERO.eyebrowKo, CUTS_REWARDS_HERO.eyebrowEn)}
          title={t(CUTS_REWARDS_HERO.titleKo, CUTS_REWARDS_HERO.titleEn)}
          subtitle={t(CUTS_REWARDS_HERO.subtitleKo, CUTS_REWARDS_HERO.subtitleEn)}
          chips={CUTS_REWARDS_HERO.chips.map((chip) => ({
            label: t(chip.labelKo, chip.labelEn),
            value: t(chip.valueKo, chip.valueEn),
          }))}
          disclosureLabel={t(CUTS_REWARDS_HERO.disclosureLabelKo, CUTS_REWARDS_HERO.disclosureLabelEn)}
          disclosureCount={3}
        >
          <p className="m-0 [word-break:keep-all]">
            {t(
              "절반 이상 본 유효 조회 기준으로 월간 펀드를 배분해요(팬 리믹스 조회는 팬 70% · 원작자 30%).",
              "Monthly fund payouts follow 50%+ qualified views (fan remix views split 70% fan · 30% original).",
            )}
          </p>
          <p className="m-0 [word-break:keep-all]">
            {t(
              "베타 파일럿 예시 원장이에요(정책 확정 전 실제 지급 없음).",
              "Beta pilot demo ledger (no actual payouts before policy launch).",
            )}
          </p>
          <p className="m-0 [word-break:keep-all]">
            {t(
              "서버 정산 정식 오픈 시 동일 화면에서 실제 지급 원장으로 전환돼요.",
              "This screen switches to the live payout ledger once server settlement launches.",
            )}
          </p>
        </AtelierPageVisualHero>
      </div>

      {!actorId ? (
        <div className="cuts-studio__notice cuts-rewards__guest" role="note">
          <p>
            {t(
              "지금은 게스트로 데모 정산을 보는 중이에요. 로그인하면 내 작품 정산으로 이어서 볼 수 있어요.",
              "You're viewing a demo settlement as a guest. Sign in to see this connected to your own titles.",
            )}
          </p>
          <button
            type="button"
            className="cuts-button cuts-button--primary min-h-11"
            onClick={() =>
              requestAuthModalOpen({ reason: "protected-action", source: "cuts-rewards" })
            }
          >
            {t("로그인하기", "Sign in")}
          </button>
        </div>
      ) : null}

      {loadState === "loading" ? (
        <div className="cuts-rewards__loading">
          <LoadingState
            variant="cards"
            cardCount={3}
            label={t("정산을 계산하는 중이에요…", "Calculating your settlement…")}
          />
        </div>
      ) : null}

      {loadState === "error" ? (
        <div className="cuts-studio__notice" role="alert">
          <p>{t("정산을 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요.", "Couldn't load the settlement. Please try again in a moment.")}</p>
          <button
            type="button"
            className="cuts-button cuts-button--primary min-h-11"
            onClick={() => {
              setLoadState("loading");
              setReloadTick((tick) => tick + 1);
            }}
          >
            <RefreshCw size={16} aria-hidden="true" /> {t("다시 시도", "Retry")}
          </button>
        </div>
      ) : null}

      {loadState === "ready" && refreshFailed ? (
        <div className="cuts-studio__notice" role="alert">
          <p>{t("새 정산을 불러오지 못해 이전에 계산한 정산을 그대로 보여주고 있어요.", "Couldn't refresh — showing the settlement calculated earlier.")}</p>
          <button
            type="button"
            className="cuts-button cuts-button--primary min-h-11"
            onClick={() => setReloadTick((tick) => tick + 1)}
          >
            <RefreshCw size={16} aria-hidden="true" /> {t("다시 시도", "Retry")}
          </button>
        </div>
      ) : null}

      {loadState === "ready" && periods.length === 0 ? (
        <ActionableEmptyState
          icon={Coins}
          title={t("아직 정산 기간이 열리지 않았어요", "No settlement period has opened yet")}
          description={t(
            "첫 기간이 열리면 여기에 정산이 쌓여요. 그동안 피드에서 클립 반응을 확인해 보세요.",
            "Once the first period opens, your settlement will build up here. Until then, check clip reactions in the feed.",
          )}
          primary={{ href: "/cuts", label: t("피드 보러 가기", "Go to feed") }}
        />
      ) : null}

      {loadState === "ready" && selectedPeriod && selectedSettlement ? (
        <>
          <div className="cuts-rewards__controls flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <label>
                {t("정산 기간", "Period")}
                <select
                  className="min-h-11"
                  value={selectedPeriod.id}
                  onChange={(event) => selectPeriod(event.target.value)}
                >
                  {periods.map((period) => (
                    <option key={period.id} value={period.id}>
                      {periodLabel(period, t)} ·{" "}
                      {period.status === "open" ? t("진행 중", "In progress") : t("마감", "Closed")}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t("받는 사람", "Recipient")}
                <select
                  className="min-h-11"
                  value={recipientKey ?? ""}
                  onChange={(event) => setRecipientChoice(event.target.value)}
                >
                  {recipients.map((recipient) => (
                    <option key={recipient.key} value={recipient.key}>
                      {recipient.key.startsWith("creator:")
                        ? `${t("팬", "Fan")} ${recipient.displayName}`
                        : recipient.displayName}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {mySettlement ? (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="cuts-rewards-export-csv"
                  onClick={handleExportCsv}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3 text-xs font-semibold text-fg-2 transition-colors hover:border-accent/50 hover:text-fg"
                >
                  <FileSpreadsheet size={14} aria-hidden="true" />
                  {t("정산 명세 CSV 저장", "Export CSV")}
                </button>
                <button
                  type="button"
                  data-testid="cuts-rewards-copy-summary"
                  onClick={() => void handleCopySummary()}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3 text-xs font-semibold text-fg-2 transition-colors hover:border-accent/50 hover:text-fg"
                >
                  {copiedSummary ? <Check size={14} aria-hidden="true" className="text-good" /> : <Copy size={14} aria-hidden="true" />}
                  {copiedSummary ? t("정산 요약 복사됨", "Summary copied") : t("정산 요약 복사", "Copy summary")}
                </button>
              </div>
            ) : null}
          </div>

          <section
            className="cuts-rewards__summary"
            aria-label={t("정산 요약", "Settlement summary")}
          >
            <div className="cuts-rewards__card">
              <span>
                {selectedPeriod.status === "open"
                  ? t("예상 정산액 (데모)", "Estimated payout (demo)")
                   : t("예시 정산액 (데모)", "Example payout (demo)")}
              </span>
              <strong>{mySettlement ? formatKrw(mySettlement.amountKrw) : "—"}</strong>
              <span>
                {periodLabel(selectedPeriod, t)} ·{" "}
                {!mySettlement
                  ? t("이 기간에는 정산 내역이 없어요", "No settlement for this period")
                  : selectedPeriod.status === "open"
                    ? t("기간이 끝나면 확정돼요", "Finalized when the period closes")
                    : t("정산 마감됨", "Period closed")}
              </span>
            </div>
            <div className="cuts-rewards__card">
              <span>{t("내 유효 조회", "My qualified views")}</span>
              <strong>{mySettlement ? formatCutsCount(mySettlement.qualifiedViews) : "—"}</strong>
              <span>
                {t("전체 {{total}} 중 {{share}}", "{{share}} of {{total}} total")
                  .replace("{{total}}", formatCutsCount(selectedSettlement.totalQualifiedViews))
                  .replace("{{share}}", formatSharePercent(mySettlement?.shareRatio ?? 0))}
              </span>
            </div>
            <div className="cuts-rewards__card">
              <span>{t("이 기간 펀드 총액 (예시)", "Fund pool this period (example)")}</span>
              <strong>{formatKrw(selectedPeriod.poolKrw)}</strong>
              <span>
                {selectedSettlement.unallocatedKrw > 0
                  ? t("미배분 {{amount}}", "{{amount}} unallocated").replace(
                      "{{amount}}",
                      formatKrw(selectedSettlement.unallocatedKrw),
                    )
                   : t("예시 원장 기준 전액 배분", "Fully allocated in the demo ledger")}
              </span>
            </div>
          </section>

          {mySettlement ? (
            <section aria-label={t("클립별 내역", "Per-clip breakdown")}>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2>{t("클립별 내역", "Per-clip breakdown")}</h2>
                <div
                  role="group"
                  aria-label={t("정산 구분 필터", "Settlement role filter")}
                  className="flex flex-wrap gap-1.5"
                >
                  {([
                    ["all", t("전체 구분", "All roles")],
                    ["original", t("내 작품", "My title")],
                    ["remix-original", t("팬 리믹스의 원작(30%)", "Original of remix (30%)")],
                    ["remix-creator", t("내가 만든 리믹스(70%)", "My remix (70%)")],
                  ] as const).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      data-testid={`cuts-rewards-role-filter-${id}`}
                      aria-pressed={roleFilter === id}
                      onClick={() => selectRoleFilter(id)}
                      className={`inline-flex min-h-11 items-center rounded-lg border px-3 text-xs font-semibold transition-colors ${
                        roleFilter === id
                          ? "border-accent bg-accent-soft text-accent"
                          : "border-line bg-card text-fg-2 hover:border-accent/45"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <SurfaceTelemetryAudioHud
                testId="cuts-rewards-telemetry-hud"
                title={t("정산 구분별 유효 조회 분포", "Qualified views by settlement role")}
                summaryBadge={t(`표시 클립 ${filteredClips.length}건`, `${filteredClips.length} clips shown`)}
                locale={isKo ? "ko" : "en"}
                className="mb-3"
                segments={[
                  { id: "orig", label: t("내 작품", "My title"), value: originalViews, tone: "good" },
                  { id: "remix-orig", label: t("원작 귀속 30%", "Original 30%"), value: remixOriginalViews, tone: "accent" },
                  { id: "remix-fan", label: t("내 리믹스 70%", "My remix 70%"), value: remixCreatorViews, tone: "cool" },
                ]}
              />
              {filteredClips.length === 0 ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-line bg-panel/45 px-4 py-4 text-xs text-fg-2">
                  <span>{t("선택한 구분에 해당하는 클립 내역이 없어요.", "No clips match the selected role filter.")}</span>
                  <button
                    type="button"
                    onClick={() => selectRoleFilter("all")}
                    className="inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-3 text-xs font-semibold text-accent"
                  >
                    {t("전체 구분 보기", "Show all roles")}
                  </button>
                </div>
              ) : (
                // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 가로 스크롤 영역의 키보드 접근성(WCAG 2.1.1 / scrollable-region-focusable) 보장
                <div className="cuts-rewards__table-wrap" tabIndex={0} role="region" aria-label={t("보상 내역 표", "Rewards table")}>
                  <table className="cuts-rewards__table">
                    <thead>
                      <tr>
                        <th scope="col">{t("작품", "Title")}</th>
                        <th scope="col">{t("구분", "Kind")}</th>
                        <th scope="col">{t("유효 조회", "Qualified views")}</th>
                        <th scope="col">{t("금액", "Amount")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredClips.map((row) => (
                        <tr key={`${row.clipId}-${row.role}`}>
                          <td>
                            {row.title} {t(`${row.episodeNumber}화`, `Ep. ${row.episodeNumber}`)}
                          </td>
                          <td>{roleLabel(row.role, t)}</td>
                          <td>{formatCutsCount(row.qualifiedViews)}</td>
                          <td>{formatKrw(row.amountKrw)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          ) : (
            <ActionableEmptyState
              icon={Clapperboard}
              title={t("아직 집계된 유효 조회가 없어요", "No qualified views yet")}
              description={t(
                "이 기간에는 아직 집계된 유효 조회가 없어요. 클립이 절반 이상 시청되면 여기에 정산이 쌓여요.",
                "No qualified views yet this period. Once clips are watched past the halfway mark, settlement builds up here.",
              )}
              primary={{ href: "/cuts/studio", label: t("클립 만들기", "Create a clip") }}
            />
          )}

          <section aria-label={t("기간별 내역", "History by period")}>
            <h2>{t("기간별 내역", "History by period")}</h2>
            <ul className="cuts-rewards__history">
              {periods.map((period) => {
                const settlement = settlements.get(period.id);
                const mine = settlement && recipientKey
                  ? selectRecipientSettlement(settlement, recipientKey)
                  : null;
                return (
                  <li key={period.id}>
                    <button
                      type="button"
                      className={
                        `cuts-rewards__history-row min-h-11` +
                        (period.id === periodId ? " cuts-rewards__history-row--current" : "")
                      }
                      aria-current={period.id === periodId ? "true" : undefined}
                      onClick={() => selectPeriod(period.id)}
                    >
                      <span>
                        {periodLabel(period, t)} ·{" "}
                        {period.status === "open" ? t("진행 중", "In progress") : t("마감", "Closed")}
                      </span>
                      <span>
                        {t("유효 조회 {{views}}", "{{views}} qualified views").replace(
                          "{{views}}",
                          formatCutsCount(mine?.qualifiedViews ?? 0),
                        )}
                      </span>
                      <strong>{formatKrw(mine?.amountKrw ?? 0)}</strong>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        </>
      ) : null}

      <details className="mt-6 rounded-2xl border border-line bg-panel p-4">
        <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 text-sm font-bold text-fg">
          <span>{t("정산 방식·유지율 가중치 미리 계산해 보기", "Preview payout split & retention weights")}</span>
          <span className="text-xs font-medium text-fg-3">{t("정책 미확정 · 예시 수치", "Policy undecided · example figures")}</span>
        </summary>
        <section
          aria-label={t("숏폼 분배 기준 및 시청 유지율 시뮬레이터", "Short-form payout split and retention simulator")}
          data-testid="cuts-rewards-rea-rpm-simulator"
          className="mt-3 border-t border-line/70 pt-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="break-keep text-xs font-bold text-fg">
              {t("리믹스 분배 · 시청 유지율별 가중치 비교", "Compare remix splits & view-retention multipliers")}
            </span>
            <span data-testid="cuts-rewards-rea-rpm-status" className="rounded-full bg-accent-soft px-2.5 py-1 text-xs font-bold text-accent">
              {(() => {
                const tierText = retentionTier === "qualified-50"
                  ? t("50%+ 적격 조회 ×1.0", "50%+ qualified ×1.0")
                  : retentionTier === "completion-75"
                    ? t("75%+ 완주 부스트 ×1.35", "75%+ complete ×1.35")
                    : t("100% 반복 시청 ×1.60", "100% loop replay ×1.60");
                return payoutModel === "toonstudio-70-30"
                  ? t(`팬 리믹스 70% · 원작자 30% 자동 귀속 (${tierText})`, `Fan 70% · Original 30% split (${tierText})`)
                  : payoutModel === "tiktok-creator-rewards"
                    ? t(`60초+ 장편 클립 고보존율 가중 정산 (${tierText})`, `60s+ long-clip retention RPM (${tierText})`)
                    : payoutModel === "youtube-shorts-rpm"
                      ? t(`음원·더빙 협업 크리에이터 풀 분배 (${tierText})`, `Audio & voice collaboration pool split (${tierText})`)
                      : t(`본편 유입 전환 보너스 +28% 가산 (${tierText})`, `Main episode conversion bonus +28% (${tierText})`);
              })()}
            </span>
          </div>
          <div className="mt-3 rounded-xl border border-line/70 bg-card/80 px-3 py-2">
            <svg viewBox="0 0 360 40" className="h-auto w-full text-fg-2" aria-hidden="true">
              {(() => {
                const fanPct = payoutModel === "toonstudio-70-30" ? 70 : payoutModel === "tiktok-creator-rewards" ? 80 : payoutModel === "youtube-shorts-rpm" ? 60 : 75;
                const origPct = 100 - fanPct;
                const fanW = Math.round((336 * fanPct) / 100);
                const origW = 336 - fanW;
                return (
                  <>
                    <g className="text-accent">
                      <rect x="12" y="10" width={fanW} height="16" rx="4" fill="currentColor" fillOpacity="0.82" />
                      <text x="16" y="36" fill="currentColor" fontSize="10" fontWeight="700">
                        {t(`제작·리믹스 ${fanPct}%`, `Creator/Remix ${fanPct}%`)}
                      </text>
                    </g>
                    <g className="text-fg-2">
                      <rect x={12 + fanW + 2} y="10" width={Math.max(8, origW - 2)} height="16" rx="4" fill="currentColor" fillOpacity="0.28" />
                      <text x="348" y="36" textAnchor="end" fill="currentColor" fontSize="10" fontWeight="600">
                        {t(`원작 귀속 ${origPct}%`, `Original ${origPct}%`)}
                      </text>
                    </g>
                  </>
                );
              })()}
            </svg>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("정산 모델 프리셋", "Payout model presets")}>
              {([
                ["toonstudio-70-30", t("70:30 리믹스 표준", "70:30 Remix standard")],
                ["tiktok-creator-rewards", t("60초+ 고보존율 가중", "60s+ high-retention")],
                ["youtube-shorts-rpm", t("음원·더빙 협업 풀", "Audio & voice pool")],
                ["webtoon-superlike", t("본편 전환 보너스", "Episode conversion bonus")],
              ] as const).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  data-testid={`cuts-rewards-rea-model-${id}`}
                  aria-pressed={payoutModel === id}
                  onClick={() => setPayoutModel(id)}
                  className={`inline-flex min-h-11 items-center rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors ${payoutModel === id ? "border-accent bg-accent text-on-accent" : "border-line bg-card text-fg-2 hover:border-accent/50"}`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t("시청 유지율 구간", "View retention tier")}>
              {([
                ["qualified-50", t("50%+ 적격", "50%+ Qualified")],
                ["completion-75", t("75%+ 완주(×1.35)", "75%+ Complete (×1.35)")],
                ["loop-100", t("100% 반복(×1.6)", "100% Loop (×1.6)")],
              ] as const).map(([tierId, tierLabel]) => (
                <button
                  key={tierId}
                  type="button"
                  data-testid={`cuts-rewards-rea-tier-${tierId}`}
                  aria-pressed={retentionTier === tierId}
                  onClick={() => setRetentionTier(tierId)}
                  className={`inline-flex min-h-11 items-center rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors ${retentionTier === tierId ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg-2"}`}
                >
                  {tierLabel}
                </button>
              ))}
            </div>
          </div>
        </section>
      </details>
    </div>
  );
}
