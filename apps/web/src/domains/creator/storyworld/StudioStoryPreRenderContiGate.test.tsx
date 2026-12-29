// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import {
  STORYWORLD_DEMO_PROJECT,
  analyzeStoryworldProject,
  type StoryworldProject,
} from "./studio-storyworld-causality";
import { StudioStoryPreRenderContiGate } from "./StudioStoryPreRenderContiGate";
import { StudioStoryworldLabPage } from "./StudioStoryworldLabPage";

const db = vi.hoisted(() => ({
  rows: new Map<string, string>(),
  kvGet: vi.fn(),
  kvSet: vi.fn(),
}));
vi.mock("../workspace/local-database-runtime", () => ({
  acquireStudioLocalDatabase: async () => db,
}));

function renderGate(options?: {
  readonly project?: StoryworldProject;
  readonly workId?: string | null;
  readonly remixSourceWorkId?: string | null;
  readonly checkerLens?: string;
  readonly canonScope?: string;
  readonly onOpenSettings?: (kind: "character" | "fact" | "scene", id: string) => void;
}) {
  const project = options?.project ?? STORYWORLD_DEMO_PROJECT;
  const result = analyzeStoryworldProject(project);
  return render(
    <MemoryRouter>
      <StudioStoryPreRenderContiGate
        canonScope={options?.canonScope ?? "season1-main-arc"}
        checkerLens={options?.checkerLens ?? "timeline-paradox-guard"}
        onOpenSettings={options?.onOpenSettings}
        project={project}
        remixSourceWorkId={options?.remixSourceWorkId ?? null}
        result={result}
        workId={options?.workId ?? null}
      />
    </MemoryRouter>,
  );
}

describe("StudioStoryPreRenderContiGate", () => {
  beforeEach(() => {
    useI18n.setState({ lang: "ko" });
    db.rows.clear();
    db.kvGet.mockReset().mockImplementation(async (ns: string, id: string) => db.rows.get(`${ns}:${id}`) ?? null);
    db.kvSet.mockReset().mockImplementation(async (ns: string, id: string, value: string) => {
      db.rows.set(`${ns}:${id}`, value);
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    useI18n.setState({ lang: "ko" });
  });

  it("장면 비트 선택 · 연속성 잠금 · 카메라 프리셋 · 6패스 분리 배지를 평가하고 /studio/canvas 와 /studio/bg3d 맥락 링크를 생성한다", () => {
    const onOpenSettings = vi.fn();
    renderGate({ workId: null, onOpenSettings });

    const gate = screen.getByTestId("storyworld-prerender-conti-gate");
    expect(within(gate).getByTestId("storyworld-prerender-multipass-badge").textContent).toContain("선화·배경 6패스 분리 준비됨");

    // 초기 씬(s10) → /studio/canvas, /studio/bg3d 쿼리 맥락 검증
    const canvasLink = within(gate).getByTestId("storyworld-prerender-jump-canvas");
    const bg3dLink = within(gate).getByTestId("storyworld-prerender-jump-bg3d");
    const initialCanvasUrl = new URL(canvasLink.getAttribute("href") ?? "", "https://toonstudio.cloud");
    const initialBg3dUrl = new URL(bg3dLink.getAttribute("href") ?? "", "https://toonstudio.cloud");

    expect(initialCanvasUrl.pathname).toBe("/studio/canvas");
    expect(initialCanvasUrl.searchParams.get("scene")).toBe("s10");
    expect(initialCanvasUrl.searchParams.get("framing")).toBe("bust");
    expect(initialCanvasUrl.searchParams.get("location")).toBe("memory-market");
    expect(initialCanvasUrl.searchParams.get("castLock")).toBe("1");
    expect(initialCanvasUrl.searchParams.get("locationLock")).toBe("1");
    expect(initialCanvasUrl.searchParams.get("multipass")).toBe("lt6");

    expect(initialBg3dUrl.pathname).toBe("/studio/bg3d");
    expect(initialBg3dUrl.searchParams.get("stage")).toBe("shot");
    expect(initialBg3dUrl.searchParams.get("scene")).toBe("s10");

    // 씬 s30(권리 미확인 에셋 + 인과 오류 2건 보유)로 전환하면 사전 점검 배지로 바뀐다
    fireEvent.click(within(gate).getByTestId("prerender-beat-btn-s30"));
    expect(within(gate).getByTestId("storyworld-prerender-multipass-badge").textContent).toContain("사전 점검 필요");
    expect(gate.textContent).toContain("권리 미확인 에셋 1건");
    expect(gate.textContent).toContain("장면 인과 오류 2건");

    // 카메라 프레이밍 프리셋 전환 (로우 앵글) + 출연 잠금 해제
    fireEvent.click(within(gate).getByTestId("prerender-framing-low-angle"));
    fireEvent.click(within(gate).getByTestId("prerender-cast-lock-haeun"));
    fireEvent.click(within(gate).getByTestId("prerender-multipass-toggle"));

    const updatedCanvasUrl = new URL(
      within(gate).getByTestId("storyworld-prerender-jump-canvas").getAttribute("href") ?? "",
      "https://toonstudio.cloud",
    );
    expect(updatedCanvasUrl.searchParams.get("scene")).toBe("s30");
    expect(updatedCanvasUrl.searchParams.get("framing")).toBe("low-angle");
    expect(updatedCanvasUrl.searchParams.get("location")).toBe("vault");
    expect(updatedCanvasUrl.searchParams.get("castLock")).toBe("0");
    expect(updatedCanvasUrl.searchParams.get("multipass")).toBe("combined");

    // 장면 설정 열기 콜백 확인
    fireEvent.click(within(gate).getByTestId("prerender-open-scene-settings"));
    expect(onOpenSettings).toHaveBeenCalledWith("scene", "s30");
  });

  it("작품 workId가 있을 때 정규 경로(/studio/work/:id/canvas, /studio/work/:id/bg3d)로 맥락을 전달한다", () => {
    renderGate({ workId: "work-42" });

    const canvasHref = screen.getByTestId("storyworld-prerender-jump-canvas").getAttribute("href") ?? "";
    const bg3dHref = screen.getByTestId("storyworld-prerender-jump-bg3d").getAttribute("href") ?? "";

    expect(canvasHref.startsWith("/studio/work/work-42/canvas?")).toBe(true);
    expect(bg3dHref.startsWith("/studio/work/work-42/bg3d?")).toBe(true);
  });

  it("빈 장면 프로젝트에서도 안전한 폴백 캔버스 이동 링크와 안내를 제공한다", () => {
    const emptyProject: StoryworldProject = {
      ...STORYWORLD_DEMO_PROJECT,
      scenes: [],
    };
    renderGate({ project: emptyProject });

    const gate = screen.getByTestId("storyworld-prerender-conti-gate");
    expect(gate.textContent).toContain("장면 비트를 먼저 등록하면");
    expect(within(gate).getByTestId("storyworld-prerender-jump-canvas").getAttribute("href")).toBe(
      "/studio/canvas?framing=bust",
    );
  });

  it("44px 터치 타깃, Calm Atelier 시맨틱 토큰, en 로케일 한글 무혼입 규약을 지킨다", () => {
    const englishProject: StoryworldProject = {
      ...STORYWORLD_DEMO_PROJECT,
      id: "en-project",
      title: "City of Memories",
      characters: [
        { id: "haeun", name: "Haeun", goal: "Find lost sibling", tags: ["lead"] },
      ],
      facts: [],
      setupContracts: [],
      motifs: [],
      scenes: [
        {
          id: "s10",
          title: "Rainy Market",
          description: "Opening reconnaissance in the neon alley.",
          order: 10,
          episodeNumber: 1,
          locationId: "memory-market",
          participantIds: ["haeun"],
          assets: [{ assetId: "market-bg", label: "Market BG", licenseStatus: "cleared" }],
        },
      ],
    };
    renderGate({ project: englishProject });
    const gate = screen.getByTestId("storyworld-prerender-conti-gate");

    for (const button of Array.from(gate.querySelectorAll("button, a"))) {
      expect(button.className).toContain("min-h-11");
    }

    act(() => {
      useI18n.setState({ lang: "en" });
    });
    expect(gate.textContent).not.toMatch(/[가-힣]/u);
    expect(gate.textContent).toContain("6-Pass Line/BG Separation Ready");

    const rawSource = readFileSync(
      resolve(process.cwd(), "apps/web/src/domains/creator/storyworld/StudioStoryPreRenderContiGate.tsx"),
      "utf8",
    );
    expect(rawSource).not.toMatch(/\b(?:bg|text|border)-(?:white|black|slate|violet|purple|amber|rose|emerald)\b/u);
    expect(rawSource).not.toMatch(/\b(?:transition-all|animate-pulse|hover:scale-|font-black)\b/u);
    expect(rawSource).not.toMatch(/LTX|GenToon|Plottr|Plotr|ABLER|Dashtoon|CSP4|<Sparkles/iu);
  });

  it("StudioStoryworldLabPage 안에서 연속성 렌즈·정사 범위 상태와 함께 렌더링된다", async () => {
    render(
      <MemoryRouter>
        <StudioStoryworldLabPage remixSourceWorkId={null} workId={null} />
      </MemoryRouter>,
    );

    const gate = await screen.findByTestId("storyworld-prerender-conti-gate", undefined, { timeout: 15_000 });
    fireEvent.click(screen.getByText("콘티 점검 기준"));
    fireEvent.click(screen.getByTestId("storyworld-rea-lens-dialogue-45char-pacing"));
    fireEvent.click(screen.getByTestId("storyworld-rea-scope-foreshadow-payoff-ledger"));

    const canvasHref = within(gate).getByTestId("storyworld-prerender-jump-canvas").getAttribute("href") ?? "";
    const url = new URL(canvasHref, "https://toonstudio.cloud");
    expect(url.pathname).toBe("/studio/canvas");
    expect(url.searchParams.get("lens")).toBe("dialogue-45char-pacing");
    expect(url.searchParams.get("scope")).toBe("foreshadow-payoff-ledger");
  });
});
