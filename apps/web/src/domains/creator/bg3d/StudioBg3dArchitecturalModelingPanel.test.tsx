// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import type { BgPrimitive } from "../workspace/background-3d-metadata";
import { DEFAULT_STUDIO_BG3D_MATERIAL_OVERRIDE } from "./studio-bg3d-scene-document-types";
import {
  buildSketchUpArchitecturalComponentPrimitives,
  type SketchUpArchitecturalComponentKind,
} from "./studio-bg3d-mesh-full-engine";
import { StudioBg3dArchitecturalModelingPanel } from "./StudioBg3dArchitecturalModelingPanel";

describe("StudioBg3dArchitecturalModelingPanel", () => {
  const initialLanguage = useI18n.getState().lang;
  afterEach(() => {
    cleanup();
    useI18n.setState({ lang: initialLanguage });
  });

  it("상세 예제가 있는 건축 요소만 고정 GLB 링크를 표시하고 치수 편집과 분리한다", () => {
    render(<StudioBg3dArchitecturalModelingPanel />);
    expect(screen.queryByRole("link")).toBeNull();
    for (const [kind, label, file] of [
      ["door-arch", "아치형 정문", "stone-portal.glb"],
      ["window-bay", "돌출 베이 윈도우", "bay-window.glb"],
      ["staircase-l-landing", "L자형 참 계단", "landing-stair.glb"],
    ]) {
      fireEvent.click(screen.getByTestId(`spatial-modeler-arch-kind-${kind}`));
      const link = screen.getByRole("link", {
        name: `${label} 예제 GLB 다운로드`, description: /고정된 상세 예제 파일.*현재 편집한 값은 반영되지 않아요/,
      });
      expect(link.getAttribute("href")).toBe(`/assets/3d/studio-presets/${file}`);
      expect(link.hasAttribute("download")).toBe(true);
      link.focus();
      expect(document.activeElement).toBe(link);
    }
    fireEvent.change(screen.getByLabelText("가로 (m)"), { target: { value: "7" } });
    expect(screen.getByRole("link").getAttribute("href")).toBe("/assets/3d/studio-presets/landing-stair.glb");
    fireEvent.click(screen.getByTestId("spatial-modeler-arch-kind-roof-gable"));
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("영어에서도 빠른 프리셋 선택 시 고정 예제임을 알린다", () => {
    useI18n.setState({ lang: "en" });
    render(<StudioBg3dArchitecturalModelingPanel />);
    fireEvent.click(screen.getByTestId("spatial-modeler-arch-preset-grand-arch"));
    const link = screen.getByRole("link", {
      name: "Download Arched entrance sample (GLB)", description: /fixed, detailed sample file.*does not include your edits/,
    });
    expect(link.getAttribute("href")).toBe("/assets/3d/studio-presets/stone-portal.glb");
  });

  it("아치돌과 창의 설정은 따로 유지하고 변경한 모양을 장면에 전달한다", () => {
    const insert = vi.fn((_primitives: readonly BgPrimitive[], _label: string) => true);
    render(<StudioBg3dArchitecturalModelingPanel onInsertScenePrimitives={insert} />);
    const place = screen.getByTestId("spatial-modeler-arch-insert-scene-btn");
    fireEvent.click(screen.getByTestId("spatial-modeler-arch-preset-grand-arch"));
    fireEvent.change(screen.getByLabelText("아치돌 수: 17개"), { target: { value: "12" } });
    fireEvent.click(screen.getByTestId("spatial-modeler-arch-kind-window-bay"));
    fireEvent.change(screen.getByLabelText("전면 창 분할: 3칸"), { target: { value: "5" } });
    fireEvent.click(place);
    const bay = insert.mock.calls[0]?.[0] ?? [];
    const glazing = bay.filter((p) => p.id.includes("-glass-"));
    expect(glazing).toHaveLength(14);
    expect(glazing.every((p) => p.materialOverride?.opacityMultiplier === 0.38)).toBe(true);
    expect(glazing.filter((p) => p.rotation[1] !== 0)).toHaveLength(4);
    fireEvent.click(screen.getByTestId("spatial-modeler-arch-kind-door-arch"));
    expect(screen.getByLabelText("아치돌 수: 25개")).toBeTruthy();
    fireEvent.click(place);
    const arch = insert.mock.calls[1]?.[0] ?? [];
    expect(arch.filter((p) => p.id.includes("-arch-stone-"))).toHaveLength(24);
    expect(arch.some((p) => p.kind === "hemisphere")).toBe(false);
    const key = arch.find((p) => p.id.endsWith("frame-top"));
    if (!key) throw new Error("쐐기돌이 없습니다.");
    expect(key.position[1] + key.scale[1] / 2).toBeCloseTo(3.6, 6);
    for (const parts of [bay, arch]) {
      expect(new Set(parts.map((p) => p.id)).size).toBe(parts.length);
      expect(parts.every((p) => p.scale.every((s) => s > 0))).toBe(true);
    }
  });

  it.each([3, 7, 12, 23, 24])("L자 계단 %i단의 참이 양쪽 디딤판에 닿고 최상단 높이를 지킨다", (count) => {
    const { primitives } = buildSketchUpArchitecturalComponentPrimitives({
      kind: "staircase-l-landing", widthMeters: 1.2, heightMeters: 3.3, depthMeters: 4.6, stepOrBayCount: count,
    });
    expect(primitives).toHaveLength(count + 1);
    const half = Math.floor(count / 2);
    const lower = primitives[half - 1], landing = primitives[half], upper = primitives[half + 1], last = primitives[count];
    if (!lower || !landing || !upper || !last) throw new Error("계단 부재가 빠졌습니다.");
    expect(lower.position[2] + lower.scale[2] / 2).toBeCloseTo(landing.position[2] - landing.scale[2] / 2, 7);
    expect(lower.position[1]).toBeCloseTo(landing.position[1], 7);
    expect(upper.position[0] - upper.scale[0] / 2).toBeCloseTo(landing.scale[0] / 2, 7);
    expect(upper.position[1] - landing.position[1]).toBeCloseTo(3.3 / count, 7);
    expect(last.position[1] + last.scale[1] / 2).toBeCloseTo(3.3, 7);
  });

  it("입력한 치수·단수·배치 위치를 실제 삽입 명령으로 전달하고 성공 후에만 완료를 표시한다", () => {
    const insert = vi.fn((_primitives: readonly BgPrimitive[], _label: string) => true);
    const onStatusChange = vi.fn();
    const { container } = render(<StudioBg3dArchitecturalModelingPanel
      onInsertScenePrimitives={insert} onStatusChange={onStatusChange} />);

    // 번역이 없어도 기본 한글 문구와 연결된 레이블이 남아야 한다.
    expect(screen.getByRole("heading", { name: "배경 건축 도구" })).toBeTruthy();
    expect(container.textContent).not.toContain("studio.bg3d.architecture.");
    expect(screen.getByTestId("bg3d-architecture-status").textContent).not.toContain("배치했어요");
    fireEvent.change(screen.getByLabelText("가로 (m)"), { target: { value: "4" } });
    fireEvent.change(screen.getByLabelText("높이 (m)"), { target: { value: "6" } });
    fireEvent.change(screen.getByLabelText("깊이 (m)"), { target: { value: "8" } });
    fireEvent.change(screen.getByLabelText("배치 X (m)"), { target: { value: "-3" } });
    fireEvent.change(screen.getByLabelText("배치 Y (m)"), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText("배치 Z (m)"), { target: { value: "4" } });
    fireEvent.change(screen.getByLabelText("건축 컴포넌트 분할 수"), { target: { value: "6" } });
    fireEvent.click(screen.getByTestId("spatial-modeler-arch-insert-scene-btn"));

    expect(insert).toHaveBeenCalledTimes(1);
    const primitives = insert.mock.calls[0]?.[0];
    expect(primitives).toHaveLength(6);
    expect(primitives?.[0]).toMatchObject({ position: [-3, 2.5, 0], scale: [4, 1, 1.4] });
    expect(onStatusChange).toHaveBeenCalledWith("직선형 계단 6개 요소를 현재 3D 장면에 배치했어요.");
  });

  it.each(["", "0.7", "25", "Infinity"])("유효하지 않은 가로 입력 %s을 기본값이나 제한값으로 바꿔 배치하지 않는다", (value) => {
    const insert = vi.fn(() => true);
    render(<StudioBg3dArchitecturalModelingPanel onInsertScenePrimitives={insert} />);
    fireEvent.change(screen.getByLabelText("가로 (m)"), { target: { value } });

    expect(screen.getByRole("alert").textContent).toContain("0.8~24");
    expect(screen.getByLabelText("가로 (m)").getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByTestId("spatial-modeler-arch-insert-scene-btn").hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByTestId("spatial-modeler-arch-insert-scene-btn"));
    expect(insert).not.toHaveBeenCalled();
  });

  it("배치 위치가 범위를 벗어나면 장면 명령을 실행하지 않는다", () => {
    const insert = vi.fn(() => true);
    render(<StudioBg3dArchitecturalModelingPanel onInsertScenePrimitives={insert} />);
    fireEvent.change(screen.getByLabelText("배치 Z (m)"), { target: { value: "1001" } });
    expect(screen.getByRole("alert").textContent).toContain("-1000~1000");
    fireEvent.click(screen.getByTestId("spatial-modeler-arch-insert-scene-btn"));
    expect(insert).not.toHaveBeenCalled();
  });

  it.each(["거부", "예외"])("장면 명령 %s 시 실패만 안내하고 배치 성공으로 보고하지 않는다", (mode) => {
    const insert = vi.fn(() => {
      if (mode === "예외") throw new Error("장면 쓰기 실패");
      return false;
    });
    const onStatusChange = vi.fn();
    render(<StudioBg3dArchitecturalModelingPanel onInsertScenePrimitives={insert} onStatusChange={onStatusChange} />);
    fireEvent.click(screen.getByTestId("spatial-modeler-arch-insert-scene-btn"));
    expect(insert).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("bg3d-architecture-status").textContent).toContain("배치하지 못했어요");
    expect(onStatusChange.mock.calls[0]?.[0]).not.toContain("배치했어요");
  });

  it("실제 장면 연결이 없거나 편집이 잠겼을 때 배치 버튼을 비활성화한다", () => {
    const { rerender } = render(<StudioBg3dArchitecturalModelingPanel />);
    expect(screen.getByTestId("spatial-modeler-arch-insert-scene-btn").hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("3D 배경 편집기에서 장면을 열면 건축 요소를 배치할 수 있어요.")).toBeTruthy();
    const insert = vi.fn(() => true);
    rerender(<StudioBg3dArchitecturalModelingPanel disabled onInsertScenePrimitives={insert} />);
    fireEvent.click(screen.getByTestId("spatial-modeler-arch-insert-scene-btn"));
    expect(insert).not.toHaveBeenCalled();
  });

  it("9종 건축 요소를 선택해 각각 실제 장면 삽입 명령으로 보낸다", () => {
    const insert = vi.fn((_primitives: readonly BgPrimitive[], _label: string) => true);
    render(<StudioBg3dArchitecturalModelingPanel onInsertScenePrimitives={insert} />);
    const kinds = ["staircase-straight", "staircase-l-landing", "staircase-spiral", "roof-gable", "roof-hip",
      "roof-hanok", "window-bay", "door-arch", "street-colonnade"];
    for (const kind of kinds) {
      fireEvent.click(screen.getByTestId(`spatial-modeler-arch-kind-${kind}`));
      expect(screen.getByTestId(`spatial-modeler-arch-kind-${kind}`).getAttribute("aria-pressed")).toBe("true");
      fireEvent.click(screen.getByTestId("spatial-modeler-arch-insert-scene-btn"));
    }
    expect(insert).toHaveBeenCalledTimes(9);
    expect(insert.mock.calls.every(([primitives]) => primitives.length > 0
      && primitives.every((primitive) => [...primitive.position, ...primitive.scale].every(Number.isFinite)))).toBe(true);
  });

  it("나선 계단의 미사용 깊이는 비활성화하고 이전의 잘못된 깊이 입력이 배치를 막지 않는다", () => {
    const insert = vi.fn((_primitives: readonly BgPrimitive[], _label: string) => true);
    render(<StudioBg3dArchitecturalModelingPanel onInsertScenePrimitives={insert} />);
    fireEvent.change(screen.getByLabelText("깊이 (m)"), { target: { value: "" } });
    expect(screen.getByRole("alert")).toBeTruthy();
    fireEvent.click(screen.getByTestId("spatial-modeler-arch-kind-staircase-spiral"));

    expect(screen.getByLabelText("깊이 (m)").hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("나선형 계단은 가로를 기준으로 원형 배치하므로 깊이 입력을 사용하지 않아요.")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByTestId("spatial-modeler-arch-insert-scene-btn").hasAttribute("disabled")).toBe(false);
    fireEvent.click(screen.getByTestId("spatial-modeler-arch-insert-scene-btn"));
    const primitives = insert.mock.calls[0]?.[0];
    expect(primitives).toHaveLength(9);
    expect(primitives?.every((primitive) => [...primitive.position, ...primitive.scale].every(Number.isFinite))).toBe(true);

    fireEvent.click(screen.getByTestId("spatial-modeler-arch-kind-staircase-straight"));
    expect(screen.getByLabelText("깊이 (m)").hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("alert").textContent).toContain("깊이 (m)");
    expect(screen.getByTestId("spatial-modeler-arch-insert-scene-btn").hasAttribute("disabled")).toBe(true);
  });

  it("지붕·창호의 미사용 분할 수를 끄고 계단·회랑으로 돌아오면 이전 값을 유지한다", () => {
    const insert = vi.fn((_primitives: readonly BgPrimitive[], _label: string) => true);
    render(<StudioBg3dArchitecturalModelingPanel onInsertScenePrimitives={insert} />);
    expect(screen.getByText("치수는 기본 부품과 배치 간격의 기준이에요. 처마·회전 계단을 포함한 전체 외곽 크기는 입력값과 다를 수 있어요.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("건축 컴포넌트 분할 수"), { target: { value: "11" } });
    for (const kind of ["roof-gable", "roof-hip", "roof-hanok", "window-bay", "door-arch"]) {
      fireEvent.click(screen.getByTestId(`spatial-modeler-arch-kind-${kind}`));
      expect(screen.getByLabelText("건축 컴포넌트 분할 수").hasAttribute("disabled")).toBe(true);
    }
    expect(screen.getByText("분할 수는 계단 단수와 열주 회랑 경간에만 사용해요. 선택한 건축 요소에는 적용하지 않아요.")).toBeTruthy();
    fireEvent.click(screen.getByTestId("spatial-modeler-arch-kind-street-colonnade"));
    expect(screen.getByLabelText("건축 컴포넌트 분할 수").hasAttribute("disabled")).toBe(false);
    fireEvent.click(screen.getByTestId("spatial-modeler-arch-insert-scene-btn"));
    expect(insert.mock.calls[0]?.[0]).toHaveLength(22);
  });

  it("웹툰 건축 빠른 프리셋을 누르면 요소 종류·치수·분할 수가 즉시 채워지고 배치된다", () => {
    const insert = vi.fn((_primitives: readonly BgPrimitive[], _label: string) => true);
    render(<StudioBg3dArchitecturalModelingPanel onInsertScenePrimitives={insert} />);
    fireEvent.click(screen.getByTestId("spatial-modeler-arch-preset-tower-spiral"));
    expect(screen.getByTestId("spatial-modeler-arch-kind-staircase-spiral").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByTestId("spatial-modeler-arch-insert-scene-btn"));
    expect(insert).toHaveBeenCalledTimes(1);
    expect(insert.mock.calls[0]?.[0]?.length).toBeGreaterThanOrEqual(14);
  });

  it("12종 건축 요소 프리미티브 전원에 이진 금속도(0/1)와 유리 투과율(0.38) 등 물리 보정 materialOverride를 부여한다", () => {
    const allKinds: readonly SketchUpArchitecturalComponentKind[] = [
      "staircase-straight",
      "staircase-l-landing",
      "staircase-spiral",
      "roof-gable",
      "roof-hip",
      "roof-hanok",
      "window-bay",
      "door-arch",
      "street-colonnade",
      "storefront-awning",
      "rooftop-mechanical",
      "street-bus-shelter",
    ];
    for (const kind of allKinds) {
      const built = buildSketchUpArchitecturalComponentPrimitives({
        kind,
        widthMeters: 4.2,
        heightMeters: 3.2,
        depthMeters: 3.6,
        stepOrBayCount: 4,
      });
      expect(built.primitives.length).toBeGreaterThan(0);
      for (const primitive of built.primitives) {
        const override = primitive.materialOverride;
        expect(override, `${kind}:${primitive.id}`).toBeDefined();
        expect(override?.colorMode).toBe(DEFAULT_STUDIO_BG3D_MATERIAL_OVERRIDE.colorMode);
        expect([0, 1]).toContain(override?.metalness);
        expect(override?.roughness).not.toBeNull();
        expect(override!.roughness!).toBeGreaterThan(0);
        expect(override!.roughness!).toBeLessThan(1);
      }
    }

    const spiral = buildSketchUpArchitecturalComponentPrimitives({
      kind: "staircase-spiral",
      widthMeters: 3.2,
      heightMeters: 3.6,
      depthMeters: 3.2,
      stepOrBayCount: 6,
    }).primitives;
    expect(spiral.find((p) => p.id === "skp-arch-spiral-column")?.materialOverride?.metalness).toBe(1);
    expect(spiral.find((p) => p.id === "skp-arch-spiral-tread-0")?.materialOverride).toMatchObject({
      metalness: 0,
      roughness: 0.36,
    });

    const storefront = buildSketchUpArchitecturalComponentPrimitives({
      kind: "storefront-awning",
      widthMeters: 4.8,
      heightMeters: 3.2,
      depthMeters: 2.4,
      stepOrBayCount: 3,
    }).primitives;
    expect(storefront.find((p) => p.id === "skp-arch-shop-wall")?.materialOverride?.metalness).toBe(0);
    expect(storefront.find((p) => p.id === "skp-arch-shop-mullion-0")?.materialOverride?.metalness).toBe(1);
    expect(storefront.find((p) => p.id === "skp-arch-shop-glass-0")?.materialOverride).toMatchObject({
      metalness: 0,
      opacityMultiplier: 0.38,
    });

    const rooftop = buildSketchUpArchitecturalComponentPrimitives({
      kind: "rooftop-mechanical",
      widthMeters: 4.0,
      heightMeters: 2.6,
      depthMeters: 3.0,
      stepOrBayCount: 3,
    }).primitives;
    expect(rooftop.find((p) => p.id === "skp-arch-roof-curb")?.materialOverride?.metalness).toBe(0);
    expect(rooftop.find((p) => p.id === "skp-arch-roof-hvac-0")?.materialOverride?.metalness).toBe(1);

    const shelter = buildSketchUpArchitecturalComponentPrimitives({
      kind: "street-bus-shelter",
      widthMeters: 4.0,
      heightMeters: 2.5,
      depthMeters: 1.8,
      stepOrBayCount: 3,
    }).primitives;
    expect(shelter.find((p) => p.id === "skp-arch-bus-glass-0")?.materialOverride?.opacityMultiplier).toBe(0.38);
    expect(shelter.find((p) => p.id === "skp-arch-bus-canopy")?.materialOverride?.metalness).toBe(1);
    expect(shelter.find((p) => p.id === "skp-arch-bus-bench")?.materialOverride?.metalness).toBe(0);
  });
});
