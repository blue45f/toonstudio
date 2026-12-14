// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioBg3dProceduralStarterPanel } from "./StudioBg3dProceduralStarterPanel";
import { planStudioBg3dProceduralStarterInsertion } from "./studio-bg3d-procedural-starter-pack";

vi.mock("@/shared/lib/i18n", () => ({ useT: () => (_key: string, fallback: string) => fallback }));
vi.mock("../studio-bg3d-panel-status-i18n", () => ({}));
afterEach(cleanup);

function insertion(assetId: string) {
  return planStudioBg3dProceduralStarterInsertion({ assetId, occupiedNodeIds: [],
    currentUsage: { nodes: 0, triangles: 0, drawCalls: 0, materials: 0, textures: 0 },
    limits: { maxNodes: 100, maxTriangles: 10_000, maxDrawCalls: 100, maxMaterials: 100 } });
}

describe("절차형 초안 선택 패널", () => {
  it("완성품 표시 없이 새 조립 초안을 실제 삽입하고 기존 인체는 명시적으로 찾아야 노출한다", () => {
    const onInsert = vi.fn(insertion);
    render(<StudioBg3dProceduralStarterPanel onInsert={onInsert} />);
    expect(screen.getByText("절차형 조립 초안")).toBeTruthy();
    expect(screen.getByRole("searchbox").getAttribute("placeholder")).toBe("책상, 창틀, 벤치…");
    expect(screen.queryByRole("radio", { name: "포즈 블록아웃" })).toBeNull();
    expect(screen.getByText("오리지널 · CC0")).toBeTruthy();
    expect(screen.getByText(/직접 제작 · CC0 1.0/u)).toBeTruthy();
    expect(screen.getAllByText("조립 초안 · 시각 검수 전")).toHaveLength(3);
    expect(screen.queryByRole("button", { name: "중립 포즈 히어로 장면에 추가" })).toBeNull();
    expect(screen.queryByText(/완성 배경/u)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "테두리와 지지대가 있는 책상 장면에 추가" }));
    expect(onInsert).toHaveBeenLastCalledWith("ts3d-joinery-writing-desk");
    expect(onInsert.mock.results[0]?.value).toMatchObject({ ok: true, primitives: expect.arrayContaining([
      expect.objectContaining({ materialOverride: expect.objectContaining({ roughness: 0.66 }) }),
    ]) });
    expect(screen.getByRole("status").textContent).toContain("12개 편집 파츠로 추가했어요.");

    fireEvent.click(screen.getByRole("button", { name: "기존 블록아웃 41개 보기" }));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "중립 포즈" } });
    fireEvent.click(screen.getByRole("button", { name: "중립 포즈 히어로 장면에 추가" }));
    expect(onInsert).toHaveBeenLastCalledWith("ts3d-character-neutral-hero-v1");
    fireEvent.click(screen.getByRole("button", { name: "기존 블록아웃 숨기기" }));
    expect(screen.queryByRole("button", { name: "중립 포즈 히어로 장면에 추가" })).toBeNull();
    expect(screen.getAllByRole("button", { name: /장면에 추가$/u })).toHaveLength(3);
  });

  it("기존 목록도 페이지를 펼쳐 모두 확인할 수 있다", () => {
    render(<StudioBg3dProceduralStarterPanel onInsert={insertion} />);
    fireEvent.click(screen.getByRole("button", { name: "기존 블록아웃 41개 보기" }));
    expect(screen.getByText("44개 3D 소재 · 파츠별 편집")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /장면에 추가$/u })).toHaveLength(6);
    fireEvent.click(screen.getByRole("button", { name: "3D 소재 38개 더 보기" }));
    expect(screen.getAllByRole("button", { name: /장면에 추가$/u })).toHaveLength(44);
    fireEvent.click(screen.getByRole("button", { name: "처음 6개만 보기" }));
    expect(screen.getAllByRole("button", { name: /장면에 추가$/u })).toHaveLength(6);
  });

  it("검색과 카테고리 조건을 함께 적용하고 초기화할 수 있다", () => {
    render(<StudioBg3dProceduralStarterPanel onInsert={insertion} />);
    fireEvent.change(screen.getByRole("searchbox", { name: "3D 소재 검색" }), { target: { value: "책상" } });
    expect(screen.getAllByRole("button", { name: /장면에 추가$/u })).toHaveLength(1);
    fireEvent.click(screen.getByRole("radio", { name: "문·창호" }));
    expect(screen.getByText("검색과 카테고리에 맞는 3D 소재가 없어요.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "검색·필터 초기화" }));
    expect(screen.getByRole("radio", { name: "전체" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getAllByRole("button", { name: /장면에 추가$/u })).toHaveLength(3);
  });

  it("예산 거절을 성공으로 알리지 않고 해결 방법을 보여 준다", () => {
    render(<StudioBg3dProceduralStarterPanel onInsert={() => ({ ok: false, reason: "draw-call-budget-exceeded" })} />);
    fireEvent.click(screen.getByRole("button", { name: "테두리와 지지대가 있는 책상 장면에 추가" }));
    expect(screen.getByRole("alert").textContent).toContain("드로우콜 예산이 부족");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("장면이 차단된 동안 새 조립 초안도 삽입하지 않는다", () => {
    const onInsert = vi.fn(insertion);
    render(<StudioBg3dProceduralStarterPanel disabledReason="장면 복원 중" onInsert={onInsert} />);
    expect(screen.getByText("장면 복원 중")).toBeTruthy();
    for (const button of screen.getAllByRole("button", { name: /장면에 추가$/u })) {
      expect(button instanceof HTMLButtonElement && button.disabled).toBe(true);
    }
    fireEvent.click(screen.getByRole("button", { name: "테두리와 지지대가 있는 책상 장면에 추가" }));
    expect(onInsert).not.toHaveBeenCalled();
  });
});
