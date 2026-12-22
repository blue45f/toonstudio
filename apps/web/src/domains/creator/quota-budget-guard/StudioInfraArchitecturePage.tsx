import { useRef, useState } from "react";

import { INFRA_ARCHITECTURE_DIAGRAMS, type InfraDiagramTabId } from "./studio-infra-architecture-diagrams";
import { INFRA_FOLD_ICONS, INFRA_MAP_VIEWS } from "./studio-infra-map";
import { StudioInfraArchitectureDiagram } from "./StudioInfraArchitectureDiagrams";
import { StudioInfraFold } from "./StudioInfraFold";
import { StudioInfraHomeOffloadAndSimulator } from "./StudioInfraHomeOffloadAndSimulator";
import { StudioInfraMap } from "./StudioInfraMap";
import { StudioInfraNodeFacts, StudioInfraNodePanel, StudioInfraNodeSheet } from "./StudioInfraNodeDetail";
import { StudioInfraReference } from "./StudioInfraReference";

import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import { SCENE_NARROW } from "@/shared/components/scene/scene-breakpoint";
import { useMediaQuery } from "@/shared/hooks/use-media-query";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

import "./studio-infra-architecture.css";

const ARCHITECTURE_INVARIANTS = [
  { labelKo: "로컬 캔버스 저장 지연", value: "0.2ms", captionKo: "브라우저 OPFS SQLite WASM 정본" },
  { labelKo: "공개 읽기 엣지 흡수율", value: "96%+", captionKo: "Static JSON 샤드 · TiDB · Turso · D1" },
  { labelKo: "TURN 무료 안전 상한", value: "850 GiB", captionKo: "1,000 GiB 중 85% Fail-Closed 차단" },
  { labelKo: "월 정기 고정비 · GPU 버스트 풀", value: "₩0 / ₩100만", captionKo: "Onpod free+dev · 홈 P2P + 3종 버스트 안전핀" },
] as const;

export interface StudioInfraArchitecturePageProps {
  /** 다른 화면의 한 칸으로 들어갈 때 켠다. 그 화면의 창 제목을 바꾸지 않는다. */
  readonly embedded?: boolean;
}

/** 인프라 구성도 본문. 쪽 머리(장면·제목·더보기)는 이 화면을 여는 쪽이 그린다. */
export function StudioInfraArchitecturePage({ embedded = false }: StudioInfraArchitecturePageProps) {
  const bt = useBilingual("StudioInfraArchitecturePage");
  const narrow = useMediaQuery(SCENE_NARROW);
  const [viewId, setViewId] = useState<InfraDiagramTabId>("edge-seoul-topology");
  const [picked, setPicked] = useState<Partial<Record<InfraDiagramTabId, string>>>({});
  const [sheetOpen, setSheetOpen] = useState(false);
  const lastTrigger = useRef<HTMLButtonElement | null>(null);

  const view = INFRA_MAP_VIEWS.find((item) => item.id === viewId) ?? INFRA_MAP_VIEWS[0]!;
  const diagram = INFRA_ARCHITECTURE_DIAGRAMS.find((item) => item.id === view.id) ?? INFRA_ARCHITECTURE_DIAGRAMS[0]!;
  const selectedId = picked[view.id] ?? view.start;
  const item = view.nodes.find((entry) => entry.id === selectedId) ?? view.nodes[0]!;
  const node = diagram.nodes.find((entry) => entry.id === item.id) ?? diagram.nodes[0]!;

  const select = (nodeId: string) => setPicked((previous) => ({ ...previous, [view.id]: nodeId }));

  return (
    <div className="infra-atelier grid min-w-0 w-full gap-4">
      {embedded ? null : <InfraDocumentTitle />}
      <AtelierPageVisualHero
        testId="hero-infra-arch"
        imageSrc="/brand/atelier-page-heroes/hero-infra-arch.webp"
        imageAlt="분산 서버 구성도와 예산 보호 경계를 그린 아키텍처 작업대 일러스트"
        eyebrow="글로벌 분산 인프라 · 아키텍처"
        title="안전한 분산 인프라 구성도"
        subtitle="로컬 저장부터 무료 확장·과금 차단까지 봅니다."
        chips={ARCHITECTURE_INVARIANTS.slice(0, 3).map((metric) => ({ label: metric.labelKo, value: metric.value }))}
        disclosureLabel="아키텍처 개요와 핵심 지표"
        disclosureCount={ARCHITECTURE_INVARIANTS.length}
      >
        <p className="m-0 leading-relaxed text-fg-2">
          브라우저 OPFS 로컬 정본, 암호화 WebRTC P2P 내 집 데스크톱 GPU 오프로드, 글로벌 엣지
          6-레인 분산, 콜드스타트 허용 상업용 무료 확장 링, 그리고 85%·95% Fail-Closed 과금 차단
          경계를 시각적 벡터 구성도로 정리했습니다. 각 다이어그램의 노드를 선택하면 트래픽 오프로드
          비율, 지연 목표, 과금 상한과 폴백 경로를 바로 확인할 수 있습니다.
        </p>
        <ul className="infra-rows">
          {ARCHITECTURE_INVARIANTS.map((metric) => (
            <li key={metric.labelKo}>
              <p>{metric.labelKo} <strong className="tabular-nums">{metric.value}</strong></p>
              <p>{metric.captionKo}</p>
            </li>
          ))}
        </ul>
      </AtelierPageVisualHero>

      <section aria-label={diagram.titleKo} className="infra-stage">
        <div className="infra-stage__map">
          <MoreMenu
            label={`${bt(view.name.ko, view.name.en)}, ${bt("구성도 고르기", "Choose a map")}`}
            text={bt(view.name.ko, view.name.en)}
            items={INFRA_MAP_VIEWS.map((entry) => ({
              id: entry.id,
              label: bt(entry.name.ko, entry.name.en),
              icon: entry.icon,
              active: entry.id === view.id,
              onSelect: () => setViewId(entry.id),
            }))}
          />
          <StudioInfraMap
            view={view}
            selectedId={item.id}
            onSelect={(nodeId, trigger) => {
              lastTrigger.current = trigger;
              select(nodeId);
              if (narrow) setSheetOpen(true);
            }}
          />
        </div>
        {narrow
          ? <StudioInfraNodeSheet item={item} node={node} open={sheetOpen} onClose={() => setSheetOpen(false)} returnTo={lastTrigger} />
          : <StudioInfraNodePanel item={item} node={node} />}
      </section>

      <div className="grid min-w-0 gap-3">
        <StudioInfraFold title={bt("상세 도면", "Full blueprint")} icon={INFRA_FOLD_ICONS.blueprint} count={diagram.nodes.length} testId="infra-blueprint">
          <h3 className="m-0 text-base font-bold text-fg">{diagram.titleKo}</h3>
          <p className="m-0 text-sm leading-6 text-fg-2">{diagram.subtitleKo}</p>
          <StudioInfraArchitectureDiagram diagram={diagram} selectedNodeId={node.id} onSelectNode={select} />
          <div role="group" aria-label="구성도 노드 빠른 선택" className="flex min-w-0 flex-wrap gap-2">
            {diagram.nodes.map((entry) => (
              <button key={entry.id} type="button" aria-pressed={entry.id === node.id} onClick={() => select(entry.id)} className="infra-chip">
                {entry.labelKo}
              </button>
            ))}
          </div>
          <div aria-live="polite" data-testid="infra-blueprint-facts"><StudioInfraNodeFacts node={node} /></div>
        </StudioInfraFold>
        <StudioInfraHomeOffloadAndSimulator />
        <StudioInfraReference />
      </div>
    </div>
  );
}

function InfraDocumentTitle() {
  useDocumentTitle("글로벌 분산 인프라 · 아키텍처 구성도 · ToonStudio");
  return null;
}
