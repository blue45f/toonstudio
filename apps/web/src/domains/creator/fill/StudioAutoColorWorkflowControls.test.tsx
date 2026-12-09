// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { StudioAutoColorWorkflowControls } from "./StudioAutoColorWorkflowControls";
import { studioAutoColorWorkflowCopy } from "./studio-auto-color-workflow-ui-copy";
import { studioAutoColorWorkflowSelectionReason, type StudioAutoColorWorkflowSelection } from "./studio-auto-color-workflow-selection";
import type { StudioAutoColorWorkflowPort } from "./studio-auto-color-workflow-contract";

beforeEach(() => { useI18n.getState().setLang("ko"); });
afterEach(() => { cleanup(); useI18n.getState().setLang("ko"); });

const sources: StudioAutoColorWorkflowPort["sourceOptions"] = [
  { id: "line", name: "Line art", contentKey: "line.png", geometryKey: "line", hidden: false, unavailableReason: null },
  { id: "character", name: "Hidden hint", contentKey: "hint.png", geometryKey: "hint", hidden: true, unavailableReason: null },
  { id: "background", name: "Background hint", contentKey: "bg.png", geometryKey: "bg", hidden: false, unavailableReason: null },
];
const selection: StudioAutoColorWorkflowSelection = {
  sourceLayerId: "line", characterKind: "image", characterLayerId: "character", backgroundLayerId: "background", splitBackground: true,
};

function props() {
  return { sources, selection, selectedLayerId: "line", onChange: vi.fn(), onSelectSource: vi.fn(),
    automatic: false, running: false, queued: false, onAutomaticChange: vi.fn(),
    unavailableReason: null, backgroundStatus: "separated" as const, status: null };
}

describe("채색 역할과 자동 옵션 화면", () => {
  it("영문 화면에서 실제 힌트 역할과 숨김 이미지를 구분하고 명시한 변경만 전달한다", () => {
    useI18n.getState().setLang("en");
    const input = props();
    const view = render(<StudioAutoColorWorkflowControls {...input} />);
    const character = screen.getByRole("combobox", { name: "Character hint image" });
    const hidden = within(character).getByRole("option", { name: "Hidden hint · Hidden" });
    if (!(hidden instanceof HTMLOptionElement)) throw new Error("실제 이미지 option이 필요해요.");
    expect(hidden.disabled).toBe(false);
    const duplicate = within(character).getByRole("option", { name: "Line art" });
    if (!(duplicate instanceof HTMLOptionElement)) throw new Error("중복 이미지 option이 필요해요.");
    expect(duplicate.disabled).toBe(true);
    expect(screen.getByRole("combobox", { name: "Line art" })).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Background hint image" })).toBeTruthy();
    fireEvent.change(screen.getByRole("combobox", { name: "Character hint input" }), { target: { value: "strokes" } });
    expect(input.onChange).toHaveBeenCalledExactlyOnceWith({ ...selection, characterKind: "strokes" });
    fireEvent.click(screen.getByRole("checkbox", { name: /^Apply base color when hints change/u }));
    expect(input.onAutomaticChange).toHaveBeenCalledExactlyOnceWith(true);
    expect(view.container.textContent).not.toMatch(/[가-힣]/u);
    expect(view.container.textContent).toContain("local region coloring");
    expect(view.container.textContent).toContain("opaque color marks on a transparent image");
  });

  it("입력이 무효여도 켜진 자동 옵션은 끌 수 있고 실제 중복 역할은 거절한다", () => {
    const input = props();
    const duplicate = { ...selection, characterLayerId: "line" };
    const reason = studioAutoColorWorkflowSelectionReason(duplicate, {
      sourceOptions: sources, selectedLayerId: "line", scopeKey: "doc", toolKey: "select",
      begin: () => null, selectSource: () => false, prepare: async () => { throw new Error("계획하지 않음"); },
      apply: () => ({ ok: false, reason: "적용하지 않음" }), cancel: vi.fn(),
    });
    expect(reason).toBe(studioAutoColorWorkflowCopy("duplicate"));
    const view = render(<StudioAutoColorWorkflowControls {...input} unavailableReason={reason} />);
    const checkbox = screen.getByRole("checkbox", { name: /^힌트가 바뀌면 밑색 자동 적용/u });
    if (!(checkbox instanceof HTMLInputElement)) throw new Error("실제 자동 checkbox가 필요해요.");
    expect(checkbox.disabled).toBe(true);
    view.rerender(<StudioAutoColorWorkflowControls {...input} automatic unavailableReason={reason} />);
    expect(checkbox.disabled).toBe(false);
    fireEvent.click(checkbox);
    expect(input.onAutomaticChange).toHaveBeenCalledExactlyOnceWith(false);
  });
});
