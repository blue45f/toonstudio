// @vitest-environment jsdom
import {
  computeBranchingNarrativeVersion,
  type BranchingNarrativeGraph,
} from "@toonstudio/contracts/branching-narrative-graph";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { copyText } from "@/shared/lib/copy-text";
import type { PublicBranchingSnapshot } from "../branching-cuttoon/branching-cloud-client";

import {
  saveLocalBranchingPreviewDraft,
  type BranchingReaderStorage,
} from "./branching-reader-storage";
import { PublicBranchingWebtoonReader } from "./PublicBranchingWebtoonReader";

vi.mock("@/shared/lib/copy-text", () => ({
  copyText: vi.fn(async () => true),
}));

function makeGraph(): BranchingNarrativeGraph {
  return {
    title: "옥상 위 선택",
    startNodeId: "start",
    cuts: [
      { id: "k1", caption: "빗방울이 난간에 떨어진다." },
      { id: "k2", caption: "문 너머에서 불빛이 보인다." },
    ],
    nodes: [
      {
        id: "start",
        kind: "start",
        title: "비 오는 문 앞",
        cutIds: ["k1"],
        hotspots: [
          {
            id: "hs-clue",
            xPct: 15,
            yPct: 18,
            wPct: 24,
            hPct: 20,
            action: "show-caption",
            captionKo: "[set:clue-seen] 젖은 쪽지를 확인했어요.",
          },
          {
            id: "hs-sfx",
            xPct: 50,
            yPct: 18,
            wPct: 24,
            hPct: 20,
            action: "play-sfx",
            sfxAudioId: "rain-drop",
            captionKo: "빗소리가 가까이 들려요.",
          },
        ],
        choices: [
          {
            id: "c-enter",
            label: "문을 열고 들어간다",
            targetNodeId: "end-warm",
            moodTag: "romance",
          },
          {
            id: "c-secret",
            label: "쪽지의 암호를 말한다",
            targetNodeId: "end-secret",
            moodTag: "mystery;req:clue-seen",
          },
        ],
      },
      {
        id: "end-warm",
        kind: "ending",
        title: "따뜻한 온실",
        cutIds: ["k2"],
        choices: [],
        endingTag: "해피 엔딩",
        summary: "따뜻한 차 한 잔과 함께 이야기가 마무리됐어요.",
      },
      {
        id: "end-secret",
        kind: "ending",
        title: "숨겨진 서재",
        cutIds: [],
        choices: [],
        endingTag: "히든 엔딩",
        summary: "비밀 서재의 열쇠를 손에 넣었어요.",
      },
    ],
  };
}

function makeSnapshot(graph: BranchingNarrativeGraph, graphId = "rooftop-story"): PublicBranchingSnapshot {
  return {
    graphId,
    title: graph.title,
    revision: 1,
    graphVersion: computeBranchingNarrativeVersion(graph),
    visibility: "public",
    updatedAt: "2026-12-28T00:00:00.000Z",
    graph,
  };
}

function memoryStorage(): BranchingReaderStorage {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
    removeItem: (k) => map.delete(k),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("PublicBranchingWebtoonReader", () => {
  it("로그인 없이 공개 분기 그래프를 불러오고 핫스팟·조건부 해금·엔딩 도감·공유 링크 복사가 동작한다", async () => {
    const graph = makeGraph();
    const snapshot = makeSnapshot(graph, "public-rooftop");
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      expect(init?.credentials).toBe("omit");
      return new Response(JSON.stringify(snapshot), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    const storage = memoryStorage();

    render(
      <MemoryRouter initialEntries={["/read/branching/public-rooftop"]}>
        <Routes>
          <Route
            path="/read/branching/:graphId"
            element={<PublicBranchingWebtoonReader fetchImpl={fetchImpl as never} storage={storage} />}
          />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByTestId("public-branching-webtoon-reader")).toBeTruthy();

    // 모든 버튼이 44px 터치 타깃(min-h-11)을 충족하고 transition-all을 쓰지 않는다.
    const root = screen.getByTestId("public-branching-webtoon-reader");
    for (const button of Array.from(root.querySelectorAll("button"))) {
      expect(button.className).toContain("min-h-11");
      expect(button.className).not.toContain("transition-all");
    }

    // 조건 미달 선택지는 잠김 상태와 조건 설명을 보여준다.
    const secretChoice = screen.getByTestId("branching-reader-choice-c-secret") as HTMLButtonElement;
    expect(secretChoice.disabled).toBe(true);
    expect(screen.getByTestId("branching-reader-choice-lock-c-secret").textContent).toContain("clue-seen");

    // 핫스팟을 눌러 단서를 확인하면 잠겼던 선택지가 즉시 해금된다.
    fireEvent.click(screen.getByTestId("branching-reader-hotspot-hs-clue"));
    expect(screen.getByTestId("branching-reader-status").textContent).toContain("젖은 쪽지를 확인했어요.");
    expect(secretChoice.disabled).toBe(false);

    // 효과음 핫스팟(미연결 오디오) 클릭 시 자막 폴백 안내
    fireEvent.click(screen.getByTestId("branching-reader-hotspot-hs-sfx"));
    expect(screen.getByTestId("branching-reader-status").textContent).toContain("자막으로 대신");

    // 비밀 엔딩으로 진입 -> 엔딩 도감에 1 / 2 기록, 미발견 엔딩은 스포일러 방지 실루엣 유지
    fireEvent.click(secretChoice);
    expect(screen.getByTestId("branching-reader-ending-banner")).toBeTruthy();
    expect(screen.getByTestId("branching-reader-codex-count").textContent).toContain("1 / 2");
    expect(screen.getByTestId("branching-codex-entry-end-secret").getAttribute("data-unlocked")).toBe("true");
    expect(screen.getByTestId("branching-codex-entry-end-secret").textContent).toContain("숨겨진 서재");
    expect(screen.getByTestId("branching-codex-entry-end-warm").getAttribute("data-unlocked")).toBe("false");
    expect(screen.getByTestId("branching-codex-entry-end-warm").textContent).toContain("미발견 엔딩 #1");
    expect(screen.getByTestId("branching-codex-entry-end-warm").textContent).not.toContain("따뜻한 온실");

    // 한 단계 뒤로 -> 첫 장면으로 돌아와 다른 엔딩도 발견 -> 2 / 2 (100%)
    fireEvent.click(screen.getByTestId("branching-reader-step-back"));
    fireEvent.click(screen.getByTestId("branching-reader-choice-c-enter"));
    expect(screen.getByTestId("branching-reader-codex-count").textContent).toContain("2 / 2 (100%)");

    // 공유 링크 복사 버튼 검증
    fireEvent.click(screen.getByTestId("branching-reader-copy-share"));
    await waitFor(() => {
      expect(copyText).toHaveBeenCalledWith(expect.stringContaining("/read/branching/public-rooftop"));
    });
  });

  it("?preview=local 모드에서 로컬 미리보기 초안을 오프라인으로 열고 처음부터 다시 읽기가 동작한다", async () => {
    const graph = makeGraph();
    const storage = memoryStorage();
    saveLocalBranchingPreviewDraft(storage, "ep-local-1", graph);

    const fetchImpl = vi.fn();
    render(
      <MemoryRouter initialEntries={["/read/branching/ep-local-1?preview=local"]}>
        <Routes>
          <Route
            path="/read/branching/:graphId"
            element={<PublicBranchingWebtoonReader fetchImpl={fetchImpl as never} storage={storage} />}
          />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByTestId("public-branching-webtoon-reader")).toBeTruthy();
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(screen.getByText(/로컬 미리보기/u)).toBeTruthy();

    fireEvent.click(screen.getByTestId("branching-reader-choice-c-enter"));
    expect(screen.getByTestId("branching-reader-ending-banner")).toBeTruthy();

    fireEvent.click(screen.getByTestId("branching-reader-restart"));
    expect(screen.queryByTestId("branching-reader-ending-banner")).toBeNull();
  });

  it("prefers-reduced-motion 환경에서는 2.5D 깊이 카드 이동을 0px로 고정하고 404 시 안내 화면을 보여준다", async () => {
    const origMatchMedia = window.matchMedia;
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: vi.fn(() => ({
        matches: true,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });

    try {
      const snapshot = makeSnapshot(makeGraph(), "reduced-test");
      render(
        <MemoryRouter initialEntries={["/read/branching/reduced-test"]}>
          <Routes>
            <Route
              path="/read/branching/:graphId"
              element={<PublicBranchingWebtoonReader initialSnapshot={snapshot} storage={memoryStorage()} />}
            />
          </Routes>
        </MemoryRouter>,
      );

      const reader = screen.getByTestId("public-branching-webtoon-reader");
      expect(reader.getAttribute("data-reduced-motion")).toBe("true");

      const activeCard = screen.getByTestId("branching-reader-active-scene");
      fireEvent.pointerMove(activeCard, { clientX: 200, clientY: 100 });
      expect(screen.getByTestId("branching-reader-depth-bg").style.transform).toBe("translate3d(0px, 0px, 0px)");
    } finally {
      Object.defineProperty(window, "matchMedia", { configurable: true, value: origMatchMedia });
    }

    cleanup();
    const fetch404 = vi.fn(async () => new Response(JSON.stringify({ message: "not found" }), { status: 404 }));
    render(
      <MemoryRouter initialEntries={["/read/branching/missing-id"]}>
        <Routes>
          <Route
            path="/read/branching/:graphId"
            element={<PublicBranchingWebtoonReader fetchImpl={fetch404 as never} storage={memoryStorage()} />}
          />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByTestId("public-branching-reader-not-found")).toBeTruthy();
  });

  it("오디오 ID가 프로토타입 키(toString 등)여도 안전하게 자막 폴백하고, 언마운트 시 복사 타이머를 정리한다", async () => {
    const graph: BranchingNarrativeGraph = {
      ...makeGraph(),
      nodes: makeGraph().nodes.map((node) =>
        node.id === "start"
          ? {
              ...node,
              hotspots: [
                {
                  id: "hs-proto",
                  xPct: 10,
                  yPct: 10,
                  wPct: 20,
                  hPct: 20,
                  action: "play-sfx",
                  sfxAudioId: "toString",
                  captionKo: "프로토타입 키 방어 확인",
                },
              ],
            }
          : node,
      ),
    };
    const audioCtorSpy = vi.fn();
    const origAudio = globalThis.Audio;
    globalThis.Audio = audioCtorSpy as unknown as typeof Audio;
    const clearTimeoutSpy = vi.spyOn(globalThis, "clearTimeout");

    try {
      const snapshot = makeSnapshot(graph, "proto-safe");
      const { unmount } = render(
        <MemoryRouter initialEntries={["/read/branching/proto-safe"]}>
          <Routes>
            <Route
              path="/read/branching/:graphId"
              element={<PublicBranchingWebtoonReader initialSnapshot={snapshot} storage={memoryStorage()} />}
            />
          </Routes>
        </MemoryRouter>,
      );

      fireEvent.click(screen.getByTestId("branching-reader-hotspot-hs-proto"));
      expect(audioCtorSpy).not.toHaveBeenCalled();
      expect(screen.getByTestId("branching-reader-status").textContent).toContain("자막으로 대신");

      // 복사 버튼 연속 클릭 및 언마운트 시 타이머 정리 확인
      fireEvent.click(screen.getByTestId("branching-reader-copy-share"));
      await waitFor(() => expect(screen.getByTestId("branching-reader-copy-share").textContent).toContain("링크 복사됨"));
      const beforeUnmountClears = clearTimeoutSpy.mock.calls.length;
      unmount();
      expect(clearTimeoutSpy.mock.calls.length).toBeGreaterThan(beforeUnmountClears);
    } finally {
      globalThis.Audio = origAudio;
    }
  });
});
