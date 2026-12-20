// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { STUDIO_VRM_HAIR_CLIPS } from "./studio-vrm-hair-clips";
import { DEFAULT_VRM_PROP_RIG_METRICS } from "./studio-vrm-prop-rig";
import { createPropInstance } from "./studio-vrm-props";
import { StudioVrmPropPanel } from "./StudioVrmPropPanel";

import { useI18n } from "@/shared/lib/i18n";

const originalLang = useI18n.getState().lang;
beforeEach(() => { useI18n.setState({ lang: "ko" }); });
afterEach(() => {
  cleanup();
  useI18n.setState({ lang: originalLang });
});

describe("머리핀 정밀 편집의 언어 전환", () => {
  it.each(STUDIO_VRM_HAIR_CLIPS)("$id의 카드·위치·채색 안내가 같은 장식을 가리킨다", (clip) => {
    const item = createPropInstance(clip.id, "clip");
    const glasses = createPropInstance("glasses", "glasses");
    if (!item || !glasses) throw new Error("테스트 소품을 만들지 못했어요.");
    const onAdd = vi.fn();
    const onUpdate = vi.fn();
    const onInspect = vi.fn();
    render(<StudioVrmPropPanel vrmReady rigMetrics={DEFAULT_VRM_PROP_RIG_METRICS}
      items={[item, glasses]} selectedUid={item.uid} onInspect={onInspect}
      onSelect={vi.fn()} onAdd={onAdd} onUpdate={onUpdate} onRemove={vi.fn()} onClear={vi.fn()} />);

    fireEvent.click(screen.getByText("전체 소품 찾기"));
    const search = screen.getByRole("searchbox");
    fireEvent.change(search, { target: { value: clip.label } });
    expect(screen.getByRole("button", { name: `${clip.label} 추가. ${clip.hint}` })).toBeTruthy();
    expect(screen.getByRole("heading", { name: `${clip.label} 편집` })).toBeTruthy();
    expect(screen.getByText(clip.hint)).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "모양" }));
    expect(screen.getByLabelText(`${clip.label} ${clip.colorLabel}`)).toBeTruthy();

    expect(screen.getByRole("button", { name: "안경 제거" })).toBeTruthy();
    act(() => useI18n.setState({ lang: "en" }));
    expect(screen.getByRole("heading", { name: `Edit ${clip.labelEn}` })).toBeTruthy();
    expect(screen.getByText(clip.hintEn)).toBeTruthy();
    expect(screen.queryByText(clip.hint)).toBeNull();
    expect(screen.getByRole("button", { name: `${clip.labelEn} Right temple` })).toBeTruthy();
    expect(screen.getByRole("button", { name: `Remove ${clip.labelEn}` })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remove Glasses" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "안경 제거" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: `Inspect placement of ${clip.labelEn}` }));
    expect(onInspect).toHaveBeenCalledExactlyOnceWith(item);
    expect(onUpdate).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(`${clip.labelEn} ${clip.colorLabelEn}`), { target: { value: "#123456" } });
    expect(onUpdate).toHaveBeenCalledExactlyOnceWith(item.uid, { color: "#123456" });

    fireEvent.change(search, { target: { value: clip.labelEn.toUpperCase() } });
    fireEvent.click(screen.getByRole("button", { name: `Add ${clip.labelEn}. ${clip.hintEn}` }));
    expect(onAdd).toHaveBeenCalledExactlyOnceWith(clip.id);
    expect(screen.getAllByRole("button", { name: `Add ${clip.labelEn}. ${clip.hintEn}` })).toHaveLength(2);
  });
});
