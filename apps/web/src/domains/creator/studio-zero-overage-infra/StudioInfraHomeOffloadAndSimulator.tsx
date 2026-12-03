import { Laptop, QrCode, ShieldCheck, SlidersHorizontal } from "lucide-react";
import { useEffect, useState } from "react";

import {
  ONPOD_L2_SINGLE_USER_MONTHLY_SHARE_CAP_RATIO,
  ONPOD_PRE_BUSINESS_ECONOMY_POLICY,
  routeAiWaterfallRequest,
  type AiDataConfidentiality,
  type AiFeatureTask,
} from "./byok-free-ai-waterfall";
import {
  fetchLiveMonthlyCreditsStatus,
  type LiveMonthlyCreditsStatus,
} from "./monthly-credits-status-client";
import {
  evaluateProviderQuotaGuard,
  evaluateTurnRelayGuard,
} from "./zero-overage-quota-guard";

const HOME_P2P_FALLBACK_LADDER = [
  {
    step: "1단계",
    titleKo: "로컬 기기 WebGPU",
    badgeKind: "local-device" as const,
    badgeLabelKo: "월 기본 크레딧 차감 0 · 외부 전송 0B",
    summaryKo: "노트북·태블릿 브라우저의 WebGPU/WebNN으로 즉각 선화·필터·대사 초안을 처리합니다.",
  },
  {
    step: "2단계",
    titleKo: "내 집 PC 암호화 WebRTC P2P (CPU+GPU 오프로드)",
    badgeKind: "local-device" as const,
    badgeLabelKo: "10초 QR · 동일계정 페어링 · 0 크레딧",
    summaryKo: "외출 중 무거운 4K 렌더·LoRA·멀티컷 작업은 10초 QR 또는 동일계정 자동 페어링으로 집 데스크톱의 CPU+GPU에 DTLS 암호화 직결 오프로드합니다.",
  },
  {
    step: "3단계",
    titleKo: "상업용 무료 AI 풀 · 개인 API 키(BYOK)",
    badgeKind: "hard-cap-free" as const,
    badgeLabelKo: "월 기본 크레딧 차감 0 · 95% 차단",
    summaryKo: "집 PC가 꺼져 있어도 학습 미사용 무료 AI(Workers AI·Groq·OpenRouter deny) 또는 사용자 BYOK로 이어서 작업합니다.",
  },
  {
    step: "4단계",
    titleKo: "보유 Onpod ₩1,000,000 크레딧 안전핀",
    badgeKind: "credit-burst-only" as const,
    badgeLabelKo: "월 기본 크레딧 차감 · 1인 월 5% 상한 · 카드 ₩0",
    summaryKo: "예외적 초고부하 버스트만 로그인 유저의 월 기본 크레딧·플랜 일/월 어뷰징 상한·단일 유저 월 5% 독점 방지·일회성 승인 토큰 검증 후 호출하며 카드 초과 청구는 ₩0입니다.",
  },
] as const;

export function StudioInfraHomeOffloadAndSimulator() {
  const [simTurnUsedGiB, setSimTurnUsedGiB] = useState<number>(855);
  const [simR2UsedGb, setSimR2UsedGb] = useState<number>(9.25);
  const [simConfidentiality, setSimConfidentiality] =
    useState<AiDataConfidentiality>("unpublished-manuscript");
  const [simByokEnabled, setSimByokEnabled] = useState<boolean>(false);
  const [simHomeP2pPaired, setSimHomeP2pPaired] = useState<boolean>(false);
  const [simTask, setSimTask] = useState<AiFeatureTask>("dialogue-polish");
  const [liveMonthlyCredits, setLiveMonthlyCredits] =
    useState<LiveMonthlyCreditsStatus | null>(null);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    void fetchLiveMonthlyCreditsStatus({ signal: controller.signal }).then((snapshot) => {
      if (active && snapshot) {
        setLiveMonthlyCredits(snapshot);
      }
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  const displayBaseCredits =
    liveMonthlyCredits?.baseMonthlyCredits
    ?? ONPOD_PRE_BUSINESS_ECONOMY_POLICY.monthlyIncludedCreditsByPlan.free;
  const displayRemainingCredits =
    liveMonthlyCredits?.remainingCredits ?? displayBaseCredits;
  const displayActivityEarned = liveMonthlyCredits?.activityEarnedCredits ?? 0;
  const displayGpuPoolCapCredits = liveMonthlyCredits?.gpuPoolMonthlyCapCredits ?? 15_000;
  const displaySingleUserMaxSharePct =
    liveMonthlyCredits?.singleUserMaxSharePct
    ?? Math.round(ONPOD_L2_SINGLE_USER_MONTHLY_SHARE_CAP_RATIO * 100);
  const displaySingleUserMaxGpuCredits =
    liveMonthlyCredits?.singleUserMaxGpuCredits
    ?? Math.floor((displayGpuPoolCapCredits * displaySingleUserMaxSharePct) / 100);
  const displaySingleUserUsedSharePct = liveMonthlyCredits?.singleUserUsedSharePct ?? 0;
  const displayPaidBillingBlocked = liveMonthlyCredits?.paidBillingBlocked ?? true;
  const displayMonopolyTriggered = liveMonthlyCredits?.monopolyGuardTriggered ?? false;

  const simTurnDecision = evaluateTurnRelayGuard({
    authenticated: true,
    stunDirectIceFailed: true,
    mediaProfile: "opus-voice",
    requestedBitrateKbps: 24,
    graphqlActualUsedGiB: simTurnUsedGiB,
    doReservedGiB: 0,
    projectedSessionGiB: 1,
  });

  const simR2Decision = evaluateProviderQuotaGuard({
    providerId: "cloudflare-r2-storage-gb",
    currentUsed: simR2UsedGb,
    requestedDelta: 0.05,
    storageClass: "standard",
  });

  const simAiDecision = routeAiWaterfallRequest({
    task: simTask,
    confidentiality: simConfidentiality,
    jobId: "sim-job-1",
    nowMs: 1_796_000_000_000,
    byokConfigured: simByokEnabled,
    byokProvider: simByokEnabled ? "openai-api" : undefined,
    onDeviceWebGpuReady: false,
    homeP2pDesktopGpuPaired: simHomeP2pPaired,
    workersAiUsedNeurons: 9_600,
    groqFreeUtilizationPercent: 96,
    openRouterFreeUtilizationPercent: 96,
    openRouterDataCollectionDeny: true,
    geminiFreeUtilizationPercent: 25,
    accountCreditRemainingKrw: 0,
    onpodH100MonthlySpentKrw: 20_000,
    onpodCreditPoolRemainingKrw: 1_000_000,
    onpodH100EstimatedJobKrw: 4_965,
    onpodH100ApprovalToken: null,
  });

  const activeSimGuardCount =
    (simTurnDecision.allowed ? 0 : 1)
    + (simR2Decision.decision === "hard-block" ? 1 : 0)
    + (simAiDecision.status === "hard-blocked" ? 1 : 0);

  return (
    <div className="grid min-w-0 gap-8">
      {/* 암호화 WebRTC P2P 내 집 데스크톱 CPU+GPU 원격 렌더 오프로드 · 4단계 폴백 */}
      <section aria-labelledby="infra-home-p2p-heading" className="grid min-w-0 gap-4">
        <div className="flex min-w-0 flex-wrap items-end justify-between gap-3">
          <div className="grid min-w-0 gap-1">
            <h2
              id="infra-home-p2p-heading"
              className="flex items-center gap-2 text-xl font-black tracking-tight [word-break:keep-all] sm:text-2xl"
            >
              <Laptop size={20} className="shrink-0" aria-hidden="true" />
              <span>암호화 WebRTC P2P 내 집 데스크톱 CPU+GPU 원격 렌더 오프로드 (4단계 폴백)</span>
            </h2>
            <p className="infra-atelier__muted text-sm leading-6 [word-break:keep-all]">
              외부 클라우드 GPU를 쓰기 전에 10초 QR 또는 동일계정 자동 페어링으로 내 집 PC의 CPU+GPU를
              암호화 WebRTC P2P 직결로 먼저 활용합니다. 로컬 WebGPU · 홈 P2P · BYOK · 상업용 무료 AI 풀은
              모두 월 기본 크레딧 차감 0이며, Onpod ₩1,000,000 크레딧 안전핀은 카드 초과 청구 ₩0 원칙 아래
              예외적 버스트에만 동작합니다.
            </p>
          </div>
          <span className="infra-badge" data-kind="local-device">
            <QrCode size={13} className="shrink-0" aria-hidden="true" />
            10초 QR · 동일계정 자동 페어링
          </span>
        </div>

        <ol className="grid min-w-0 gap-3 md:grid-cols-2 xl:grid-cols-4">
          {HOME_P2P_FALLBACK_LADDER.map((stage) => (
            <li key={stage.step} className="infra-atelier__card flex min-w-0 flex-col gap-2.5 rounded-2xl p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="infra-atelier__subtle text-xs font-black tabular-nums">{stage.step}</span>
                <span className="infra-badge" data-kind={stage.badgeKind}>
                  {stage.badgeLabelKo}
                </span>
              </div>
              <h3 className="text-base font-black [word-break:keep-all]">{stage.titleKo}</h3>
              <p className="infra-atelier__muted text-xs leading-5 [word-break:keep-all]">
                {stage.summaryKo}
              </p>
            </li>
          ))}
        </ol>

        <div className="infra-atelier__card grid min-w-0 gap-2 rounded-2xl p-4 text-xs leading-5 [word-break:keep-all]" data-testid="infra-home-gpu-stun-turn-guard-card">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-black [word-break:keep-all]">
              내 집 PC 남는 GPU · 로컬 AI(Ollama/LLaMA) + 무료 STUN/TURN 0원 방어 구조
            </h3>
            <span className="infra-badge" data-kind="hard-cap-free">
              800GB(80%) 자동 강등 · TTL 900초 상한
            </span>
          </div>
          <p className="infra-atelier__muted">
            집 데스크톱의 남는 GPU(WebGPU · Blender Cycles)와 로컬 AI(Ollama/LLaMA)를 암호화 WebRTC P2P 직결로
            먼저 가동해 클라우드 비용과 지연 시간을 줄입니다. 연결은 무제한 무료 Cloudflare STUN을 우선(transportPolicy: all)하며,
            TURN 릴레이는 월 1,000GB 무료 중 800GB(80%, 설정 최대 950GB 클램프) 도달·계측 미확인·4K 대용량 바이너리 감지 시
            즉시 TURN을 제거하고 STUN 전용 및 로컬 WebGPU로 자동 강등해 초과 과금 ₩0을 보장합니다.
          </p>
        </div>

        <div
          className="infra-atelier__surface-linen grid gap-3 rounded-2xl p-4 text-xs leading-5 [word-break:keep-all]"
          data-testid="infra-monthly-credits-policy-card"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <p className="flex items-start gap-2 font-bold">
              <ShieldCheck size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>
                사업자 등록 전 모드 (paymentsEnabled: {String(ONPOD_PRE_BUSINESS_ECONOMY_POLICY.paymentsEnabled)},
                {" "}creditPurchasesEnabled: {String(ONPOD_PRE_BUSINESS_ECONOMY_POLICY.creditPurchasesEnabled)}) · 월 기본 크레딧 FinOps 규칙:
                Onpod L2 예외 버스트 시에만 매월 리셋되는 월 기본 크레딧(free{" "}
                {ONPOD_PRE_BUSINESS_ECONOMY_POLICY.monthlyIncludedCreditsByPlan.free} · creator{" "}
                {ONPOD_PRE_BUSINESS_ECONOMY_POLICY.monthlyIncludedCreditsByPlan.creator.toLocaleString("en-US")} · pro{" "}
                {ONPOD_PRE_BUSINESS_ECONOMY_POLICY.monthlyIncludedCreditsByPlan.pro.toLocaleString("en-US")} · team{" "}
                {ONPOD_PRE_BUSINESS_ECONOMY_POLICY.monthlyIncludedCreditsByPlan.team.toLocaleString("en-US")})을 차감합니다.
              </span>
            </p>
            <span
              className="infra-badge"
              data-testid="infra-monthly-credits-source-badge"
              data-kind={
                liveMonthlyCredits
                  ? displayMonopolyTriggered
                    ? "hard-stop-gate"
                    : "hard-cap-free"
                  : "credit-burst-only"
              }
            >
              {liveMonthlyCredits ? "실시간 API 원장 연동" : "시뮬레이터 미리보기"}
            </span>
          </div>

          <dl
            className="infra-atelier__card grid gap-2 rounded-xl p-3 sm:grid-cols-3"
            data-testid="infra-monthly-credits-live-summary"
          >
            <div className="grid gap-0.5">
              <dt className="infra-atelier__subtle font-bold">
                월 기본 크레딧 ({liveMonthlyCredits?.utcMonth ?? "UTC 매월 리셋"})
              </dt>
              <dd className="font-black tabular-nums">
                기본 {displayBaseCredits.toLocaleString("en-US")} · 적립 +{displayActivityEarned.toLocaleString("en-US")} · 잔여 {displayRemainingCredits.toLocaleString("en-US")}
              </dd>
            </div>
            <div className="grid gap-0.5">
              <dt className="infra-atelier__subtle font-bold">1인 월 GPU 독점 방지 상한</dt>
              <dd className="font-black tabular-nums">
                최대 {displaySingleUserMaxSharePct}% ({displaySingleUserMaxGpuCredits.toLocaleString("en-US")} / {displayGpuPoolCapCredits.toLocaleString("en-US")}크레딧 · 현재 {displaySingleUserUsedSharePct}%)
                {displayMonopolyTriggered ? " · 차단 작동" : ""}
              </dd>
            </div>
            <div className="grid gap-0.5">
              <dt className="infra-atelier__subtle font-bold">요금 모드 · 초과 과금 가드</dt>
              <dd className="font-black tabular-nums">
                {displayPaidBillingBlocked
                  ? "무료 모드 · 유료 결제 차단($0.00)"
                  : "유료 모드 활성 · 5% 공용 풀 가드 유지"}
              </dd>
            </div>
          </dl>

          <p className="infra-atelier__muted pl-6">
            현금 구매 불가 · 커뮤니티 게시글({ONPOD_PRE_BUSINESS_ECONOMY_POLICY.communityEarnCaps.postPoints}pt, 일{" "}
            {ONPOD_PRE_BUSINESS_ECONOMY_POLICY.communityEarnCaps.postDailyGrantLimit}회)·댓글(
            {ONPOD_PRE_BUSINESS_ECONOMY_POLICY.communityEarnCaps.commentPoints}pt, 일{" "}
            {ONPOD_PRE_BUSINESS_ECONOMY_POLICY.communityEarnCaps.commentDailyGrantLimit}회) 활동 제한 적립 ·
            어뷰징 일/월 상한 · 비로그인 게스트 차단 · 단일 유저 월 Onpod 풀 5% 독점 방지(₩7,500)를 적용하며,
            향후 어드민 패널에서 유료 구독·충전으로 즉시 전환할 수 있습니다.
          </p>
        </div>
      </section>

      {/* 인터랙티브 과금·프라이버시 정책 시뮬레이터 (Progressive Disclosure) */}
      <details className="infra-atelier__surface-linen min-w-0 rounded-2xl p-4 sm:p-5" data-testid="infra-policy-simulator">
        <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center justify-between gap-3 font-black [word-break:keep-all]">
          <span className="inline-flex items-center gap-2 text-base">
            <SlidersHorizontal size={18} className="shrink-0" aria-hidden="true" />
            <span>과금 차단 · 홈 P2P · 미공개 원고 AI 라우팅 정책 시뮬레이터 열어보기</span>
          </span>
          <span className="infra-badge" data-kind={activeSimGuardCount > 0 ? "hard-stop-gate" : "hard-cap-free"}>
            현재 차단 작동 {activeSimGuardCount}건 · 초과과금 ₩0
          </span>
        </summary>

        <div className="mt-5 grid min-w-0 gap-4 lg:grid-cols-3">
          <div className="infra-atelier__card grid min-w-0 gap-3 rounded-xl p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-black">TURN 월 사용량 (GiB)</span>
              <span className="text-sm font-black tabular-nums">{simTurnUsedGiB} / 1,000 GiB</span>
            </div>
            <label className="grid gap-1 text-xs font-bold">
              <span className="infra-atelier__subtle">GraphQL 실측 사용량 조절 (850 GiB 컷오프)</span>
              <input
                type="range"
                min={0}
                max={950}
                step={5}
                value={simTurnUsedGiB}
                onChange={(event) => setSimTurnUsedGiB(Number(event.target.value))}
                className="min-h-11 w-full"
              />
            </label>
            <p className="text-xs font-bold" data-testid="sim-turn-result">
              판정: HTTP {simTurnDecision.statusCode} · {simTurnDecision.reasonCode}
            </p>
            <p className="infra-atelier__muted text-xs leading-5 [word-break:keep-all]">
              {simTurnDecision.userNoticeKo}
            </p>
          </div>

          <div className="infra-atelier__card grid min-w-0 gap-3 rounded-xl p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-black">R2 Standard 사용량 (GB)</span>
              <span className="text-sm font-black tabular-nums">{simR2UsedGb.toFixed(2)} / 10.00 GB</span>
            </div>
            <label className="grid gap-1 text-xs font-bold">
              <span className="infra-atelier__subtle">8.5GB 경고 · 9.2GB 하드 차단(올림 과금 방어)</span>
              <input
                type="range"
                min={1}
                max={9.8}
                step={0.1}
                value={simR2UsedGb}
                onChange={(event) => setSimR2UsedGb(Number(event.target.value))}
                className="min-h-11 w-full"
              />
            </label>
            <p className="text-xs font-bold" data-testid="sim-r2-result">
              판정: {simR2Decision.decision} · 초과과금 ₩{simR2Decision.overageChargeKrw}
            </p>
            <p className="infra-atelier__muted text-xs leading-5 [word-break:keep-all]">
              {simR2Decision.reasonKo}
            </p>
          </div>

          <div className="infra-atelier__card grid min-w-0 gap-3 rounded-xl p-4">
            <span className="text-sm font-black">BYOK · 홈 P2P · 미공개 원고 AI 라우팅 검증</span>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                aria-pressed={simConfidentiality === "unpublished-manuscript"}
                onClick={() => {
                  setSimConfidentiality("unpublished-manuscript");
                  setSimTask("dialogue-polish");
                }}
                className="infra-atelier__tab min-h-11 rounded-lg px-3 text-xs font-bold"
              >
                미공개 원고
              </button>
              <button
                type="button"
                aria-pressed={simConfidentiality === "public-only"}
                onClick={() => {
                  setSimConfidentiality("public-only");
                  setSimTask("public-tag-summary");
                }}
                className="infra-atelier__tab min-h-11 rounded-lg px-3 text-xs font-bold"
              >
                공개 카탈로그
              </button>
              <button
                type="button"
                aria-pressed={simHomeP2pPaired}
                onClick={() => setSimHomeP2pPaired((prev) => !prev)}
                className="infra-atelier__tab min-h-11 rounded-lg px-3 text-xs font-bold"
              >
                {simHomeP2pPaired ? "홈 P2P 연결됨" : "홈 P2P 미연결"}
              </button>
              <button
                type="button"
                aria-pressed={simByokEnabled}
                onClick={() => setSimByokEnabled((prev) => !prev)}
                className="infra-atelier__tab min-h-11 rounded-lg px-3 text-xs font-bold"
              >
                {simByokEnabled ? "BYOK 연결됨" : "BYOK 미연결"}
              </button>
            </div>
            <p className="text-xs font-bold" data-testid="sim-ai-result">
              판정: {simAiDecision.status} ({simAiDecision.selectedTier ?? "hard-blocked"}) · 크레딧 차감 {simAiDecision.userWalletCreditDebit}
            </p>
            <p className="infra-atelier__muted text-xs leading-5 [word-break:keep-all]">
              {simAiDecision.userNoticeKo}
            </p>
          </div>
        </div>
      </details>
    </div>
  );
}
