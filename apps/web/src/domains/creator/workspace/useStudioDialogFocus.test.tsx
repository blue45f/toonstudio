// @vitest-environment jsdom

import { act, cleanup, createEvent, fireEvent, render, screen } from "@testing-library/react";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useStudioDialogFocus } from "./useStudioDialogFocus";

afterEach(cleanup);

const nextFrame = () => act(() => new Promise<void>((resolve) => {
  requestAnimationFrame(() => resolve());
}));

function swapWithNext(rows: readonly string[], index: number): string[] {
  return rows.map((row, at) => (at === index ? rows[at + 1] : at === index + 1 ? rows[index] : row));
}

function ListWindow({ onDismiss }: { onDismiss: () => void }) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [rows, setRows] = useState(["첫 줄", "둘째 줄", "셋째 줄"]);
  useStudioDialogFocus({ open: true, dialogRef, onDismiss: () => onDismiss() });
  return createPortal(
    <div ref={dialogRef} role="dialog" aria-modal="true" aria-label="목록" tabIndex={-1}>
      <button type="button">닫기</button>
      {rows.map((row, index) => (
        <div key={row}>
          <button type="button" disabled={index === 0} onClick={() => setRows(swapWithNext(rows, index - 1))}>
            <span>{row} 위로</span>
          </button>
          <button
            type="button"
            disabled={index === rows.length - 1}
            onClick={() => setRows(swapWithNext(rows, index))}
          >
            <span>{row} 아래로</span>
          </button>
          <button type="button" onClick={() => setRows(rows.filter((other) => other !== row))}>
            {row} 삭제
          </button>
        </div>
      ))}
      <p>설명</p>
      <details>
        <summary tabIndex={0}>더 보기</summary>
        <input aria-label="접힌 칸" />
      </details>
    </div>,
    document.body,
  );
}

interface HostProps {
  openerStays?: boolean;
  menuMark?: Readonly<Record<`data-${string}`, string>>;
  onDismiss?: () => void;
}

function Host({ openerStays = true, menuMark = { "data-studio-main-menu-trigger": "file" }, onDismiss }: HostProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" {...menuMark}>메뉴</button>
      {(openerStays || !open) && <button type="button" onClick={() => setOpen(true)}>열기</button>}
      {open && <ListWindow onDismiss={() => { onDismiss?.(); setOpen(false); }} />}
    </>
  );
}

async function openWindow() {
  const opener = screen.getByRole("button", { name: "열기" });
  opener.focus();
  fireEvent.click(opener);
  await nextFrame();
  const dialog = screen.getByRole("dialog", { name: "목록" });
  expect(document.activeElement).toBe(dialog);
  return dialog;
}

const button = (name: string) => screen.getByRole("button", { name });

const press = (name: string) => {
  button(name).focus();
  fireEvent.click(button(name));
  return nextFrame();
};
/** 훅이 스스로 옮기면 그 단추의 이름을, 브라우저에 맡기면 null을 돌려준다. */
const tab = (shiftKey = false) => {
  const target = document.activeElement ?? document.body;
  const event = createEvent.keyDown(target, { key: "Tab", shiftKey });
  fireEvent(target, event);
  return event.defaultPrevented ? document.activeElement?.textContent : null;
};

describe("useStudioDialogFocus", () => {
  it("줄을 지운 뒤의 Tab은 지운 자리에서 이어진다", async () => {
    render(<Host />);
    const dialog = await openWindow();
    await press("둘째 줄 삭제");
    expect(document.activeElement).toBe(dialog);
    // 확인 창이 떴다 닫히며 공용 복귀 코드가 창에 초점을 준 때도 같다.
    button("메뉴").focus();
    dialog.focus();
    expect(tab()).toBe("셋째 줄 위로");
    await press("셋째 줄 삭제");
    expect(tab(true)).toBe("첫 줄 삭제");
  });

  it("누른 단추가 꺼지면 창이 초점을 받고 Tab은 그 단추 옆으로 간다", async () => {
    render(<Host />);
    const dialog = await openWindow();
    await press("둘째 줄 위로");
    expect(button("둘째 줄 위로")).toHaveProperty("disabled", true);
    expect(document.activeElement).toBe(dialog);
    expect(tab()).toBe("둘째 줄 아래로");
    await press("첫 줄 아래로");
    expect(document.activeElement).toBe(dialog);
    expect(tab(true)).toBe("첫 줄 위로");
  });

  it("줄이 옮겨져도 누른 단추가 초점을 쥐어 이어서 누를 수 있다", async () => {
    render(<Host />);
    await openWindow();
    await press("첫 줄 아래로");
    expect(document.activeElement).toBe(button("첫 줄 아래로"));
    expect(button("첫 줄 아래로").compareDocumentPosition(button("둘째 줄 아래로")))
      .toBe(Node.DOCUMENT_POSITION_PRECEDING);
  });

  it("단추 안의 글이나 그림을 눌러도 단추를 누른 것과 같다", async () => {
    render(<Host />);
    const dialog = await openWindow();
    button("첫 줄 아래로").focus();
    fireEvent.pointerUp(screen.getByText("첫 줄 아래로"));
    fireEvent.click(button("첫 줄 아래로"));
    await nextFrame();
    expect(document.activeElement).toBe(button("첫 줄 아래로"));
    fireEvent.pointerUp(screen.getByText("첫 줄 아래로"));
    fireEvent.click(button("첫 줄 아래로"));
    await nextFrame();
    expect(document.activeElement).toBe(dialog);
    expect(tab()).toBe("첫 줄 삭제");
  });

  it("끌다가 글 위에서 손을 뗀 뒤 단추가 꺼져도 창이 초점을 받는다", async () => {
    render(<Host />);
    const dialog = await openWindow();
    button("둘째 줄 위로").focus();
    fireEvent.pointerUp(screen.getByText("설명"));
    fireEvent.click(button("둘째 줄 위로"));
    await nextFrame();
    expect(document.activeElement).toBe(dialog);
  });

  it("창의 빈 곳이나 글을 누른 뒤의 Tab은 누른 자리에서 시작한다", async () => {
    render(<Host />);
    const dialog = await openWindow();
    button("둘째 줄 삭제").focus();
    // 글을 누르면 브라우저가 창에 초점을 준 다음 손을 뗀 곳을 알린다.
    dialog.focus();
    fireEvent.pointerUp(screen.getByText("설명"));
    expect(tab()).toBe("더 보기");
    dialog.focus();
    fireEvent.pointerUp(dialog);
    expect(tab()).toBe("닫기");
  });

  it("초점을 쥔 단추가 사라지면 창이 초점을 받는다", async () => {
    render(<Host />);
    const dialog = await openWindow();
    button("첫 줄 삭제").focus();
    fireEvent.click(button("첫 줄 삭제"));
    await nextFrame();
    expect(document.activeElement).toBe(dialog);
  });

  it("다른 단추가 사라질 때는 초점을 그대로 둔다", async () => {
    render(<Host />);
    await openWindow();
    button("닫기").focus();
    fireEvent.click(button("둘째 줄 삭제"));
    await nextFrame();
    expect(document.activeElement).toBe(button("닫기"));
  });

  it("Tab은 창 안에서 돌고 접힌 칸은 건너뛴다", async () => {
    render(<Host />);
    const dialog = await openWindow();
    const summary = screen.getByText("더 보기");

    // 열자마자는 창 자체가 초점을 쥔다.
    fireEvent.keyDown(dialog, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(summary);
    fireEvent.keyDown(summary, { key: "Tab" });
    expect(document.activeElement).toBe(button("닫기"));
    fireEvent.keyDown(button("닫기"), { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(summary);

    // 가운데에서는 브라우저가 옮기게 둔다.
    const middle = createEvent.keyDown(button("첫 줄 삭제"), { key: "Tab" });
    button("첫 줄 삭제").focus();
    fireEvent(button("첫 줄 삭제"), middle);
    expect(middle.defaultPrevented).toBe(false);
  });

  it("안쪽에 뜬 창에서 누른 Esc와 글자를 조합하는 Esc에는 닫히지 않는다", async () => {
    const onDismiss = vi.fn();
    render(<Host onDismiss={onDismiss} />);
    const dialog = await openWindow();
    render(<div role="dialog" aria-modal="true" aria-label="지울까요"><button type="button">취소</button></div>);

    fireEvent.keyDown(button("취소"), { key: "Escape" });
    fireEvent.keyDown(dialog, { key: "Escape", isComposing: true });
    expect(onDismiss).not.toHaveBeenCalled();
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("닫으면 열었던 단추로 초점이 돌아간다", async () => {
    render(<Host />);
    fireEvent.keyDown(await openWindow(), { key: "Escape" });
    expect(document.activeElement).toBe(button("열기"));
  });

  it.each([
    ["펼친 메뉴 막대", { "data-studio-main-menu-trigger": "file" }],
    ["접힌 화면의 메뉴", { "data-studio-clarity-menu-trigger": "true" }],
    ["휴대폰의 ⋯", { "data-studio-clarity-more-trigger": "true" }],
  ])("열었던 단추가 없어졌으면 %s 단추로 돌아간다", async (_screen, menuMark) => {
    render(<Host openerStays={false} menuMark={menuMark} />);
    fireEvent.keyDown(await openWindow(), { key: "Escape" });
    expect(document.activeElement).toBe(button("메뉴"));
  });

  it("다른 창이 초점을 받은 뒤에 닫히면 그 초점을 뺏지 않는다", async () => {
    render(<Host />);
    const dialog = await openWindow();
    render(<div role="dialog" aria-modal="true" aria-label="다음 창" tabIndex={-1} />);
    const next = screen.getByRole("dialog", { name: "다음 창" });
    next.focus();
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(dialog.isConnected).toBe(false);
    expect(document.activeElement).toBe(next);
  });
});
