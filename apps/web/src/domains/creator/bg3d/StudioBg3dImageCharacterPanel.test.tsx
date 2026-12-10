// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StudioBg3dImageCharacterPanel, type StudioBg3dImageCharacterPanelProps } from "./StudioBg3dImageCharacterPanel";
import { prepareStudioBg3dImageCharacter } from "./studio-bg3d-image-character-import";

vi.mock("./studio-bg3d-image-character-import", () => ({ prepareStudioBg3dImageCharacter: vi.fn() }));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({ getAuthUserId: () => "actor", getAuthSessionRevision: () => 1, listeners: new Set() }));
const prepared = new File(["glTF"], "image.glb", { type: "model/gltf-binary" });
function fixture(): StudioBg3dImageCharacterPanelProps { return { scopeKey: "document-a", rightsKey: "owned", onFile: vi.fn(async () => true), onImported: vi.fn() }; }
function choose() {
  fireEvent.click(screen.getByRole("button", { name: "이미지 열기" }));
  fireEvent.change(screen.getByLabelText("캐릭터 이미지"), { target: { files: [new File(["pixels"], "image.png", { type: "image/png" })] } });
}
function start() { fireEvent.click(screen.getByRole("button", { name: "이미지 캐릭터 가져오기" })); }
beforeEach(() => { vi.mocked(prepareStudioBg3dImageCharacter).mockReset().mockResolvedValue(prepared); });
afterEach(cleanup);

describe("실제 이미지 가져오기 패널의 편집·권한 경계", () => {
  it("빈값→0→0.5 타이핑을 허용하고 선택한 trim·키·방향을 실제 GLB 가져오기에 전달한다", async () => {
    const props = fixture(); render(<StudioBg3dImageCharacterPanel {...props} />); choose();
    const height = screen.getByRole("spinbutton", { name: "키 (m)" });
    for (const value of ["", "0", "0.5"]) { fireEvent.change(height, { target: { value } }); expect(height).toHaveProperty("value", value); }
    fireEvent.click(screen.getByLabelText("투명 여백을 자르고 발을 바닥에 맞추기"));
    fireEvent.change(screen.getByRole("combobox", { name: "표시 방향" }), { target: { value: "camera" } }); start();
    await waitFor(() => expect(props.onFile).toHaveBeenCalledWith(prepared, expect.any(AbortSignal)));
    expect(prepareStudioBg3dImageCharacter).toHaveBeenCalledWith(expect.any(File), { trim: false, heightMetres: 0.5, facing: "camera" }, expect.any(AbortSignal));
    await waitFor(() => expect(props.onImported).toHaveBeenCalledOnce()); expect(screen.getByRole("status").textContent).toContain("추가했어요");
  });
  it.each(["scope", "rights", "lock", "cancel", "unmount"])("변환 중 %s 변경 뒤 도착한 GLB는 가져오지 않는다", async (change) => {
    let resolve: (file: File) => void = () => undefined;
    vi.mocked(prepareStudioBg3dImageCharacter).mockImplementation(() => new Promise<File>((done) => { resolve = done; }));
    const props = fixture(), view = render(<StudioBg3dImageCharacterPanel {...props} />); choose(); start();
    await waitFor(() => expect(prepareStudioBg3dImageCharacter).toHaveBeenCalledOnce());
    if (change === "scope") view.rerender(<StudioBg3dImageCharacterPanel {...props} scopeKey="document-b" />);
    if (change === "rights") view.rerender(<StudioBg3dImageCharacterPanel {...props} rightsKey="other-rights" />);
    if (change === "lock") view.rerender(<StudioBg3dImageCharacterPanel {...props} disabled />);
    if (change === "cancel") fireEvent.click(screen.getByRole("button", { name: "이미지 가져오기 취소" }));
    if (change === "unmount") view.unmount();
    await act(async () => { resolve(prepared); await Promise.resolve(); });
    expect(props.onFile).not.toHaveBeenCalled(); expect(props.onImported).not.toHaveBeenCalled();
    expect(vi.mocked(prepareStudioBg3dImageCharacter).mock.calls[0]?.[2].aborted).toBe(true);
  });
  it("정규 모델 가져오기가 시작된 자기 busy는 취소하지 않고 완료 후 권리 답변을 한 번 소비한다", async () => {
    let resolve: (accepted: boolean) => void = () => undefined;
    const props = { ...fixture(), onFile: vi.fn(() => new Promise<boolean>((done) => { resolve = done; })) };
    const view = render(<StudioBg3dImageCharacterPanel {...props} />); choose(); start();
    await waitFor(() => expect(props.onFile).toHaveBeenCalledOnce());
    view.rerender(<StudioBg3dImageCharacterPanel {...props} importing />);
    expect(vi.mocked(prepareStudioBg3dImageCharacter).mock.calls[0]?.[2].aborted).toBe(false);
    await act(async () => { resolve(true); }); expect(props.onImported).toHaveBeenCalledOnce();
    expect(screen.getByRole("status").textContent).toContain("추가했어요");
  });
  it("실패를 표시하고 다시 시도할 수 있으며 잠긴 패널은 변환을 시작하지 않는다", async () => {
    const props = fixture(), view = render(<StudioBg3dImageCharacterPanel {...props} disabled />); choose(); start();
    expect(prepareStudioBg3dImageCharacter).not.toHaveBeenCalled(); view.rerender(<StudioBg3dImageCharacterPanel {...props} />);
    fireEvent.change(screen.getByLabelText("캐릭터 이미지"), { target: { files: [new File(["x"], "x.png", { type: "image/png" })] } });
    vi.mocked(prepareStudioBg3dImageCharacter).mockRejectedValueOnce(new Error("모든 픽셀이 투명해요.")); start();
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("투명"));
    start(); await waitFor(() => expect(props.onFile).toHaveBeenCalledOnce());
  });
});
