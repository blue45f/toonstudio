/* @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioWorkAssetSmartFiltersSchema } from "../contracts/studio-work-asset-contract";
import { gradientPresetLibrary } from "../filter/studio-gradient-map-library";
import { gradientMapFromFilterParams, gradientMapToFilterParams } from "../filter/studio-gradient-map-params";
import { StudioSmartFiltersPanel } from "../StudioSmartFiltersPanel";
import {
  normalizeStudioAdjustmentStack, serializeStudioAdjustmentStack,
  studioAdjustmentOperationToFilterFields, type StudioAdjustmentStack,
} from "../filter/adjustment-stack";
import { applyGradientMap } from "../workspace/gradient-map-filter";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function Cut({ onEdit }: { onEdit: (stack: StudioAdjustmentStack) => void }) {
  const [stack, setStack] = useState<StudioAdjustmentStack>({
    version: 1,
    entries: [{ id: "map", engine: "gradient-map", enabled: true, params: { preset: "mono" } }],
  });
  return <StudioSmartFiltersPanel stack={stack} onChange={(next) => { setStack(next); onEdit(next); }} />;
}

describe("그라데이션 맵 편집", () => {
  it("현재 컷에서 편집한 색상표를 다른 컷에서 다시 읽고 문서만으로 같은 픽셀을 출력한다", async () => {
    const first = render(<Cut onEdit={() => undefined} />);
    fireEvent.click(screen.getByRole("button", { name: /색상 지점 추가|Add color stop/ }));
    fireEvent.change(screen.getByLabelText(/지점 색상 2|Stop color 2/), { target: { value: "#2288cc" } });
    fireEvent.change(screen.getByRole("slider", { name: /지점 위치 2|Stop position 2/ }), { target: { value: "40" } });
    fireEvent.click(screen.getByRole("button", { name: /내 프리셋|My presets/ }));
    fireEvent.change(screen.getByRole("textbox", { name: /프리셋 이름|Preset name/ }), { target: { value: "밤 장면" } });
    fireEvent.click(screen.getByRole("button", { name: /프리셋 저장|Save preset/ }));
    expect(await screen.findByText(/현재 세션에 저장했어요|Saved for this session/)).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: /지점 삭제 2|Remove stop 2/ }));
    expect(screen.queryByRole("slider", { name: /지점 위치 3|Stop position 3/ })).toBeNull();
    first.unmount();

    const onEdit = vi.fn<(stack: StudioAdjustmentStack) => void>();
    render(<Cut onEdit={onEdit} />);
    fireEvent.click(screen.getByRole("button", { name: /내 프리셋|My presets/ }));
    await screen.findByRole("option", { name: "밤 장면" });
    fireEvent.change(screen.getByRole("combobox", { name: /저장한 프리셋|Saved presets/ }), { target: { value: "밤 장면" } });
    const saved = onEdit.mock.lastCall?.[0];
    if (!saved) throw new Error("프리셋을 적용한 컷이 저장되지 않았습니다.");
    const serialized = serializeStudioAdjustmentStack(saved);

    const entry = normalizeStudioAdjustmentStack(JSON.parse(serialized)).entries[0];
    if (!entry) throw new Error("저장한 그라데이션 맵 필터가 없습니다.");
    const map = studioAdjustmentOperationToFilterFields(entry).gradientMap;
    if (!map) throw new Error("사용자 색상표를 재생할 수 없습니다.");
    expect(map.stops).toEqual([
      { pos: 0, color: "#000000" }, { pos: 0.4, color: "#2288cc" }, { pos: 1, color: "#ffffff" },
    ]);
    const pixel = { width: 1, height: 1, data: new Uint8ClampedArray([102, 102, 102, 185]) };
    applyGradientMap(pixel, map);
    expect([...pixel.data]).toEqual([34, 136, 204, 185]);
  });

  it("저장소 쓰기 실패를 표시하고 현재 컷은 계속 편집할 수 있다", async () => {
    vi.spyOn(gradientPresetLibrary, "save").mockRejectedValue(new Error("quota"));
    render(<Cut onEdit={() => undefined} />);
    fireEvent.click(screen.getByRole("button", { name: /내 프리셋|My presets/ }));
    fireEvent.change(screen.getByRole("textbox", { name: /프리셋 이름|Preset name/ }), { target: { value: "밤" } });
    fireEvent.click(screen.getByRole("button", { name: /프리셋 저장|Save preset/ }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/저장할 수 없어요|Could not save/);
    fireEvent.click(screen.getByRole("button", { name: /색상 지점 추가|Add color stop/ }));
    expect(screen.getByRole("slider", { name: /지점 위치 3|Stop position 3/ })).toBeDefined();
  });

  it("16개 지점과 정밀 위치가 공동 편집 저장 한도를 지키며 왕복한다", () => {
    const stops = Array.from({ length: 16 }, (_, index) => ({ pos: index / 15, color: "#aabbcc" }));
    const params = gradientMapToFilterParams({ stops });
    const stack = { version: 1, entries: [{ id: "map", enabled: true, engine: "gradient-map", params }] };
    expect(StudioWorkAssetSmartFiltersSchema.safeParse(stack).success).toBe(true);
    expect(gradientMapFromFilterParams(params)).toEqual({ stops });
  });

  it("손상된 사용자 스톱을 거부하고 기존 문서의 프리셋을 유지한다", () => {
    expect(gradientMapFromFilterParams({ preset: "custom", stopCount: 500_000 })).toBeUndefined();
    expect(gradientMapFromFilterParams({ preset: "custom", stopCount: 2, pos0: 0, color0: "#000000" })).toBeUndefined();
    expect(gradientMapFromFilterParams({ preset: "teal-orange" })?.stops[0]?.color).toBe("#06243a");
  });
});
