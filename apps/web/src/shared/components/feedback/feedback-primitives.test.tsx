// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FirstRunChecklist } from "./first-run-checklist";
import { InlineError } from "./inline-error";
import { SaveStatusPill } from "./status-pill";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("저장 상태 표시", () => {
  it("상태를 문구와 data-state로 함께 전하고 요청할 때만 라이브 영역이 된다", () => {
    const view = render(<SaveStatusPill kind="error" label="저장 재시도 필요" stateValue="unsaved" announce />);
    const pill = screen.getByRole("status");
    expect(pill.textContent).toContain("저장 재시도 필요");
    expect(pill.getAttribute("data-state")).toBe("unsaved");
    view.rerender(<SaveStatusPill kind="saved" label="기기에 저장됨" />);
    expect(screen.queryByRole("status")).toBeNull();
    expect(view.container.querySelector('[data-slot="save-status"]')?.getAttribute("data-state")).toBe("saved");
  });
});

describe("인라인 오류", () => {
  it("오류 자리에서 읽히고 재시도 버튼이 44px 이상이다", () => {
    const onRetry = vi.fn();
    render(<InlineError message="불러오지 못했어요." retryLabel="다시 시도" onRetry={onRetry} />);
    expect(screen.getByRole("alert").textContent).toContain("불러오지 못했어요.");
    const retry = screen.getByRole("button", { name: "다시 시도" });
    expect(retry.className).toContain("min-h-11");
    fireEvent.click(retry);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("입력칸 오류는 id로 이어지고 중복 공지하지 않는다", () => {
    render(<InlineError id="title-error" message="제목을 입력해 주세요." live={false} />);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.getElementById("title-error")?.textContent).toContain("제목");
  });
});

describe("첫 진입 체크리스트", () => {
  const steps = [
    { id: "create", label: "새로 만들기", href: "/studio/new", done: true },
    { id: "sample", label: "샘플로 이해하기", href: "/production/projects/sample-project/overview" },
    { id: "import", label: "파일에서 이어가기", href: "/studio/import" },
  ];

  it("진행도를 막대와 수치로 보이고 다음 행동 하나만 현재 단계로 표시한다", () => {
    render(
      <MemoryRouter>
        <FirstRunChecklist title="처음 시작 순서" skipLabel="건너뛰기" steps={steps} />
      </MemoryRouter>,
    );
    const bar = screen.getByRole("progressbar", { name: "처음 시작 순서" });
    expect(bar.getAttribute("aria-valuenow")).toBe("1");
    expect(bar.getAttribute("aria-valuemax")).toBe("3");
    expect(screen.getByText("1/3")).toBeTruthy();
    const current = screen.getByRole("link", { name: /샘플로 이해하기/ });
    expect(current.getAttribute("aria-current")).toBe("step");
    expect(screen.getByRole("link", { name: /파일에서 이어가기/ }).getAttribute("aria-current")).toBeNull();
  });

  it("건너뛰면 닫히고 같은 기기에서는 다시 뜨지 않는다", () => {
    const onSkip = vi.fn();
    const view = render(
      <MemoryRouter>
        <FirstRunChecklist title="처음 시작 순서" skipLabel="건너뛰기" steps={steps} storageKey="test-checklist" onSkip={onSkip} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "건너뛰기" }));
    expect(onSkip).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("progressbar")).toBeNull();
    view.unmount();
    render(
      <MemoryRouter>
        <FirstRunChecklist title="처음 시작 순서" skipLabel="건너뛰기" steps={steps} storageKey="test-checklist" />
      </MemoryRouter>,
    );
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("자동 확인과 직접 체크를 구분하고 직접 체크는 이 기기에 기억한다", () => {
    const wired = [
      { id: "create-work", label: "작품 만들기", href: "/studio/new", done: true, source: "auto" as const },
      { id: "invite", label: "협업자 초대하기", href: "/team", source: "manual" as const },
    ];
    const view = render(
      <MemoryRouter>
        <FirstRunChecklist title="처음 시작 순서" skipLabel="건너뛰기" steps={wired} storageKey="test-wired" />
      </MemoryRouter>,
    );
    expect(screen.getByText("자동 확인")).toBeTruthy();
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("1");
    const toggle = screen.getByRole("button", { name: "협업자 초대하기 직접 체크" });
    expect(toggle.className).toContain("min-h-11");
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("2");
    view.unmount();
    render(
      <MemoryRouter>
        <FirstRunChecklist title="처음 시작 순서" skipLabel="건너뛰기" steps={wired} storageKey="test-wired" />
      </MemoryRouter>,
    );
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("2");
  });
});
