// @vitest-environment jsdom

import { useEffect, useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { probeCharacterShaperWebGl } from "./character-shaper-entry";
import { CharacterGraphicsGate } from "./CharacterGraphicsGate";

vi.mock("./character-shaper-entry", async (importOriginal) => ({
  ...await importOriginal<typeof import("./character-shaper-entry")>(),
  probeCharacterShaperWebGl: vi.fn(() => "unsupported"),
}));

const ownerMounted = vi.fn();
const ownerUnmounted = vi.fn();
const onClose = vi.fn();
const VISIBLE_RECTS: DOMRectList = Object.assign([new DOMRect()], {
  item: (index: number) => index === 0 ? new DOMRect() : null,
});

function DraftOwner({ open }: { readonly open: boolean }) {
  const [draft, setDraft] = useState("기존 포즈");
  useEffect(() => { ownerMounted(); return ownerUnmounted; }, []);
  return open ? <input aria-label="작업 이름" value={draft} onChange={event => setDraft(event.target.value)} /> : null;
}

function Fixture({ initiallyOpen = false }: { readonly initiallyOpen?: boolean }) {
  const [open, setOpen] = useState(initiallyOpen);
  return <>
    <button type="button" onClick={() => setOpen(true)}>캐릭터 열기</button>
    <button type="button" onClick={() => setOpen(false)}>작업실 닫기</button>
    <CharacterGraphicsGate open={open} onClose={() => { onClose(); setOpen(false); }}>
      {admittedOpen => <DraftOwner open={admittedOpen} />}
    </CharacterGraphicsGate>
  </>;
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  vi.mocked(probeCharacterShaperWebGl).mockReset().mockReturnValue("unsupported");
  ownerMounted.mockClear();
  ownerUnmounted.mockClear();
  onClose.mockClear();
  // jsdom은 레이아웃이 없어 기존 모달 계약에 보이는 요소의 크기만 제공한다.
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue(VISIBLE_RECTS);
});

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("캐릭터 작업실 그래픽 지원 진입", () => {
  it("열기 전에는 검사하지 않고, 지원 불가 재시도 중에도 작업 소유자를 유지한다", () => {
    render(<Fixture />);
    expect(probeCharacterShaperWebGl).not.toHaveBeenCalled();
    expect(ownerMounted).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "캐릭터 열기" }));

    const notice = screen.getByRole("alertdialog", { name: "이 브라우저에서는 3D 편집기를 열 수 없어요" });
    expect(notice.textContent).toContain("WebGL 2");
    expect(screen.queryByRole("textbox", { name: "작업 이름" })).toBeNull();
    expect(probeCharacterShaperWebGl).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(probeCharacterShaperWebGl).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("alertdialog")).toBe(notice);
    expect(ownerMounted).toHaveBeenCalledOnce();
    expect(ownerUnmounted).not.toHaveBeenCalled();

    vi.mocked(probeCharacterShaperWebGl).mockReturnValue("supported");
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByRole("textbox", { name: "작업 이름" })).toHaveProperty("value", "기존 포즈");
    expect(ownerMounted).toHaveBeenCalledOnce();
    expect(ownerUnmounted).not.toHaveBeenCalled();
  });

  it("지원 확인 후 닫았다 다시 열어도 재검사나 편집 상태 초기화를 하지 않는다", () => {
    vi.mocked(probeCharacterShaperWebGl).mockReturnValue("supported");
    render(<Fixture initiallyOpen />);
    fireEvent.change(screen.getByRole("textbox", { name: "작업 이름" }), { target: { value: "수정한 포즈" } });
    fireEvent.click(screen.getByRole("button", { name: "작업실 닫기" }));
    expect(screen.queryByRole("textbox")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "캐릭터 열기" }));
    expect(screen.getByRole("textbox", { name: "작업 이름" })).toHaveProperty("value", "수정한 포즈");
    expect(probeCharacterShaperWebGl).toHaveBeenCalledOnce();
    expect(ownerMounted).toHaveBeenCalledOnce();
    expect(ownerUnmounted).not.toHaveBeenCalled();
  });

  it("복구 안내 안에서 Tab을 순환하고 원고 복귀·Escape 후 실행 버튼에 초점을 돌려준다", () => {
    render(<Fixture />);
    const trigger = screen.getByRole("button", { name: "캐릭터 열기" });
    trigger.focus();
    fireEvent.click(trigger);
    const retry = screen.getByRole("button", { name: "다시 시도" });
    const back = screen.getByRole("button", { name: "원고로 돌아가기" });
    expect(trigger.closest("[inert]")).not.toBeNull();
    expect(document.activeElement).toBe(retry);
    fireEvent.keyDown(retry, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(back);
    fireEvent.keyDown(back, { key: "Tab" });
    expect(document.activeElement).toBe(retry);
    fireEvent.click(back);
    expect(onClose).toHaveBeenCalledOnce();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(trigger.closest("[inert]")).toBeNull();

    fireEvent.click(trigger);
    fireEvent.keyDown(screen.getByRole("button", { name: "다시 시도" }), { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("영어에서도 실제 지원 조건과 같은 복구 동작을 안내한다", () => {
    useI18n.setState({ lang: "en" });
    render(<Fixture initiallyOpen />);
    const notice = screen.getByRole("alertdialog", { name: "The 3D editor can't open in this browser" });
    expect(notice.textContent).toContain("WebGL 2");
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back to the page" }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});
