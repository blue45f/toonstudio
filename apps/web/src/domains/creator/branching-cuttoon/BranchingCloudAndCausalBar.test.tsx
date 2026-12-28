// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { fromCuttoonGraph } from "./branching-narrative-adapter";
import BranchingCloudAndCausalBar from "./BranchingCloudAndCausalBar";
import type { BranchingCuttoonGraph } from "./model";

function sampleGraph(): BranchingCuttoonGraph {
  return {
    title: "옥상 갈림길",
    startNodeId: "start",
    cuts: [{ id: "k1", caption: "빗소리" }],
    nodes: [
      {
        id: "start",
        kind: "start",
        title: "문 앞",
        cutIds: ["k1"],
        choices: [
          { id: "c1", label: "문을 연다", targetNodeId: "end1" },
          { id: "c2", label: "피한다", targetNodeId: "end2" },
        ],
      },
      { id: "end1", kind: "ending", title: "진엔딩", cutIds: [], choices: [] },
      { id: "end2", kind: "ending", title: "서브엔딩", cutIds: [], choices: [] },
    ],
  };
}

describe("BranchingCloudAndCausalBar 통합 인터랙션", () => {
  beforeEach(() => {
    useI18n.getState().setLang("ko");
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("미인증(401) 시 게스트 로컬 폴백 안내를 보여준다", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ message: "unauthorized" }), { status: 401 }));
    render(<BranchingCloudAndCausalBar graph={sampleGraph()} onApplyGraph={vi.fn()} fetchImpl={fetchImpl as never} />);
    fireEvent.click(screen.getByTestId("branching-cloud-save"));
    await waitFor(() => {
      expect(screen.getByTestId("branching-cloud-notice").textContent).toContain("로그인하지 않아 이 기기에만 저장하고 있어요");
    });
  });

  it("409 충돌 시 자동 덮어쓰기 대신 비교 화면과 선택 단추를 표시한다", async () => {
    const latestGraph = fromCuttoonGraph({ ...sampleGraph(), title: "서버 최신본" });
    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify({
          code: "branching_graph_revision_conflict",
          latest: {
            graphId: "draft-main",
            workId: null,
            title: "서버 최신본",
            revision: 3,
            graphVersion: "bt1-xyz",
            graphBytes: 240,
            visibility: "private",
            updatedAt: "2026-12-28T00:00:00.000Z",
            createdAt: "2026-12-28T00:00:00.000Z",
            graph: latestGraph,
          },
        }),
        { status: 409, headers: { "Content-Type": "application/json" } },
      ),
    );
    const onApply = vi.fn();
    render(<BranchingCloudAndCausalBar graph={sampleGraph()} onApplyGraph={onApply} fetchImpl={fetchImpl as never} />);
    fireEvent.click(screen.getByTestId("branching-cloud-save"));
    await waitFor(() => {
      expect(screen.getByTestId("branching-cloud-conflict")).toBeTruthy();
    });
    expect(onApply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("branching-cloud-use-server"));
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ title: "서버 최신본" }));
  });

  it("반사실 영향 점검과 동의 기반 AI 분기 제안 미리보기→적용이 동작한다", async () => {
    const onApply = vi.fn();
    const completeText = vi.fn(async () => ({
      ok: true as const,
      data: {
        content: JSON.stringify({
          forkTitle: "갈림길 장면",
          forkCaption: "발소리가 멈춘다.",
          options: [
            { choiceLabel: "열어본다", targetTitle: "조우", targetSummary: "동료가 서 있다." },
            { choiceLabel: "숨는다", targetTitle: "잠복", targetSummary: "그림자가 지나간다." },
          ],
        }),
      },
    }));
    render(<BranchingCloudAndCausalBar graph={sampleGraph()} onApplyGraph={onApply} completeText={completeText} />);

    fireEvent.click(screen.getByTestId("branching-causal-run"));
    expect(screen.getByTestId("branching-causal-summary").textContent).toContain("점수 변화");

    const runBtn = screen.getByTestId("branching-proposal-run") as HTMLButtonElement;
    fireEvent.change(screen.getByTestId("branching-proposal-input"), { target: { value: "옥상 문 앞 010-1234-5678" } });
    expect(runBtn.disabled).toBe(true);
    fireEvent.click(screen.getByTestId("branching-proposal-consent"));
    expect(runBtn.disabled).toBe(false);
    fireEvent.click(runBtn);

    await waitFor(() => {
      expect(screen.getByTestId("branching-proposal-preview")).toBeTruthy();
    });
    expect(onApply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("branching-proposal-apply"));
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply.mock.calls[0]?.[0].nodes.length).toBe(6);
  });

  it("불러오거나 저장한 뒤 graphId를 다른 ID로 바꾸면 revision을 0으로 초기화하고 conflictLatest를 비운다", async () => {
    const savedBodies: Array<{ url: string; expectedRevision: number }> = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === "GET") {
        return new Response(
          JSON.stringify({
            graphId: "graph-alpha",
            workId: null,
            title: "기존 작품",
            revision: 4,
            graphVersion: "bt1-alpha",
            graphBytes: 220,
            visibility: "private",
            updatedAt: "2026-12-28T00:00:00.000Z",
            createdAt: "2026-12-28T00:00:00.000Z",
            graph: fromCuttoonGraph(sampleGraph()),
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      const parsed = JSON.parse(String(init?.body ?? "{}")) as { expectedRevision: number };
      savedBodies.push({ url, expectedRevision: parsed.expectedRevision });
      if (url.endsWith("/graph-conflict")) {
        return new Response(
          JSON.stringify({
            code: "branching_graph_revision_conflict",
            latest: {
              graphId: "graph-conflict",
              workId: null,
              title: "충돌본",
              revision: 7,
              graphVersion: "bt1-conf",
              graphBytes: 220,
              visibility: "private",
              updatedAt: "2026-12-28T00:00:00.000Z",
              createdAt: "2026-12-28T00:00:00.000Z",
              graph: fromCuttoonGraph(sampleGraph()),
            },
          }),
          { status: 409, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({
          graphId: url.split("/").pop() ?? "graph-beta",
          workId: null,
          title: "새 작품",
          revision: 1,
          graphVersion: "bt1-beta",
          graphBytes: 220,
          visibility: "private",
          updatedAt: "2026-12-28T00:00:00.000Z",
          createdAt: "2026-12-28T00:00:00.000Z",
          graph: fromCuttoonGraph(sampleGraph()),
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    render(<BranchingCloudAndCausalBar graph={sampleGraph()} onApplyGraph={vi.fn()} fetchImpl={fetchImpl as never} />);
    const idInput = screen.getByTestId("branching-cloud-graph-id") as HTMLInputElement;

    fireEvent.change(idInput, { target: { value: "graph-alpha" } });
    fireEvent.click(screen.getByTestId("branching-cloud-load"));
    await waitFor(() => {
      expect(screen.getByTestId("branching-cloud-notice").textContent).toContain("4");
    });

    // 다른 ID로 변경하면 이전 그래프의 revision(4) 대신 expectedRevision: 0으로 새 그래프를 생성한다.
    fireEvent.change(idInput, { target: { value: "graph-beta" } });
    fireEvent.click(screen.getByTestId("branching-cloud-save"));
    await waitFor(() => {
      expect(savedBodies).toHaveLength(1);
    });
    expect(savedBodies[0]).toMatchObject({ expectedRevision: 0 });
    expect(savedBodies[0]?.url).toContain("graph-beta");

    // 409 충돌이 떠 있는 상태에서 다른 ID로 바꾸면 충돌 경고가 즉시 사라지고 expectedRevision: 0으로 저장된다.
    fireEvent.change(idInput, { target: { value: "graph-conflict" } });
    fireEvent.click(screen.getByTestId("branching-cloud-save"));
    await waitFor(() => {
      expect(screen.getByTestId("branching-cloud-conflict")).toBeTruthy();
    });

    fireEvent.change(idInput, { target: { value: "graph-fresh" } });
    expect(screen.queryByTestId("branching-cloud-conflict")).toBeNull();
    fireEvent.click(screen.getByTestId("branching-cloud-save"));
    await waitFor(() => {
      expect(savedBodies).toHaveLength(3);
    });
    expect(savedBodies[2]).toMatchObject({ expectedRevision: 0 });
    expect(savedBodies[2]?.url).toContain("graph-fresh");
  });
});
