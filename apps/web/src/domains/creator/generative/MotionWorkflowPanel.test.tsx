// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MotionWorkflowPanel } from "./MotionWorkflowPanel";
import { createMotionWorkflow, motionWorkflowStorageKey, saveMotionWorkflowDefinition } from "./motion-workflow-editor";
import { importMotionWorkflow, serializeMotionWorkflow } from "./motion-workflow";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
beforeEach(() => { localStorage.clear(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
function open(onPrepare = vi.fn()) {
  return { view: render(<MotionWorkflowPanel ownerId="owner" projectId="project" onPrepare={onPrepare} />), onPrepare };
}
function fieldValue(label: string): string | null {
  const field = screen.getByLabelText(label);
  return field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement ? field.value : null;
}
function importFile(text: () => Promise<string>) {
  const file = new File(["{}"], "flow.json", { type: "application/json" });
  Object.defineProperty(file, "text", { value: text });
  fireEvent.change(screen.getByLabelText("흐름 JSON 가져오기 · 512KiB 이하"), { target: { files: [file] } });
}

describe("시각 제작 흐름", () => {
  it("연결과 작업 순서를 표시하고 준비 클릭 전후에도 자동 실행하지 않는다", () => {
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    const { onPrepare } = open();
    expect(within(screen.getByRole("list", { name: "흐름 단계" })).getAllByRole("button")).toHaveLength(3);
    expect(within(screen.getByRole("list", { name: "흐름 연결 목록" })).getAllByRole("listitem")).toHaveLength(2);
    expect(onPrepare).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "선택 경로 계획" }));
    expect(within(screen.getByRole("list", { name: "계획한 작업 순서" })).getAllByRole("listitem")).toHaveLength(3);
    expect(onPrepare).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "영상 생성 · 워크벤치에 준비" }));
    expect(onPrepare).toHaveBeenCalledTimes(1);
    expect(onPrepare).toHaveBeenCalledWith({ id: expect.stringMatching(/^prepare-/u), operation: "text-to-video", prompt: "인물이 창밖의 비를 바라보고 카메라가 천천히 다가간다." });
    expect(fetch).not.toHaveBeenCalled();
    expect(screen.getByText("선택 경로의 작업 순서 · 미실행")).toBeTruthy();
  });

  it("원본 지시가 바뀌면 이전 계획을 무효화하며 다음 준비는 새 지시를 사용한다", () => {
    const { onPrepare } = open();
    fireEvent.click(screen.getByRole("button", { name: "선택 경로 계획" }));
    fireEvent.change(screen.getByLabelText("장면과 움직임 지시"), { target: { value: "바람에 잎이 흔들린다." } });
    expect(screen.queryByRole("list", { name: "계획한 작업 순서" })).toBeNull();
    expect(screen.getAllByText("변경됨 · 검토 필요")).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: "선택 경로 계획" }));
    fireEvent.click(screen.getByRole("button", { name: "영상 생성 · 워크벤치에 준비" }));
    expect(onPrepare).toHaveBeenLastCalledWith(expect.objectContaining({ prompt: "바람에 잎이 흔들린다." }));
  });

  it("순환 연결을 거절하고 이미 존재하던 연결을 보존한다", () => {
    open();
    fireEvent.change(screen.getByLabelText("보낼 단계"), { target: { value: "motion" } });
    fireEvent.change(screen.getByLabelText("받을 단계"), { target: { value: "motion" } });
    fireEvent.change(screen.getByLabelText("받을 입력"), { target: { value: "video" } });
    fireEvent.click(screen.getByRole("button", { name: "연결 추가" }));
    expect(screen.getByRole("alert").textContent).toContain("순환 연결");
    expect(within(screen.getByRole("list", { name: "흐름 연결 목록" })).getAllByRole("listitem")).toHaveLength(2);
  });

  it("필수 입력을 끊은 초안은 저장할 수 있지만 계획과 제작 준비는 막는다", () => {
    const { onPrepare } = open();
    fireEvent.click(screen.getByRole("button", { name: "연결 제거: 장면 설명 → 영상 생성 · 장면 설명" }));
    fireEvent.click(screen.getByRole("button", { name: "현재 흐름 저장" }));
    expect(localStorage.getItem(motionWorkflowStorageKey("owner", "project"))).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "선택 경로 계획" }));
    expect(screen.getByRole("alert").textContent).toContain("필요한 입력");
    expect(onPrepare).not.toHaveBeenCalled();
  });

  it("저장·복원은 계정과 작품 범위를 구분하고 편집만으로 저장하지 않는다", () => {
    const { view } = open();
    const key = motionWorkflowStorageKey("owner", "project");
    fireEvent.change(screen.getByLabelText("흐름 제목"), { target: { value: "내 첫 작품" } });
    expect(localStorage.getItem(key)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "현재 흐름 저장" }));
    const raw = localStorage.getItem(key);
    expect(raw && importMotionWorkflow(raw).title).toBe("내 첫 작품");
    fireEvent.change(screen.getByLabelText("흐름 제목"), { target: { value: "저장하지 않은 수정" } });
    fireEvent.click(screen.getByRole("button", { name: "저장한 흐름 다시 불러오기" }));
    expect(fieldValue("흐름 제목")).toBe("내 첫 작품");
    view.rerender(<MotionWorkflowPanel ownerId="other-owner" projectId="project" onPrepare={vi.fn()} />);
    expect(fieldValue("흐름 제목")).toBe("새 영상 제작 흐름");
    view.rerender(<MotionWorkflowPanel ownerId="owner" projectId="other-project" onPrepare={vi.fn()} />);
    expect(fieldValue("흐름 제목")).toBe("새 영상 제작 흐름");
    view.rerender(<MotionWorkflowPanel ownerId="owner" projectId="project" onPrepare={vi.fn()} />);
    expect(fieldValue("흐름 제목")).toBe("내 첫 작품");
  });

  it("깨진 저장값을 자동으로 지우거나 새 초안으로 덮지 않는다", () => {
    const key = motionWorkflowStorageKey("owner", "project"); localStorage.setItem(key, "{damaged");
    const write = vi.spyOn(Storage.prototype, "setItem");
    open();
    expect(screen.getByRole("alert").textContent).toContain("기존 저장값은 그대로");
    fireEvent.change(screen.getByLabelText("흐름 제목"), { target: { value: "복구할 새 초안" } });
    expect(write).not.toHaveBeenCalled();
    expect(localStorage.getItem(key)).toBe("{damaged");
  });

  it("저장 공간 오류를 보고하고 저장 완료로 표시하지 않는다", () => {
    open();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("full"); });
    fireEvent.click(screen.getByRole("button", { name: "현재 흐름 저장" }));
    expect(screen.getByRole("alert").textContent).toContain("저장하지 못했어요");
    expect(screen.getByText("저장하지 않은 변경이 있어요.")).toBeTruthy();
  });

  it("가져온 JSON은 검증 후 초안에만 반영하고 잘못된 파일은 기존 초안을 보존한다", async () => {
    open();
    const imported = { ...createMotionWorkflow(), title: "가져온 장면" };
    importFile(async () => serializeMotionWorkflow(imported));
    await waitFor(() => expect(fieldValue("흐름 제목")).toBe("가져온 장면"));
    expect(localStorage.getItem(motionWorkflowStorageKey("owner", "project"))).toBeNull();
    importFile(async () => "{invalid");
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("JSON"));
    expect(fieldValue("흐름 제목")).toBe("가져온 장면");
  });

  it("작품 전환 전에 시작한 파일 읽기가 새 작품 초안을 덮지 않는다", async () => {
    let finish: ((text: string) => void) | undefined;
    const pending = new Promise<string>((resolve) => { finish = resolve; });
    const { view } = open();
    importFile(() => pending);
    saveMotionWorkflowDefinition(localStorage, "owner", "next-project", { ...createMotionWorkflow(), title: "다른 작품 흐름" });
    view.rerender(<MotionWorkflowPanel ownerId="owner" projectId="next-project" onPrepare={vi.fn()} />);
    finish?.(serializeMotionWorkflow({ ...createMotionWorkflow(), title: "이전 작품 파일" }));
    await pending;
    await waitFor(() => expect(fieldValue("흐름 제목")).toBe("다른 작품 흐름"));
  });

  it("새 원본의 실제 자산 ID를 입력하기 전에는 저장을 허용하지 않는다", () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: "단계 추가" }));
    expect(fieldValue("원본 자산 ID")).toBe("");
    const save = screen.getByRole("button", { name: "현재 흐름 저장" });
    expect(save instanceof HTMLButtonElement && save.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("원본 자산 ID"), { target: { value: "asset:local-frame" } });
    expect(save instanceof HTMLButtonElement && save.disabled).toBe(false);
  });
});
