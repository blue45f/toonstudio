// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { emitSession } from "@/domains/auth/public/session/auth-session-state";
import { saveStudioFalApiKey } from "../ai/studio-lora-fal";
import { studioLoraAccountScope } from "../ai/studio-lora-job-scope";
import { saveStudioLoraJobs } from "../ai/studio-lora-training";
import { IllustrationTrainedModelSelector } from "./IllustrationTrainedModelSelector";
import {
  loadIllustrationTrainedSelection, loadIllustrationTrainedSelectionState, saveIllustrationTrainedSelection,
} from "./illustration-trained-models";
import {
  completedTrainingJob, connectTrainedModelAccount, registerTrainedModel, TRAINED_TEST_FAL_KEY,
} from "./illustration-trained-models.test-fixtures";

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear(); emitSession(null);
  connectTrainedModelAccount();
});
afterEach(() => { cleanup(); emitSession(null); vi.unstubAllGlobals(); });

describe("작화 도구의 학습 모델 선택", () => {
  it("현재 계정과 키의 모델만 표시하고 완료 모델을 자동 선택하지 않는다", () => {
    const model = registerTrainedModel(localStorage);
    saveStudioLoraJobs(localStorage, [completedTrainingJob({ characterLabel: "옛 공용 모델" })], null);
    const otherScope = studioLoraAccountScope(TRAINED_TEST_FAL_KEY, "actor-b");
    if (!otherScope) throw new Error("테스트 계정 범위 없음");
    saveStudioLoraJobs(localStorage, [completedTrainingJob({ characterLabel: "다른 계정 모델", accountScope: otherScope })], otherScope);
    const onChange = vi.fn();
    const view = render(<MemoryRouter><IllustrationTrainedModelSelector actorId="actor-a" value={null} onChange={onChange} referenceCount={0} /></MemoryRouter>);
    expect(screen.getByRole("option", { name: "내 캐릭터 · 캐릭터" })).toBeTruthy();
    expect(screen.queryByRole("option", { name: /옛 공용|다른 계정/u })).toBeNull();
    expect(screen.getByRole("combobox")).toHaveProperty("value", "");
    expect(onChange).not.toHaveBeenCalled();
    act(() => { connectTrainedModelAccount("actor-b"); });
    view.rerender(<MemoryRouter><IllustrationTrainedModelSelector actorId="actor-b" value={model} onChange={onChange} referenceCount={0} /></MemoryRouter>);
    expect(screen.queryByRole("option", { name: "내 캐릭터 · 캐릭터" })).toBeNull();
    expect(screen.getByRole("option", { name: "다른 계정 모델 · 캐릭터" })).toBeTruthy();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("새 관리자의 학습 완료를 같은 창에서 반영한다", () => {
    render(<MemoryRouter><IllustrationTrainedModelSelector actorId="actor-a" value={null} onChange={vi.fn()} referenceCount={0} /></MemoryRouter>);
    expect(screen.queryByRole("option", { name: "내 캐릭터 · 캐릭터" })).toBeNull();
    act(() => { registerTrainedModel(localStorage); });
    expect(screen.getByRole("option", { name: "내 캐릭터 · 캐릭터" })).toBeTruthy();
  });

  it("적용 강도와 소유 범위를 함께 저장하고 유료·중단 의미를 설명한다", () => {
    const model = registerTrainedModel(localStorage);
    const onChange = vi.fn();
    render(<MemoryRouter><IllustrationTrainedModelSelector actorId="actor-a" value={model} onChange={onChange} referenceCount={1} /></MemoryRouter>);
    fireEvent.change(screen.getByRole("slider", { name: /학습 모델 적용 강도/u }), { target: { value: "0.55" } });
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ id: model.id, accountScope: model.accountScope, scale: 0.55 }));
    expect(loadIllustrationTrainedSelection("actor-a")?.scale).toBe(0.55);
    expect(screen.getByText(/내 fal 계정에 생성 요금/u)).toBeTruthy();
    expect(screen.getByText(/접수된 fal 작업이나 과금을 취소하지/u)).toBeTruthy();
  });

  it("다중 참고와 삭제 모델을 명시하고 삭제·복원 중 선택 ID를 유지한다", () => {
    const model = registerTrainedModel(localStorage);
    const onChange = vi.fn();
    render(<MemoryRouter><IllustrationTrainedModelSelector actorId="actor-a" value={model} onChange={onChange} referenceCount={2} /></MemoryRouter>);
    expect(screen.getByText(/여러 참고가 필요한 도구/u)).toBeTruthy();
    act(() => { saveStudioLoraJobs(localStorage, [], model.accountScope); });
    expect(screen.getByRole("option", { name: "선택한 모델을 사용할 수 없어요" })).toBeTruthy();
    expect(screen.getByRole("combobox")).toHaveProperty("value", model.id);
    expect(screen.getByRole("slider")).toHaveProperty("disabled", true);
    expect(onChange).not.toHaveBeenCalled();
    act(() => { saveStudioLoraJobs(localStorage, [completedTrainingJob()], model.accountScope); });
    expect(screen.queryByRole("option", { name: "선택한 모델을 사용할 수 없어요" })).toBeNull();
    expect(screen.getByRole("combobox")).toHaveProperty("value", model.id);
    expect(screen.getByRole("slider")).toHaveProperty("disabled", false);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("키 변경과 재마운트 뒤에도 이전 선택을 사용 불가 상태로 유지한다", () => {
    const model = registerTrainedModel(localStorage);
    saveIllustrationTrainedSelection("actor-a", model);
    const onChange = vi.fn();
    const view = render(<MemoryRouter><IllustrationTrainedModelSelector actorId="actor-a" value={model} onChange={onChange} referenceCount={0} /></MemoryRouter>);
    act(() => { saveStudioFalApiKey(sessionStorage, "test-only-other-fal-key"); });
    expect(screen.getByRole("combobox")).toHaveProperty("value", model.id);
    expect(screen.getByRole("option", { name: "선택한 모델을 사용할 수 없어요" })).toBeTruthy();
    expect(screen.queryByRole("option", { name: "내 캐릭터 · 캐릭터" })).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
    view.unmount();
    render(<MemoryRouter><IllustrationTrainedModelSelector actorId="actor-a" value={loadIllustrationTrainedSelection("actor-a")} onChange={onChange} referenceCount={0} /></MemoryRouter>);
    expect(screen.getByRole("combobox")).toHaveProperty("value", model.id);
    expect(screen.getByRole("slider")).toHaveProperty("disabled", true);
    act(() => { saveStudioFalApiKey(sessionStorage, TRAINED_TEST_FAL_KEY); });
    expect(screen.getByRole("option", { name: "내 캐릭터 · 캐릭터" })).toBeTruthy();
    expect(screen.getByRole("slider")).toHaveProperty("disabled", false);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("다른 키 원장에 같은 ID가 있어도 사용자가 명시적으로 바꾸기 전까지 이전 선택을 유지한다", () => {
    const model = registerTrainedModel(localStorage);
    const onChange = vi.fn();
    render(<MemoryRouter><IllustrationTrainedModelSelector actorId="actor-a" value={model} onChange={onChange} referenceCount={0} /></MemoryRouter>);
    let scope: string | undefined;
    act(() => {
      scope = connectTrainedModelAccount("actor-a", "test-only-other-fal-key");
      saveStudioLoraJobs(localStorage, [completedTrainingJob({ characterLabel: "다른 키 모델" })], scope);
    });
    expect(screen.getByRole("combobox")).toHaveProperty("value", model.id);
    expect(onChange).not.toHaveBeenCalled();
    const replacement = screen.getByRole("option", { name: "다른 키 모델 · 캐릭터" }).getAttribute("value");
    expect(replacement).not.toBe(model.id);
    if (!replacement) throw new Error("테스트 대체 모델 옵션 없음");
    fireEvent.change(screen.getByRole("combobox"), { target: { value: replacement } });
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ id: model.id, accountScope: scope, label: "다른 키 모델" }));
  });

  it("구형 선택은 재선택 안내로 남기고 기본 모델로 명시 변경할 수 있다", () => {
    const model = registerTrainedModel(localStorage);
    localStorage.setItem("toonstudio:illustration:trained-selection:actor-a", JSON.stringify({ actorId: "actor-a", modelId: model.id, scale: 1 }));
    const selection = loadIllustrationTrainedSelectionState("actor-a");
    const onChange = vi.fn();
    render(<MemoryRouter><IllustrationTrainedModelSelector actorId="actor-a" value={selection.model} requiresReselection={selection.requiresReselection}
      onChange={onChange} referenceCount={0} /></MemoryRouter>);
    expect(screen.getByRole("option", { name: "선택한 모델을 사용할 수 없어요" })).toBeTruthy();
    expect(screen.getByRole("combobox")).not.toHaveProperty("value", "");
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "" } });
    expect(onChange).toHaveBeenCalledWith(null);
    expect(loadIllustrationTrainedSelectionState("actor-a").requiresReselection).toBe(false);
  });
});
