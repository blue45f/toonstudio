import {
  ArrowRight,
  Cpu,
  Database,
  HardDrive,
  Network,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
} from "lucide-react";
import { useState, type KeyboardEvent } from "react";

import {
  routeAiWaterfallRequest,
  type AiDataConfidentiality,
  type AiFeatureTask,
} from "./byok-free-ai-waterfall";
import {
  COMMERCIAL_FREE_INFRA_CATALOG,
  HONEST_ARCHITECTURE_BOUNDARIES,
  ONPOD_CREDIT_BURST_ONLY_WORKLOADS,
  type BillingSafetyTier,
} from "./commercial-free-infra-catalog";
import {
  BILLING_BADGE_LABELS_KO,
  INFRA_ARCHITECTURE_DIAGRAMS,
  type InfraDiagramTabId,
} from "./studio-infra-architecture-diagrams";
import { StudioInfraArchitectureDiagram } from "./StudioInfraArchitectureDiagrams";
import {
  evaluateProviderQuotaGuard,
  evaluateTurnRelayGuard,
} from "./zero-overage-quota-guard";

import { PageShell } from "@/shared/components/layout/PageShell";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

import "./studio-infra-architecture.css";

type SafetyFilter = "all" | BillingSafetyTier;

const SAFETY_FILTERS: readonly { readonly id: SafetyFilter; readonly labelKo: string }[] = [
  { id: "all", labelKo: "전체 공급자" },
  { id: "hard-cap-free", labelKo: "무카드 · 하드캡" },
  { id: "card-guarded-free", labelKo: "카드 연동 · 85% 차단" },
  { id: "credit-burst-only", labelKo: "₩100만 크레딧 버스트 전용" },
];

const ARCHITECTURE_INVARIANTS = [
  {
    labelKo: "로컬 캔버스 저장 지연",
    value: "0.2ms",
    captionKo: "브라우저 OPFS SQLite WASM 정본",
  },
  {
    labelKo: "공개 읽기 엣지 흡수율",
    value: "96%+",
    captionKo: "Static JSON 샤드 · TiDB · Turso · D1",
  },
  {
    labelKo: "TURN 무료 안전 상한",
    value: "850 GiB",
    captionKo: "1,000 GiB 중 85% Fail-Closed 차단",
  },
  {
    labelKo: "월 정기 고정비 · GPU 버스트 풀",
    value: "₩0 / ₩100만",
    captionKo: "Onpod free+dev 유지 · 초고부하 3종 격리",
  },
] as const;

export interface StudioInfraArchitecturePageProps {
  /** /about/technology/infrastructure 래퍼 안에서 렌더할 때 외부 셸 중복을 피한다. */
  readonly embedded?: boolean;
}

export function StudioInfraArchitecturePage({
  embedded = false,
}: StudioInfraArchitecturePageProps) {
  useDocumentTitle("글로벌 분산 인프라 · 아키텍처 구성도 · ToonStudio");

  const [activeTabId, setActiveTabId] = useState<InfraDiagramTabId>("edge-seoul-topology");
  const [selectedNodeByTab, setSelectedNodeByTab] = useState<Record<InfraDiagramTabId, string>>({
    "edge-seoul-topology": "browser-opfs",
    "six-lane-api-matrix": "lane-public-read",
    "byok-ai-waterfall": "ai-p0-byok",
    "turn-c2pa-fastcdc": "turn-850-cutoff",
  });
  const [safetyFilter, setSafetyFilter] = useState<SafetyFilter>("all");

  // 실시간 과금·프라이버시 정책 시뮬레이터 상태
  const [simTurnUsedGiB, setSimTurnUsedGiB] = useState<number>(855);
  const [simR2UsedGb, setSimR2UsedGb] = useState<number>(9.25);
  const [simConfidentiality, setSimConfidentiality] =
    useState<AiDataConfidentiality>("unpublished-manuscript");
  const [simByokEnabled, setSimByokEnabled] = useState<boolean>(false);
  const [simTask, setSimTask] = useState<AiFeatureTask>("dialogue-polish");

  const activeDiagram =
    INFRA_ARCHITECTURE_DIAGRAMS.find((item) => item.id === activeTabId)
    ?? INFRA_ARCHITECTURE_DIAGRAMS[0]!;
  const selectedNodeId =
    selectedNodeByTab[activeDiagram.id] ?? activeDiagram.nodes[0]!.id;
  const selectedNode =
    activeDiagram.nodes.find((node) => node.id === selectedNodeId)
    ?? activeDiagram.nodes[0]!;

  const handleSelectNode = (nodeId: string) => {
    setSelectedNodeByTab((prev) => ({ ...prev, [activeDiagram.id]: nodeId }));
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % INFRA_ARCHITECTURE_DIAGRAMS.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex =
        (index - 1 + INFRA_ARCHITECTURE_DIAGRAMS.length) % INFRA_ARCHITECTURE_DIAGRAMS.length;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    const target = INFRA_ARCHITECTURE_DIAGRAMS[nextIndex];
    if (target) setActiveTabId(target.id);
  };

  const filteredProviders = COMMERCIAL_FREE_INFRA_CATALOG.filter((entry) =>
    safetyFilter === "all" ? true : entry.billingSafetyTier === safetyFilter,
  );

  // 시뮬레이터 실시간 판정(Part A 엔진 직접 호출)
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
  });
  const simAiDecision = routeAiWaterfallRequest({
    task: simTask,
    confidentiality: simConfidentiality,
    byokConfigured: simByokEnabled,
    byokProviderLabel: "개인 API 키",
    onDeviceWebGpuReady: false,
    workersAiUsedNeurons: 9_600,
    groqFreeUtilizationPercent: 96,
    openRouterFreeUtilizationPercent: 96,
    openRouterDataCollectionDeny: true,
    geminiFreeUtilizationPercent: 25,
    accountCreditRemainingKrw: 0,
    onpodH100MonthlySpentKrw: 20_000,
    onpodH100OneTimeApproved: false,
  });

  const activeSimGuardCount =
    (simTurnDecision.allowed ? 0 : 1)
    + (simR2Decision.decision === "hard-block" ? 1 : 0)
    + (simAiDecision.status === "hard-blocked" ? 1 : 0);

  const content = (
    <article className="infra-atelier grid gap-8 p-5 sm:p-8 lg:p-10">
      {/* 상단 기술 자료 헤더 */}
      <header className="grid gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="infra-atelier__eyebrow text-xs font-extrabold uppercase">
            TOONSTUDIO TECHNICAL ARCHITECTURE · INFRASTRUCTURE BLUEPRINT
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/about/technology/architecture"
              className="infra-atelier__btn inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold"
            >
              전체 구조 해설
              <ArrowRight size={14} aria-hidden="true" />
            </Link>
            <Link
              href="/tech"
              className="infra-atelier__btn inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold"
            >
              기술 쇼케이스
              <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </div>
        </div>

        <h1 className="max-w-4xl text-2xl font-black tracking-tight [text-wrap:balance] [word-break:keep-all] sm:text-4xl">
          초저지연 분산 아키텍처와 창작자 데이터 주권·예산 보호 구성도
        </h1>
        <p className="infra-atelier__muted max-w-4xl text-sm leading-7 [word-break:keep-all] sm:text-base">
          브라우저 OPFS 로컬 정본, 글로벌 엣지 6-레인 분산, 콜드스타트 허용 상업용 무료 확장 링,
          그리고 85%·95% Fail-Closed 과금 차단 경계를 시각적 벡터 구성도로 정리했습니다.
          각 다이어그램의 노드를 선택하면 트래픽 오프로드 비율, 지연 목표, 과금 상한과 폴백 경로를
          바로 확인할 수 있습니다.
        </p>

        {/* 핵심 불변 지표 4카드 */}
        <ul className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {ARCHITECTURE_INVARIANTS.map((metric) => (
            <li
              key={metric.labelKo}
              className="infra-atelier__card grid gap-1 rounded-2xl p-4"
            >
              <span className="infra-atelier__subtle text-xs font-bold [word-break:keep-all]">
                {metric.labelKo}
              </span>
              <span className="text-2xl font-black tracking-tight tabular-nums">
                {metric.value}
              </span>
              <span className="infra-atelier__muted text-xs leading-5 [word-break:keep-all]">
                {metric.captionKo}
              </span>
            </li>
          ))}
        </ul>
      </header>

      {/* 4대 인터랙티브 SVG 구성도 섹션 */}
      <section aria-labelledby="infra-diagrams-heading" className="grid gap-5">
        <div className="grid gap-2">
          <h2
            id="infra-diagrams-heading"
            className="flex items-center gap-2 text-xl font-black tracking-tight [word-break:keep-all] sm:text-2xl"
          >
            <Network size={20} aria-hidden="true" />
            인터랙티브 인프라 구성도 (4종)
          </h2>
          <p className="infra-atelier__muted text-sm leading-6 [word-break:keep-all]">
            아래 4개 탭을 전환하고 SVG 구성도의 노드를 클릭하거나 Enter 키로 선택해 세부 설계 규칙을
            점검하세요.
          </p>
        </div>

        {/* WAI-ARIA 탭바 */}
        <div
          role="tablist"
          aria-label="인프라 구성도 보기 선택"
          className="infra-atelier__surface-linen flex flex-wrap gap-2 rounded-2xl p-2"
        >
          {INFRA_ARCHITECTURE_DIAGRAMS.map((diagram, index) => {
            const selected = diagram.id === activeDiagram.id;
            return (
              <button
                key={diagram.id}
                id={`infra-tab-${diagram.id}`}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={`infra-panel-${diagram.id}`}
                tabIndex={selected ? 0 : -1}
                onClick={() => setActiveTabId(diagram.id)}
                onKeyDown={(event) => handleTabKeyDown(event, index)}
                className="infra-atelier__tab inline-flex min-h-11 flex-1 items-center justify-center rounded-lg px-3.5 py-2 text-xs font-bold [word-break:keep-all] sm:text-sm"
              >
                {diagram.shortTabLabelKo}
              </button>
            );
          })}
        </div>

        {/* 선택된 탭 패널: SVG + 실시간 노드 인스펙터 */}
        <div
          id={`infra-panel-${activeDiagram.id}`}
          role="tabpanel"
          aria-labelledby={`infra-tab-${activeDiagram.id}`}
          className="grid gap-5"
        >
          <div className="infra-atelier__card grid gap-4 rounded-2xl p-4 sm:p-6">
            <div className="grid gap-1.5">
              <h3 className="text-lg font-black [word-break:keep-all] sm:text-xl">
                {activeDiagram.titleKo}
              </h3>
              <p className="infra-atelier__muted text-sm leading-6 [word-break:keep-all]">
                {activeDiagram.subtitleKo}
              </p>
            </div>

            <StudioInfraArchitectureDiagram
              diagram={activeDiagram}
              selectedNodeId={selectedNode.id}
              onSelectNode={handleSelectNode}
            />

            {/* 빠른 노드 선택 알약 */}
            <div
              role="group"
              aria-label="구성도 노드 빠른 선택"
              className="flex flex-wrap gap-2 pt-1"
            >
              {activeDiagram.nodes.map((node) => {
                const isSelected = node.id === selectedNode.id;
                return (
                  <button
                    key={node.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => handleSelectNode(node.id)}
                    className="infra-atelier__tab inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold [word-break:keep-all]"
                  >
                    <span>{node.labelKo}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 선택 노드 상세 인스펙터 */}
          <aside
            aria-label="선택 노드 아키텍처 인스펙터"
            data-testid="infra-node-inspector"
            className="infra-atelier__surface-linen grid gap-4 rounded-2xl p-5 sm:p-6"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="grid gap-1">
                <span className="infra-atelier__subtle text-xs font-bold">
                  선택된 노드 상세 규칙
                </span>
                <h4 className="text-lg font-black [word-break:keep-all]">
                  {selectedNode.labelKo} · {selectedNode.inspector.roleTitleKo}
                </h4>
              </div>
              <span className="infra-badge" data-kind={selectedNode.badgeKind}>
                {BILLING_BADGE_LABELS_KO[selectedNode.badgeKind]}
              </span>
            </div>

            <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="infra-atelier__card grid gap-1 rounded-xl p-3.5">
                <dt className="infra-atelier__subtle text-xs font-bold">트래픽 오프로드</dt>
                <dd className="text-sm font-bold leading-5 tabular-nums [word-break:keep-all]">
                  {selectedNode.inspector.trafficOffloadKo}
                </dd>
              </div>
              <div className="infra-atelier__card grid gap-1 rounded-xl p-3.5">
                <dt className="infra-atelier__subtle text-xs font-bold">응답 지연 목표</dt>
                <dd className="text-sm font-bold leading-5 tabular-nums [word-break:keep-all]">
                  {selectedNode.inspector.latencyTargetKo}
                </dd>
              </div>
              <div className="infra-atelier__card grid gap-1 rounded-xl p-3.5">
                <dt className="infra-atelier__subtle text-xs font-bold">과금 하드 차단 규칙</dt>
                <dd className="text-sm font-bold leading-5 [word-break:keep-all]">
                  {selectedNode.inspector.quotaHardStopKo}
                </dd>
              </div>
              <div className="infra-atelier__card grid gap-1 rounded-xl p-3.5">
                <dt className="infra-atelier__subtle text-xs font-bold">데이터 일관성 & 폴백</dt>
                <dd className="text-sm font-bold leading-5 [word-break:keep-all]">
                  {selectedNode.inspector.consistencyRuleKo} — {selectedNode.inspector.fallbackPathKo}
                </dd>
              </div>
            </dl>

            <ul className="grid gap-1.5 text-sm leading-6 [word-break:keep-all]">
              {selectedNode.inspector.notesKo.map((note) => (
                <li key={note} className="infra-atelier__muted flex items-start gap-2">
                  <ShieldCheck size={16} className="mt-1 shrink-0" aria-hidden="true" />
                  <span>{note}</span>
                </li>
              ))}
            </ul>
          </aside>
        </div>
      </section>

      {/* 상업용 무료 확장 링 (컴퓨팅 · 수평 샤딩 DB · 다중 스토리지) + 배지 구분 */}
      <section aria-labelledby="infra-rings-heading" className="grid gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="grid gap-1">
            <h2
              id="infra-rings-heading"
              className="flex items-center gap-2 text-xl font-black tracking-tight [word-break:keep-all] sm:text-2xl"
            >
              <Database size={20} aria-hidden="true" />
              콜드스타트 허용 상업용 무료 확장 링 (과금 안전 등급별)
            </h2>
            <p className="infra-atelier__muted text-sm leading-6 [word-break:keep-all]">
              카드 불필요 하드캡형과 카드 연동 85% 차단형을 명확히 분리하고, 퇴역 공급자(Vercel·Render·Neon·Supabase·Oracle)와
              2026-12-21 종료 예정인 Aiven Free MySQL 및 AGPL 제한 라이선스(MinIO 등)를 코드로 배제합니다.
            </p>
          </div>
          <div role="group" aria-label="과금 안전 등급 필터" className="flex flex-wrap gap-2">
            {SAFETY_FILTERS.map((filter) => (
              <button
                key={filter.id}
                type="button"
                aria-pressed={safetyFilter === filter.id}
                onClick={() => setSafetyFilter(filter.id)}
                className="infra-atelier__tab inline-flex min-h-11 items-center rounded-lg px-3 text-xs font-bold [word-break:keep-all]"
              >
                {filter.labelKo}
              </button>
            ))}
          </div>
        </div>

        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {filteredProviders.map((provider) => (
            <li
              key={provider.id}
              className="infra-atelier__card flex flex-col gap-2.5 rounded-2xl p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="infra-badge" data-kind={provider.billingSafetyTier}>
                  {BILLING_BADGE_LABELS_KO[provider.billingSafetyTier]}
                </span>
                <span className="infra-atelier__subtle text-xs font-bold tabular-nums">
                  {provider.state === "current"
                    ? "현재 가동"
                    : provider.state === "migration"
                      ? "이관 진행"
                      : "확장 레인"}
                  {provider.coldStartAllowed ? " · 콜드스타트 허용" : ""}
                </span>
              </div>
              <h3 className="text-base font-black [word-break:keep-all]">{provider.name}</h3>
              <p className="infra-atelier__muted text-xs leading-5 [word-break:keep-all]">
                {provider.roleKo}
              </p>
              <div className="infra-atelier__surface-linen mt-auto grid gap-1 rounded-xl p-3 text-xs leading-5 [word-break:keep-all]">
                <p className="font-bold">한도: {provider.freeQuotaSummary}</p>
                <p className="infra-atelier__muted">차단 가드: {provider.hardGuardSummary}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {/* 보유 ₩1,000,000 Onpod 크레딧 전용 3대 초고부하 GPU 버스트 */}
      <section aria-labelledby="infra-burst-heading" className="grid gap-4">
        <div className="grid gap-1">
          <h2
            id="infra-burst-heading"
            className="flex items-center gap-2 text-xl font-black tracking-tight [word-break:keep-all] sm:text-2xl"
          >
            <Cpu size={20} aria-hidden="true" />
            보유 ₩1,000,000 크레딧 보존 정책 — 초고부하 GPU 버스트 3종 전용
          </h2>
          <p className="infra-atelier__muted text-sm leading-6 [word-break:keep-all]">
            Onpod Core API(free)와 PG17(dev)은 콜드스타트를 허용하며 월 정기 유료 지출 ₩0/월을
            유지합니다. 보유 크레딧은 무료 티어와 로컬 WebGPU로 수행할 수 없는 아래 3종 작업에만
            일회성 승인과 월 상한 안에서 격리 투입합니다.
          </p>
        </div>

        <ol className="grid gap-3 md:grid-cols-3">
          {ONPOD_CREDIT_BURST_ONLY_WORKLOADS.map((workload, index) => (
            <li key={workload.id} className="infra-atelier__card grid gap-2 rounded-2xl p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="infra-badge" data-kind="credit-burst-only">
                  전용 버스트 #{index + 1}
                </span>
                <span className="infra-atelier__subtle text-xs font-bold tabular-nums">
                  Onpod H100 · ₩4,965/hr
                </span>
              </div>
              <h3 className="text-base font-black [word-break:keep-all]">{workload.titleKo}</h3>
              <p className="infra-atelier__muted text-xs leading-5 [word-break:keep-all]">
                {workload.whyLocalOrFreeInsufficientKo}
              </p>
              <p className="infra-atelier__subtle text-xs leading-5 [word-break:keep-all]">
                보호 규칙: {workload.privacyRuleKo}
              </p>
            </li>
          ))}
        </ol>
      </section>

      {/* 인터랙티브 과금·프라이버시 정책 시뮬레이터 (Progressive Disclosure) */}
      <details className="infra-atelier__surface-linen rounded-2xl p-5" data-testid="infra-policy-simulator">
        <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center justify-between gap-3 font-black [word-break:keep-all]">
          <span className="inline-flex items-center gap-2 text-base">
            <SlidersHorizontal size={18} aria-hidden="true" />
            과금 차단 · 미공개 원고 AI 라우팅 정책 시뮬레이터 열어보기
          </span>
          <span className="infra-badge" data-kind={activeSimGuardCount > 0 ? "hard-stop-gate" : "hard-cap-free"}>
            현재 차단 작동 {activeSimGuardCount}건 · 초과과금 ₩0
          </span>
        </summary>

        <div className="mt-5 grid gap-4 lg:grid-cols-3">
          {/* TURN 850 GiB 시뮬레이터 */}
          <div className="infra-atelier__card grid gap-3 rounded-xl p-4">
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

          {/* R2 9.2 GB 시뮬레이터 */}
          <div className="infra-atelier__card grid gap-3 rounded-xl p-4">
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

          {/* BYOK / 미공개 원고 AI 워터폴 시뮬레이터 */}
          <div className="infra-atelier__card grid gap-3 rounded-xl p-4">
            <span className="text-sm font-black">BYOK · 미공개 원고 AI 라우팅 검증</span>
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
                aria-pressed={simByokEnabled}
                onClick={() => setSimByokEnabled((prev) => !prev)}
                className="infra-atelier__tab min-h-11 rounded-lg px-3 text-xs font-bold"
              >
                {simByokEnabled ? "BYOK 연결됨" : "BYOK 미연결"}
              </button>
            </div>
            <p className="text-xs font-bold" data-testid="sim-ai-result">
              판정: {simAiDecision.status} ({simAiDecision.selectedTier ?? "hard-blocked"})
            </p>
            <p className="infra-atelier__muted text-xs leading-5 [word-break:keep-all]">
              {simAiDecision.userNoticeKo}
            </p>
          </div>
        </div>
      </details>

      {/* 정직한 기술 경계 및 채택 근거 */}
      <section aria-labelledby="infra-honest-boundaries" className="grid gap-4">
        <h2
          id="infra-honest-boundaries"
          className="flex items-center gap-2 text-xl font-black tracking-tight [word-break:keep-all] sm:text-2xl"
        >
          <ShieldAlert size={20} aria-hidden="true" />
          정직한 기술 경계와 대안 채택 근거
        </h2>
        <div className="grid gap-3 md:grid-cols-2">
          {HONEST_ARCHITECTURE_BOUNDARIES.map((boundary) => (
            <div key={boundary.id} className="infra-atelier__card grid gap-2 rounded-2xl p-4">
              <div className="flex items-center gap-2 text-xs font-bold">
                <HardDrive size={14} aria-hidden="true" />
                <span className="infra-atelier__subtle">배제한 접근: {boundary.rejectedPattern}</span>
              </div>
              <p className="text-sm font-black [word-break:keep-all]">
                채택 구조: {boundary.adoptedArchitecture}
              </p>
              <p className="infra-atelier__muted text-xs leading-5 [word-break:keep-all]">
                이유: {boundary.reasonKo}
              </p>
              <p className="infra-atelier__subtle text-xs leading-5 [word-break:keep-all]">
                근거: {boundary.verificationBasisKo}
              </p>
            </div>
          ))}
        </div>
      </section>
    </article>
  );

  if (embedded) return content;

  return (
    <PageShell surfaceKind="explanation">
      <div className="py-6 sm:py-8">{content}</div>
    </PageShell>
  );
}
