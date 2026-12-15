// @vitest-environment jsdom

import { useEffect, useLayoutEffect, useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { probeCharacterShaperWebGl } from "../character-platform/sculpt-workspace/character-sculpt-entry";
import { createDefaultStudioVrmSceneDocument } from "./studio-vrm-scene-document";
import { StudioVrmPoser } from "./StudioVrmPoser";
import type { StudioVrmPoserProps } from "./StudioVrmPoserTypes";

const signals = vi.hoisted(() => ({
  props: vi.fn<(props: StudioVrmPoserProps) => void>(),
  ownerMounted: vi.fn(),
  ownerUnmounted: vi.fn(),
  runtimeOpened: vi.fn(),
  runtimeClosed: vi.fn(),
  rendererMounted: vi.fn(),
  rendererUnmounted: vi.fn(),
  onClose: vi.fn(),
  onInsert: vi.fn(),
  failRender: false,
}));

vi.mock("../character-platform/sculpt-workspace/character-sculpt-entry", async (importOriginal) => ({
  ...await importOriginal<typeof import("../character-platform/sculpt-workspace/character-sculpt-entry")>(),
  probeCharacterShaperWebGl: vi.fn(() => "unsupported"),
}));

vi.mock("./useStudioVrmPoserController", () => ({
  useStudioVrmPoserController: function useController(props: StudioVrmPoserProps) {
    const [draft, setDraft] = useState("기존 포즈");
    signals.props(props);
    useEffect(() => {
      signals.ownerMounted();
      return () => { signals.ownerUnmounted(); };
    }, []);
    useEffect(() => {
      if (!props.open) return;
      signals.runtimeOpened();
      return () => { signals.runtimeClosed(); };
    }, [props.open]);
    return { ...props, draft, setDraft };
  },
}));

interface DialogHost extends StudioVrmPoserProps {
  readonly draft: string;
  readonly setDraft: (value: string) => void;
}

vi.mock("./StudioVrmPoserDialog", () => ({
  StudioVrmPoserDialog: function Dialog({ h }: { readonly h: DialogHost }) {
    // R3F의 실제 GPU 생성은 마운트 효과에서 시작한다. 이 효과 자체가 호출되지 않아야 한다.
    useLayoutEffect(() => {
      signals.rendererMounted();
      return () => { signals.rendererUnmounted(); };
    }, []);
    if (signals.failRender) throw new Error("Error creating WebGL context.");
    return <section data-testid="poser-dialog">
      <input aria-label="포즈 작업 이름" value={h.draft} onChange={(event) => h.setDraft(event.target.value)} />
      <button type="button" onClick={h.onClose}>포저 닫기</button>
    </section>;
  },
}));

function Harness({ initiallyOpen = false, retainOwner = true, sourceProps = {} }: {
  readonly initiallyOpen?: boolean;
  readonly retainOwner?: boolean;
  readonly sourceProps?: Partial<Omit<StudioVrmPoserProps, "open" | "onClose">>;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  const [manuscript, setManuscript] = useState("원고의 획");
  return <>
    <input aria-label="원고 내용" value={manuscript} onChange={(event) => setManuscript(event.target.value)} />
    <button type="button" onClick={() => setOpen(true)}>포저 열기</button>
    {(retainOwner || open) ? <StudioVrmPoser
      onInsert={signals.onInsert}
      {...sourceProps}
      open={open}
      onClose={() => { signals.onClose(); setOpen(false); }}
    /> : null}
  </>;
}

const VISIBLE_RECTS: DOMRectList = Object.assign([new DOMRect(0, 0, 44, 44)], {
  item: (index: number) => index === 0 ? new DOMRect(0, 0, 44, 44) : null,
});

beforeEach(() => {
  vi.clearAllMocks();
  useI18n.setState({ lang: "ko" });
  vi.mocked(probeCharacterShaperWebGl).mockReset().mockReturnValue("unsupported");
  signals.failRender = false;
  // jsdom의 모달 초점 경계에만 레이아웃 측정값을 제공한다.
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue(VISIBLE_RECTS);
});

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("원고 VRM 포저의 최초 그래픽 지원 검사", () => {
  it("닫힌 소유자를 유지하고 지원 실패 시 renderer의 마운트 효과도 시작하지 않는다", () => {
    render(<Harness />);
    expect(probeCharacterShaperWebGl).not.toHaveBeenCalled();
    expect(signals.ownerMounted).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "포저 열기" }));

    expect(screen.getByRole("alertdialog", { name: "이 브라우저에서는 3D 편집기를 열 수 없어요" }).textContent).toContain("WebGL 2");
    expect(screen.queryByTestId("poser-dialog")).toBeNull();
    expect(signals.props.mock.calls.every(([props]) => props.open === false)).toBe(true);
    expect(signals.runtimeOpened).not.toHaveBeenCalled();
    expect(signals.rendererMounted).not.toHaveBeenCalled();
    expect(signals.ownerMounted).toHaveBeenCalledOnce();
    expect(signals.ownerUnmounted).not.toHaveBeenCalled();
    expect(signals.onInsert).not.toHaveBeenCalled();
  });

  it("재시도 중 같은 소유자를 유지하고 지원 복구 후 원래 씬과 콜백으로 한 번만 연다", () => {
    const initialScene = createDefaultStudioVrmSceneDocument();
    const onSeedObjectInsertConsumed = vi.fn();
    const onInsert = vi.fn();
    const sourceProps = { initialScene, initialDataUrl: "data:image/png;base64,cG9zZQ==", seedPropId: "book", onSeedObjectInsertConsumed, onInsert };
    render(<Harness initiallyOpen sourceProps={sourceProps} />);
    const notice = screen.getByRole("alertdialog");
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(screen.getByRole("alertdialog")).toBe(notice);
    expect(probeCharacterShaperWebGl).toHaveBeenCalledTimes(2);
    expect(signals.rendererMounted).not.toHaveBeenCalled();
    expect(signals.ownerUnmounted).not.toHaveBeenCalled();

    vi.mocked(probeCharacterShaperWebGl).mockReturnValue("supported");
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByRole("textbox", { name: "포즈 작업 이름" })).toHaveProperty("value", "기존 포즈");
    expect(signals.ownerMounted).toHaveBeenCalledOnce();
    expect(signals.ownerUnmounted).not.toHaveBeenCalled();
    expect(signals.runtimeOpened).toHaveBeenCalledOnce();
    expect(signals.rendererMounted).toHaveBeenCalledOnce();
    const admittedProps = signals.props.mock.lastCall?.[0];
    expect(admittedProps).toMatchObject({ ...sourceProps, open: true });
    expect(admittedProps?.initialScene).toBe(initialScene);
    expect(admittedProps?.onInsert).toBe(onInsert);
    expect(admittedProps?.onSeedObjectInsertConsumed).toBe(onSeedObjectInsertConsumed);
    expect(onInsert).not.toHaveBeenCalled();
    expect(onSeedObjectInsertConsumed).not.toHaveBeenCalled();
  });

  it("지원 확인 뒤 닫고 다시 열 때 재검사로 기존 포즈나 소유자를 초기화하지 않는다", () => {
    vi.mocked(probeCharacterShaperWebGl).mockReturnValue("supported");
    render(<Harness initiallyOpen />);
    fireEvent.change(screen.getByRole("textbox", { name: "포즈 작업 이름" }), { target: { value: "수정한 포즈" } });
    fireEvent.click(screen.getByRole("button", { name: "포저 닫기" }));
    expect(screen.queryByTestId("poser-dialog")).toBeNull();
    expect(signals.runtimeClosed).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "포저 열기" }));
    expect(screen.getByRole("textbox", { name: "포즈 작업 이름" })).toHaveProperty("value", "수정한 포즈");
    expect(probeCharacterShaperWebGl).toHaveBeenCalledOnce();
    expect(signals.ownerMounted).toHaveBeenCalledOnce();
    expect(signals.ownerUnmounted).not.toHaveBeenCalled();
    expect(signals.rendererMounted).toHaveBeenCalledTimes(2);
  });

  it("원래 부모가 닫을 때 포저를 제거하는 정책과 원고 상태를 보존한다", () => {
    render(<Harness retainOwner={false} />);
    const manuscript = screen.getByRole("textbox", { name: "원고 내용" });
    fireEvent.change(manuscript, { target: { value: "저장 전 원고의 획" } });
    fireEvent.click(screen.getByRole("button", { name: "포저 열기" }));
    expect(signals.ownerMounted).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "원고로 돌아가기" }));
    expect(signals.onClose).toHaveBeenCalledOnce();
    expect(signals.ownerUnmounted).toHaveBeenCalledOnce();
    expect(signals.rendererMounted).not.toHaveBeenCalled();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByRole("textbox", { name: "원고 내용" })).toBe(manuscript);
    expect(manuscript).toHaveProperty("value", "저장 전 원고의 획");
  });

  it("지원되는 환경의 후속 렌더 오류는 기존 surface 복구 화면에서 처리한다", () => {
    vi.mocked(probeCharacterShaperWebGl).mockReturnValue("supported");
    signals.failRender = true;
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    render(<Harness initiallyOpen />);
    expect(screen.getByRole("alertdialog", { name: "3D VRM 포저를 계속 열 수 없어요." })).toBeTruthy();
    signals.failRender = false;
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByTestId("poser-dialog")).toBeTruthy();
  });
});
