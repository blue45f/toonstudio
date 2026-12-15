// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioInfraArchitecturePage } from "./StudioInfraArchitecturePage";
import {
  INFRA_ARCHITECTURE_DIAGRAMS,
  resolveInfraEdgeGeometry,
  resolveInfraNodeLayout,
  type InfraSvgPoint,
  type InfraSvgRect,
} from "./studio-infra-architecture-diagrams";

import { estimateSvgTextWidth } from "@/shared/lib/svg-text-wrap";

vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderInfraPage() {
  return render(
    <MemoryRouter initialEntries={["/about/technology/infrastructure"]}>
      <StudioInfraArchitecturePage />
    </MemoryRouter>,
  );
}

describe("StudioInfraArchitecturePage 시각적 분산 인프라 구성도 페이지 (P1-10 · P2 · 홈 P2P · 월 기본 크레딧)", () => {
  it("P1-10 & P2: 4종 WAI-ARIA 탭 키보드 포커스 이동(Arrow/Home/End), 모든 tabpanel 마운트, aria-live 인스펙터를 보장한다", () => {
    const { container } = renderInfraPage();

    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("초저지연 분산 아키텍처");
    expect(container.textContent).not.toContain("운영비 0원");

    const tablist = screen.getByRole("tablist", { name: "인프라 구성도 보기 선택" });
    const tabs = within(tablist).getAllByRole("tab");
    expect(tabs).toHaveLength(4);
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");

    // P2: 모든 탭의 aria-controls 대상 tabpanel이 DOM에 존재하며 비활성 패널은 hidden 상태
    for (const [idx, tab] of tabs.entries()) {
      const panelId = tab.getAttribute("aria-controls");
      expect(panelId).toBeTruthy();
      const panel = container.querySelector(`#${panelId}`);
      expect(panel).toBeTruthy();
      expect(panel?.getAttribute("role")).toBe("tabpanel");
      expect(panel?.hasAttribute("hidden")).toBe(idx !== 0);
    }

    // 1번 탭 SVG 접근성 및 노드 클릭 -> aria-live 인스펙터 갱신 확인
    expect(screen.getByRole("img", { name: /글로벌 엣지/u })).toBeTruthy();
    const onpodNode = container.querySelector('[data-node-id="seoul-onpod-core"]');
    expect(onpodNode).toBeTruthy();
    fireEvent.click(onpodNode!);

    const inspector = screen.getByTestId("infra-node-inspector");
    expect(inspector.getAttribute("aria-live")).toBe("polite");
    expect(inspector.textContent).toContain("서울 Onpod Core + PG17");
    expect(inspector.textContent).toContain("월 정기 유료 지출 ₩0 고정");

    // P1-10: ArrowRight -> End -> Home -> ArrowLeft 시 실제 DOM 포커스 이동 검증
    tabs[0]!.focus();
    fireEvent.keyDown(tabs[0]!, { key: "ArrowRight" });
    expect(tabs[1]?.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabs[1]);

    fireEvent.keyDown(tabs[1]!, { key: "End" });
    expect(tabs[3]?.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabs[3]);

    fireEvent.keyDown(tabs[3]!, { key: "Home" });
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabs[0]);

    fireEvent.keyDown(tabs[0]!, { key: "ArrowLeft" });
    expect(tabs[3]?.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabs[3]);

    // 3번 탭(BYOK AI 워터폴) 클릭 및 홈 P2P 노드 확인
    fireEvent.click(tabs[2]!);
    expect(tabs[2]?.getAttribute("aria-selected")).toBe("true");
    const homeP2pNode = container.querySelector('[data-node-id="ai-l0-webgpu"]');
    expect(homeP2pNode).toBeTruthy();
    fireEvent.click(homeP2pNode!);
    expect(screen.getByTestId("infra-node-inspector").textContent).toContain("10초 QR");
  });

  it("암호화 WebRTC P2P 내 집 데스크톱 오프로드 4단계 폴백, 월 기본 크레딧, 사업자 등록 전 모드를 명확히 표시한다", () => {
    const { container } = renderInfraPage();

    expect(screen.getByRole("heading", { level: 2, name: /암호화 WebRTC P2P 내 집 데스크톱 CPU\+GPU 원격 렌더 오프로드/u })).toBeTruthy();
    expect(screen.getByTestId("infra-home-gpu-stun-turn-guard-card").textContent).toContain(
      "내 집 PC 남는 GPU · 로컬 AI(Ollama/LLaMA) + 무료 STUN/TURN 0원 방어 구조",
    );
    expect(screen.getByTestId("infra-home-gpu-stun-turn-guard-card").textContent).toContain("800GB(80%)");
    expect(container.textContent).toContain("10초 QR");
    expect(container.textContent).toContain("동일계정 자동 페어링");
    expect(container.textContent).toContain("월 기본 크레딧");
    expect(container.textContent).toContain("사업자 등록 전 모드");
    expect(container.textContent).toContain("paymentsEnabled: false");
    expect(container.textContent).toContain("creditPurchasesEnabled: false");
    expect(container.textContent).toContain("현금 구매 불가");
    expect(container.textContent).toContain("어드민 패널에서 유료 구독·충전으로 즉시 전환");

    const filterGroup = screen.getByRole("group", { name: "과금 안전 등급 필터" });
    const cardGuardedBtn = within(filterGroup).getByRole("button", { name: "카드 연동 · 85% 차단" });
    fireEvent.click(cardGuardedBtn);
    expect(cardGuardedBtn.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText(/AWS Lambda Always Free/u)).toBeTruthy();
    expect(screen.queryByText(/TiDB Cloud Starter/u)).toBeNull();

    expect(screen.getByText(/4K 헤드리스 Blender\/Cycles 배치 렌더링/u)).toBeTruthy();
    expect(screen.getByText(/작가 고유 화풍 비공개 원고 전용 AI LoRA 파인튜닝/u)).toBeTruthy();
    expect(screen.getByText(/초고해상도 무손실 배치 업스케일링/u)).toBeTruthy();
  });

  it("실시간 정책 시뮬레이터가 TURN 850 GiB 차단, R2 9.2GB 차단, 홈 P2P(0 크레딧) 및 BYOK 전환을 반영한다", () => {
    renderInfraPage();

    const simulator = screen.getByTestId("infra-policy-simulator") as HTMLDetailsElement;
    simulator.open = true;

    expect(screen.getByTestId("sim-turn-result").textContent).toContain("429");
    expect(screen.getByTestId("sim-r2-result").textContent).toContain("hard-block");
    expect(screen.getByTestId("sim-ai-result").textContent).toContain("hard-blocked");

    // 홈 P2P 연결 시 크레딧 차감 0으로 즉시 오프로드
    fireEvent.click(within(simulator).getByRole("button", { name: "홈 P2P 미연결" }));
    expect(screen.getByTestId("sim-ai-result").textContent).toContain("l0-home-p2p-gpu");
    expect(screen.getByTestId("sim-ai-result").textContent).toContain("크레딧 차감 0");

    // 홈 P2P 해제 -> 공개 카탈로그 전환 -> Gemini Free 허용
    fireEvent.click(within(simulator).getByRole("button", { name: "홈 P2P 연결됨" }));
    fireEvent.click(within(simulator).getByRole("button", { name: "공개 카탈로그" }));
    expect(screen.getByTestId("sim-ai-result").textContent).toContain("l1b-gemini-free-public-only");

    // 다시 미공개 원고 + BYOK 연결 -> Priority 0 BYOK 즉시 라우팅
    fireEvent.click(within(simulator).getByRole("button", { name: "미공개 원고" }));
    expect(screen.getByTestId("sim-ai-result").textContent).toContain("hard-blocked");
    fireEvent.click(within(simulator).getByRole("button", { name: "BYOK 미연결" }));
    expect(screen.getByTestId("sim-ai-result").textContent).toContain("byok");
  });

  it("백엔드 월 기본 크레딧 원장 API가 응답하면 실시간 API 원장 연동 배지와 5% 독점 방지 수치를 표시한다", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        authenticated: true,
        source: "postgres",
        billingMode: "free",
        paidBillingBlocked: true,
        utcMonth: "2026-12",
        baseMonthlyCredits: 500,
        activityEarnedCredits: 45,
        usedCredits: 120,
        remainingCredits: 425,
        gpuPoolMonthlyCapCredits: 15_000,
        singleUserMaxSharePct: 5,
        singleUserMaxGpuCredits: 750,
        singleUserUsedSharePct: 0.8,
        monopolyGuardTriggered: false,
        noticeKo: "무료 요금 모드 운영 중",
      }),
    }));
    vi.stubGlobal("fetch", fetchMock);

    renderInfraPage();

    await waitFor(() => {
      expect(screen.getByTestId("infra-monthly-credits-source-badge").textContent).toBe(
        "실시간 API 원장 연동",
      );
    });
    const summary = screen.getByTestId("infra-monthly-credits-live-summary");
    expect(summary.textContent).toContain("2026-12");
    expect(summary.textContent).toContain("기본 500");
    expect(summary.textContent).toContain("적립 +45");
    expect(summary.textContent).toContain("잔여 425");
    expect(summary.textContent).toContain("최대 5%");
    expect(summary.textContent).toContain("현재 0.8%");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/studio/ai/monthly-credits/status",
      expect.objectContaining({ method: "GET", credentials: "include" }),
    );
  });

  it("롤링 배포 중 404 또는 오프라인이면 오류 없이 시뮬레이터 미리보기 배지로 폴백한다", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: false,
        status: 404,
        json: async () => ({ message: "Not Found" }),
      })),
    );

    renderInfraPage();

    await waitFor(() => {
      expect(screen.getByTestId("infra-monthly-credits-source-badge").textContent).toBe(
        "시뮬레이터 미리보기",
      );
    });
    expect(screen.getByTestId("infra-monthly-credits-live-summary").textContent).toContain(
      "최대 5%",
    );
  });
});

function rectsOverlap(a: InfraSvgRect, b: InfraSvgRect): boolean {
  return (
    a.x < b.x + b.width
    && a.x + a.width > b.x
    && a.y < b.y + b.height
    && a.y + a.height > b.y
  );
}

function rectContains(outer: InfraSvgRect, inner: InfraSvgRect): boolean {
  return (
    inner.x >= outer.x
    && inner.y >= outer.y
    && inner.x + inner.width <= outer.x + outer.width
    && inner.y + inner.height <= outer.y + outer.height
  );
}

function segmentIntersectsOpenRect(
  p1: InfraSvgPoint,
  p2: InfraSvgPoint,
  rect: InfraSvgRect,
  inset = 1,
): boolean {
  const rx1 = rect.x + inset;
  const ry1 = rect.y + inset;
  const rx2 = rect.x + rect.width - inset;
  const ry2 = rect.y + rect.height - inset;
  if (rx1 >= rx2 || ry1 >= ry2) return false;

  const samples = 32;
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const x = p1.x + (p2.x - p1.x) * t;
    const y = p1.y + (p2.y - p1.y) * t;
    if (x > rx1 && x < rx2 && y > ry1 && y < ry2) {
      return true;
    }
  }
  return false;
}

describe("4대 SVG 인프라 구성도 기하학 · 비겹침 · 텍스트 줄바꿈 검증", () => {
  it("모든 탭의 존·노드·배지·연결선·라벨 필이 뷰박스 내부에서 겹침과 잘림 없이 배치된다", () => {
    expect(INFRA_ARCHITECTURE_DIAGRAMS).toHaveLength(4);

    for (const diagram of INFRA_ARCHITECTURE_DIAGRAMS) {
      const viewBox: InfraSvgRect = {
        x: 0,
        y: 0,
        width: diagram.viewBoxWidth,
        height: diagram.viewBoxHeight,
      };
      const nodeMap = new Map(diagram.nodes.map((node) => [node.id, node]));

      // 1. 존(zone) 뷰박스 포함, 비겹침, 존 라벨 폭 검증
      const zoneHeaderRects: InfraSvgRect[] = [];
      for (const [zi, zone] of diagram.zones.entries()) {
        expect(rectContains(viewBox, zone), `${diagram.id}:${zone.id} viewBox`).toBe(true);
        const zoneLabelW = estimateSvgTextWidth(zone.labelKo, 11, true);
        expect(zoneLabelW + 24, `${diagram.id}:${zone.id} zone label`).toBeLessThanOrEqual(
          zone.width,
        );
        zoneHeaderRects.push({
          x: zone.x + 12,
          y: zone.y + 8,
          width: zoneLabelW + 8,
          height: 24,
        });
        for (let zj = zi + 1; zj < diagram.zones.length; zj++) {
          const otherZone = diagram.zones[zj]!;
          expect(
            rectsOverlap(zone, otherZone),
            `${diagram.id} zone overlap ${zone.id} vs ${otherZone.id}`,
          ).toBe(false);
        }
      }

      // 2. 노드 뷰박스/존 포함, 비겹침, 내부 텍스트·배지·수직 간격 검증
      for (const [ni, node] of diagram.nodes.entries()) {
        expect(rectContains(viewBox, node), `${diagram.id}:${node.id} viewBox`).toBe(true);

        const containingZones = diagram.zones.filter((zone) => rectContains(zone, node));
        expect(
          containingZones.length,
          `${diagram.id}:${node.id} inside zone`,
        ).toBeGreaterThanOrEqual(1);
        for (const zone of containingZones) {
          expect(node.y - zone.y, `${diagram.id}:${node.id} header gap`).toBeGreaterThanOrEqual(44);
        }

        for (let nj = ni + 1; nj < diagram.nodes.length; nj++) {
          const other = diagram.nodes[nj]!;
          expect(
            rectsOverlap(node, other),
            `${diagram.id} node overlap ${node.id} vs ${other.id}`,
          ).toBe(false);
        }

        const layout = resolveInfraNodeLayout(node);
        expect(
          layout.badgeRect.width,
          `${diagram.id}:${node.id} badge width`,
        ).toBeLessThanOrEqual(node.width - 24);
        expect(
          estimateSvgTextWidth(layout.badgeLabel, 10, true) + 18,
          `${diagram.id}:${node.id} badge text fit`,
        ).toBeLessThanOrEqual(layout.badgeRect.width);

        expect(layout.titleLines.length).toBeGreaterThanOrEqual(1);
        expect(layout.titleLines.length).toBeLessThanOrEqual(2);
        for (const line of layout.titleLines) {
          expect(line.includes("…"), `${diagram.id}:${node.id} title ellipsis: ${line}`).toBe(
            false,
          );
          expect(
            estimateSvgTextWidth(line, 12.5, true),
            `${diagram.id}:${node.id} title line width: ${line}`,
          ).toBeLessThanOrEqual(node.width - 20);
        }

        expect(layout.subLines.length).toBeGreaterThanOrEqual(1);
        expect(layout.subLines.length).toBeLessThanOrEqual(2);
        for (const line of layout.subLines) {
          expect(line.includes("…"), `${diagram.id}:${node.id} sub ellipsis: ${line}`).toBe(false);
          expect(
            estimateSvgTextWidth(line, 10.5, false),
            `${diagram.id}:${node.id} sub line width: ${line}`,
          ).toBeLessThanOrEqual(node.width - 20);
        }

        expect(
          estimateSvgTextWidth(node.metricPill, 10, true),
          `${diagram.id}:${node.id} metric width`,
        ).toBeLessThanOrEqual(node.width - 20);

        expect(
          layout.subEndBaseline + 16,
          `${diagram.id}:${node.id} vertical stack`,
        ).toBeLessThanOrEqual(layout.metricY);
        if (layout.hasBar) {
          expect(layout.metricY + 6).toBeLessThanOrEqual(layout.barY);
        }
      }

      // 3. 연결선(edge) 경로 비통과 및 라벨 필 비겹침 검증
      const resolvedEdges = diagram.edges.map((edge) => {
        const from = nodeMap.get(edge.fromId);
        const to = nodeMap.get(edge.toId);
        expect(from, `${diagram.id}:${edge.id} from`).toBeTruthy();
        expect(to, `${diagram.id}:${edge.id} to`).toBeTruthy();
        return {
          edge,
          geometry: resolveInfraEdgeGeometry(edge, from!, to!),
        };
      });

      for (const [ei, { edge, geometry }] of resolvedEdges.entries()) {
        expect(geometry.points.length).toBeGreaterThanOrEqual(2);
        expect(rectContains(viewBox, geometry.pillRect), `${diagram.id}:${edge.id} pill viewBox`).toBe(
          true,
        );
        expect(
          estimateSvgTextWidth(edge.labelKo, 10, true) + 18,
          `${diagram.id}:${edge.id} pill text fit`,
        ).toBeLessThanOrEqual(geometry.pillRect.width);

        // 경로 세그먼트가 어떤 노드 내부, 존 헤더 라벨, 다른 엣지 라벨 필도 관통하지 않음
        for (let pi = 0; pi < geometry.points.length - 1; pi++) {
          const p1 = geometry.points[pi]!;
          const p2 = geometry.points[pi + 1]!;
          for (const node of diagram.nodes) {
            expect(
              segmentIntersectsOpenRect(p1, p2, node, 1),
              `${diagram.id}:${edge.id} crosses node ${node.id}`,
            ).toBe(false);
          }
          for (const [zi, headerRect] of zoneHeaderRects.entries()) {
            expect(
              segmentIntersectsOpenRect(p1, p2, headerRect, 0),
              `${diagram.id}:${edge.id} crosses zone header ${diagram.zones[zi]?.id}`,
            ).toBe(false);
          }
          for (let ej = 0; ej < resolvedEdges.length; ej++) {
            if (ei === ej) continue;
            const other = resolvedEdges[ej]!;
            expect(
              segmentIntersectsOpenRect(p1, p2, other.geometry.pillRect, 0),
              `${diagram.id}:${edge.id} crosses edge pill ${other.edge.id}`,
            ).toBe(false);
          }
        }

        // 라벨 필이 어떤 노드, 존 헤더, 다른 라벨 필과도 겹치지 않음
        for (const node of diagram.nodes) {
          expect(
            rectsOverlap(geometry.pillRect, node),
            `${diagram.id}:${edge.id} pill overlaps node ${node.id}`,
          ).toBe(false);
        }
        for (const [zi, headerRect] of zoneHeaderRects.entries()) {
          expect(
            rectsOverlap(geometry.pillRect, headerRect),
            `${diagram.id}:${edge.id} pill overlaps zone header ${diagram.zones[zi]?.id}`,
          ).toBe(false);
        }
        for (let ej = ei + 1; ej < resolvedEdges.length; ej++) {
          const other = resolvedEdges[ej]!;
          expect(
            rectsOverlap(geometry.pillRect, other.geometry.pillRect),
            `${diagram.id} edge pill overlap ${edge.id} vs ${other.edge.id}`,
          ).toBe(false);
        }
      }
    }
  });

  it("4개 탭 전환 시 모든 엣지 경로·라벨·노드 빠른 선택 버튼이 정상 렌더링되고 인스펙터를 갱신한다", () => {
    const { container } = renderInfraPage();
    const tablist = screen.getByRole("tablist", { name: "인프라 구성도 보기 선택" });
    const tabs = within(tablist).getAllByRole("tab");

    for (const [index, diagram] of INFRA_ARCHITECTURE_DIAGRAMS.entries()) {
      fireEvent.click(tabs[index]!);
      const panel = container.querySelector(`#infra-panel-${diagram.id}`);
      expect(panel?.hasAttribute("hidden")).toBe(false);

      for (const edge of diagram.edges) {
        expect(panel?.querySelector(`[data-edge-id="${edge.id}"]`)).toBeTruthy();
        expect(panel?.querySelector(`[data-edge-label-id="${edge.id}"]`)).toBeTruthy();
      }

      const quickSelect = within(panel as HTMLElement).getByRole("group", {
        name: "구성도 노드 빠른 선택",
      });
      const lastNode = diagram.nodes[diagram.nodes.length - 1]!;
      fireEvent.click(within(quickSelect).getByRole("button", { name: lastNode.labelKo }));
      expect(screen.getByTestId("infra-node-inspector").textContent).toContain(lastNode.labelKo);
    }
  });
});
