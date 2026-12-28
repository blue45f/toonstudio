// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CreateStartPage } from "@/domains/creator/CreateStartPage";
import { resolveStudioRouteRegistration, studioRoutePath } from "@/domains/creator/workspace/route-registry";
import { auditStudioRouteRegistry, canonicalStudioRoutePath } from "@/domains/creator/workspace/route-links";
import * as studioExport from "../export/studio-export";
import { EasyComicSavedWorkspace, EasyComicStudioPage } from "./EasyComicStudioPage";
import { createEasyComicLibraryController } from "./easy-comic-project-controller";
import type { EasyComicLibraryStorage } from "./easy-comic-project-library";

const serverText = vi.hoisted(() => ({ complete: vi.fn() }));
vi.mock("../workspace/server-ai-client", async (importOriginal) => ({
  ...await importOriginal<typeof import("../workspace/server-ai-client")>(),
  completeStudioServerText: serverText.complete,
}));

let testStorage: EasyComicLibraryStorage;
beforeEach(() => {
  serverText.complete.mockReset();
  const data = new Map<string, string>();
  testStorage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => { data.set(key, value); } };
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const openCut = (cut = 1) =>
  fireEvent.click(within(screen.getByTestId(`easy-comic-panel-${cut}`)).getByRole("button", { name: `${cut}번 컷 선택` }));
const chooseTool = (name: "대사" | "인물" | "배경" | "효과" | "점검") =>
  fireEvent.click(within(screen.getByRole("group", { name: "고칠 것" })).getByRole("button", { name }));
const openMenu = (trigger: string, item: string) => {
  fireEvent.keyDown(screen.getByRole("button", { name: trigger }), { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitem", { name: item }));
};
const closeSheet = () => fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "닫기" }));

describe("EasyComicStudioPage (쉬운 웹툰 제작실)", async () => {
  it("기본 4컷 예시를 띄우고 한 줄 스토리로 6컷 세로 웹툰을 즉시 조립한다", async () => {
    render(
      <MemoryRouter initialEntries={["/studio/easy-comic"]}>
        <EasyComicStudioPage storage={testStorage} />
      </MemoryRouter>,
    );
    await screen.findByTestId("easy-comic-panel-1");

    expect(screen.getByRole("heading", { level: 1, name: "쉬운 만화" })).toBeTruthy();
    expect(screen.getByTestId("easy-comic-panel-1")).toBeTruthy();
    expect(screen.getByTestId("easy-comic-panel-4")).toBeTruthy();

    // 첫 화면에는 이야기 칸과 만들기만 있고, 고치는 판은 컷을 눌러야 나온다.
    expect(screen.queryByTestId("easy-comic-inspector")).toBeNull();
    fireEvent.click(screen.getByTestId("easy-comic-style-btn"));
    fireEvent.click(screen.getByTestId("easy-comic-format-vertical-scroll"));
    fireEvent.click(screen.getByRole("button", { name: "로맨스" }));
    expect(screen.getByRole("button", { name: "로맨스" }).getAttribute("aria-pressed")).toBe("true");
    closeSheet();
    expect(screen.getByTestId("easy-comic-canvas").getAttribute("data-preview-mode")).toBe("vertical");

    const premiseInput = screen.getByLabelText("한 줄 이야기 입력") as HTMLInputElement;
    fireEvent.change(premiseInput, { target: { value: "노을 진 옥상에서 비밀 편지를 발견한 날" } });
    fireEvent.click(screen.getByTestId("easy-comic-assemble-btn"));

    expect(screen.getByTestId("easy-comic-panel-6")).toBeTruthy();
    expect(screen.getByTestId("easy-comic-status").textContent).toContain("6컷을 자동으로 완성했어요");
  });

  it("warns on overflowing dialogue and blocks visual exports without blocking JSON", async () => {
    const downloadSpy = vi.spyOn(studioExport, "downloadBlob").mockImplementation(() => undefined);
    render(
      <MemoryRouter initialEntries={["/studio/easy-comic"]}>
        <EasyComicStudioPage storage={testStorage} />
      </MemoryRouter>,
    );
    await screen.findByTestId("easy-comic-panel-1");
    openCut();
    const dialogue = screen.getByLabelText("선택한 컷 대사 입력") as HTMLTextAreaElement;
    const text = Array.from({ length: 12 }, (_, index) => `줄${index + 1}`).join("\n");
    fireEvent.change(dialogue, { target: { value: text } });
    expect(dialogue.value).toBe(text);
    expect(screen.getByTestId("easy-comic-dialogue-overflow-1")).toBeTruthy();
    openMenu("더보기", "내보내기");
    expect(await screen.findByTestId("easy-comic-export-dialogue-overflow")).toBeTruthy();
    expect((screen.getByRole("button", { name: "PNG 저장" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "PDF 저장" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "그룹 보드" }) as HTMLButtonElement).disabled).toBe(true);
    const motionLink = screen.getByTestId("easy-comic-open-motion-link");
    expect(motionLink.getAttribute("aria-disabled")).toBe("true");
    const seedKey = "toonstudio:pending-motion-timeline-seed";
    const previousSeed = window.sessionStorage.getItem(seedKey);
    try {
      window.sessionStorage.setItem(seedKey, "existing synthetic seed");
      fireEvent.click(motionLink);
      expect(window.sessionStorage.getItem(seedKey)).toBe("existing synthetic seed");
      expect(screen.getByTestId("easy-comic-export-dialogue-overflow")).toBeTruthy();
      expect(downloadSpy).not.toHaveBeenCalled();
      const json = screen.getByRole("button", { name: "JSON 저장" }) as HTMLButtonElement;
      expect(json.disabled).toBe(false);
      fireEvent.click(json);
      await waitFor(() => expect(downloadSpy).toHaveBeenCalledTimes(1));
    } finally {
      if (previousSeed === null) window.sessionStorage.removeItem(seedKey);
      else window.sessionStorage.setItem(seedKey, previousSeed);
    }
  });

  it("대사 감정 자동 연출, 화자 전환, 컷 추가·삭제, 전 컷 캐릭터 외형 변경과 JSON 저장이 동작한다", async () => {
    const downloadSpy = vi.spyOn(studioExport, "downloadBlob").mockImplementation(() => undefined);

    render(
      <MemoryRouter initialEntries={["/studio/easy-comic"]}>
        <EasyComicStudioPage storage={testStorage} />
      </MemoryRouter>,
    );
    await screen.findByTestId("easy-comic-panel-1");

    // 2번 컷 선택 후 충격 대사 입력 -> 자동 감정 연출 적용
    fireEvent.click(within(screen.getByTestId("easy-comic-panel-2")).getByRole("button", { name: "2번 컷 선택" }));
    const dialogue = screen.getByLabelText("선택한 컷 대사 입력") as HTMLTextAreaElement;
    fireEvent.change(dialogue, { target: { value: "뭐?! 진짜?! 말도 안 돼!" } });
    fireEvent.click(screen.getByTestId("easy-comic-apply-emotion-btn"));

    expect(screen.getByTestId("easy-comic-status").textContent).toContain("깜짝 반전");
    expect(screen.getByTestId("easy-comic-bgm-badge").textContent).toContain("긴박한 신스 브라스");

    // 화자 위치 변경 -> 자석 꼬리 안내 유지
    fireEvent.click(screen.getByRole("button", { name: "오른쪽 인물" }));
    expect(screen.getByTestId("easy-comic-magnetic-tail-guide")).toBeTruthy();

    // 실시간 장면 효과(VFX) 프리셋 및 강도 슬라이더 반영
    chooseTool("효과");
    fireEvent.click(screen.getByTestId("easy-comic-vfx-sakura-petals"));
    const selectedPanelEl = screen.getByTestId("easy-comic-panel-2");
    expect(selectedPanelEl.getAttribute("data-vfx-id")).toBe("sakura-petals");
    fireEvent.change(screen.getByTestId("easy-comic-vfx-intensity-slider"), { target: { value: "85" } });
    expect(selectedPanelEl.getAttribute("data-vfx-intensity")).toBe("85");
    expect(screen.getByTestId("easy-comic-panel-vfx-badge-2").textContent).toContain("벚꽃 흩날림 85%");
    const previewImg = within(selectedPanelEl).getByRole("img");
    expect(decodeURIComponent(previewImg.getAttribute("src") ?? "")).toContain('data-vfx-id="sakura-petals"');

    // 컷 추가 후 삭제
    fireEvent.click(screen.getByRole("button", { name: "컷 추가" }));
    expect(screen.getByTestId("easy-comic-panel-5")).toBeTruthy();
    openMenu("컷 더보기", "선택한 컷 삭제");
    expect(screen.queryByTestId("easy-comic-panel-5")).toBeNull();

    // 캐릭터 외형 커스터마이징
    chooseTool("인물");
    const customizer = screen.getByTestId("easy-comic-character-customizer");
    fireEvent.click(within(customizer).getByText("캐릭터 외형 맞춤 (전 컷 일관 유지)"));
    fireEvent.click(within(customizer).getByRole("button", { name: "머리색 버건디" }));
    expect(screen.getByTestId("easy-comic-status").textContent).toContain("모든 컷에 똑같이 반영");

    // JSON 저장 및 예고편/프로 에디터 링크 확인 + 실제 프로 에디터 핸드오프 클릭 크래시 없음 검증
    openMenu("더보기", "내보내기");
    fireEvent.click(await screen.findByRole("button", { name: "JSON 저장" }));
    expect(downloadSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("link", { name: "예고편" }).getAttribute("href")).toMatch(/^\/showcase\/promo\?/u);
    const proLink = screen.getByRole("link", { name: "직접 그리기" });
    expect(proLink.getAttribute("href")).toMatch(/^\/studio\/new\?/u);
    fireEvent.click(proLink);
    const stagedRaw = window.sessionStorage.getItem("toonstudio.easy-comic.pending-handoff.v1");
    expect(stagedRaw).toBeTruthy();
    const staged = JSON.parse(stagedRaw!) as { cutCount: number; dialogueCount: number; panels: unknown[]; scriptText: string };
    expect(staged.cutCount).toBe(4);
    expect(staged.dialogueCount).toBeGreaterThan(0);
    expect(staged.panels).toHaveLength(4);
    expect(staged.scriptText).toContain("[컷 2 -");

    const motionLink = screen.getByTestId("easy-comic-open-motion-link");
    expect(motionLink.getAttribute("href")).toBe("/studio/motion-webtoon");
    fireEvent.click(motionLink);
    const motionSeedRaw = window.sessionStorage.getItem("toonstudio:pending-motion-timeline-seed");
    expect(motionSeedRaw).toBeTruthy();
    const motionSeed = JSON.parse(motionSeedRaw!) as {
      episode: { cuts: Array<{ imageUrl: string }> };
    };
    expect(motionSeed.episode.cuts).toHaveLength(4);
    expect(motionSeed.episode.cuts[0]?.imageUrl).toContain("data:image/svg+xml");
  });

  it("/studio/easy-comic 경로가 스튜디오 레지스트리에 정식으로 등록되고 /create의 도구를 펼치면 입구 카드와 연결된다", async () => {
    expect(auditStudioRouteRegistry()).toEqual([]);
    expect(studioRoutePath("easy-comic")).toBe("/studio/easy-comic");
    expect(resolveStudioRouteRegistration("/studio/easy-comic")?.id).toBe("easy-comic");
    expect(canonicalStudioRoutePath("/studio/easy-comic/")).toBe("/studio/easy-comic");

    render(
      <MemoryRouter initialEntries={["/create"]}>
        <CreateStartPage />
      </MemoryRouter>,
    );
    expect(screen.queryByTestId("create-start-easy-comic-cta")).toBeNull();
    const toolbox = screen.getByTestId<HTMLDetailsElement>("create-start-toolbox");
    const summary = toolbox.querySelector("summary");
    if (!summary) throw new Error("시작 도구 펼치기가 없습니다.");
    expect(toolbox.open).toBe(false);
    fireEvent.click(summary);
    expect(toolbox.open).toBe(true);
    fireEvent(toolbox, new Event("toggle"));
    const cta = await screen.findByRole("link", { name: "쉬운 웹툰" });
    expect(cta.getAttribute("data-testid")).toBe("create-start-easy-comic-cta");
    expect(cta.getAttribute("href")).toBe("/studio/easy-comic");
  });

  it("컷 가독성 사전 점검 서랍에서 말풍선 얼굴 겹침을 감지하고 원클릭 자동 다듬기로 해소한다", async () => {
    render(
      <MemoryRouter initialEntries={["/studio/easy-comic"]}>
        <EasyComicStudioPage storage={testStorage} />
      </MemoryRouter>,
    );
    await screen.findByTestId("easy-comic-panel-1");

    openCut(3);
    chooseTool("점검");
    const drawer = screen.getByTestId("easy-comic-readability-drawer") as HTMLDetailsElement;
    expect(drawer.open).toBe(false);

    // 클로즈업(3번 컷)은 기본 상태에서 통과하며, 말풍선을 아래로 여러 번 내리면 얼굴 영역과 겹침을 감지한다
    expect(screen.getByTestId("easy-comic-readability-badge").textContent).toBe("이슈 0건 · 통과");

    const downBtn = screen.getByRole("button", { name: "말풍선 아래로 이동" });
    for (let step = 0; step < 10; step += 1) {
      fireEvent.click(downBtn);
    }

    expect(screen.getByTestId("easy-comic-readability-badge").textContent).toMatch(/이슈 [1-9]\d*건/u);

    fireEvent.click(drawer.querySelector("summary")!);
    expect(screen.getByTestId("easy-comic-readability-issues").textContent).toContain("말풍선이 인물 얼굴을 가림");
    expect(screen.getByTestId("easy-comic-readability-ai-notice").textContent).toContain("/studio/ai-lab");

    fireEvent.click(screen.getByTestId("easy-comic-readability-autofix-btn"));
    expect(screen.getByTestId("easy-comic-readability-badge").textContent).toBe("이슈 0건 · 통과");
    expect(screen.getByTestId("easy-comic-status").textContent).toContain("3번 컷 말풍선 위치를 다듬었어요");
  });

  it("세로 2분할, 출연진 회차 간 캐논 고정이 동작한다", async () => {
    window.localStorage.clear();
    render(
      <MemoryRouter initialEntries={["/studio/easy-comic"]}>
        <EasyComicStudioPage storage={testStorage} />
      </MemoryRouter>,
    );
    await screen.findByTestId("easy-comic-panel-1");

    // 1. 세로 2분할
    openCut();
    openMenu("컷 더보기", "세로로 나누기");
    expect(screen.getByTestId("easy-comic-panel-5")).toBeTruthy();
    expect(screen.getByTestId("easy-comic-status").textContent).toContain("세로 스크롤 2컷으로 나눴어요");

    // 2. 출연진 외형 고정 저장 -> CharacterCanonSheet 기록
    chooseTool("인물");
    const customizer = screen.getByTestId("easy-comic-character-customizer");
    fireEvent.click(within(customizer).getByText("캐릭터 외형 맞춤 (전 컷 일관 유지)"));
    fireEvent.click(screen.getByTestId("easy-comic-save-cast-canon-btn"));
    expect(screen.getByTestId("easy-comic-status").textContent).toContain("캐논 시트에 고정했어요");
    expect(window.localStorage.getItem("toonspectrum:studio-character-canon:v1")).toContain("하늘");
  });

  it("대사 번역은 서버가 돌려준 번역문으로만 바꾸고 실행 취소로 원문을 되돌린다", async () => {
    serverText.complete.mockResolvedValueOnce({ ok: true, data: {
      content: '[{"id":"line-1","text":"It was a really good day."}]', provider: "groq", model: "test", requestId: "r1",
    } });
    render(<MemoryRouter initialEntries={["/studio/easy-comic"]}><EasyComicStudioPage storage={testStorage} /></MemoryRouter>);
    await screen.findByTestId("easy-comic-panel-1");
    openCut();
    const dialogue = screen.getByLabelText<HTMLTextAreaElement>("선택한 컷 대사 입력");
    fireEvent.change(dialogue, { target: { value: "진짜 좋은 하루였어." } });

    fireEvent.click(screen.getByTestId("easy-comic-localize-bubble-btn"));
    await waitFor(() => expect(dialogue.value).toBe("It was a really good day."));
    expect(screen.getByTestId("easy-comic-translate-status").textContent).toContain("1번 컷 대사를 영어로 바꿨어요");
    fireEvent.click(screen.getByRole("button", { name: "실행 취소" }));
    expect(dialogue.value).toBe("진짜 좋은 하루였어.");

    // 번역하지 못하면 미리 적어 둔 문장이나 "[EN]" 꼬리표로 덮어쓰지 않는다.
    serverText.complete.mockResolvedValueOnce({ ok: false, code: "http_error", error: "AI가 답하지 않았어요." });
    fireEvent.click(screen.getByTestId("easy-comic-localize-bubble-btn"));
    await screen.findByText("AI가 답하지 않았어요.");
    expect(dialogue.value).toBe("진짜 좋은 하루였어.");
  });

  it("번역하는 동안 고친 대사는 늦게 온 번역문이 덮어쓰지 않는다", async () => {
    let finish: (value: unknown) => void = () => undefined;
    serverText.complete.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    render(<MemoryRouter initialEntries={["/studio/easy-comic"]}><EasyComicStudioPage storage={testStorage} /></MemoryRouter>);
    await screen.findByTestId("easy-comic-panel-1");
    openCut();
    const dialogue = screen.getByLabelText<HTMLTextAreaElement>("선택한 컷 대사 입력");
    fireEvent.change(dialogue, { target: { value: "처음 대사" } });
    fireEvent.click(screen.getByTestId("easy-comic-localize-bubble-btn"));
    await waitFor(() => expect(serverText.complete).toHaveBeenCalledTimes(1));
    fireEvent.change(dialogue, { target: { value: "고친 대사" } });
    finish({ ok: true, data: { content: '[{"id":"line-1","text":"First line"}]', provider: "groq", model: "test", requestId: "r2" } });
    await waitFor(() => expect(screen.getByTestId("easy-comic-translate-status").textContent).toContain("넣지 않았어요"));
    expect(dialogue.value).toBe("고친 대사");
  });

  it("편집기가 변경을 받지 않으면 번역문을 넣었다고 말하지 않는다", async () => {
    serverText.complete.mockResolvedValueOnce({ ok: true, data: { content: '[{"id":"line-1","text":"First line"}]', provider: "groq", model: "test", requestId: "r3" } });
    const controller = createEasyComicLibraryController({ actorId: null, storage: testStorage, isCurrent: () => true });
    render(<MemoryRouter><EasyComicSavedWorkspace controller={{ ...controller, editProject: () => undefined }} /></MemoryRouter>);
    await screen.findByTestId("easy-comic-panel-1");
    openCut();
    const before = screen.getByLabelText<HTMLTextAreaElement>("선택한 컷 대사 입력").value;
    fireEvent.click(screen.getByTestId("easy-comic-localize-bubble-btn"));
    await waitFor(() => expect(screen.getByTestId("easy-comic-translate-status").textContent).toContain("넣지 않았어요"));
    expect(screen.getByLabelText<HTMLTextAreaElement>("선택한 컷 대사 입력").value).toBe(before);
  });

  it("제목·폴더를 저장하고 다시 열었을 때 원고와 실행 취소 동작을 보존한다", async () => {
    const rendered = render(<MemoryRouter><EasyComicStudioPage storage={testStorage} /></MemoryRouter>);
    await screen.findByTestId("easy-comic-panel-1");
    openMenu("더보기", "작품 보관함");
    fireEvent.change(await screen.findByLabelText("작품 제목"), { target: { value: "복원할 이야기" } });
    fireEvent.change(screen.getByLabelText("보관 폴더"), { target: { value: "수업 작품" } });
    closeSheet();
    fireEvent.click(screen.getByRole("button", { name: "실행 취소" }));
    openMenu("더보기", "작품 보관함");
    expect((await screen.findByLabelText<HTMLInputElement>("보관 폴더")).value).toBe("");
    closeSheet();
    fireEvent.click(screen.getByRole("button", { name: "다시 실행" }));
    openCut();
    fireEvent.change(screen.getByLabelText("선택한 컷 대사 입력"), { target: { value: "다시 열어도 남는 대사" } });
    openMenu("더보기", "작품 보관함");
    fireEvent.click(await screen.findByRole("button", { name: "지금 저장" }));
    await waitFor(() => expect(screen.getByTestId("easy-comic-save-status").textContent).toBe("이 기기에 저장됨"));
    rendered.unmount();
    render(<MemoryRouter><EasyComicStudioPage storage={testStorage} /></MemoryRouter>);
    await screen.findByTestId("easy-comic-panel-1");
    openCut();
    expect(screen.getByLabelText<HTMLTextAreaElement>("선택한 컷 대사 입력").value).toBe("다시 열어도 남는 대사");
    openMenu("더보기", "작품 보관함");
    expect((await screen.findByLabelText<HTMLInputElement>("작품 제목")).value).toBe("복원할 이야기");
    expect(screen.getByLabelText<HTMLInputElement>("보관 폴더").value).toBe("수업 작품");
  });
});
