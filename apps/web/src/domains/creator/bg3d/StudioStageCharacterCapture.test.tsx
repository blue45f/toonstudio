// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioStageCharacterCapture, type StudioStageCharacterCaptureHost } from "./StudioStageCharacterCapture";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));

const host: StudioStageCharacterCaptureHost = {
  sharedCharacters: [{ elementId: "a", label: "주연" }, { elementId: "b", label: "친구" }],
  sharedCharacterCaptureElementIds: ["b", "a"],
  includeSharedCharactersInCapture: true,
};

afterEach(cleanup);

describe("배경과 인물의 출력 상태", () => {
  it("준비된 한 명의 이름과 출력 설정만 한 줄에 모으고 안내가 필요할 때는 펼친다", () => {
    const solo = { ...host, sharedCharacters: [{ elementId: "a", label: "주연" }], selectSharedStageMutation: vi.fn(),
      sharedCharacterCaptureElementIds: ["a"] };
    const view = render(<StudioStageCharacterCapture h={solo} busy={false} />);
    const panel = screen.getByRole("region", { name: "원고 인물과 배경 출력" });
    expect(panel.hasAttribute("data-stage-single-output")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "원고 인물을 출력에서 제외" }));
    expect(solo.selectSharedStageMutation).toHaveBeenCalledExactlyOnceWith("background-only");
    view.rerender(<StudioStageCharacterCapture h={{ ...solo, sharedCharacterCaptureElementIds: [] }} busy={false} />);
    expect(panel.hasAttribute("data-stage-single-output")).toBe(false);
    expect(screen.getByRole("status").textContent).toBe("인물 준비 중 0/1");
  });

  it("순서가 달라도 정확히 같은 두 명이 준비됐을 때만 포함으로 표시한다", () => {
    const view = render(<StudioStageCharacterCapture h={host} busy={false} />);
    expect(screen.getByRole("status").textContent).toBe("원고 인물 2명 포함");
    view.rerender(<StudioStageCharacterCapture h={{ ...host, sharedCharacterCaptureElementIds: ["b"] }} busy={false} />);
    expect(screen.getByRole("status").textContent).toBe("인물 준비 중 1/2");
  });

  it("원고 인물의 연결을 꺼도 장면에 배치한 상대역은 출력 인원으로 센다", () => {
    const select = vi.fn();
    const connected = { ...host, selectSharedStageMutation: select };
    const actors = [{ label: "지후", status: "ready" }, { label: "서연", status: "ready" }] as const;
    const view = render(<StudioStageCharacterCapture h={connected} busy={false} sceneActors={actors} />);
    expect(screen.getByRole("status").textContent).toBe("출력 4명 · 원고 2명 + 장면 2명");
    expect(screen.getByText("원고 · 주연, 친구")).toBeDefined();
    expect(screen.getByText("장면 · 지후, 서연")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "원고 인물만 출력에서 제외" }));
    expect(select).toHaveBeenCalledWith("background-only");
    const off = { ...connected, includeSharedCharactersInCapture: false, sharedCharacterCaptureElementIds: [] };
    view.rerender(<StudioStageCharacterCapture h={off} busy={false} sceneActors={actors} />);
    expect(screen.getByRole("status").textContent).toBe("장면 2명 출력 · 원고 인물 제외");
    expect(screen.queryByText(/배경만 출력/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "이 배경에 인물 연결" }));
    expect(select).toHaveBeenLastCalledWith("connect");
  });

  it("장면 인물의 준비 상태를 반영하고 파일 오류를 출력 성공으로 표시하지 않는다", () => {
    const actor = { label: "지후", status: "loading" } as const;
    const view = render(<StudioStageCharacterCapture h={host} busy={false} sceneActors={[actor]} />);
    expect(screen.getByRole("status").textContent).toBe("인물 준비 중 2/3");
    view.rerender(<StudioStageCharacterCapture h={host} busy={false} sceneActors={[{ ...actor, status: "unavailable" }]} />);
    expect(screen.getByRole("status", { description: /지후의 모델을 불러올 수 없어요/ }).textContent).toBe("출력할 인물 확인 필요");
  });

  it.each([
    { sharedCharacterCaptureElementIds: ["a", "a"] },
    { sharedCharacterCaptureElementIds: ["a", "other"] },
    { sharedCharacters: [{ elementId: "a", label: "주연" }, { elementId: "a", label: "복제" }] },
    { sharedCharacterUnavailableCount: 1 },
    { sharedCharacterPreviewOmissionCount: 1 },
    { targetHasLinkedCharacters: true, sharedCharacters: [], sharedCharacterCaptureElementIds: [] },
  ])("인물이 누락되거나 잘못 연결되면 확인 필요로 표시한다 %#", change => {
    render(<StudioStageCharacterCapture h={{ ...host, ...change }} busy={false} />);
    expect(screen.getByRole("status").textContent).toBe("출력할 인물 확인 필요");
  });

  it("출력할 수 없는 인물과 설정을 알리고 원본 변경 없이 배경만 출력할 수 있다", () => {
    const select = vi.fn();
    const scene: StudioStageCharacterCaptureHost = {
      sharedCharacters: [
        { elementId: "a", label: "은솔", compatibility: { previewOmissions: [
          { code: "rig-constraints", label: "실시간 IK 고정점" }, { code: "props", label: "손에 든 소품" },
        ] } },
        { elementId: "b", label: "해준", runtimeKey: "b-load" },
        { elementId: "c", label: "수현", runtimeKey: "c-load" },
      ],
      sharedCharacterStatuses: { "b-load": "unavailable", "c-load": "ready" },
      sharedCharacterCaptureElementIds: ["c"],
      selectSharedStageMutation: select,
      includeSharedCharactersInCapture: true,
    };
    const view = render(<StudioStageCharacterCapture h={scene} busy={false} />);
    expect(screen.getByRole("status").textContent).toBe("출력할 인물 확인 필요");
    expect(screen.getByText(/은솔 · 실시간 IK 고정점, 손에 든 소품/).textContent).toContain("배경을 다시 여세요");
    fireEvent.click(screen.getByText("다른 인물 1명 확인"));
    expect(screen.getByRole("listitem").textContent).toContain("해준 · 모델을 불러올 수 없음");
    expect(screen.queryByText(/수현/)).toBeNull();

    const exclude = screen.getByRole("button", { name: "원고 인물을 출력에서 제외" });
    expect(exclude.hasAttribute("aria-pressed")).toBe(false);
    fireEvent.click(exclude);
    expect(select).toHaveBeenCalledWith("background-only");
    view.rerender(<StudioStageCharacterCapture h={{ ...scene, includeSharedCharactersInCapture: false,
      sharedCharacterCaptureElementIds: [] }} busy={false} />);
    const link = screen.getByRole("button", { name: "이 배경에 인물 연결", description: /은솔 · 실시간 IK 고정점/ });
    expect(link).toHaveProperty("disabled", true);
    fireEvent.click(link);
    expect(select).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status").textContent).toBe("배경만 출력");
    expect(screen.queryByText(/위치와 방향도 함께 저장/)).toBeNull();

    view.rerender(<StudioStageCharacterCapture h={{ ...scene, targetHasLinkedCharacters: true }} busy={false} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText(/은솔 · 실시간 IK 고정점/)).toBeTruthy();
  });

  it("같은 편집기에서 모델이 다시 준비되면 사라진 오류를 지우고 연결을 허용한다", () => {
    const select = vi.fn();
    const statuses: { source: "unavailable" | "ready" } = { source: "unavailable" };
    const retry = {
      sharedCharacters: [{ elementId: "a", label: "소라", runtimeKey: "source" }],
      sharedCharacterStatuses: statuses,
      includeSharedCharactersInCapture: false,
      selectSharedStageMutation: select,
    };
    const view = render(<StudioStageCharacterCapture h={retry} busy={false} />);
    expect(screen.getByRole("status", { description: /소라 · 모델을 불러올 수 없음/ })).toBeTruthy();
    expect(screen.getByRole("button")).toHaveProperty("disabled", true);
    retry.sharedCharacterStatuses.source = "ready";
    view.rerender(<StudioStageCharacterCapture h={retry} busy={false} />);
    expect(screen.queryByText(/모델을 불러올 수 없음/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "이 배경에 인물 연결" }));
    expect(select).toHaveBeenCalledWith("connect");
  });

  it("저장된 배경만 출력하는 경우와 인물을 새로 연결하는 경우를 구분한다", () => {
    const select = vi.fn();
    const saved = { ...host, selectSharedStageMutation: select, targetHasSavedSharedScene: true };
    const view = render(<StudioStageCharacterCapture h={saved} busy />);
    fireEvent.click(screen.getByRole("button"));
    expect(select).not.toHaveBeenCalled();
    view.rerender(<StudioStageCharacterCapture h={saved} busy={false} />);
    fireEvent.click(screen.getByRole("button"));
    expect(select).toHaveBeenLastCalledWith("refresh");
    view.rerender(<StudioStageCharacterCapture h={{ ...saved, includeSharedCharactersInCapture: false,
      sharedCharacterCaptureElementIds: [] }} busy={false} />);
    fireEvent.click(screen.getByRole("button"));
    expect(select).toHaveBeenLastCalledWith("connect");
    view.rerender(<StudioStageCharacterCapture h={{ ...saved, targetHasLinkedCharacters: true }} busy={false} />);
    expect(screen.queryByRole("button")).toBeNull();
  });
});
