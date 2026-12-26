// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT as draft } from "./studio-bg3d-scene-document";
import { studioStageBackdrop } from "./studio-stage-sky";
import { StudioStageBackdropPicker } from "./StudioStageBackdropPicker";

afterEach(cleanup);

describe("장면 하늘과 주변 풍경", () => {
  it("골목 야경은 배경색을 유지한 채 끄거나 다시 켜며 투명 원고에서는 표시하지 않는다", () => {
    const onApply = vi.fn();
    const props = { onApply, transparent: false, lineArt: false, busy: false, showAlley: true };
    const scene = { ...draft, background: { ...draft.background, mode: "color" as const, color: "#162749", stageScenery: "street" as const } };
    const { rerender } = render(<StudioStageBackdropPicker {...props} scene={scene} />);
    fireEvent.click(screen.getByRole("button", { name: "골목 끝 야경", pressed: true }));
    expect(onApply).toHaveBeenCalledWith({ stageScenery: "plain" });
    rerender(<StudioStageBackdropPicker {...props} scene={{ ...scene, background: { ...scene.background, stageScenery: "plain" } }} />);
    fireEvent.click(screen.getByRole("button", { name: "골목 끝 야경", pressed: false }));
    expect(onApply).toHaveBeenLastCalledWith({ stageScenery: "street" });
    rerender(<StudioStageBackdropPicker {...props} scene={scene} transparent />);
    expect(screen.queryByRole("button", { name: "골목 끝 야경" })).toBeNull();
  });

  it("기본 원고는 풍경이 없고 첫 풍경에 맞는 하늘과 바닥을 함께 제안한다", () => {
    const onApply = vi.fn();
    render(<StudioStageBackdropPicker scene={draft} onApply={onApply} transparent={false} lineArt={false} busy={false} />);
    const group = within(screen.getByRole("group", { name: "주변 풍경" }));
    expect(group.getAllByRole("button")).toHaveLength(8);
    expect(group.getByRole("button", { name: "기본" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(group.getByRole("button", { name: "거리" }));
    expect(onApply).toHaveBeenCalledExactlyOnceWith({ ...studioStageBackdrop("apricot"), stageScenery: "street" });
  });

  it("강변과 해안 전환에서 선택한 하늘과 수동 지정 안개는 유지한다", () => {
    const onApply = vi.fn();
    const props = { onApply, transparent: false, lineArt: false, busy: false };
    const { rerender } = render(<StudioStageBackdropPicker scene={draft} {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "강변" }));
    expect(onApply).toHaveBeenCalledWith({ ...studioStageBackdrop("apricot"), stageScenery: "river" });
    const background = { ...draft.background, ...studioStageBackdrop("apricot"), stageScenery: "river" as const };
    rerender(<StudioStageBackdropPicker scene={{ ...draft, background }} {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "해안" }));
    expect(onApply).toHaveBeenLastCalledWith({ stageScenery: "coast", fogNear: 14, fogFar: 55 });
    const coast = { ...background, stageScenery: "coast" as const, fogNear: 11, fogFar: 63 };
    rerender(<StudioStageBackdropPicker scene={{ ...draft, background: coast }} {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "강변" }));
    expect(onApply).toHaveBeenLastCalledWith({ stageScenery: "river" });
    fireEvent.click(screen.getByRole("button", { name: "여명" }));
    expect(onApply).toHaveBeenLastCalledWith({ ...studioStageBackdrop("lilac"), fogNear: 11, fogFar: 63 });
  });

  it("옥상에서 하늘을 바꿔도 배경 끝까지 확보한 시야와 직접 지정한 안개 설정을 보존한다", () => {
    const onApply = vi.fn();
    const props = { onApply, transparent: false, lineArt: false, busy: false };
    const background = { ...draft.background, ...studioStageBackdrop("mist", "skyline", 13.22), stageScenery: "skyline" as const };
    const { rerender } = render(<StudioStageBackdropPicker scene={{ ...draft, background }} {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "안개" }));
    expect(onApply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "여명" }));
    expect(onApply).toHaveBeenCalledExactlyOnceWith(studioStageBackdrop("lilac", "skyline", 13.22));
    const custom = { ...background, fogEnabled: false, fogColor: "#7799cc" };
    rerender(<StudioStageBackdropPicker scene={{ ...draft, background: custom }} {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "저녁" }));
    expect(onApply).toHaveBeenLastCalledWith({
      ...studioStageBackdrop("apricot", "skyline", 13.22), fogEnabled: false, fogColor: "#7799cc",
    });
  });

  it("산수를 처음 고르면 안개 낀 하늘을 쓰고, 이미 고른 하늘은 바꾸지 않는다", () => {
    const onApply = vi.fn();
    const props = { onApply, transparent: false, lineArt: false, busy: false };
    const { rerender } = render(<StudioStageBackdropPicker scene={draft} {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "산수" }));
    expect(onApply).toHaveBeenCalledExactlyOnceWith({ ...studioStageBackdrop("mist"), stageScenery: "mountains" });

    const background = { ...draft.background, ...studioStageBackdrop("lilac") };
    rerender(<StudioStageBackdropPicker scene={{ ...draft, background }} {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "산수" }));
    expect(onApply).toHaveBeenLastCalledWith({ stageScenery: "mountains" });
  });

  it("다른 풍경을 고를 때 기존 하늘을 유지하고, 현재 풍경을 누르면 히스토리를 추가하지 않는다", () => {
    const onApply = vi.fn();
    const background = { ...draft.background, ...studioStageBackdrop("lilac"), stageScenery: "street" as const };
    render(<StudioStageBackdropPicker scene={{ background, lighting: draft.lighting }}
      onApply={onApply} transparent={false} lineArt={false} busy={false} />);
    const street = screen.getByRole("button", { name: "거리" });
    expect(street.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(street);
    expect(onApply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "공원" }));
    expect(onApply).toHaveBeenCalledExactlyOnceWith({ stageScenery: "park" });
    fireEvent.click(screen.getByRole("button", { name: "저녁" }));
    expect(onApply).toHaveBeenLastCalledWith(studioStageBackdrop("apricot"));
    fireEvent.click(screen.getByRole("button", { name: "흰 배경" }));
    expect(onApply).toHaveBeenLastCalledWith(expect.objectContaining({ stageScenery: "plain", skyPresetId: "blank" }));
  });

  it.each([[true, false], [false, true]])("투명 %s, 선화 %s에서 가려진 풍경을 바꾸지 않는다", (transparent, lineArt) => {
    render(<StudioStageBackdropPicker scene={draft} onApply={vi.fn()} transparent={transparent} lineArt={lineArt} busy={false} />);
    expect(screen.queryByRole("group", { name: "주변 풍경" })).toBeNull();
  });
});
