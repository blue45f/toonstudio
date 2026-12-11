import { describe, expect, it } from "vitest";

import { acyclicEdges, layoutFlow, longestPathRanks, type FlowLayout, type FlowLayoutInput } from "./flow-layout";

/** 견본 프로젝트 12화와 같은 모양: 콘티 → 선화·배경 → 채색 → 식자 → 교정 → 게시, 권리 검수는 교정·게시로 긴 간선. */
const EPISODE: readonly FlowLayoutInput[] = [
  { id: "thumb", deps: [] },
  { id: "line", deps: ["thumb"] },
  { id: "bg", deps: ["thumb"] },
  { id: "color", deps: ["line", "bg"] },
  { id: "letter", deps: ["color"] },
  { id: "rights", deps: [] },
  { id: "proof", deps: ["letter", "rights"] },
  { id: "publish", deps: ["proof", "rights"] },
  { id: "story13", deps: [] },
];

function boxesOverlap(layout: FlowLayout): boolean {
  return layout.nodes.some((a, i) => layout.nodes.some((b, j) => j > i
    && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h));
}

/** 간선 선분이 출발·도착이 아닌 노드 상자를 지나는가. */
function edgeCrossesNode(layout: FlowLayout): string[] {
  const hits: string[] = [];
  for (const edge of layout.edges) {
    for (const node of layout.nodes) {
      if (node.id === edge.from || node.id === edge.to) continue;
      for (let index = 1; index < edge.points.length; index += 1) {
        const [ax, ay] = edge.points[index - 1]!;
        const [bx, by] = edge.points[index]!;
        if (Math.max(ax, bx) > node.x + 3 && Math.min(ax, bx) < node.x + node.w - 3
          && Math.max(ay, by) > node.y + 3 && Math.min(ay, by) < node.y + node.h - 3) hits.push(`${edge.from}->${edge.to} x ${node.id}`);
      }
    }
  }
  return hits;
}

describe("flow-layout — 층 배치", () => {
  it("최장 경로로 층을 나눈다(앞 노드 중 가장 깊은 층 + 1)", () => {
    const { edges } = acyclicEdges(EPISODE);
    const ranks = longestPathRanks(EPISODE, edges);
    expect(Object.fromEntries(ranks)).toEqual({ thumb: 0, line: 1, bg: 1, color: 2, letter: 3, rights: 0, proof: 4, publish: 5, story13: 0 });
  });

  it("같은 층 노드는 겹치지 않고, 층이 같으면 같은 열(가로 배치)에 놓인다", () => {
    const layout = layoutFlow(EPISODE, { width: 1200 });
    expect(layout.orientation).toBe("horizontal");
    expect(layout.rankCount).toBe(6);
    expect(boxesOverlap(layout)).toBe(false);
    const x = (id: string) => layout.nodes.find((node) => node.id === id)!.x;
    expect(x("line")).toBe(x("bg"));
    expect(x("thumb")).toBeLessThan(x("line"));
    expect(x("proof")).toBeLessThan(x("publish"));
  });

  it("레인을 주면 층 안 순서가 레인을 따른다", () => {
    const layout = layoutFlow([{ id: "a", deps: [], lane: 2 }, { id: "b", deps: [], lane: 0 }, { id: "c", deps: [], lane: 1 }], { width: 800 });
    const order = [...layout.nodes].sort((p, q) => p.y - q.y).map((node) => node.id);
    expect(order).toEqual(["b", "c", "a"]);
  });
});

describe("flow-layout — 순환 차단", () => {
  it("순환 의존을 끊어 brokenEdges 로 알리고, 남은 그래프는 층이 유한하다", () => {
    const cyclic: FlowLayoutInput[] = [
      { id: "a", deps: ["c"] },
      { id: "b", deps: ["a"] },
      { id: "c", deps: ["b"] },
      { id: "d", deps: ["d", "missing"] },
    ];
    const layout = layoutFlow(cyclic, { width: 900 });
    expect(layout.brokenEdges).toHaveLength(1);
    expect(layout.edges).toHaveLength(2);
    expect(layout.rankCount).toBe(3);
    // 자기 참조·없는 id 는 간선이 되지 않는다.
    expect(layout.edges.some((edge) => edge.from === "d" || edge.from === "missing")).toBe(false);
    expect(Number.isFinite(layout.height)).toBe(true);
  });
});

describe("flow-layout — 경로", () => {
  it("간선은 직교로만 꺾이고 다른 노드 상자를 지나지 않는다(가로·세로 모두)", () => {
    for (const width of [1200, 343]) {
      const layout = layoutFlow(EPISODE, { width });
      expect(edgeCrossesNode(layout), `width ${width}`).toEqual([]);
      for (const edge of layout.edges) {
        for (let index = 1; index < edge.points.length; index += 1) {
          const [ax, ay] = edge.points[index - 1]!;
          const [bx, by] = edge.points[index]!;
          expect(ax === bx || ay === by, `${edge.from}->${edge.to}`).toBe(true);
        }
      }
    }
  });

  it("간선은 출발 노드 가장자리에서 나와 도착 노드 가장자리로 들어간다", () => {
    const layout = layoutFlow(EPISODE, { width: 1200 });
    const node = (id: string) => layout.nodes.find((item) => item.id === id)!;
    const edge = layout.edges.find((item) => item.from === "thumb" && item.to === "bg")!;
    expect(edge.points[0]).toEqual([node("thumb").x + node("thumb").w, node("thumb").y + node("thumb").h / 2]);
    expect(edge.points.at(-1)).toEqual([node("bg").x, node("bg").y + node("bg").h / 2]);
  });
});

describe("flow-layout — 세로 전환", () => {
  it("층을 가로로 다 놓을 수 없는 너비(폰)에서는 세로로 바꾸고, 너비 안에 들어간다", () => {
    const layout = layoutFlow(EPISODE, { width: 343 });
    expect(layout.orientation).toBe("vertical");
    expect(layout.width).toBeLessThanOrEqual(343);
    expect(boxesOverlap(layout)).toBe(false);
    const y = (id: string) => layout.nodes.find((node) => node.id === id)!.y;
    expect(y("thumb")).toBeLessThan(y("line"));
    expect(y("line")).toBe(y("bg"));
    expect(y("letter")).toBeLessThan(y("proof"));
  });

  it("기본 폭으로 넘치는 데스크톱 너비는 노드를 줄여 가로를 지킨다(세로 전환은 줄인 폭이 104px 미만일 때만)", () => {
    const wide = layoutFlow(EPISODE, { width: 1200 });
    const needed = wide.width;
    const narrower = layoutFlow(EPISODE, { width: needed - 60 });
    expect(narrower.orientation).toBe("horizontal");
    expect(narrower.width).toBeLessThanOrEqual(needed - 60);
    expect(Math.min(...narrower.nodes.map((node) => node.w))).toBeGreaterThanOrEqual(104);
    expect(boxesOverlap(narrower)).toBe(false);
    const ranks = narrower.rankCount;
    const tooNarrow = layoutFlow(EPISODE, { width: ranks * 103 + (ranks - 1) * 44 });
    expect(tooNarrow.orientation).toBe("vertical");
  });

  it("세로에서 한 층이 너비를 넘으면 층 안에서 줄을 바꾼다(가로 넘침 0, 겹침·관통 0)", () => {
    // 견본 일정처럼 첫 층에 노드 3개(thumb·rights·story13), 폰 그림 너비 285px.
    const layout = layoutFlow(EPISODE, { width: 285 });
    expect(layout.orientation).toBe("vertical");
    expect(Math.max(...layout.nodes.map((node) => node.x + node.w))).toBeLessThanOrEqual(285);
    expect(boxesOverlap(layout)).toBe(false);
    expect(edgeCrossesNode(layout)).toEqual([]);
    // 아주 좁으면 한 줄에 하나씩.
    const single = layoutFlow(EPISODE, { width: 150 });
    expect(Math.max(...single.nodes.map((node) => node.x + node.w))).toBeLessThanOrEqual(150);
    expect(boxesOverlap(single)).toBe(false);
    expect(edgeCrossesNode(single)).toEqual([]);
    // 통로를 도는 간선도 그림 안(0..너비)에 남는다 — 왼쪽 밖으로 잘리지 않는다.
    for (const each of [layout, single]) {
      const xs = each.edges.flatMap((edge) => edge.points.map(([x]) => x));
      expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...xs)).toBeLessThanOrEqual(each === layout ? 285 : 150);
    }
  });

  it("빈 입력은 빈 그림이다", () => {
    const layout = layoutFlow([], { width: 400 });
    expect(layout.nodes).toEqual([]);
    expect(layout.rankCount).toBe(0);
  });
});
