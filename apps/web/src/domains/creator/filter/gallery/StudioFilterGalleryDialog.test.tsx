// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioFilterGalleryDialog } from "./StudioFilterGalleryDialog";

import type { StudioFilterGalleryDialogProps } from "./StudioFilterGalleryDialog";

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
  // 적용하면 기록(최근 쓴 효과)을 localStorage 에 남기므로 시험마다 비운다.
  globalThis.localStorage.clear();
});

function mountRoot(): { current: HTMLElement | null } {
  const root = document.createElement("div");
  const viewport = document.createElement("div");
  viewport.setAttribute("data-studio-canvas-viewport", "");
  viewport.tabIndex = 0;
  root.append(viewport);
  document.body.append(root);
  return { current: root };
}

function renderDialog(overrides: Partial<StudioFilterGalleryDialogProps> = {}) {
  const onPreview = vi.fn();
  const onApply = vi.fn();
  const onClose = vi.fn();
  render(
    <StudioFilterGalleryDialog
      activeKey="filter:1"
      kind="filter-gallery"
      image={{}}
      rootRef={mountRoot()}
      onPreview={onPreview}
      onApply={onApply}
      onClose={onClose}
      {...overrides}
    />,
  );
  return { onPreview, onApply, onClose };
}

const effectButton = (label: string): HTMLElement =>
  within(screen.getByRole("list", { name: "효과 목록" })).getByRole("button", { name: new RegExp(label) });

describe("필터 갤러리 대화상자", () => {
  it("효과를 고르면 스택에 쌓고 적용하면 filterGallery 패치를 넘긴다", () => {
    const { onApply } = renderDialog();
    fireEvent.click(effectButton("명도 반전"));
    fireEvent.click(effectButton("닷지 / 번"));
    const stack = screen.getByRole("list", { name: "쌓인 효과" });
    expect(within(stack).getAllByRole("listitem")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "적용" }));
    expect(onApply).toHaveBeenCalledTimes(1);
    const [patch, draft, scope] = onApply.mock.calls[0]!;
    expect(scope).toBe("whole");
    expect(draft.kind).toBe("filter-gallery");
    expect(patch.filterGallery.entries.map((entry: { id: string }) => entry.id)).toEqual(["color.value-invert", "color.dodge-burn"]);
  });

  it("선택한 겹의 매개변수·불투명도·표시를 바꾸고 순서를 옮긴다", () => {
    const { onApply } = renderDialog();
    fireEvent.click(effectButton("명도 반전"));
    fireEvent.click(effectButton("닷지 / 번"));
    fireEvent.change(screen.getByLabelText("노출"), { target: { value: "70" } });
    fireEvent.change(screen.getByLabelText("이 겹의 불투명도"), { target: { value: "40" } });
    fireEvent.click(screen.getByRole("button", { name: "명도 반전 끄기" }));
    const rows = within(screen.getByRole("list", { name: "쌓인 효과" })).getAllByRole("listitem");
    fireEvent.click(within(rows[1]!).getByRole("button", { name: "2번째 닷지 / 번 위로 이동" }));
    fireEvent.click(screen.getByRole("button", { name: "적용" }));
    const [patch] = onApply.mock.calls[0]!;
    expect(patch.filterGallery.entries).toEqual([
      { id: "color.dodge-burn", params: { mode: "dodge", range: "midtones", exposure: 70 }, opacity: 0.4 },
      { id: "color.value-invert", params: {}, enabled: false },
    ]);
  });

  it("겹을 옮겨도 행을 다시 만들지 않아 키보드 포커스가 옮긴 겹의 버튼에 남는다", () => {
    renderDialog();
    fireEvent.click(effectButton("명도 반전"));
    fireEvent.click(effectButton("닷지 / 번"));
    fireEvent.click(effectButton("레티넥스"));
    const list = screen.getByRole("list", { name: "쌓인 효과" });
    const down = within(list).getByRole("button", { name: "1번째 명도 반전 아래로 이동" });
    down.focus();
    fireEvent.click(down);
    // 같은 버튼 요소가 그대로 남고 이름만 새 순번으로 바뀐다.
    expect(document.activeElement).toBe(down);
    expect(down.getAttribute("aria-label")).toBe("2번째 명도 반전 아래로 이동");
    fireEvent.click(down);
    // 맨 아래에 닿아 같은 방향 버튼이 꺼지면 반대 방향 버튼으로 포커스를 넘긴다.
    expect(document.activeElement).toBe(within(list).getByRole("button", { name: "3번째 명도 반전 위로 이동" }));
  });

  it("QR 코드 효과의 글자 칸에 쓴 글자를 매개변수로 넘긴다", () => {
    const { onApply } = renderDialog();
    fireEvent.click(effectButton("QR 코드"));
    fireEvent.change(screen.getByLabelText("글자"), { target: { value: "https://example.com/a" } });
    fireEvent.click(screen.getByRole("button", { name: "적용" }));
    const [patch] = onApply.mock.calls[0]!;
    expect(patch.filterGallery.entries[0]).toMatchObject({ id: "render.qr-code", params: { text: "https://example.com/a" } });
  });

  it("중심이 있는 효과는 미리보기를 누르거나 끌어 중심을 옮기고, 끈 동안은 한 걸음으로 되돌린다", () => {
    const { onApply } = renderDialog();
    fireEvent.click(effectButton("QR 코드"));
    const canvas = document.querySelector<HTMLCanvasElement>('[data-gallery-preview-canvas="result"]')!;
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 100, right: 200, bottom: 100, x: 0, y: 0, toJSON: () => ({}) });
    canvas.hasPointerCapture = () => true;
    fireEvent.pointerDown(canvas, { button: 0, pointerId: 1, clientX: 20, clientY: 30 });
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 50, clientY: 75 });
    expect((screen.getByLabelText("가로 위치") as HTMLInputElement).value).toBe("25");
    expect((screen.getByLabelText("세로 위치") as HTMLInputElement).value).toBe("75");
    // 누르고 끈 것은 한 걸음이라, 한 번 되돌리면 기본 중심(50%)으로 돌아간다.
    fireEvent.click(screen.getByRole("button", { name: /되돌리기/ }));
    expect((screen.getByLabelText("가로 위치") as HTMLInputElement).value).toBe("50");
    fireEvent.click(screen.getByRole("button", { name: /다시 하기/ }));
    fireEvent.click(screen.getByRole("button", { name: "적용" }));
    const [patch] = onApply.mock.calls[0]!;
    expect(patch.filterGallery.entries[0]).toMatchObject({ id: "render.qr-code", params: { centerX: 25, centerY: 75 } });
  });

  it("필드 흐림은 누른 자리에서 가장 가까운 핀을 골라 끄는 동안 그 핀만 옮긴다", () => {
    const { onApply } = renderDialog();
    fireEvent.click(effectButton("필드 흐림"));
    const canvas = document.querySelector<HTMLCanvasElement>('[data-gallery-preview-canvas="result"]')!;
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 100, right: 200, bottom: 100, x: 0, y: 0, toJSON: () => ({}) });
    canvas.hasPointerCapture = () => true;
    // 기본 핀 1 은 (50, 60) px, 핀 2 는 (150, 40) px 이다. 핀 2 근처를 누르고 끈다.
    fireEvent.pointerDown(canvas, { button: 0, pointerId: 1, clientX: 140, clientY: 45 });
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 180, clientY: 50 });
    // 끄는 도중 핀 1 에 더 가까워져도 누를 때 고른 핀 2 를 계속 옮긴다.
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 60, clientY: 62 });
    expect((screen.getByLabelText("핀 2 X") as HTMLInputElement).value).toBe("30");
    expect((screen.getByLabelText("핀 2 Y") as HTMLInputElement).value).toBe("62");
    expect((screen.getByLabelText("핀 1 X") as HTMLInputElement).value).toBe("25");
    fireEvent.click(screen.getByRole("button", { name: "적용" }));
    expect(onApply.mock.calls[0]![0].filterGallery.entries[0]).toMatchObject({
      id: "blur.field",
      params: { pin1X: 25, pin1Y: 60, pin2X: 30, pin2Y: 62 },
    });
  });

  it("중심이 없는 효과는 미리보기를 눌러도 매개변수가 바뀌지 않는다", () => {
    const { onApply } = renderDialog();
    fireEvent.click(effectButton("명도 반전"));
    const canvas = document.querySelector<HTMLCanvasElement>('[data-gallery-preview-canvas="result"]')!;
    fireEvent.pointerDown(canvas, { button: 0, pointerId: 1, clientX: 20, clientY: 30 });
    expect(document.querySelector("[data-gallery-preview-pick-hint]")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "적용" }));
    expect(onApply.mock.calls[0]![0].filterGallery.entries).toEqual([{ id: "color.value-invert", params: {} }]);
  });

  it("빈 스택을 적용하면 필드를 지우는 패치를 넘긴다", () => {
    const { onApply } = renderDialog({
      image: { filterGallery: { version: 1, seed: 9, entries: [{ id: "color.value-invert", params: {} }] } },
    });
    fireEvent.click(screen.getByRole("button", { name: "명도 반전 빼기" }));
    fireEvent.click(screen.getByRole("button", { name: "적용" }));
    expect(onApply.mock.calls[0]![0]).toEqual({ filterGallery: undefined });
  });

  it("대화상자 안 결과 미리보기 창이 계산할 수 없는 경우를 캔버스 미리보기로 안내한다", () => {
    renderDialog();
    const preview = screen.getByRole("region", { name: "결과 미리보기" });
    // 크기를 모르는 대상은 계산하지 않고, 원본 보기·실제 크기 단추도 끈다. 캔버스 미리보기는 켠 채 연다.
    expect(within(preview).getByRole("status").textContent).toMatch(/미리볼 크기를 알 수 없어요/u);
    expect((within(preview).getByRole("button", { name: /원본 보기/u }) as HTMLButtonElement).disabled).toBe(true);
    expect((within(preview).getByRole("button", { name: /실제 크기/u }) as HTMLButtonElement).disabled).toBe(true);
    const toggle = screen.getByRole("button", { name: /^캔버스 미리보기$/u });
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    // 캔버스 미리보기를 끄면 안내 옆에 다시 켜는 단추가 생긴다.
    expect(within(preview).queryByRole("button", { name: "캔버스 미리보기 켜기" })).toBeNull();
    fireEvent.click(toggle);
    fireEvent.click(within(preview).getByRole("button", { name: "캔버스 미리보기 켜기" }));
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    cleanup();
    // 캔버스가 필터를 끄는 크기(16M 픽셀 초과)는 그 사실을 알린다.
    renderDialog({ image: { width: 5000, height: 4000 }, imageSrc: "data:image/png;base64,AAAA" });
    expect(screen.getByText(/이미지가 커서\(5000×4000px\)/u)).toBeTruthy();
    cleanup();
    // 크기는 알지만 원본 주소가 없으면 그렇게 알린다.
    renderDialog({ image: { width: 320, height: 200 } });
    expect(screen.getByText(/미리볼 원본이 없어요/u)).toBeTruthy();
  });

  it("캔버스 미리보기 켜기·끄기는 따로 이름이 붙어 있다", async () => {
    const { onPreview } = renderDialog();
    fireEvent.click(effectButton("명도 반전"));
    const toggle = screen.getByRole("button", { name: /^캔버스 미리보기$/u });
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    await waitFor(() => expect(onPreview).toHaveBeenLastCalledWith(null));
  });

  it("대화상자 안 미리보기가 결과를 보일 수 있으면 캔버스 미리보기는 꺼 둔 채 열고, 켜면 캔버스 패치를 알린다", async () => {
    const { onPreview } = renderDialog({ image: { width: 320, height: 200 }, imageSrc: "data:image/png;base64,AAAA" });
    fireEvent.click(effectButton("명도 반전"));
    const toggle = screen.getByRole("button", { name: /^캔버스 미리보기$/u });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    await waitFor(() => expect(onPreview).toHaveBeenCalled());
    expect(onPreview).not.toHaveBeenCalledWith(expect.objectContaining({ filterGallery: expect.anything() }));
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    await waitFor(() => expect(onPreview).toHaveBeenLastCalledWith(
      expect.objectContaining({ filterGallery: expect.objectContaining({ entries: [{ id: "color.value-invert", params: {} }] }) }),
    ));
  });

  it("작업량 표시가 이 조합을 적용할 수 있는 가장 큰 이미지 크기를 알린다", () => {
    renderDialog();
    // 가벼운 효과 하나는 상한이 충분히 커서 등급만 보인다.
    fireEvent.click(effectButton("명도 반전"));
    expect(screen.getByText("작업량: 가벼움")).toBeTruthy();
    // 무거운 겹을 쌓으면 적용되는 가장 큰 크기(MP·정사각 px)를 함께 보인다.
    for (let index = 0; index < 3; index += 1) fireEvent.click(effectButton("팔레트 나이프"));
    expect(screen.getByText(/^작업량: .+ · 약 \d+\.\dMP\([\d,]+×[\d,]+px\)까지 적용돼요/u)).toBeTruthy();
  });

  it("검색과 분류로 효과 목록을 좁힌다", () => {
    renderDialog();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Paint.NET · 디더링" } });
    const list = screen.getByRole("list", { name: "효과 목록" });
    expect(within(list).getAllByRole("button")).toHaveLength(1);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: /^노이즈 \d+$/u }));
    for (const button of within(list).getAllByRole("button")) expect(button.textContent).toContain("노이즈");
  });

  it("미리보기를 캔버스 패치로 알리고 닫힐 때 거둬들인다", async () => {
    const { onPreview } = renderDialog();
    fireEvent.click(effectButton("명도 반전"));
    await waitFor(() => expect(onPreview).toHaveBeenLastCalledWith(
      expect.objectContaining({ filterGallery: expect.objectContaining({ entries: [{ id: "color.value-invert", params: {} }] }) }),
    ));
    cleanup();
    expect(onPreview).toHaveBeenLastCalledWith(null);
  });

  it("잠겨 있으면 효과를 더하거나 적용할 수 없고 사유를 보여 준다", () => {
    const { onApply } = renderDialog({ mutationLocked: true, mutationLockReason: "문서가 잠겨 있어요." });
    expect(screen.getByText("문서가 잠겨 있어요.")).toBeTruthy();
    expect((effectButton("명도 반전") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "적용" }));
    expect(onApply).not.toHaveBeenCalled();
  });

  it("선택 레이어의 원본 복구를 안내하고 효과 스택에는 이미지 마스크를 적용하지 않는다", () => {
    const { onApply } = renderDialog({ targetKind: "layer-composite", selectionAvailable: true });
    const dialog = screen.getByRole("dialog", { name: "필터 갤러리" });
    expect(dialog.getAttribute("aria-describedby")).toContain("studio-filter-gallery-description");
    const note = document.getElementById("studio-filter-gallery-description");
    expect(note?.textContent).toContain("선택한 레이어에만 효과를 적용해요.");
    expect(note?.textContent).toContain("실행 취소하면 원본이 다시 보여요.");
    expect(screen.queryByRole("radio", { name: "선택 안" })).toBeNull();
    fireEvent.click(effectButton("명도 반전"));
    fireEvent.click(screen.getByRole("button", { name: "적용" }));
    expect(onApply.mock.calls[0]?.[2]).toBe("whole");
  });

  it("선택 영역이 있으면 선택 안·밖 적용 범위를 고른다", () => {
    const { onApply } = renderDialog({ selectionAvailable: true });
    fireEvent.click(effectButton("명도 반전"));
    fireEvent.click(screen.getByRole("radio", { name: "선택 밖" }));
    fireEvent.click(screen.getByRole("button", { name: "선택 밖에 적용" }));
    expect(onApply.mock.calls[0]![2]).toBe("outside");
  });
});

describe("필터 갤러리 기록 분류(ibisPaint History)", () => {
  it("적용한 효과를 기록하고, 다음에 열면 '기록' 분류에 최근 것부터 보여 준다", () => {
    const first = renderDialog();
    expect(screen.queryByRole("button", { name: /^기록 \d+$/u })).toBeNull();
    fireEvent.click(effectButton("명도 반전"));
    fireEvent.click(effectButton("닷지 / 번"));
    fireEvent.click(screen.getByRole("button", { name: "적용" }));
    expect(first.onApply).toHaveBeenCalledTimes(1);
    cleanup();
    document.body.replaceChildren();

    renderDialog();
    fireEvent.click(screen.getByRole("button", { name: "기록 2" }));
    const list = screen.getByRole("list", { name: "효과 목록" });
    const labels = within(list).getAllByRole("button").map((button) => button.textContent ?? "");
    expect(labels).toHaveLength(2);
    expect(labels[0]).toContain("닷지 / 번");
    expect(labels[1]).toContain("명도 반전");
  });

  it("숨긴 겹은 기록하지 않는다", () => {
    renderDialog();
    fireEvent.click(effectButton("명도 반전"));
    fireEvent.click(screen.getByRole("button", { name: "명도 반전 끄기" }));
    fireEvent.click(screen.getByRole("button", { name: "적용" }));
    cleanup();
    document.body.replaceChildren();
    renderDialog();
    expect(screen.queryByRole("button", { name: /^기록 \d+$/u })).toBeNull();
  });
});

describe("필터 갤러리 실행 취소·다시 실행(Procreate Undo the last change)", () => {
  const undoButton = (): HTMLButtonElement => screen.getByRole("button", { name: "되돌리기" }) as HTMLButtonElement;
  const redoButton = (): HTMLButtonElement => screen.getByRole("button", { name: "다시 하기" }) as HTMLButtonElement;
  const stackRowCount = (): number => {
    const list = screen.queryByRole("list", { name: "쌓인 효과" });
    return list ? within(list).getAllByRole("listitem").length : 0;
  };
  const appliedEntries = (onApply: ReturnType<typeof vi.fn>) => {
    fireEvent.click(screen.getByRole("button", { name: "적용" }));
    return onApply.mock.calls[0]![0].filterGallery.entries;
  };

  it("효과를 더한 걸음을 되돌리고 다시 하며, 되돌린 뒤 새로 바꾸면 다시 하기 목록을 버린다", () => {
    const { onApply } = renderDialog();
    expect(undoButton().disabled).toBe(true);
    expect(redoButton().disabled).toBe(true);
    fireEvent.click(effectButton("명도 반전"));
    fireEvent.click(effectButton("닷지 / 번"));
    fireEvent.click(undoButton());
    expect(stackRowCount()).toBe(1);
    expect(redoButton().disabled).toBe(false);
    fireEvent.click(redoButton());
    expect(stackRowCount()).toBe(2);
    expect(redoButton().disabled).toBe(true);
    fireEvent.click(undoButton());
    fireEvent.click(effectButton("레티넥스"));
    expect(redoButton().disabled).toBe(true);
    expect(appliedEntries(onApply).map((entry: { id: string }) => entry.id)).toEqual(["color.value-invert", "color.retinex"]);
  });

  it("같은 슬라이더를 잇달아 끌면 한 걸음으로 묶고, 고르기는 한 번이 한 걸음이다", () => {
    const { onApply } = renderDialog();
    fireEvent.click(effectButton("닷지 / 번"));
    for (const value of ["50", "60", "70"]) fireEvent.change(screen.getByLabelText("노출"), { target: { value } });
    fireEvent.click(undoButton());
    expect((screen.getByLabelText("노출") as HTMLInputElement).value).toBe("40");
    expect(stackRowCount()).toBe(1);
    fireEvent.change(screen.getByLabelText("방식"), { target: { value: "burn" } });
    fireEvent.change(screen.getByLabelText("범위"), { target: { value: "shadows" } });
    fireEvent.change(screen.getByLabelText("범위"), { target: { value: "highlights" } });
    fireEvent.click(undoButton());
    expect(appliedEntries(onApply)).toEqual([
      { id: "color.dodge-burn", params: { mode: "burn", range: "shadows", exposure: 40 } },
    ]);
  });

  it("값이 그대로인 조작은 걸음을 늘리지 않는다", () => {
    renderDialog();
    fireEvent.click(effectButton("닷지 / 번"));
    fireEvent.click(screen.getByRole("button", { name: "기본값으로" }));
    fireEvent.click(undoButton());
    expect(stackRowCount()).toBe(0);
    expect(undoButton().disabled).toBe(true);
  });

  it("Ctrl/⌘+Z 로 되돌리고 Ctrl/⌘+Shift+Z·Ctrl+Y 로 다시 하며, 검색 칸에서는 브라우저 글자 되돌리기에 맡긴다", () => {
    renderDialog();
    fireEvent.click(effectButton("명도 반전"));
    const dialog = screen.getByRole("dialog", { name: "필터 갤러리" });
    fireEvent.keyDown(dialog, { key: "z", ctrlKey: true });
    expect(stackRowCount()).toBe(0);
    fireEvent.keyDown(dialog, { key: "Z", ctrlKey: true, shiftKey: true });
    expect(stackRowCount()).toBe(1);
    fireEvent.keyDown(dialog, { key: "z", metaKey: true });
    expect(stackRowCount()).toBe(0);
    fireEvent.keyDown(dialog, { key: "y", ctrlKey: true });
    expect(stackRowCount()).toBe(1);
    // 한글 자판처럼 글자가 영문이 아니어도 물리 키로 본다.
    fireEvent.keyDown(dialog, { key: "ㅋ", code: "KeyZ", ctrlKey: true });
    expect(stackRowCount()).toBe(0);
    fireEvent.keyDown(screen.getByRole("searchbox", { name: "효과 검색" }), { key: "y", ctrlKey: true });
    expect(stackRowCount()).toBe(0);
  });

  it("되돌리기 버튼이 꺼지면 다시 하기 버튼으로, 포커스가 있던 겹이 사라지면 대화상자로 포커스를 옮긴다", () => {
    renderDialog();
    fireEvent.click(effectButton("명도 반전"));
    const undo = undoButton();
    undo.focus();
    fireEvent.click(undo);
    expect(undo.disabled).toBe(true);
    expect(document.activeElement).toBe(redoButton());
    fireEvent.click(redoButton());
    const toggle = screen.getByRole("button", { name: "명도 반전 끄기" });
    toggle.focus();
    fireEvent.keyDown(toggle, { key: "z", ctrlKey: true });
    expect(stackRowCount()).toBe(0);
    expect(document.activeElement).toBe(screen.getByRole("dialog", { name: "필터 갤러리" }));
  });

  it("잠겨 있으면 되돌리기·다시 하기도 할 수 없다", () => {
    renderDialog({ mutationLocked: true, initialDraft: { kind: "filter-gallery", stack: { version: 1, seed: 1, entries: [{ id: "color.value-invert", params: {} }] } } });
    fireEvent.keyDown(screen.getByRole("dialog", { name: "필터 갤러리" }), { key: "z", ctrlKey: true });
    expect(stackRowCount()).toBe(1);
    expect(undoButton().disabled).toBe(true);
  });
});

describe("필터 갤러리 조건부 표시(visibleWhen)", () => {
  it("기준 값을 바꾸면 숨은 칸이 나타나고, 다시 숨겨도 넣어 둔 값은 스택에 남는다", () => {
    const { onApply } = renderDialog();
    fireEvent.click(effectButton("그라데이션 칠하기"));
    // 처음에는 모양이 직선이고 중간 마디가 꺼져 있어 타원 비율과 중간 마디의 칸이 없다.
    expect(screen.queryByLabelText("타원 비율")).toBeNull();
    expect(screen.queryByLabelText("중간 위치")).toBeNull();
    expect(screen.queryByLabelText("중간 색")).toBeNull();
    fireEvent.change(screen.getByLabelText("모양"), { target: { value: "ellipse" } });
    fireEvent.change(screen.getByLabelText("타원 비율"), { target: { value: "30" } });
    fireEvent.click(screen.getByLabelText("중간 마디"));
    fireEvent.change(screen.getByLabelText("중간 위치"), { target: { value: "40" } });
    expect(screen.getByLabelText("중간 색")).toBeTruthy();
    // 다른 중간 마디의 칸은 그 마디를 켜야 나온다.
    expect(screen.queryByLabelText("중간 위치 2")).toBeNull();
    // 기준 값을 되돌리면 다시 숨고, 또 켜면 넣어 둔 값이 그대로 보인다.
    fireEvent.change(screen.getByLabelText("모양"), { target: { value: "circle" } });
    expect(screen.queryByLabelText("타원 비율")).toBeNull();
    fireEvent.click(screen.getByLabelText("중간 마디"));
    expect(screen.queryByLabelText("중간 위치")).toBeNull();
    fireEvent.click(screen.getByLabelText("중간 마디"));
    expect((screen.getByLabelText("중간 위치") as HTMLInputElement).value).toBe("40");
    fireEvent.click(screen.getByLabelText("중간 마디"));
    // "그라데이션만 남기기"는 합성 방식을 쓰지 않아 그 칸을 숨긴다.
    expect(screen.getByLabelText("합성 방식")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("칠 범위"), { target: { value: "replace" } });
    expect(screen.queryByLabelText("합성 방식")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "적용" }));
    expect(onApply.mock.calls[0]![0].filterGallery.entries[0]).toMatchObject({
      id: "render.gradient",
      params: { shape: "circle", aspect: 30, middle: false, middlePosition: 40, coverage: "replace", blend: "replace" },
    });
  });
});
