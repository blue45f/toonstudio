// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { CommentTriageWorkspace } from "./CommentTriageWorkspace";
import { createCommentTriageItem } from "./comment-triage-model";
import {
  createDefaultQualityToolsState,
  type QualityToolsState,
} from "./quality-tools-state-model";

afterEach(() => {
  cleanup();
});

function Harness({
  initial,
  saved = true,
  externalReplacementSignal = 0,
}: {
  readonly initial?: QualityToolsState;
  readonly saved?: boolean;
  readonly externalReplacementSignal?: number;
}) {
  const [state, setState] = useState<QualityToolsState>(
    () => initial ?? createDefaultQualityToolsState(),
  );
  return (
    <CommentTriageWorkspace
      state={state}
      externalReplacementSignal={externalReplacementSignal}
      onStateChange={(next) => {
        setState(next);
        return saved;
      }}
    />
  );
}

function button(name: RegExp): HTMLButtonElement {
  return screen.getByRole("button", { name }) as HTMLButtonElement;
}

function registerComment(title: string) {
  fireEvent.change(screen.getByRole("textbox", { name: /제목/ }), { target: { value: title } });
  fireEvent.click(button(/댓글 등록/));
}

describe("CommentTriageWorkspace", () => {
  it("등록→수락→해결→자기 검증 차단→다른 역할 검증→삭제 확인까지 이어진다", () => {
    render(<Harness />);

    // 저장 범위는 헤더 아래에 늘 보인다.
    expect(screen.getByText("이 기기에만 저장돼요. 팀원에게는 보이지 않아요.")).toBeTruthy();
    // 성공 피드백 라이브 리전은 비어 있어도 자리가 있다.
    const live = screen.getByRole("status");
    expect(live.getAttribute("aria-live")).toBe("polite");
    expect(live.textContent).toBe("");

    registerComment("말풍선 위치");
    expect(screen.getByText("말풍선 위치")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("댓글을 등록했어요.");
    expect(screen.getByText(/전체 1 · 차단 중 0 · 검증 대기 0 · 검증 완료 0/)).toBeTruthy();

    // 미분류 상태: 수락은 열려 있고, 해결·검증·되돌리기는 아직 아니다.
    const accept = button(/"말풍선 위치" 댓글 수락/);
    expect(accept.disabled).toBe(false);
    expect(accept.getAttribute("aria-pressed")).toBe("false");
    expect(button(/해결 표시/).disabled).toBe(true);
    expect(button(/"말풍선 위치" 댓글 검증$/).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: /되돌리기/ })).toBeNull();

    fireEvent.click(accept);
    expect(screen.getByRole("status").textContent).toContain("수락 상태로 바꿨어요.");
    const accepted = button(/"말풍선 위치" 댓글 수락/);
    expect(accepted.getAttribute("aria-pressed")).toBe("true");
    expect(accepted.disabled).toBe(true);
    expect(button(/"말풍선 위치" 댓글 보류/).getAttribute("aria-pressed")).toBe("false");
    expect(button(/해결 표시/).disabled).toBe(false);
    // 수락 버튼이 비활성화되므로 포커스는 다음 행동인 해결 표시로 옮겨간다.
    expect(document.activeElement).toBe(button(/"말풍선 위치" 댓글 해결 표시/));

    fireEvent.click(button(/해결 표시/));
    expect(document.activeElement).toBe(button(/"말풍선 위치" 댓글 검증$/));
    expect(screen.getByText(/검증 대기 1/)).toBeTruthy();
    expect(button(/해결 표시/).disabled).toBe(true);
    expect(button(/"말풍선 위치" 댓글 검증$/).disabled).toBe(false);
    expect(button(/해결 되돌리기/)).toBeTruthy();

    // 해결을 표시한 제작자가 스스로 검증하면 막힌다.
    fireEvent.click(button(/"말풍선 위치" 댓글 검증$/));
    expect(screen.getByRole("alert").textContent).toContain("스스로 검증할 수 없어요");
    expect(screen.getByText(/검증 대기 1 · 검증 완료 0/)).toBeTruthy();

    // 다른 역할(검수자)로 바꾸면 검증이 끝난다.
    fireEvent.change(screen.getByLabelText(/역할/), { target: { value: "reviewer" } });
    fireEvent.click(button(/"말풍선 위치" 댓글 검증$/));
    expect(screen.getByRole("status").textContent).toContain("검증을 마쳤어요.");
    expect(screen.getByText(/검증 대기 0 · 검증 완료 1/)).toBeTruthy();
    // 검증이 끝난 댓글은 상태·심각도·검증을 다시 바꿀 수 없다.
    expect(button(/"말풍선 위치" 댓글 보류/).disabled).toBe(true);
    expect(button(/"말풍선 위치" 댓글 검증$/).disabled).toBe(true);
    expect(
      (screen.getByLabelText(/심각도 변경/) as HTMLSelectElement).disabled,
    ).toBe(true);
    expect(button(/검증 되돌리기/)).toBeTruthy();
    // 검증 버튼이 비활성화되므로 포커스는 검증 되돌리기로 옮겨간다.
    expect(document.activeElement).toBe(button(/검증 되돌리기/));

    // 삭제 확인이 열리면 확인 버튼으로 포커스가 가고, 취소하면 삭제 버튼으로 돌아온다.
    const deleteButton = button(/"말풍선 위치" 댓글 삭제$/);
    fireEvent.click(deleteButton);
    const confirm = button(/삭제 확인/);
    expect(document.activeElement).toBe(confirm);
    fireEvent.click(button(/삭제 취소/));
    expect(screen.queryByRole("button", { name: /삭제 확인/ })).toBeNull();
    expect(document.activeElement).toBe(button(/"말풍선 위치" 댓글 삭제$/));

    fireEvent.click(button(/"말풍선 위치" 댓글 삭제$/));
    expect(document.activeElement).toBe(button(/삭제 확인/));
    fireEvent.click(button(/삭제 확인/));
    expect(screen.queryByText("말풍선 위치")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("댓글을 삭제했어요.");
    // 남은 댓글이 없으면 등록 버튼으로 포커스가 복귀한다.
    expect(document.activeElement).toBe(button(/댓글 등록/));
  });

  it("저장하지 못하면 성공 문구에 화면에만 반영됐다고 나눠 알린다", () => {
    render(<Harness saved={false} />);

    registerComment("저장 실패 댓글");
    expect(screen.getByText("저장 실패 댓글")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("댓글을 등록했어요.");
    expect(screen.getByRole("status").textContent).toContain(
      "화면에는 반영했지만 저장하지 못했어요.",
    );

    fireEvent.click(button(/"저장 실패 댓글" 댓글 수락/));
    expect(screen.getByRole("status").textContent).toContain("수락 상태로 바꿨어요.");
    expect(screen.getByRole("status").textContent).toContain(
      "화면에는 반영했지만 저장하지 못했어요.",
    );

    fireEvent.click(button(/"저장 실패 댓글" 댓글 삭제$/));
    fireEvent.click(button(/삭제 확인/));
    expect(screen.queryByText("저장 실패 댓글")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("댓글을 삭제했어요.");
    expect(screen.getByRole("status").textContent).toContain(
      "화면에는 반영했지만 저장하지 못했어요.",
    );
  });

  it("심각도를 바꾸고 해결·검증을 되돌릴 수 있다", () => {
    render(<Harness />);
    registerComment("손 모양");
    fireEvent.click(button(/"손 모양" 댓글 수락/));

    fireEvent.change(screen.getByLabelText(/"손 모양" 댓글 심각도 변경/), {
      target: { value: "blocker" },
    });
    expect(screen.getByRole("status").textContent).toContain("심각도를 바꿨어요.");
    expect(screen.getByText(/차단 중 1/)).toBeTruthy();
    expect(screen.getByText("출고 차단")).toBeTruthy();

    fireEvent.click(button(/해결 표시/));
    fireEvent.click(button(/해결 되돌리기/));
    // 되돌리기 버튼은 사라지므로 포커스는 다시 열린 해결 표시로 옮겨간다.
    expect(document.activeElement).toBe(button(/"손 모양" 댓글 해결 표시/));
    expect(screen.getByText(/검증 대기 0/)).toBeTruthy();
    expect(button(/해결 표시/).disabled).toBe(false);
    expect(button(/"손 모양" 댓글 검증$/).disabled).toBe(true);

    fireEvent.click(button(/해결 표시/));
    fireEvent.change(screen.getByLabelText(/역할/), { target: { value: "reviewer" } });
    fireEvent.click(button(/"손 모양" 댓글 검증$/));
    expect(screen.getByText(/검증 완료 1/)).toBeTruthy();

    fireEvent.click(button(/검증 되돌리기/));
    expect(screen.getByRole("status").textContent).toContain("검증을 되돌렸어요.");
    expect(screen.getByText(/검증 대기 0 · 검증 완료 0/)).toBeTruthy();
    expect(button(/"손 모양" 댓글 수락/).getAttribute("aria-pressed")).toBe("true");
    expect(button(/해결 표시/).disabled).toBe(false);
  });

  it("같은 제목을 잇달아 등록해도 id가 겹쳐 사라지지 않는다", () => {
    render(<Harness />);
    registerComment("같은 제목");
    registerComment("같은 제목");
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });

  it("같은 제목 댓글은 접근성 이름에 순번이 붙어 서로 구분된다", () => {
    const initial: QualityToolsState = {
      ...createDefaultQualityToolsState(),
      commentTriageItems: [
        createCommentTriageItem({
          id: "same-1",
          title: "같은 제목",
          authorId: "creator",
          severity: "fix-required",
          createdAt: "2026-12-17T10:00:00.000Z",
        }),
        createCommentTriageItem({
          id: "same-2",
          title: "같은 제목",
          authorId: "creator",
          severity: "fix-required",
          createdAt: "2026-12-17T10:01:00.000Z",
        }),
        createCommentTriageItem({
          id: "other-1",
          title: "다른 제목",
          authorId: "creator",
          severity: "fix-required",
          createdAt: "2026-12-17T10:02:00.000Z",
        }),
      ],
    };
    render(<Harness initial={initial} />);

    // 삭제·상태·심각도 이름이 순번으로 갈린다. 순번은 목록 자리다.
    expect(button(/"같은 제목" 1번째 댓글 삭제$/)).toBeTruthy();
    expect(button(/"같은 제목" 2번째 댓글 삭제$/)).toBeTruthy();
    expect(button(/"같은 제목" 1번째 댓글 수락/)).toBeTruthy();
    expect(button(/"같은 제목" 2번째 댓글 수락/)).toBeTruthy();
    expect(screen.getByLabelText(/"같은 제목" 1번째 댓글 심각도 변경/)).toBeTruthy();
    expect(screen.getByLabelText(/"같은 제목" 2번째 댓글 심각도 변경/)).toBeTruthy();
    const deleteNames = screen
      .getAllByRole("button", { name: /댓글 삭제$/ })
      .map((element) => element.getAttribute("aria-label"));
    expect(new Set(deleteNames).size).toBe(deleteNames.length);

    // 제목이 하나뿐인 댓글은 순번 없이 기존 이름 그대로다.
    expect(button(/"다른 제목" 댓글 삭제$/)).toBeTruthy();

    // 삭제 확인 이름도 순번을 따라간다.
    fireEvent.click(button(/"같은 제목" 2번째 댓글 삭제$/));
    expect(button(/"같은 제목" 2번째 댓글 삭제 확인/)).toBeTruthy();
    expect(document.activeElement).toBe(button(/"같은 제목" 2번째 댓글 삭제 확인/));
  });

  it("목록은 앞 50건만 그리고 더보기로 펼친다", () => {
    const initial: QualityToolsState = {
      ...createDefaultQualityToolsState(),
      commentTriageItems: Array.from({ length: 55 }, (_, index) =>
        createCommentTriageItem({
          id: `seed-${index + 1}`,
          title: `댓글 ${index + 1}`,
          authorId: "creator",
          severity: "suggestion",
          createdAt: `2026-12-17T00:${String(index).padStart(2, "0")}:00.000Z`,
        }),
      ),
    };
    render(<Harness initial={initial} />);

    expect(screen.getAllByRole("listitem")).toHaveLength(50);
    expect(screen.queryByText("댓글 51")).toBeNull();

    fireEvent.click(button(/더보기 \(5건 남음\)/));
    expect(screen.getAllByRole("listitem")).toHaveLength(55);
    expect(screen.getByText("댓글 55")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /더보기/ })).toBeNull();
    // 더보기 버튼이 사라지므로 새로 펼친 첫 댓글로 포커스를 옮긴다.
    expect(document.activeElement).toBe(button(/"댓글 51" 댓글 삭제$/));
  });

  it("외부 신호는 삭제 확인만 닫고 입력·역할·포커스를 유지한다", () => {
    const { rerender } = render(<Harness externalReplacementSignal={0} />);
    registerComment("말풍선 위치");
    fireEvent.change(screen.getByLabelText(/역할/), { target: { value: "reviewer" } });
    const titleInput = screen.getByLabelText(/제목/) as HTMLInputElement;
    fireEvent.change(titleInput, { target: { value: "입력 중인 제목" } });

    fireEvent.click(button(/"말풍선 위치" 댓글 삭제$/));
    expect(document.activeElement).toBe(button(/삭제 확인/));

    rerender(<Harness externalReplacementSignal={1} />);

    expect(screen.queryByRole("button", { name: /삭제 확인/ })).toBeNull();
    expect(screen.getByText("말풍선 위치")).toBeTruthy();
    expect(titleInput.value).toBe("입력 중인 제목");
    expect((screen.getByLabelText(/역할/) as HTMLSelectElement).value).toBe("reviewer");
    // 확인 박스에 있던 포커스는 삭제 버튼으로 돌아온다.
    expect(document.activeElement).toBe(button(/"말풍선 위치" 댓글 삭제$/));

    // 포커스가 제목 입력에 있으면 신호가 와도 빼앗지 않는다.
    fireEvent.click(button(/"말풍선 위치" 댓글 삭제$/));
    titleInput.focus();
    rerender(<Harness externalReplacementSignal={2} />);

    expect(screen.queryByRole("button", { name: /삭제 확인/ })).toBeNull();
    expect(titleInput.value).toBe("입력 중인 제목");
    expect(document.activeElement).toBe(titleInput);
  });
});

describe("CommentTriageWorkspace 해결 표시가 지워지는 전이", () => {
  it("수락 후 보류하면 해결 표시가 지워졌다고 알리고 포커스를 수락으로 넘긴다", () => {
    render(<Harness />);
    registerComment("말풍선 겹침");
    fireEvent.click(button(/"말풍선 겹침" 댓글 수락/));
    fireEvent.click(button(/"말풍선 겹침" 댓글 해결 표시/));
    expect(screen.getByText(/검증 대기 1/)).toBeTruthy();

    fireEvent.click(button(/"말풍선 겹침" 댓글 보류/));
    expect(screen.getByRole("status").textContent).toContain("보류 상태로 바꿨어요.");
    expect(screen.getByRole("status").textContent).toContain("해결 표시가 지워졌어요.");
    expect(screen.getByText(/검증 대기 0/)).toBeTruthy();
    expect(button(/"말풍선 겹침" 댓글 해결 표시/).disabled).toBe(true);
    expect(document.activeElement).toBe(button(/"말풍선 겹침" 댓글 수락/));

    // 다시 수락하면 해결 표시부터 다시 할 수 있다.
    fireEvent.click(button(/"말풍선 겹침" 댓글 수락/));
    expect(button(/"말풍선 겹침" 댓글 해결 표시/).disabled).toBe(false);
    expect(document.activeElement).toBe(button(/"말풍선 겹침" 댓글 해결 표시/));
  });
});
