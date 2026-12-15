// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioInspectorMultiSelectionSection } from "../StudioInspectorMultiSelectionSection";
import { applyStudioMultiTextFill } from "./studio-multi-text-style";

import type { StudioColorFieldProps } from "../color/StudioColorField";
import type { El, TextEl } from "../studio-element-model";
import type { StudioInspectorAsideModel } from "../useStudioInspectorAsideModel";

import { useI18n } from "@/shared/lib/i18n";

vi.mock("../color/StudioColorField", () => ({
  StudioColorField: ({ label, onRequestCanvasEyedropper, onChange }: StudioColorFieldProps) => (
    <div>
      <button aria-label={`sample-${label}`} onClick={onRequestCanvasEyedropper}>색 추출</button>
      <button aria-label={`apply-${label}`} onClick={() => onChange("#abcdef")}>색 적용</button>
    </div>
  ),
}));
vi.mock("../StudioInspectorBatchRenameSection", () => ({ StudioInspectorBatchRenameSection: () => null }));
vi.mock("../StudioInspectorOrderAlignSection", () => ({ StudioInspectorSelectionActions: () => null }));
vi.mock("../StudioInspectorUtilityPanels", () => ({ StudioInspectorMutationLockNotice: () => null }));

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

function text(id: string, extra: Partial<TextEl> & { locked?: boolean } = {}): TextEl {
  return { id, type: "text", text: id, x: 0, y: 0, width: 180, fontSize: 24, fill: "#111111", rotation: 0, ...extra };
}

function modelFor(elements: El[], overrides: Partial<StudioInspectorAsideModel> = {}): StudioInspectorAsideModel {
  return {
    alignSelected: vi.fn(), announceDrawingShortcut: vi.fn(), commit: vi.fn(() => true),
    commitCoalesced: vi.fn(), elements, ensureRecentColorsLoaded: vi.fn(),
    finishPatchElCoalescing: vi.fn(), groups: [], disarmAllPixelTools: vi.fn(),
    duplicateSelected: vi.fn(), inspectorInteractionPolicy: { selection: { disabled: false, reason: "" } },
    inspectorTransientOwners: [], marqueeIds: elements.map((element) => element.id),
    recentColors: [], rememberColor: vi.fn(), removeSelected: vi.fn(), reorder: vi.fn(),
    requestInspectorColorSample: undefined, ...overrides,
  } as unknown as StudioInspectorAsideModel;
}

describe("여러 글 스타일의 지연 입력과 표시", () => {
  it("색 추출을 기다리는 동안 편집한 글과 추가된 요소를 보존한다", () => {
    let sampled: ((color: string) => void) | undefined;
    const initial = modelFor([text("a"), text("b")], {
      requestInspectorColorSample: (callback) => { sampled = callback; },
    });
    const { rerender } = render(<StudioInspectorMultiSelectionSection model={initial} />);
    fireEvent.click(screen.getByRole("button", { name: "sample-글자 색" }));
    const latest = [text("a", { text: "새로 편집한 글" }), text("b"), text("added")];
    rerender(<StudioInspectorMultiSelectionSection model={{ ...initial, elements: latest }} />);
    act(() => sampled?.("#abcdef"));
    expect(initial.commit).toHaveBeenCalledTimes(1);
    const next = vi.mocked(initial.commit).mock.calls[0]?.[0] ?? [];
    expect(next).toHaveLength(3);
    expect(next[0]).toMatchObject({ text: "새로 편집한 글", fill: "#abcdef" });
    expect(next[2]).toBe(latest[2]);
  });

  it("최종 커밋이 거부되면 추출 색을 최근 색상에 기록하지 않는다", () => {
    let sampled: ((color: string) => void) | undefined;
    const initial = modelFor([text("a"), text("b")], {
      commit: vi.fn(() => false),
      requestInspectorColorSample: (callback) => { sampled = callback; },
    });
    render(<StudioInspectorMultiSelectionSection model={initial} />);
    fireEvent.click(screen.getByRole("button", { name: "sample-글자 색" }));
    act(() => sampled?.("#abcdef"));
    expect(initial.commit).toHaveBeenCalledTimes(1);
    expect(initial.rememberColor).not.toHaveBeenCalled();
  });

  it("패널을 닫은 뒤 돌아온 색 추출 결과는 적용하지 않는다", () => {
    let sampled: ((color: string) => void) | undefined;
    const initial = modelFor([text("a"), text("b")], {
      requestInspectorColorSample: (callback) => { sampled = callback; },
    });
    const { unmount } = render(<StudioInspectorMultiSelectionSection model={initial} />);
    fireEvent.click(screen.getByRole("button", { name: "sample-글자 색" }));
    unmount();
    act(() => sampled?.("#abcdef"));
    expect(initial.commit).not.toHaveBeenCalled();
  });

  it("색 추출 이후 선택이 바뀌면 이전 선택의 결과를 적용하지 않는다", () => {
    let sampled: ((color: string) => void) | undefined;
    const initial = modelFor([text("a"), text("b"), text("c")], {
      marqueeIds: ["a", "b"],
      requestInspectorColorSample: (callback) => { sampled = callback; },
    });
    const { rerender } = render(<StudioInspectorMultiSelectionSection model={initial} />);
    fireEvent.click(screen.getByRole("button", { name: "sample-글자 색" }));
    rerender(<StudioInspectorMultiSelectionSection model={{ ...initial, marqueeIds: ["b", "c"] }} />);
    act(() => sampled?.("#abcdef"));
    expect(initial.commit).not.toHaveBeenCalled();
  });

  it("색 추출 이후 문서의 편집 권한이 막히면 커밋하지 않는다", () => {
    let sampled: ((color: string) => void) | undefined;
    const initial = modelFor([text("a"), text("b")], {
      requestInspectorColorSample: (callback) => { sampled = callback; },
    });
    const { rerender } = render(<StudioInspectorMultiSelectionSection model={initial} />);
    fireEvent.click(screen.getByRole("button", { name: "sample-글자 색" }));
    const blocked = {
      ...initial,
      inspectorInteractionPolicy: {
        ...initial.inspectorInteractionPolicy,
        selection: { ...initial.inspectorInteractionPolicy.selection, disabled: true, reason: "편집 잠금" },
      },
    };
    rerender(<StudioInspectorMultiSelectionSection model={blocked} />);
    act(() => sampled?.("#abcdef"));
    expect(initial.commit).not.toHaveBeenCalled();
  });

  it("색 추출 대기 중 잠긴 글은 최신 잠금 상태로 제외한다", () => {
    let sampled: ((color: string) => void) | undefined;
    const initial = modelFor([text("a"), text("b")], {
      requestInspectorColorSample: (callback) => { sampled = callback; },
    });
    const { rerender } = render(<StudioInspectorMultiSelectionSection model={initial} />);
    fireEvent.click(screen.getByRole("button", { name: "sample-글자 색" }));
    const latest = [text("a", { locked: true }), text("b")];
    rerender(<StudioInspectorMultiSelectionSection model={{ ...initial, elements: latest }} />);
    act(() => sampled?.("#abcdef"));
    const next = vi.mocked(initial.commit).mock.calls[0]?.[0] ?? [];
    expect(next[0]).toBe(latest[0]);
    expect(next[1]).toMatchObject({ fill: "#abcdef" });
  });

  it("모두 잠긴 글은 편집 컨트롤 대신 잠금 이유를 보여 준다", () => {
    render(<StudioInspectorMultiSelectionSection model={modelFor([text("a", { locked: true }), text("b", { locked: true })])} />);
    expect(screen.queryByRole("slider", { name: "글자 크기" })).toBeNull();
    expect(screen.getByTestId("studio-multi-text-locked-note").textContent).toContain("잠긴 글 2개");
  });

  it("영어 로케일에서도 새 글자 크기 컨트롤을 읽을 수 있다", () => {
    useI18n.setState({ lang: "en" });
    render(<StudioInspectorMultiSelectionSection model={modelFor([text("a"), text("b")])} />);
    expect(screen.getByRole("slider", { name: "Text size" }).getAttribute("aria-valuetext")).toBe("24 pixels");
  });
});

describe("여러 글의 색을 실제 칠에 적용", () => {
  it("같은 기본색을 고른 경우에도 그라데이션 글을 단색으로 전환하고 원래 그라데이션 설정을 보존한다", () => {
    const original = text("a", { fillType: "gradient", gradientColorStart: "#ff0000", gradientColorEnd: "#0000ff" });
    const next = applyStudioMultiTextFill([original], ["a"], "#111111");
    expect(next[0]).toMatchObject({ fillType: "solid", fill: "#111111", gradientColorStart: "#ff0000", gradientColorEnd: "#0000ff" });
  });
});
