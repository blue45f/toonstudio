import {
  ArrowRight,
  ChevronDown,
  Cpu,
  Database,
  HardDrive,
  Network,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { useRef, useState, type KeyboardEvent } from "react";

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
import { StudioInfraHomeOffloadAndSimulator } from "./StudioInfraHomeOffloadAndSimulator";

import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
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
    captionKo: "Onpod free+dev · 홈 P2P + 3종 버스트 안전핀",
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
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const handleSelectNode = (tabId: InfraDiagramTabId, nodeId: string) => {
    setSelectedNodeByTab((prev) => ({ ...prev, [tabId]: nodeId }));
  };

  /** P1-10: 방향키·Home·End 이동 시 활성 탭 상태 변경과 함께 실제 키보드 포커스를 이동한다. */
  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % INFRA_ARCHITECTURE_DIAGRAMS.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex =
        (index - 1 + INFRA_ARCHITECTURE_DIAGRAMS.length) % INFRA_ARCHITECTURE_DIAGRAMS.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = INFRA_ARCHITECTURE_DIAGRAMS.length - 1;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    const target = INFRA_ARCHITECTURE_DIAGRAMS[nextIndex];
    if (!target) return;
    setActiveTabId(target.id);
    tabRefs.current[nextIndex]?.focus();
  };

  const filteredProviders = COMMERCIAL_FREE_INFRA_CATALOG.filter((entry) =>
    safetyFilter === "all" ? true : entry.billingSafetyTier === safetyFilter,
  );

  const content = (
    <div className="grid min-w-0 w-full gap-6 [word-break:keep-all]">
      {/* 상단 기술 자료 헤더 + 시각 우선 히어로 */}
      <header className="grid min-w-0 gap-3 px-1">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="min-w-0 text-xs font-extrabold uppercase tracking-[0.06em] text-accent">
            TOONSTUDIO TECHNICAL ARCHITECTURE · INFRASTRUCTURE BLUEPRINT
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/about/technology/architecture"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent/45 hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              전체 구조 해설
              <ArrowRight size={14} aria-hidden="true" />
            </Link>
            <Link
              href="/tech"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent/45 hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              기술 쇼케이스
              <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </div>
        </div>

        <h1 className="max-w-4xl text-2xl font-bold tracking-tight text-fg [text-wrap:balance] sm:text-4xl">
          초저지연 분산 아키텍처와 창작자 데이터 주권·예산 보호 구성도
        </h1>
      </header>

      <AtelierPageVisualHero
        testId="hero-infra-arch"
        imageSrc="/brand/atelier-page-heroes/hero-infra-arch.webp"
        imageAlt="분산 서버 구성도와 예산 보호 경계를 그린 아키텍처 작업대 일러스트"
        eyebrow="글로벌 분산 인프라 · 아키텍처"
        title="안전한 분산 인프라 구성도"
        subtitle="로컬 저장부터 무료 확장·과금 차단까지 봅니다."
        chips={[
          { label: "로컬 저장 지연", value: "0.2ms" },
          { label: "엣지 흡수율", value: "96%+" },
          { label: "TURN 차단 상한", value: "850 GiB" },
        ]}
        disclosureLabel="아키텍처 개요와 핵심 지표"
        disclosureCount={ARCHITECTURE_INVARIANTS.length}
      >
        <p className="m-0 leading-relaxed text-fg-2">
          브라우저 OPFS 로컬 정본, 암호화 WebRTC P2P 내 집 데스크톱 GPU 오프로드, 글로벌 엣지
          6-레인 분산, 콜드스타트 허용 상업용 무료 확장 링, 그리고 85%·95% Fail-Closed 과금 차단
          경계를 시각적 벡터 구성도로 정리했습니다. 각 다이어그램의 노드를 선택하면 트래픽 오프로드
          비율, 지연 목표, 과금 상한과 폴백 경로를 바로 확인할 수 있습니다.
        </p>
        <ul className="m-0 grid min-w-0 list-none gap-2.5 pl-0 sm:grid-cols-2 lg:grid-cols-4">
          {ARCHITECTURE_INVARIANTS.map((metric) => (
            <li key={metric.labelKo} className="grid min-w-0 gap-1 rounded-xl border border-line bg-card p-3">
              <span className="text-xs font-bold text-fg-3">{metric.labelKo}</span>
              <span className="text-xl font-bold tracking-tight text-fg tabular-nums">{metric.value}</span>
              <span className="text-xs leading-5 text-fg-2">{metric.captionKo}</span>
            </li>
          ))}
        </ul>
      </AtelierPageVisualHero>

      <article className="infra-atelier grid min-w-0 w-full gap-8 p-4 sm:p-8 lg:p-10">
      {/* 4대 인터랙티브 SVG 구성도 섹션 (P1-10 & P2: 모든 탭패널 마운트 + hidden + aria-live) */}
      <section aria-labelledby="infra-diagrams-heading" className="grid min-w-0 gap-5">
        <div className="grid min-w-0 gap-2">
          <h2
            id="infra-diagrams-heading"
            className="flex items-center gap-2 text-xl font-bold tracking-tight [word-break:keep-all] sm:text-2xl"
          >
            <Network size={20} className="shrink-0" aria-hidden="true" />
            <span>인터랙티브 인프라 구성도 (4종)</span>
          </h2>
          <details className="group infra-atelier__surface-linen rounded-xl px-3 py-0.5">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-bold [&::-webkit-details-marker]:hidden">
              <span>구성도 조작 안내</span>
              <ChevronDown size={15} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
            </summary>
            <p className="infra-atelier__muted m-0 border-t border-line/50 py-2.5 text-sm leading-6 [word-break:keep-all]">
              아래 4개 탭을 화살표·Home·End 키나 클릭으로 전환하고, SVG 구성도의 노드를 선택해 세부
              설계 규칙을 점검할 수 있습니다.
            </p>
          </details>
        </div>

        <div
          role="tablist"
          aria-label="인프라 구성도 보기 선택"
          className="infra-atelier__surface-linen grid min-w-0 grid-cols-1 gap-2 rounded-2xl p-2 sm:grid-cols-2 lg:grid-cols-4"
        >
          {INFRA_ARCHITECTURE_DIAGRAMS.map((diagram, index) => {
            const selected = diagram.id === activeTabId;
            return (
              <button
                key={diagram.id}
                ref={(el) => { tabRefs.current[index] = el; }}
                id={`infra-tab-${diagram.id}`}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={`infra-panel-${diagram.id}`}
                tabIndex={selected ? 0 : -1}
                onClick={() => setActiveTabId(diagram.id)}
                onKeyDown={(event) => handleTabKeyDown(event, index)}
                className="infra-atelier__tab inline-flex min-h-11 w-full items-center justify-center rounded-lg px-3.5 py-2 text-center text-xs font-bold [word-break:keep-all] sm:text-sm"
              >
                {diagram.shortTabLabelKo}
              </button>
            );
          })}
        </div>

        {INFRA_ARCHITECTURE_DIAGRAMS.map((diagram) => {
          const isActive = diagram.id === activeTabId;
          const selectedNodeId = selectedNodeByTab[diagram.id] ?? diagram.nodes[0]!.id;
          const selectedNode =
            diagram.nodes.find((node) => node.id === selectedNodeId) ?? diagram.nodes[0]!;

          return (
            <div
              key={diagram.id}
              id={`infra-panel-${diagram.id}`}
              role="tabpanel"
              aria-labelledby={`infra-tab-${diagram.id}`}
              hidden={!isActive}
              className={isActive ? "grid min-w-0 gap-5" : "hidden"}
            >
              {isActive ? (
                <>
                  <div className="infra-atelier__card grid min-w-0 gap-4 rounded-2xl p-4 sm:p-6">
                    <div className="grid min-w-0 gap-1.5">
                      <h3 className="text-lg font-bold [word-break:keep-all] sm:text-xl">
                        {diagram.titleKo}
                      </h3>
                      <details className="group infra-atelier__surface-linen rounded-xl px-3 py-0.5">
                        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-bold [&::-webkit-details-marker]:hidden">
                          <span>구성도 설명 보기</span>
                          <ChevronDown size={15} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
                        </summary>
                        <p className="infra-atelier__muted m-0 border-t border-line/50 py-2.5 text-sm leading-6 [word-break:keep-all]">
                          {diagram.subtitleKo}
                        </p>
                      </details>
                    </div>

                    <StudioInfraArchitectureDiagram
                      diagram={diagram}
                      selectedNodeId={selectedNode.id}
                      onSelectNode={(nodeId) => handleSelectNode(diagram.id, nodeId)}
                    />

                    <div
                      role="group"
                      aria-label="구성도 노드 빠른 선택"
                      className="flex min-w-0 flex-wrap gap-2 pt-1"
                    >
                      {diagram.nodes.map((node) => (
                        <button
                          key={node.id}
                          type="button"
                          aria-pressed={node.id === selectedNode.id}
                          onClick={() => handleSelectNode(diagram.id, node.id)}
                          className="infra-atelier__tab inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-lg px-3 py-1.5 text-left text-xs font-bold [word-break:keep-all]"
                        >
                          <span>{node.labelKo}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <aside
                    aria-label="선택 노드 아키텍처 인스펙터"
                    aria-live="polite"
                    aria-atomic="true"
                    data-testid="infra-node-inspector"
                    className="infra-atelier__surface-linen grid min-w-0 gap-4 rounded-2xl p-4 sm:p-6"
                  >
                    <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
                      <div className="grid min-w-0 gap-1">
                        <span className="infra-atelier__subtle text-xs font-bold">
                          선택된 노드 상세 규칙
                        </span>
                        <h4 className="text-lg font-bold [word-break:keep-all]">
                          {selectedNode.labelKo} · {selectedNode.inspector.roleTitleKo}
                        </h4>
                      </div>
                      <span className="infra-badge" data-kind={selectedNode.badgeKind}>
                        {BILLING_BADGE_LABELS_KO[selectedNode.badgeKind]}
                      </span>
                    </div>

                    <dl className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      <div className="infra-atelier__card grid min-w-0 gap-1 rounded-xl p-3.5">
                        <dt className="infra-atelier__subtle text-xs font-bold">트래픽 오프로드</dt>
                        <dd className="text-sm font-bold leading-5 tabular-nums [word-break:keep-all]">
                          {selectedNode.inspector.trafficOffloadKo}
                        </dd>
                      </div>
                      <div className="infra-atelier__card grid min-w-0 gap-1 rounded-xl p-3.5">
                        <dt className="infra-atelier__subtle text-xs font-bold">응답 지연 목표</dt>
                        <dd className="text-sm font-bold leading-5 tabular-nums [word-break:keep-all]">
                          {selectedNode.inspector.latencyTargetKo}
                        </dd>
                      </div>
                      <div className="infra-atelier__card grid min-w-0 gap-1 rounded-xl p-3.5">
                        <dt className="infra-atelier__subtle text-xs font-bold">과금 하드 차단 규칙</dt>
                        <dd className="text-sm font-bold leading-5 [word-break:keep-all]">
                          {selectedNode.inspector.quotaHardStopKo}
                        </dd>
                      </div>
                      <div className="infra-atelier__card grid min-w-0 gap-1 rounded-xl p-3.5">
                        <dt className="infra-atelier__subtle text-xs font-bold">데이터 일관성 & 폴백</dt>
                        <dd className="text-sm font-bold leading-5 [word-break:keep-all]">
                          {selectedNode.inspector.consistencyRuleKo} — {selectedNode.inspector.fallbackPathKo}
                        </dd>
                      </div>
                    </dl>

                    <ul className="grid min-w-0 gap-1.5 text-sm leading-6 [word-break:keep-all]">
                      {selectedNode.inspector.notesKo.map((note) => (
                        <li key={note} className="infra-atelier__muted flex items-start gap-2">
                          <ShieldCheck size={16} className="mt-1 shrink-0" aria-hidden="true" />
                          <span>{note}</span>
                        </li>
                      ))}
                    </ul>
                  </aside>
                </>
              ) : null}
            </div>
          );
        })}
      </section>

      {/* 암호화 WebRTC P2P 홈 PC GPU 오프로드 4단계 폴백 & 실시간 시뮬레이터 */}
      <StudioInfraHomeOffloadAndSimulator />

      {/* 콜드스타트 허용 상업용 무료 확장 링 */}
      <section aria-labelledby="infra-rings-heading" className="grid min-w-0 gap-4">
        <div className="flex min-w-0 flex-wrap items-end justify-between gap-3">
          <h2
            id="infra-rings-heading"
            className="flex items-center gap-2 text-xl font-bold tracking-tight [word-break:keep-all] sm:text-2xl"
          >
            <Database size={20} className="shrink-0" aria-hidden="true" />
            <span>콜드스타트 허용 상업용 무료 확장 링 (과금 안전 등급별)</span>
          </h2>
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

        <details
          key={safetyFilter}
          open={safetyFilter !== "all" || undefined}
          className="group infra-atelier__surface-linen rounded-2xl px-4 py-1"
        >
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-bold [&::-webkit-details-marker]:hidden">
            <span className="inline-flex items-center gap-2">
              <span>공급자 카탈로그 펼쳐 보기</span>
              <span className="infra-atelier__card rounded-md px-1.5 py-0.5 font-mono text-xs font-semibold tabular-nums">
                {filteredProviders.length}
              </span>
            </span>
            <ChevronDown size={15} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
          </summary>
          <div className="grid gap-4 border-t border-line/50 py-4">
            <p className="infra-atelier__muted m-0 text-sm leading-6 [word-break:keep-all]">
              카드 불필요 하드캡형과 카드 연동 85% 차단형을 명확히 분리하고, 퇴역 공급자(Vercel·Render·Neon·Supabase·Oracle),
              2026-12-21 종료 예정인 Aiven Free MySQL, AGPL 제한 라이선스(MinIO 등)를 allowlist 검증으로 배제합니다.
            </p>
            <ul className="m-0 grid min-w-0 list-none gap-3 pl-0 md:grid-cols-2 xl:grid-cols-3">
              {filteredProviders.map((provider) => (
                <li key={provider.id} className="infra-atelier__card flex min-w-0 flex-col gap-2.5 rounded-2xl p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="infra-badge" data-kind={provider.billingSafetyTier}>
                      {BILLING_BADGE_LABELS_KO[provider.billingSafetyTier]}
                    </span>
                    <span className="infra-atelier__subtle text-xs font-bold tabular-nums">
                      {provider.state === "current" ? "현재 가동" : provider.state === "migration" ? "이관 진행" : "확장 레인"}
                      {provider.coldStartAllowed ? " · 콜드스타트 허용" : ""}
                    </span>
                  </div>
                  <h3 className="text-base font-bold [word-break:keep-all]">{provider.name}</h3>
                  <p className="infra-atelier__muted text-xs leading-5 [word-break:keep-all]">
                    {provider.roleKo}
                  </p>
                  <div className="infra-atelier__surface-linen mt-auto grid min-w-0 gap-1 rounded-xl p-3 text-xs leading-5 [word-break:keep-all]">
                    <p className="font-bold">한도: {provider.freeQuotaSummary}</p>
                    <p className="infra-atelier__muted">차단 가드: {provider.hardGuardSummary}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </details>
      </section>

      {/* 보유 ₩1,000,000 Onpod 크레딧 전용 3대 초고부하 GPU 버스트 */}
      <section aria-labelledby="infra-burst-heading" className="grid min-w-0 gap-4">
        <div className="grid min-w-0 gap-2">
          <h2
            id="infra-burst-heading"
            className="flex items-center gap-2 text-xl font-bold tracking-tight [word-break:keep-all] sm:text-2xl"
          >
            <Cpu size={20} className="shrink-0" aria-hidden="true" />
            <span>보유 ₩100만 크레딧 보존 정책 — 초고부하 GPU 버스트 3종 전용</span>
          </h2>
          <details className="group infra-atelier__surface-linen rounded-xl px-3 py-0.5">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-bold [&::-webkit-details-marker]:hidden">
              <span>크레딧 보존·격리 정책 안내</span>
              <ChevronDown size={15} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
            </summary>
            <p className="infra-atelier__muted m-0 border-t border-line/50 py-2.5 text-sm leading-6 [word-break:keep-all]">
              Onpod Core API(free)와 PG17(dev)은 콜드스타트를 허용하며 월 정기 유료 지출 ₩0/월을
              유지합니다. 보유 크레딧은 무료 티어·로컬 WebGPU·홈 P2P로 수행할 수 없는 아래 3종
              작업에만 일회성 승인 토큰·월 기본 크레딧(사업자 등록 전 모드: 매월 리셋·현금 구매 불가·커뮤니티
              활동 제한 적립·향후 어드민 패널에서 유료 구독/충전 즉시 전환)·단일 유저 월 5% 독점 방지 한도 안에서 격리 투입합니다.
            </p>
          </details>
        </div>

        <ol className="m-0 grid min-w-0 list-none gap-3 pl-0 md:grid-cols-3">
          {ONPOD_CREDIT_BURST_ONLY_WORKLOADS.map((workload, index) => (
            <li key={workload.id} className="infra-atelier__card grid min-w-0 gap-2.5 rounded-2xl p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="infra-badge" data-kind="credit-burst-only">
                  전용 버스트 #{index + 1}
                </span>
                <span className="infra-atelier__subtle text-xs font-bold tabular-nums">
                  Onpod H100 · ₩4,965/hr
                </span>
              </div>
              <h3 className="text-base font-bold [word-break:keep-all]">{workload.titleKo}</h3>
              <details className="group infra-atelier__surface-linen rounded-xl px-3 py-0.5">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-bold [&::-webkit-details-marker]:hidden">
                  <span>선정 이유·보호 규칙</span>
                  <ChevronDown size={15} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
                </summary>
                <div className="grid gap-1.5 border-t border-line/50 py-2.5">
                  <p className="infra-atelier__muted m-0 text-xs leading-5 [word-break:keep-all]">
                    {workload.whyLocalOrFreeInsufficientKo}
                  </p>
                  <p className="infra-atelier__subtle m-0 text-xs leading-5 [word-break:keep-all]">
                    보호 규칙: {workload.privacyRuleKo}
                  </p>
                </div>
              </details>
            </li>
          ))}
        </ol>
      </section>

      {/* 정직한 기술 경계 및 채택 근거 */}
      <section aria-labelledby="infra-honest-boundaries" className="grid min-w-0 gap-4">
        <h2
          id="infra-honest-boundaries"
          className="flex items-center gap-2 text-xl font-bold tracking-tight [word-break:keep-all] sm:text-2xl"
        >
          <ShieldAlert size={20} className="shrink-0" aria-hidden="true" />
          <span>정직한 기술 경계와 대안 채택 근거</span>
        </h2>
        <details className="group infra-atelier__surface-linen rounded-2xl px-4 py-1">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-bold [&::-webkit-details-marker]:hidden">
            <span className="inline-flex items-center gap-2">
              <span>배제한 접근·채택 근거 보기</span>
              <span className="infra-atelier__card rounded-md px-1.5 py-0.5 font-mono text-xs font-semibold tabular-nums">
                {HONEST_ARCHITECTURE_BOUNDARIES.length}
              </span>
            </span>
            <ChevronDown size={15} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
          </summary>
          <div className="grid min-w-0 gap-3 border-t border-line/50 py-4 md:grid-cols-2">
            {HONEST_ARCHITECTURE_BOUNDARIES.map((boundary) => (
              <div key={boundary.id} className="infra-atelier__card grid min-w-0 gap-2 rounded-2xl p-4">
                <div className="flex items-center gap-2 text-xs font-bold">
                  <HardDrive size={14} className="shrink-0" aria-hidden="true" />
                  <span className="infra-atelier__subtle">배제한 접근: {boundary.rejectedPattern}</span>
                </div>
                <p className="m-0 text-sm font-bold [word-break:keep-all]">
                  채택 구조: {boundary.adoptedArchitecture}
                </p>
                <p className="infra-atelier__muted m-0 text-xs leading-5 [word-break:keep-all]">
                  이유: {boundary.reasonKo}
                </p>
                <p className="infra-atelier__subtle m-0 text-xs leading-5 [word-break:keep-all]">
                  근거: {boundary.verificationBasisKo}
                </p>
              </div>
            ))}
          </div>
        </details>
      </section>
      </article>
    </div>
  );

  if (embedded) return content;

  return (
    <PageShell surfaceKind="explanation">
      <div className="py-6 sm:py-8">{content}</div>
    </PageShell>
  );
}
