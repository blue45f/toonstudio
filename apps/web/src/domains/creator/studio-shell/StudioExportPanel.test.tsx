// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SessionContext } from "@/domains/auth/public/session/auth-session-store";
import { useI18n } from "@/shared/lib/i18n";

import * as commercialPreflight from "../export/studio-commercial-preflight-gate";
import { studioAutosaveKey, writeStudioLifecycleAutosave } from "../studio-autosave";
import { createStudioProjectDocument } from "../project/project-document-store";
import { createStudioProject } from "../project/project-library-store";
import * as manuscriptFacts from "./studio-manuscript-export-facts";
import { extractPagePreflightDetails } from "./studio-manuscript-preflight-targets";
import { StudioExportPanel } from "./StudioExportPanel";

/** 이름이 같은 접기를 실제로 눌러 연다. 접혀 있던 것만 센다. */
function openFold(name: string): HTMLDetailsElement {
  const fold = Array.from(document.querySelectorAll<HTMLDetailsElement>("details[data-site-disclosure]"))
    .find((item) => item.querySelector("summary strong")?.textContent === name);
  if (!fold) throw new Error(`접기 없음: ${name}`);
  expect(fold.open).toBe(false);
  fireEvent.click(fold.querySelector("summary")!);
  expect(fold.open).toBe(true);
  return fold;
}

function renderGuestPanel(projectId: string) {
  return render(
    <SessionContext.Provider value={{ data: null, ready: true, status: "unauthenticated", update: async () => null }}>
      <MemoryRouter>
        <StudioExportPanel projectId={projectId} locale="ko" />
      </MemoryRouter>
    </SessionContext.Provider>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("StudioExportPanel", () => {
  it("출력 배치도에는 원고 안에 보이는 컷의 좌표만 남긴다", () => {
    const frame = { type: "frame", x: 12, y: 18, width: 132, height: 84 };
    const elements = [
      { ...frame, id: "visible", name: "보관 원고 제목", x: -9, y: -22 },
      { ...frame, id: "hidden", hidden: true },
      { ...frame, id: "covered", groupId: "draft" },
      { ...frame, id: "outside", y: 1500 },
      { ...frame, id: "clipped", x: 702, y: 809 },
      { ...frame, id: "text", type: "text", text: "옮기지 않을 문장" },
    ];
    const page = { groups: [{ id: "draft", hidden: true }], elements };
    const { cutBounds } = extractPagePreflightDetails(page, 1, "page", "첫 장", 720, 812);
    expect(cutBounds).toEqual([
      { x: 0, y: 0, width: 123, height: 62 },
      { x: 702, y: 809, width: 18, height: 3 },
    ]);
    expect(elements[0]?.x).toBe(-9);
    expect(extractPagePreflightDetails({}, 2, "page", "빈 장", 720, 812).cutBounds).toEqual([]);
  });

  it("출력 단계는 검사나 파일 생성을 실행하지 않고 해당 조작으로만 이동한다", () => {
    renderGuestPanel("export-guide");
    const next = screen.getByRole("navigation", { name: "다음 화 준비" });
    expect(openFold("다음 화").contains(next)).toBe(true);
    expect(Array.from(next.querySelectorAll("a"), (link) => link.getAttribute("href"))).toEqual([
      "/studio/p/export-guide/story?view=episodes", "/production",
    ]);
    const clips = openFold("영상·표지");
    expect(clips.contains(screen.getByText("공유용 이미지와 단행본 표지 만들기"))).toBe(true);
    expect(clips.contains(screen.getByText("30초 컷츠와 웹용 영상 만들기"))).toBe(true);
    expect(screen.getByRole("figure", { name: "출력 예시" })).toBeTruthy();
    openFold("연재 규격과 순서");
    for (const name of ["① 올릴 곳 선택", "② 현재 상태 검사", "③ 편집기에서 파일 저장"]) {
      const step = screen.getByRole("button", { name });
      fireEvent.click(step);
      expect(step.getAttribute("aria-controls")).toBe(document.activeElement?.id);
    }
    expect(screen.getByTestId("studio-export-commercial-gate-summary").closest("details")?.open).toBe(true);
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByTestId("studio-export-nextgen-hub").compareDocumentPosition(
      screen.getByTestId("studio-export-finalize-link"),
    ) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  });

  it("필수 목적·형식 선택을 먼저 보여 주고 해상도·DPI 등 고급 설정은 기본으로 접어 둔다", () => {
    renderGuestPanel("proj-export-1");

    expect(
      screen.getByRole("heading", {
        name: "어디에 올리나요",
      }),
    ).toBeTruthy();

    expect(screen.getByTestId("studio-export-preset-summary").textContent).toContain("자동 맞춤 적용됨");
    expect(screen.getByTestId("studio-export-commercial-gate-summary").textContent).toContain("사용한 소재 상업");

    const advanced = screen.getByTestId("studio-export-advanced-settings").closest("details");
    expect(advanced?.open).toBe(false);
    expect(openFold("세부 설정")).toBe(advanced);
    expect(openFold("파일 형식").querySelector("summary")?.textContent).toContain("PNG");

    expect(openFold("점검").contains(screen.getByRole("button", { name: "현재 상태 검사" }))).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "현재 상태 검사" }));
    expect(screen.getByRole("status").textContent).toContain("출고 전 점검을 마치고 결과를 저장했어요");

    const finalizeLink = screen.getByRole("link", { name: /편집기에서 최종 출력/u });
    expect(finalizeLink.getAttribute("href")).toBe("/studio/work/proj-export-1/publish");
  });

  it("완전한 백업을 선택하면 개인 검사로 바뀌고 게시 목적을 다시 고르면 상업 권리를 검사한다", () => {
    const gate = vi.spyOn(commercialPreflight, "runCommercialPreflightGate");
    renderGuestPanel("archive-rights");
    const summary = screen.getByTestId("studio-export-commercial-gate-summary");
    expect(gate.mock.lastCall?.[0].exportMode).toBe("commercial");
    fireEvent.click(screen.getByRole("button", { name: /완전한 백업/u }));
    expect(gate.mock.lastCall?.[0].exportMode).toBe("personal-preview");
    expect(summary.textContent).toContain("상업 이용 권리는 별도로 확인");
    fireEvent.click(screen.getByRole("button", { name: /웹툰 플랫폼/u }));
    expect(gate.mock.lastCall?.[0].exportMode).toBe("commercial");
    expect(summary.textContent).toContain("사용한 소재 상업");
  });

  it("로컬 원고가 있는 프로젝트는 실제 원고 크기로 규격 불일치를 잡아내고 비로그인 로컬 편집기와 공개 게시 동선을 분리한다", () => {
    createStudioProject(window.localStorage, {
      id: "proj-local-1",
      title: "내 첫 웹툰",
      kind: "webtoon",
    });
    createStudioProjectDocument(window.localStorage, "proj-local-1", {
      id: "doc-local-1",
      title: "1화 원고",
      kind: "webtoon",
      width: 1080,
      height: 8000,
    });

    renderGuestPanel("proj-local-1");

    // 실제 로컬 원고 크기(1080×8000)가 초기 점검 대상으로 반영된다.
    const summary = screen.getByTestId("studio-export-preset-summary");
    expect(summary.textContent).toContain("1080 × 8000 px");
    expect(summary.textContent).toContain("현재 원고 크기 기준");
    // 더미 38,400px 높이를 권장 규격으로 오표기하지 않고 플랫폼 권장 폭·분할 상한만 안내한다.
    expect(summary.textContent).not.toContain("38400");
    expect(summary.textContent).toContain("플랫폼 권장 폭 800px");
    expect(screen.getByTestId("studio-export-reset-recommended").className).toContain("min-h-11");

    // 웹툰 플랫폼(800px 고정 폭) 점검 시 실제 원고 폭 차이를 잡아낸다.
    fireEvent.click(screen.getByRole("button", { name: "현재 상태 검사" }));
    expect(screen.getByText(/꼭 고칠 항목 1건/u)).toBeTruthy();
    // 접어도 차단 신호와 고치기가 남는다. 접기 밖에 있는 저장 알림도 그대로다.
    const signal = screen.getByTestId("studio-export-signal");
    expect(signal.dataset.grade).toBe("blocked");
    expect(signal.textContent).toContain("차단 1");
    const checks = signal.closest("details");
    expect(checks?.open).toBe(false);
    expect(signal.closest("summary")?.textContent).toContain("고치기");
    expect(screen.getByRole("status").closest("details")).toBeNull();

    // 원클릭 권장값 복원 후 재검사하면 통과한다.
    fireEvent.click(screen.getByTestId("studio-export-reset-recommended"));
    expect(screen.getByTestId("studio-export-preset-summary").textContent).toContain("자동 맞춤 적용됨");
    fireEvent.click(screen.getByRole("button", { name: "현재 상태 검사" }));
    expect(screen.getByText(/꼭 고칠 항목 0건/u)).toBeTruthy();
    expect(signal.textContent).toContain("차단 0");
    expect(signal.closest("summary")?.textContent).not.toContain("고치기");

    // 비로그인 로컬 편집기 저장과 커뮤니티 공개 게시 링크가 명확히 분리된다.
    const finalizeLink = screen.getByTestId("studio-export-finalize-link");
    expect(finalizeLink.getAttribute("href")).toContain("/studio/p/proj-local-1/d/doc-local-1");
    expect(finalizeLink.getAttribute("href")).toContain("exportPanel=1");
    const communityLink = screen.getByTestId("studio-export-community-publish");
    expect(communityLink.getAttribute("href")).toBe("/studio/publish");
  });

  it("저장된 원고 페이지 스냅샷이 있으면 실제 캔버스 해상도·선택 순서·플랫폼 추천치·용량 추정치를 분리하고 편집기 핸드오프 URL에 정확히 전달한다", async () => {
    createStudioProject(window.localStorage, {
      id: "proj-pages-1",
      title: "다중 페이지 웹툰",
      kind: "webtoon",
    });
    createStudioProjectDocument(window.localStorage, "proj-pages-1", {
      id: "doc-pages-1",
      title: "1화",
      kind: "webtoon",
      width: 1080,
      height: 8000,
    });
    const pagesList = [
      {
        id: "p-1", name: "오프닝", canvasH: 1280,
        elements: [{ id: "opening-cut", type: "frame", x: 16, y: 16, width: 680, height: 640, fill: "#fff", stroke: "#111" }],
      },
      {
        id: "p-2", name: "전개", canvasW: 1080, canvasH: 4800,
        elements: [
          { id: "edge-cut", type: "frame", x: 760, y: 24, width: 280, height: 900 },
          { id: "last-cut", type: "frame", x: 40, y: 4130, width: 1000, height: 640 },
        ],
      },
      { id: "p-3", name: "엔딩", canvasH: 1280, elements: [] },
    ];
    writeStudioLifecycleAutosave(
      window.localStorage,
      studioAutosaveKey({ userId: null, workId: "doc-pages-1" }),
      {
        version: 6,
        savedAt: "2026-11-15T05:00:00.000Z",
        pagesList,
      },
      { preservePrimary: false },
    );

    const load = vi.spyOn(manuscriptFacts, "loadPersistedManuscriptExportFacts");
    renderGuestPanel("proj-pages-1");

    await act(async () => {
      const snapshot = await load.mock.results.at(-1)?.value;
      expect(snapshot?.sourceAuthority).toBe("manuscript-snapshot");
    });
    expect(screen.getByTestId("studio-export-scope-summary").textContent).toContain("실제 편집 원고 연결됨");

    // ① 실제 해상도·순서, ② 플랫폼 추천치, ③ 사전 추정치가 각각 독립 카드에 구분 표시된다.
    expect(screen.getByTestId("studio-export-scope-actual").textContent).toContain("720 × 1,280 px · 총 3P");
    expect(screen.getByTestId("studio-export-scope-order").textContent).toContain(
      "1페이지(오프닝) → 2페이지(전개) → 3페이지(엔딩)",
    );
    expect(screen.getByTestId("studio-export-scope-recommended").textContent).toContain("가로 폭 800 px 고정");
    expect(screen.getByTestId("studio-export-scope-estimate").textContent).toContain("사전 추정치");
    const diagram = screen.getByRole("figure", { name: "출력 순서 미리보기" });
    expect(screen.getByText("한 화면에 들어와요")).toBeTruthy();
    expect(screen.queryByRole("slider", { name: "원고에서 볼 위치" })).toBeNull();
    const layout = screen.getByText("1페이지 · 1컷 배치");
    fireEvent.click(layout);
    const preview = screen.getByRole("region", { name: "컷 배치 확대" });
    expect(preview.querySelector("svg")?.getAttribute("viewBox")).toBe("0 0 720 1280");
    expect(preview.querySelector("path")?.getAttribute("d")).toBe("M16 16h680v640h-680Z");
    expect(preview.innerHTML).not.toContain("opening-cut");
    const fit = screen.getByRole("button", { name: "가로 폭에 맞추기" });
    expect(fit.getAttribute("data-fit")).toBe("page");
    fireEvent.click(fit);
    expect(screen.getByRole("button", { name: "한 페이지 전체 보기" })).toBe(fit);
    expect(fit.getAttribute("data-fit")).toBe("width");
    preview.scrollTop = 96;
    fireEvent.click(fit);
    expect(preview.scrollTop).toBe(0);
    expect(fit.getAttribute("data-fit")).toBe("page");
    fireEvent.click(screen.getByRole("button", { name: "2페이지 규격 확인" }));
    expect(screen.queryByText("1페이지 · 1컷 배치")).toBeNull();
    expect(diagram.querySelector("details[open]")).toBeNull();
    // 첫 쪽이 작품을 만들 때 고른 1080px로 나가는 배율(1.5배)이 모든 쪽에 똑같이 걸린다.
    expect(diagram.textContent).toContain("1620 × 7200 px");
    expect(screen.getByTestId("studio-export-mixed-widths").textContent).toContain("페이지마다 폭이 달라요");
    expect(screen.getByTestId("studio-export-scope-total-px").textContent).not.toContain("720 ×");
    expect(screen.getByText("2페이지 · 2컷 배치")).toBeTruthy();
    const phone = screen.getByRole("region", { name: "휴대폰 비율로 보기" });
    const scroll = screen.getByRole("slider", { name: "원고에서 볼 위치" });
    expect(scroll.getAttribute("aria-valuetext")).toBe("원고의 0~49% · 1컷");
    const windowSvg = phone.querySelector("[data-reading-viewport]");
    const before = windowSvg?.getAttribute("viewBox");
    expect(before).toMatch(/^0 0 1080 /u);
    expect(windowSvg?.querySelector("path")?.getAttribute("d")).toContain("M760 24h280");
    const beforeLink = screen.getByTestId("studio-export-finalize-link").getAttribute("href");
    fireEvent.change(scroll, { target: { value: "1000" } });
    expect(scroll.getAttribute("aria-valuetext")).toBe("원고의 51~100% · 1컷");
    expect(windowSvg?.getAttribute("viewBox")).not.toBe(before);
    expect(phone.innerHTML).not.toContain("edge-cut");
    expect(screen.getByTestId("studio-export-finalize-link").getAttribute("href")).toBe(beforeLink);

    // 비순차·중복 입력("3, 1, 3") 시 원고 순서(1 → 3)로 정렬된 출력 순서를 알리고 핸드오프 URL과 일치시킨다.
    fireEvent.click(screen.getByTestId("studio-export-scope-select-custom"));
    fireEvent.change(screen.getByTestId("studio-export-scope-page-input"), { target: { value: "2" } });
    expect(screen.getByTestId("studio-export-scope-actual").textContent).toContain("2페이지 1,080 × 4,800 px");
    expect(screen.queryByTestId("studio-export-mixed-widths")).toBeNull();
    expect(diagram.querySelector(".studio-export-map-strip")).toBeNull();
    const selectedLink = screen.getByTestId("studio-export-finalize-link").getAttribute("href");
    expect(new URL(selectedLink ?? "", "https://example.test").searchParams.get("exportWidth")).toBe("1080");
    fireEvent.change(screen.getByTestId("studio-export-scope-page-input"), {
      target: { value: "3, 1, 3" },
    });
    expect(screen.getByTestId("studio-export-scope-order").textContent).toContain(
      "1페이지(오프닝) → 3페이지(엔딩) (페이지 1, 3 · 2P)",
    );
    expect(screen.getByTestId("studio-export-scope-reorder-note")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "2페이지 규격 확인" })).toBeNull();
    expect(screen.queryByRole("slider", { name: "원고에서 볼 위치" })).toBeNull();
    expect(screen.getByRole("button", { name: "1페이지 규격 확인" }).getAttribute("aria-pressed")).toBe("true");

    // 형식 JPG + 플랫폼 권장 폭(800px, 1.111×) 적용
    fireEvent.click(screen.getByTestId("studio-export-reset-recommended"));
    fireEvent.change(screen.getByLabelText("형식"), { target: { value: "jpg" } });

    expect(screen.getByTestId("studio-export-scope-output-px").textContent).toContain(
      "JPG · 800 × 1,422 px (1.111×)",
    );

    expect(diagram.textContent).toContain("JPG · 800 × 1422 px");
    const href = screen.getByTestId("studio-export-finalize-link").getAttribute("href") ?? "";
    expect(href).toContain("exportPanel=1");
    expect(href).toContain("exportFormat=jpg");
    expect(href).toContain("exportWidth=800");
    expect(href).toContain("exportPreset=webtoon-canvas");
    expect(href).toContain("exportPages=1%2C3");
  });

  it("내보내기 목적을 전환해도 대상별 사용자 수정 초안을 보존하고 그룹 역할을 제공한다", () => {
    renderGuestPanel("proj-export-drafts");

    expect(screen.getByRole("group", { name: "내보내기 목적" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "최종 출력 이동" })).toBeTruthy();

    fireEvent.change(screen.getByLabelText("가로 폭"), { target: { value: "960" } });
    expect(screen.getByTestId("studio-export-preset-summary").textContent).toContain("960 ×");

    // 목적지는 그림 타일이다. 그림 비율(16:9)과 최소 너비(8.5rem)가 44px보다 큰 누름 자리를 보장한다.
    const socialButton = screen.getByRole("button", { name: "SNS" });
    expect(socialButton.className).toContain("picture-tile");
    expect(socialButton.querySelector(".picture-tile__art")?.getAttribute("data-ratio")).toBe("wide");
    expect(socialButton.closest<HTMLElement>(".picture-grid")?.style.getPropertyValue("--picture-min")).toBe("8.5rem");
    fireEvent.click(socialButton);
    expect(screen.getByTestId("studio-export-preset-summary").textContent).not.toContain("960 ×");

    fireEvent.change(screen.getByLabelText("형식"), { target: { value: "webp" } });
    fireEvent.click(screen.getByRole("button", { name: "웹툰 플랫폼" }));
    expect(screen.getByTestId("studio-export-preset-summary").textContent).toContain("960 ×");

    fireEvent.click(screen.getByRole("button", { name: "SNS" }));
    expect((screen.getByLabelText("형식") as HTMLSelectElement).value).toBe("webp");
  });

  it("저장 오류 시 다시 시도 복구 버튼을 제공하고 같은 동작의 연속 더블 클릭을 한 번만 처리한다", () => {
    renderGuestPanel("proj-export-retry");

    const failSpy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("storage quota exceeded");
    });

    fireEvent.click(screen.getByRole("button", { name: "현재 상태 검사" }));
    expect(screen.getByRole("group", { name: "사전검사 오류 복구" })).toBeTruthy();
    expect(screen.getByRole("alert").closest("details")).toBeNull();

    const retryButton = screen.getByRole("button", { name: "다시 시도" });
    expect(retryButton.className).toContain("min-h-11");

    failSpy.mockRestore();
    fireEvent.click(retryButton);
    expect(screen.queryByRole("alert")).toBeNull();

    const saveSpy = vi.spyOn(Storage.prototype, "setItem");
    const runButton = screen.getByRole("button", { name: "현재 상태 검사" });
    fireEvent.click(runButton);
    fireEvent.click(runButton);
    expect(saveSpy).toHaveBeenCalledTimes(1);

    fireEvent.change(screen.getByLabelText("가로 폭"), { target: { value: "900" } });
    fireEvent.click(runButton);
    expect(saveSpy).toHaveBeenCalledTimes(2);
  });
});
