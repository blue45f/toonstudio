// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioOnCanvasMeshWarpOverlay } from "./StudioOnCanvasMeshWarpOverlay";
import { createIdentityCornerPinQuad } from "./studio-corner-pin-transform";
import { STUDIO_MESH_LINK_I18N_EN, STUDIO_MESH_LINK_I18N_KO } from "./studio-mesh-link-i18n";
import { createRasterMeshLattice } from "./studio-raster-mesh-transform";

afterEach(() => {
  cleanup();
});

describe("StudioOnCanvasMeshWarpOverlay", () => {
  it("메쉬 모드에서 격자 핸들을 키보드로 이동하고 프리셋·적용 버튼을 호출한다", () => {
    const lattice = createRasterMeshLattice(100, 100, 3, 3);
    const onLatticeChange = vi.fn();
    const onApply = vi.fn();

    render(
      <StudioOnCanvasMeshWarpOverlay
        mode="mesh"
        frame={{ leftPx: 20, topPx: 30, widthPx: 200, heightPx: 200, zoomScale: 2 }}
        targetLayerCount={3}
        lattice={lattice}
        onLatticeChange={onLatticeChange}
        onApply={onApply}
      />,
    );

    expect(screen.getByTestId("warp-target-layer-badge").textContent).toContain("레이어 3개 동시 변형");

    // 3×3 격자 = 9개 제어점 핸들
    const centerHandle = screen.getByRole("button", { name: /메쉬 제어점 2행 2열/u });
    fireEvent.keyDown(centerHandle, { key: "ArrowRight", shiftKey: true });
    expect(onLatticeChange).toHaveBeenCalledTimes(1);
    const updatedLattice = onLatticeChange.mock.calls[0]![0];
    expect(updatedLattice.nodes[4].x).toBeCloseTo(lattice.nodes[4]!.x + 10, 1);

    fireEvent.click(screen.getByRole("button", { name: "아치" }));
    expect(onLatticeChange).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole("button", { name: "변형 적용" }));
    expect(onApply).toHaveBeenCalledTimes(1);
  });

  it("코너핀 모드에서 등변사다리꼴 제약과 자가교차 경고를 표시한다", () => {
    const quad = createIdentityCornerPinQuad(101, 101);
    const onCornerQuadChange = vi.fn();

    const { rerender } = render(
      <StudioOnCanvasMeshWarpOverlay
        mode="corner-pin"
        frame={{ leftPx: 0, topPx: 0, widthPx: 101, heightPx: 101, zoomScale: 1 }}
        cornerQuad={quad}
        cornerDistortMode="isopod-trapezoid"
        trapezoidAxis="horizontal"
        onCornerQuadChange={onCornerQuadChange}
      />,
    );

    const tlHandle = screen.getByRole("button", { name: /좌상단 모서리 핸들/u });
    fireEvent.keyDown(tlHandle, { key: "ArrowRight", shiftKey: true });
    expect(onCornerQuadChange).toHaveBeenCalledTimes(1);
    const nextQuad = onCornerQuadChange.mock.calls[0]![0];
    // 등변사다리꼴: 좌상단이 +10 이동하면 우상단은 대칭으로 -10 이동
    expect(nextQuad.topLeft.x).toBe(10);
    expect(nextQuad.topRight.x).toBe(90);

    // 자가교차(나비넥타이) 사각형이면 적용 버튼 비활성 + 경고 표시
    rerender(
      <StudioOnCanvasMeshWarpOverlay
        mode="corner-pin"
        frame={{ leftPx: 0, topPx: 0, widthPx: 101, heightPx: 101, zoomScale: 1 }}
        cornerQuad={{
          topLeft: { x: 0, y: 100 },
          topRight: { x: 100, y: 0 },
          bottomRight: { x: 100, y: 100 },
          bottomLeft: { x: 0, y: 0 },
        }}
        onCornerQuadChange={onCornerQuadChange}
      />,
    );

    expect(screen.getByRole("status").textContent).toContain("교차 또는 오목 사각형 경고");
    expect((screen.getByRole("button", { name: "변형 적용" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it("세로·가로 연동 토글을 켜면 같은 세로줄·가로줄 제어점이 함께 움직인다", () => {
    const lattice = createRasterMeshLattice(100, 100, 3, 3);
    const onLatticeChange = vi.fn();
    render(
      <StudioOnCanvasMeshWarpOverlay
        mode="mesh"
        frame={{ leftPx: 0, topPx: 0, widthPx: 100, heightPx: 100, zoomScale: 1 }}
        lattice={lattice}
        onLatticeChange={onLatticeChange}
      />,
    );
    const vertical = screen.getByRole("button", { name: "세로 연동" });
    const horizontal = screen.getByRole("button", { name: "가로 연동" });
    expect(vertical.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(vertical);
    expect(vertical.getAttribute("aria-pressed")).toBe("true");
    const center = screen.getByRole("button", { name: /메쉬 제어점 2행 2열/u });
    fireEvent.keyDown(center, { key: "ArrowRight" });
    const columnMoved = onLatticeChange.mock.calls[0]![0];
    for (const index of [1, 4, 7]) expect(columnMoved.nodes[index].x).toBeCloseTo(lattice.nodes[index]!.x + 1, 6);
    for (const index of [0, 2, 3, 5, 6, 8]) expect(columnMoved.nodes[index].x).toBe(lattice.nodes[index]!.x);

    fireEvent.click(vertical);
    fireEvent.click(horizontal);
    fireEvent.keyDown(center, { key: "ArrowDown" });
    const rowMoved = onLatticeChange.mock.calls[1]![0];
    for (const index of [3, 4, 5]) expect(rowMoved.nodes[index].y).toBeCloseTo(lattice.nodes[index]!.y + 1, 6);
    for (const index of [0, 1, 2, 6, 7, 8]) expect(rowMoved.nodes[index].y).toBe(lattice.nodes[index]!.y);
  });

  it("점을 옮기기 전에 키보드 초점과 연동 방향에 따라 함께 움직일 점을 표시한다", () => {
    const onLatticeChange = vi.fn();
    const { container } = render(
      <StudioOnCanvasMeshWarpOverlay
        mode="mesh"
        frame={{ leftPx: 0, topPx: 0, widthPx: 240, heightPx: 160, zoomScale: 1 }}
        lattice={createRasterMeshLattice(241, 161, 3, 4)}
        onLatticeChange={onLatticeChange}
        preview={<canvas />}
      />,
    );
    const linked = () => Array.from(container.querySelectorAll("[data-linked=true]"),
      (button) => button.getAttribute("data-mesh-handle"));
    const vertical = screen.getByRole("button", { name: "세로 연동" });
    const horizontal = screen.getByRole("button", { name: "가로 연동" });
    const point = screen.getByRole("button", { name: /메쉬 제어점 2행 3열/u });
    fireEvent.click(vertical);
    fireEvent.focus(point);
    expect(linked()).toEqual(["0-2", "2-2"]);
    expect(screen.getByRole("button", { name: /메쉬 제어점 2행 3열/u, description: /세로줄/u })).toBe(point);
    fireEvent.click(horizontal);
    expect(linked()).toEqual(["0-2", "1-0", "1-1", "1-3", "2-2"]);
    fireEvent.click(vertical);
    expect(linked()).toEqual(["1-0", "1-1", "1-3"]);
    fireEvent.focus(screen.getByRole("button", { name: /메쉬 제어점 1행 1열/u }));
    expect(linked()).toEqual(["0-1", "0-2", "0-3"]);
    fireEvent.click(horizontal);
    expect(linked()).toEqual([]);
    expect(point.hasAttribute("aria-describedby")).toBe(false);
    expect(onLatticeChange).not.toHaveBeenCalled();
  });

  it("초기화와 프리셋은 직전 점의 연동 표시를 지우고 원본 비교 중에는 적용할 수 없다", () => {
    const onApply = vi.fn();
    const props = {
      frame: { leftPx: 0, topPx: 0, widthPx: 240, heightPx: 160, zoomScale: 1 },
      lattice: createRasterMeshLattice(241, 161, 3, 3), onApply, onLatticeChange: vi.fn(),
    };
    const { container, rerender } = render(<StudioOnCanvasMeshWarpOverlay mode="mesh" {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "가로 연동" }));
    const point = screen.getByRole("button", { name: /메쉬 제어점 2행 2열/u });
    for (const name of ["깃발 물결", "초기화"]) {
      fireEvent.focus(point);
      expect(container.querySelectorAll("[data-linked=true]")).toHaveLength(2);
      fireEvent.click(screen.getByRole("button", { name }));
      expect(container.querySelectorAll("[data-linked=true]")).toHaveLength(0);
    }
    rerender(<StudioOnCanvasMeshWarpOverlay mode="mesh" {...props} preview={<canvas />} showOriginal />);
    const apply = screen.getByRole("button", { name: "변형 적용" });
    expect(apply.hasAttribute("disabled")).toBe(true);
    fireEvent.click(apply);
    expect(onApply).not.toHaveBeenCalled();
  });

  it("아주 큰 그림의 축소 미리보기에서도 모든 메쉬 좌표가 실제 화면 안에 위치한다", () => {
    const lattice = createRasterMeshLattice(10_001, 10_001, 3, 3);
    render(
      <StudioOnCanvasMeshWarpOverlay
        mode="mesh"
        frame={{ leftPx: 0, topPx: 0, widthPx: 50, heightPx: 50, zoomScale: 0.005 }}
        lattice={lattice}
        preview={<canvas />}
      />,
    );
    const center = screen.getByRole("button", { name: /메쉬 제어점 2행 2열/u });
    const corner = screen.getByRole("button", { name: /메쉬 제어점 3행 3열/u });
    expect(center.style.left).toBe("25px");
    expect(center.style.top).toBe("25px");
    expect(corner.style.left).toBe("50px");
    expect(corner.style.top).toBe("50px");
  });

  it("연동 문구의 두 로케일 키 목록이 같다", () => {
    expect(Object.keys(STUDIO_MESH_LINK_I18N_EN).sort()).toEqual(Object.keys(STUDIO_MESH_LINK_I18N_KO).sort());
  });
});
