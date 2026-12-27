// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { PublicBranchingSnapshot } from "../branching-cuttoon/branching-cloud-client";
import { InteractivePictureBookReader } from "./InteractivePictureBookReader";

function sampleSnapshot(): PublicBranchingSnapshot {
  return {
    graphId: "forest-door",
    title: "숲속 작은 문",
    revision: 1,
    graphVersion: "bt1-sample",
    visibility: "public",
    updatedAt: "2026-12-28T00:00:00.000Z",
    graph: {
      title: "숲속 작은 문",
      startNodeId: "page-1",
      cuts: [
        { id: "c1", caption: "조용한 숲길 끝에 작은 문이 보여요." },
        { id: "c2", caption: "문틈으로 노란 불빛이 비쳐요." },
      ],
      nodes: [
        {
          id: "page-1",
          kind: "start",
          title: "첫 번째 펼침면",
          cutIds: ["c1", "c2"],
          choices: [{ id: "go-2", label: "문을 열고 들어가기", targetNodeId: "page-2" }],
          pictureBook: {
            spreadMode: "spread",
            narrationAudioId: "narr-1",
            hotspots: [
              {
                id: "hs-bell",
                xPct: 20,
                yPct: 30,
                wPct: 25,
                hPct: 25,
                action: "play-sfx",
                sfxAudioId: "bell",
                captionKo: "작은 종이 딸랑거려요.",
              },
              {
                id: "hs-jump",
                xPct: 55,
                yPct: 30,
                wPct: 25,
                hPct: 25,
                action: "goto-node",
                targetNodeId: "page-2",
                captionKo: "문을 눌러 다락방으로 이동해요.",
              },
            ],
          },
        },
        {
          id: "page-2",
          kind: "ending",
          title: "따뜻한 다락방",
          cutIds: [],
          summary: "차를 마시며 이야기를 마쳐요.",
          choices: [],
          pictureBook: { spreadMode: "single", hotspots: [] },
        },
      ],
    },
  };
}

function renderWithRoute(element: React.ReactElement, path = "/read/picture-book/forest-door") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/read/picture-book/:graphId" element={element} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("InteractivePictureBookReader", () => {
  it("비인증(credentials: omit) 공개 GET으로 그림책을 불러오고 핫스팟 자막·단면 전환·음소거·포커스 이동을 동작시킨다", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(sampleSnapshot()), { status: 200 }));
    const playMock = vi.fn(async () => undefined);
    const pauseMock = vi.fn();
    vi.stubGlobal(
      "Audio",
      vi.fn().mockImplementation(function MockAudio() {
        return { play: playMock, pause: pauseMock };
      }),
    );

    renderWithRoute(<InteractivePictureBookReader fetchImpl={fetchMock as unknown as typeof fetch} audioUrlById={{ bell: "https://cdn.example.com/bell.mp3" }} />);

    await waitFor(() => expect(screen.getByRole("heading", { name: "첫 번째 펼침면" })).toBeTruthy());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.credentials).toBe("omit");

    // 초기 진입 시 오디오 자동 재생이 발생하지 않는다.
    expect(playMock).not.toHaveBeenCalled();

    // 단면/펼침면 전환
    fireEvent.click(screen.getByTestId("reader-view-mode-toggle"));
    expect(screen.getByRole("region", { name: "그림책 페이지" }).getAttribute("data-view-mode")).toBe("single");

    // 첫 탭 이후 효과음 핫스팟 재생 + 자막 노출
    fireEvent.click(screen.getByTestId("reader-hotspot-hs-bell"));
    expect(screen.getByTestId("reader-caption-bar").textContent).toContain("작은 종이 딸랑거려요.");
    expect(playMock).toHaveBeenCalledTimes(1);

    // 음소거 토글 상시 노출
    fireEvent.click(screen.getByTestId("reader-mute-toggle"));
    expect(screen.getByTestId("reader-mute-toggle").getAttribute("aria-pressed")).toBe("true");
    expect(pauseMock).toHaveBeenCalled();

    // 핫스팟으로 다음 페이지 이동 → 키보드 포커스가 새 제목으로 이동
    fireEvent.click(screen.getByTestId("reader-hotspot-hs-jump"));
    const nextHeading = await screen.findByRole("heading", { name: "따뜻한 다락방" });
    expect(document.activeElement).toBe(nextHeading);
    expect(screen.getByText("이야기의 마지막 페이지에 도착했어요.")).toBeTruthy();

    // 키보드 ArrowLeft로 이전 페이지 복귀
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(await screen.findByRole("heading", { name: "첫 번째 펼침면" })).toBeTruthy();
  });

  it("404 응답 시 비공개/미존재 안내를 표시한다", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({}), { status: 404 }));
    renderWithRoute(<InteractivePictureBookReader fetchImpl={fetchMock as unknown as typeof fetch} />, "/read/picture-book/missing");
    expect(await screen.findByRole("heading", { name: "공개된 그림책을 찾지 못했어요" })).toBeTruthy();
  });

  it("prefers-reduced-motion 설정을 감지해 데이터 속성에 반영하고 연결되지 않은 오디오는 자막으로 대신 안내한다", async () => {
    vi.stubGlobal("matchMedia", () => ({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    renderWithRoute(<InteractivePictureBookReader initialSnapshot={sampleSnapshot()} />);
    const root = screen.getByTestId("interactive-picture-book-reader");
    expect(root.getAttribute("data-reduced-motion")).toBe("true");

    fireEvent.click(screen.getByTestId("reader-hotspot-hs-bell"));
    expect(screen.getByTestId("reader-caption-bar").textContent).toContain("작은 종이 딸랑거려요.");
    expect(screen.getByTestId("reader-caption-bar").textContent).toContain("연결된 오디오 파일이 없어 자막으로 대신 보여드려요.");
  });
});
