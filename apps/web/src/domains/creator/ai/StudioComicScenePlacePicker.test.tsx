// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioComicScenePlacePicker, type StudioComicScenePlacePickerProps } from "./StudioComicScenePlacePicker";
import { createStudioAiComicDirectorSession } from "./studio-ai-comic-director-session";
import { createStudioWorldPlaceSnapshot, putStudioWorldPlace, setStudioWorldPlaceState, setStudioWorldRules } from "./studio-world-places";
import { applyStudioWorldPlaceToScene } from "./studio-world-places-prompt";

import type { ScenarioPreviewItem } from "../studio-scenario-layout";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
afterEach(cleanup);

function sampleBible() {
  return putStudioWorldPlace(createStudioAiComicDirectorSession({ id: "scene-place" }).visualBible, {
    id: "station", name: "별빛역", aliases: [], description: "청록 기둥과 둥근 시계", contextRules: ["출입구는 남쪽"],
  });
}

function sampleScene(): ScenarioPreviewItem {
  return {
    sourceScript: { page: 3, panel: 2 },
    frame: { x: 0, y: 0, width: 800, height: 600 }, bubbles: [], beatType: "setup", aspect: "landscape",
    summary: "재회", imagePrompt: "문 앞의 두 사람을 옆에서 본다.", dialogue: "하루: 다시 만났네.",
    imageDataUrl: "data:image/png;base64,old", selectedImageCandidateId: "old", approvedImageCandidateId: "old", approvalRevision: 7,
    imageCandidates: [{ id: "old", imageDataUrl: "data:image/png;base64,old", inputFingerprint: "old-input", createdAt: "2026-12-09T00:00:00Z" }],
  };
}

describe("컷의 장소 선택", () => {
  it("명시적으로 고른 장소만 더하고 대사·후보·원본 페이지 정보를 보존한다", async () => {
    const bible = sampleBible();
    const scene = sampleScene();
    const onChange = vi.fn<StudioComicScenePlacePickerProps["onChange"]>();
    render(<StudioComicScenePlacePicker bible={bible} scene={scene} onChange={onChange} />);
    expect(screen.getByText("원본 페이지 3 · 컷 2")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("사용할 장소"), { target: { value: "station" } });
    await waitFor(() => expect(onChange).toHaveBeenCalledOnce());
    const patch = onChange.mock.calls[0]?.[0];
    expect(Object.keys(patch ?? {}).sort()).toEqual(["approvalRevision", "approvedImageCandidateId", "imagePrompt", "worldPlaceSnapshot"]);
    const next = { ...scene, ...patch };
    expect(next.imagePrompt).toContain("청록 기둥");
    expect(next.imagePrompt).toContain(scene.imagePrompt);
    expect(next.worldPlaceSnapshot?.placeId).toBe("station");
    expect(next.approvedImageCandidateId).toBeUndefined();
    expect(next.approvalRevision).toBeUndefined();
    expect(next.dialogue).toBe(scene.dialogue);
    expect(next.imageCandidates).toBe(scene.imageCandidates);
    expect(next.imageDataUrl).toBe(scene.imageDataUrl);
    expect(next.selectedImageCandidateId).toBe("old");
    expect(next.sourceScript).toBe(scene.sourceScript);
  });

  it("라이브러리가 바뀌어도 기존 컷은 그대로 두고 최신 적용을 기다린다", async () => {
    const bible = sampleBible();
    const scene = applyStudioWorldPlaceToScene(sampleScene(), createStudioWorldPlaceSnapshot(bible, { selectedPlaceId: "station" }), bible);
    const onChange = vi.fn<StudioComicScenePlacePickerProps["onChange"]>();
    const view = render(<StudioComicScenePlacePicker bible={bible} scene={scene} onChange={onChange} />);
    const updated = putStudioWorldPlace(setStudioWorldRules(bible, ["밤에는 등불을 켠다"]), {
      id: "station", name: "새 별빛역", aliases: [], description: "푸른 지붕", contextRules: ["출입구는 북쪽"],
    });
    view.rerender(<StudioComicScenePlacePicker bible={updated} scene={scene} onChange={onChange} />);
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByText("청록 기둥과 둥근 시계")).toBeTruthy();
    expect(screen.queryByText("푸른 지붕")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "최신 설정 적용" }));
    await waitFor(() => expect(onChange).toHaveBeenCalledOnce());
    expect(onChange.mock.calls[0]?.[0].worldPlaceSnapshot).toMatchObject({ name: "새 별빛역", description: "푸른 지붕", worldRules: ["밤에는 등불을 켠다"] });
    expect(scene.worldPlaceSnapshot?.description).toBe("청록 기둥과 둥근 시계");
  });

  it("다른 장소만 수정하면 현재 컷의 불필요한 최신 적용을 요구하지 않는다", () => {
    const bible = sampleBible();
    const scene = applyStudioWorldPlaceToScene(sampleScene(), createStudioWorldPlaceSnapshot(bible, { selectedPlaceId: "station" }), bible);
    const changed = putStudioWorldPlace(bible, { id: "cafe", name: "카페", aliases: [], description: "나무 의자", contextRules: [] });
    render(<StudioComicScenePlacePicker bible={changed} scene={scene} onChange={vi.fn()} />);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "최신 설정 적용" }).disabled).toBe(true);
  });

  it("쉬는 장소와 권한 제한 장소는 선택지에서 제외한다", () => {
    let bible = sampleBible();
    for (const id of ["resting", "blocked", "review", "private"]) bible = putStudioWorldPlace(bible, { id, name: id, aliases: [], description: "설명", contextRules: [] });
    bible = setStudioWorldPlaceState(bible, "resting", { active: false });
    bible = { ...bible, entries: bible.entries.map((entry) => entry.id === "blocked" ? { ...entry, rightsStatus: "blocked" as const }
      : entry.id === "review" ? { ...entry, rightsStatus: "review_required" as const }
        : entry.id === "private" ? { ...entry, canSendToExternalProvider: false } : entry) };
    render(<StudioComicScenePlacePicker bible={bible} scene={sampleScene()} onChange={vi.fn()} />);
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual(["장소 연결 없음", "별빛역"]);
  });

  it("사용 권한이 철회되면 이전 설정을 보여 주고 최신 적용을 막으며 명시적 해제를 허용한다", async () => {
    const bible = sampleBible();
    const original = sampleScene();
    const scene = { ...applyStudioWorldPlaceToScene(original, createStudioWorldPlaceSnapshot(bible, { selectedPlaceId: "station" }), bible), approvedImageCandidateId: "old", approvalRevision: 7 };
    const restricted = { ...bible, entries: bible.entries.map((entry) => ({ ...entry, canSendToExternalProvider: false })) };
    const onChange = vi.fn<StudioComicScenePlacePickerProps["onChange"]>();
    render(<StudioComicScenePlacePicker bible={restricted} scene={scene} onChange={onChange} />);
    expect(screen.getByText("청록 기둥과 둥근 시계")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("AI 제작에 보낼 수 없어요");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "최신 설정 적용" }).disabled).toBe(true);
    expect(screen.getByRole<HTMLOptionElement>("option", { name: "별빛역 · 기존 컷 설정" }).disabled).toBe(true);
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "장소 연결 해제" }));
    await waitFor(() => expect(onChange).toHaveBeenCalledOnce());
    const next = { ...scene, ...onChange.mock.calls[0]?.[0] };
    expect(next.worldPlaceSnapshot).toBeUndefined();
    expect(next.imagePrompt).toBe(original.imagePrompt);
    expect(next.approvedImageCandidateId).toBeUndefined();
    expect(next.imageCandidates).toBe(original.imageCandidates);
    expect(next.dialogue).toBe(original.dialogue);
  });

  it("비동기 반영 중 중복 작업을 막고 실패한 변경은 재시도할 수 있다", async () => {
    let rejectSave: ((cause: Error) => void) | undefined;
    const pending = new Promise<void>((_resolve, reject) => { rejectSave = reject; });
    const onChange = vi.fn<StudioComicScenePlacePickerProps["onChange"]>().mockReturnValueOnce(pending).mockResolvedValue(undefined);
    render(<StudioComicScenePlacePicker bible={sampleBible()} scene={sampleScene()} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText("사용할 장소"), { target: { value: "station" } });
    expect(screen.getByRole<HTMLSelectElement>("combobox").disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("사용할 장소"), { target: { value: "station" } });
    expect(onChange).toHaveBeenCalledOnce();
    await act(async () => { rejectSave?.(new Error("storage unavailable")); await pending.catch(() => undefined); });
    expect(screen.getByRole("alert").textContent).toContain("완료하지 못했어요");
    expect(screen.getByRole<HTMLSelectElement>("combobox").value).toBe("");
    expect(screen.getByRole<HTMLSelectElement>("combobox").disabled).toBe(false);
    fireEvent.change(screen.getByLabelText("사용할 장소"), { target: { value: "station" } });
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(2));
  });

  it("외부에서 비활성화한 동안 기존 설정을 바꾸지 않는다", () => {
    const bible = sampleBible();
    const scene = applyStudioWorldPlaceToScene(sampleScene(), createStudioWorldPlaceSnapshot(bible, { selectedPlaceId: "station" }), bible);
    const onChange = vi.fn();
    render(<StudioComicScenePlacePicker bible={bible} scene={scene} disabled onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "장소 연결 해제" }));
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole<HTMLSelectElement>("combobox").disabled).toBe(true);
  });
});
