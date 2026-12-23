// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LearnPage } from "./LearnPage";
import { buildLearnCurriculumRoutesCsv, escapeLearnRoutesCsvCell } from "./learn-routes-csv";
import * as clipboard from "@/shared/lib/copy-text";
import { openMoreItem } from "./learn-scene-head.test-support";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe("LearnPage Curriculum CSV & Share", () => {
  it("UTF-8 BOM과 수식 인젝션 방어를 포함해 학습 커리큘럼 목차 CSV를 생성한다", () => {
    expect(escapeLearnRoutesCsvCell("=LEARN()")).toBe("'=LEARN()");
    const csv = buildLearnCurriculumRoutesCsv("ko");
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("영역,과정명,경로");
    expect(csv).toContain("/learn/contract-checklist");
  });

  it("복사에 실패하면 성공으로 알리지 않고 주소 표시줄에서 복사하는 방법을 안내한다", async () => {
    const copy = vi.spyOn(clipboard, "copyText").mockResolvedValue(false);
    render(<MemoryRouter initialEntries={["/learn?view=today#learn-plan"]}><LearnPage /></MemoryRouter>);
    const button = screen.getByTestId("learn-copy-route-link");
    fireEvent.click(button);
    expect(await screen.findByText(/주소 표시줄에서 학습 링크를 복사하세요/u)).toBeTruthy();
    expect(copy).toHaveBeenCalledWith(`${window.location.origin}/learn?view=today#learn-plan`);
    expect(button.textContent).toContain("현재 학습 링크 복사");
  });

  it("학습 계획 위치까지 복사하고 다른 탭을 열면 성공 표시를 지운다", async () => {
    const copy = vi.spyOn(clipboard, "copyText").mockResolvedValue(true);
    const address = "/learn?view=today#learn-plan";
    render(<MemoryRouter initialEntries={[address]}><LearnPage /></MemoryRouter>);
    const button = screen.getByTestId("learn-copy-route-link");
    fireEvent.click(button);
    expect(await screen.findByText("학습 링크 복사됨")).toBeTruthy();
    expect(copy).toHaveBeenCalledWith(window.location.origin + address);
    fireEvent.click(screen.getByRole("tab", { name: /학습 경로/u }));
    expect(button.textContent).toContain("현재 학습 링크 복사");
  });

  it("강의 도구가 넘긴 연결 주소에는 일반 링크 복사 단추를 표시하지 않는다", async () => {
    render(<MemoryRouter initialEntries={["/learn/lti/deep-linking"]}><LearnPage /></MemoryRouter>);
    expect(screen.queryByTestId("learn-copy-route-link")).toBeNull();
    await screen.findByRole("heading", { level: 1, name: "과제 연결" });
    expect(openMoreItem("학습 목차 CSV")).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: "주소 복사" })).toBeNull();
  });

  it("44px 이상의 학습 목차 CSV 다운로드 버튼과 링크 복사를 렌더링한다", () => {
    const createObjectURL = vi.fn(() => "blob:learn-csv");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    const view = render(
      <MemoryRouter initialEntries={["/learn?view=today"]}>
        <LearnPage />
      </MemoryRouter>,
    );

    const exportBtn = screen.getByTestId("learn-export-curriculum-csv");
    expect(exportBtn.className).toContain("min-h-11");
    fireEvent.click(exportBtn);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    view.unmount();

    // /learn 장면 첫 화면에서는 같은 CSV가 ⋯ 안에 있다.
    render(
      <MemoryRouter initialEntries={["/learn"]}>
        <LearnPage />
      </MemoryRouter>,
    );
    expect(screen.queryByTestId("learn-export-curriculum-csv")).toBeNull();
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "학습 목차 CSV" }));
    expect(createObjectURL).toHaveBeenCalledTimes(2);
  });
});
