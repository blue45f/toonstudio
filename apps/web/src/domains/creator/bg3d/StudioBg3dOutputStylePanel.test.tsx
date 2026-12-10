// @vitest-environment jsdom
import { useState } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useI18n } from "@/shared/lib/i18n-core";
import { StudioBg3dOutputStylePanel } from "./StudioBg3dOutputStylePanel";
import { createStudioBg3dOutputStylePorts } from "./studio-bg3d-output-style-ports";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import type { StudioBg3dSceneDocument } from "./studio-bg3d-scene-document";

function Editor({ onCommit, disabled = false }: { readonly onCommit: (value: StudioBg3dSceneDocument) => void; readonly disabled?: boolean }) {
  const [document, setDocument] = useState(DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT);
  const ports = createStudioBg3dOutputStylePorts({ open: true, sceneBaseDocument: document,
    cameraLensInteractionLocked: () => disabled, readCurrentCanonicalSceneForShot: () => document,
    commitAppliedShot: (_before, after) => { onCommit(after); setDocument(after); return true; } });
  return <StudioBg3dOutputStylePanel ports={ports} disabled={disabled} />;
}

beforeEach(() => useI18n.setState({ lang: "ko" }));

describe("출력 스타일 패널", () => {
  it("선·톤 프리셋과 패턴 조정을 실제 문서 명령으로 적용한다", async () => {
    const onCommit = vi.fn();
    render(<Editor onCommit={onCommit} />);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "흑백 만화" })); });
    expect(onCommit).toHaveBeenLastCalledWith(expect.objectContaining({ output: expect.objectContaining({
      tone: expect.objectContaining({ mode: "screentone", type: "pattern" }),
    }) }));
    fireEvent.change(screen.getByLabelText("패턴"), { target: { value: "line" } });
    fireEvent.change(screen.getByLabelText("패턴 각도"), { target: { value: "30" } });
    expect(onCommit).toHaveBeenLastCalledWith(expect.objectContaining({ output: expect.objectContaining({
      tone: expect.objectContaining({ pattern: "line", angleDegrees: 30 }),
    }) }));
    expect(screen.getByRole("status").textContent).toContain("출력 설정을 저장");
  });

  it("클립보드를 사용할 수 없어도 복사 텍스트를 보존하고 잘못된 붙여넣기를 거절한다", async () => {
    const onCommit = vi.fn();
    render(<Editor onCommit={onCommit} />);
    await act(async () => { fireEvent.click(screen.getByText("설정 복사·붙여넣기")); });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "설정 복사" })); });
    const textarea = screen.getByLabelText("선·톤 설정 텍스트") as HTMLTextAreaElement;
    expect(textarea.value).toContain('"kind":"toonstudio.bg3d-lt-presets"');
    fireEvent.change(textarea, { target: { value: "not-json" } });
    fireEvent.click(screen.getByRole("button", { name: "설정 붙여넣기" }));
    expect(onCommit).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toContain("적용하지 못했어요");
  });

  it("연결되지 않은 상태에서는 완료 안내나 가짜 적용을 하지 않는다", async () => {
    render(<StudioBg3dOutputStylePanel />);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "거친 펜" })); });
    expect((screen.getByRole("button", { name: "거친 펜" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("status").textContent).toContain("편집 가능한 3D 배경");
  });

  it("영문 언어에서도 실제 스타일 선택과 입력 이름을 제공한다", async () => {
    useI18n.setState({ lang: "en" });
    render(<Editor onCommit={vi.fn()} />);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Rough pen" })); });
    expect(screen.getByLabelText("Tone output")).toBeTruthy();
    expect(screen.getByLabelText("Pattern frequency")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("Output settings saved");
  });
});
