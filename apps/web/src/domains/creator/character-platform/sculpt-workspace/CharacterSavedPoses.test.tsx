// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { vrmPoserHostFixture } from "../runtime/__fixtures__/vrm-poser-host.test-fixture";
import { EMPTY_STUDIO_VRM_POSE_TRANSLATIONS } from "../../vrm/studio-vrm-pose-translations";
import { pushCharacterShaperKeyLayer } from "./character-sculpt-ui-model";
import { CharacterSavedPoses } from "./CharacterSavedPoses";

import type { CustomPose } from "../../vrm/StudioVrmPoserTypes";
import type { ApplyCharacterSavedPose } from "./character-saved-pose";
import { useI18n } from "@/shared/lib/i18n-core";

const lang = useI18n.getState().lang;
afterEach(() => { cleanup(); useI18n.setState({ lang }); });

function pose(id: string): CustomPose {
  return { id: `custom-${id}`, label: id, yOffset: 0, expressionWeights: {}, poseTranslations: EMPTY_STUDIO_VRM_POSE_TRANSLATIONS,
    bones: { leftIndexProximal: { rotation: [0, 0, 0.35] }, leftUpperLeg: { rotation: [0.2, 0, 0] } } };
}

function host() {
  return vrmPoserHostFixture({
    status: "ready", vrmCreativePersistenceStatus: "sqlite", handleSavePose: vi.fn(() => true), handleCustomPoseSelect: vi.fn(),
    openSavedPoseTools: vi.fn(), savedPoses: ["WAVE", "걸음", "시작", "중간", "마지막"].map(pose), setPreserveExpression: vi.fn(),
    applyCharacterSavedPose: vi.fn<ApplyCharacterSavedPose>(() => ({ ok: true, skipped: 0 })),
  });
}

describe("포즈 다듬기의 내 포즈 목록", () => {
  it("최근 저장 순으로 열고 검색 결과에서 선택한 한 손만 문서 명령으로 보낸다", () => {
    const h = host();
    render(<CharacterSavedPoses h={h} locked={false} />);
    expect(screen.getAllByRole("button", { name: /전신 적용/ })[0].textContent).toContain("마지막");
    expect(screen.queryByRole("button", { name: /WAVE/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /더 보기/ }));
    expect(screen.getByRole("button", { name: /WAVE/ })).toBeTruthy();
    fireEvent.change(screen.getByRole("searchbox", { name: "내 포즈 검색" }), { target: { value: "wave" } });
    fireEvent.change(screen.getByRole("combobox", { name: "적용 부위" }), { target: { value: "left-hand" } });
    expect(screen.queryByRole("switch")).toBeNull();
    const apply = screen.getByRole("button", { name: "WAVE 왼손 적용" });
    expect(apply.className).toContain("min-h-11");
    fireEvent.click(apply);
    expect(h.applyCharacterSavedPose).toHaveBeenCalledWith(h.savedPoses[0], "left-hand", "WAVE · 왼손", 100);
    expect(h.handleCustomPoseSelect).not.toHaveBeenCalled();
    expect(h.handleSavePose).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toContain("적용 완료");
    h.applyCharacterSavedPose.mockReturnValue({ ok: true, skipped: 0, unchanged: true });
    fireEvent.click(apply);
    expect(screen.getByRole("status").textContent).toContain("WAVE · 왼손 · 이미 같은 포즈예요.");
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "right-hand" } });
    expect(screen.getByRole("button", { name: "WAVE 오른손 없음" })).toHaveProperty("disabled", true);
    expect(h.savedPoses.map(item => item.label)).toEqual(["WAVE", "걸음", "시작", "중간", "마지막"]);
  });

  it("비율만 조절하면 몸과 이력을 그대로 두고 저장한 항목을 골랐을 때만 적용한다", () => {
    const h = { ...host(), activeModelId: "hero", handleUndo: vi.fn(), setCustomBones: vi.fn() };
    const view = render(<CharacterSavedPoses h={h} locked={false} />);
    const slider = () => screen.getByRole("slider", { name: "저장한 포즈 비율" });
    expect(slider()).toHaveProperty("value", "100");
    const apply = screen.getByRole("button", { name: "마지막 전신 적용" });
    fireEvent.change(slider(), { target: { value: "0" } });
    expect(apply).toHaveProperty("disabled", true);
    fireEvent.click(apply);
    fireEvent.change(slider(), { target: { value: "40" } });
    fireEvent.change(slider(), { target: { value: "50" } });
    expect(slider().getAttribute("aria-valuetext")).toBe("현재 50% · 저장본 50%");
    expect(h.applyCharacterSavedPose).not.toHaveBeenCalled();
    expect(h.handleCustomPoseSelect).not.toHaveBeenCalled();
    expect(h.handleUndo).not.toHaveBeenCalled();
    expect(h.setCustomBones).not.toHaveBeenCalled();
    fireEvent.click(apply);
    expect(h.applyCharacterSavedPose).toHaveBeenCalledExactlyOnceWith(h.savedPoses.at(-1), "full", "마지막 · 전신 50%", 50);
    view.rerender(<CharacterSavedPoses h={{ ...h, activeModelId: "other" }} locked={false} />);
    expect(slider()).toHaveProperty("value", "100");
  });

  it("작업실을 닫기 전에 이름 검색만 지우고 조합 중인 한글은 남긴다", () => {
    const dismiss = vi.fn(() => true);
    const pop = pushCharacterShaperKeyLayer(dismiss, window);
    try {
      render(<CharacterSavedPoses h={host()} locked={false} />);
      const input = screen.getByRole("searchbox");
      fireEvent.change(input, { target: { value: "걸음" } });
      fireEvent.keyDown(input, { key: "Escape", isComposing: true });
      expect(input).toHaveProperty("value", "걸음");
      fireEvent.keyDown(input, { key: "Escape" });
      expect(input).toHaveProperty("value", "");
      expect(dismiss).not.toHaveBeenCalled();
      fireEvent.keyDown(input, { key: "Escape" });
      expect(dismiss).toHaveBeenCalledOnce();
    } finally { pop(); }
  });

  it("검색 결과가 없을 때 지울 수 있고, 저장 후 새 목록에서 방금 저장한 자세를 찾는다", () => {
    const h = host();
    const view = render(<CharacterSavedPoses h={h} locked={false} />);
    const search = screen.getByRole("searchbox");
    fireEvent.change(search, { target: { value: "결과 없음" } });
    expect(screen.getByRole("status").textContent).toContain("일치하는 포즈가 없어요");
    fireEvent.keyDown(search, { key: "Escape" });
    expect(search).toHaveProperty("value", "");
    fireEvent.change(search, { target: { value: "걸음" } });
    fireEvent.click(screen.getByRole("button", { name: "현재 포즈 저장" }));
    const name = screen.getByRole("textbox", { name: "포즈 이름" });
    fireEvent.change(name, { target: { value: "  반가운  인사 " } });
    fireEvent.click(screen.getByRole("button", { name: "이 이름으로 저장" }));
    expect(h.handleSavePose).toHaveBeenCalledOnce();
    expect(h.handleSavePose).toHaveBeenCalledWith("반가운 인사");
    const next = { ...h, savedPoses: [...h.savedPoses, pose("반가운 인사")] };
    view.rerender(<CharacterSavedPoses h={next} locked={false} />);
    expect(screen.getByRole("searchbox")).toHaveProperty("value", "");
    const action = screen.getByRole("button", { name: "반가운 인사 전신 적용" });
    h.applyCharacterSavedPose.mockReturnValue({ ok: false, reason: "constraints" });
    fireEvent.click(action);
    expect(screen.getByRole("alert").textContent).toContain("고정한 접점");
    expect(h.handleCustomPoseSelect).not.toHaveBeenCalled();
    h.applyCharacterSavedPose.mockReturnValue({ ok: false, reason: "translations" });
    fireEvent.click(action);
    fireEvent.click(screen.getByRole("button", { name: "정밀 편집에서 이 포즈 찾기" }));
    expect(h.openSavedPoseTools).toHaveBeenCalledWith("반가운 인사");
  });

  it("비교·로딩·저장소 읽기 오류 중에는 저장과 적용을 막는다", () => {
    const h = host();
    const view = render(<CharacterSavedPoses h={h} locked />);
    const save = () => screen.getByRole("button", { name: "현재 포즈 저장" });
    for (const [locked, override] of [[true, {}], [false, { status: "loading" }], [false, { broadcastPreviewActive: true }],
      [false, { vrmCreativeReadOnly: true }]] as const) {
      view.rerender(<CharacterSavedPoses h={{ ...h, ...override }} locked={locked} />);
      expect(save()).toHaveProperty("disabled", true);
      expect(screen.getByRole("button", { name: "마지막 전신 적용" })).toHaveProperty("disabled", true);
    }
    view.rerender(<CharacterSavedPoses h={{ ...h, vrmCreativePersistenceStatus: "hydrating" }} locked={false} />);
    expect(screen.getByRole("status").textContent).toContain("불러오는 중");
    expect(screen.queryByRole("searchbox")).toBeNull();
    view.rerender(<CharacterSavedPoses h={{ ...h, vrmCreativePersistenceStatus: "read-error" }} locked={false} />);
    expect(screen.getByRole("alert").textContent).toContain("저장 공간");
    expect(save()).toHaveProperty("disabled", true);
    expect(h.applyCharacterSavedPose).not.toHaveBeenCalled();
    expect(h.handleSavePose).not.toHaveBeenCalled();
  });

  it("영문으로 부위와 표정 유지 설정을 안내하고 일반 포저에서도 같은 범위를 전달한다", () => {
    useI18n.setState({ lang: "en" });
    const h = { ...host(), applyCharacterSavedPose: undefined, handleCustomPoseSelect: vi.fn(() => true) };
    render(<CharacterSavedPoses h={h} locked={false} />);
    fireEvent.click(screen.getByRole("switch", { name: "Keep expression" }));
    expect(h.setPreserveExpression).toHaveBeenCalledWith(false);
    fireEvent.change(screen.getByRole("combobox", { name: "Apply to" }), { target: { value: "lower" } });
    fireEvent.click(screen.getByRole("button", { name: "마지막 Apply Lower body" }));
    expect(h.handleCustomPoseSelect).toHaveBeenCalledWith(h.savedPoses.at(-1), "lower", 100);
    fireEvent.change(screen.getByRole("slider", { name: "Saved pose mix" }), { target: { value: "20" } });
    fireEvent.click(screen.getByRole("button", { name: "마지막 Apply Lower body" }));
    expect(h.handleCustomPoseSelect).toHaveBeenLastCalledWith(h.savedPoses.at(-1), "lower", 20);
  });
});
