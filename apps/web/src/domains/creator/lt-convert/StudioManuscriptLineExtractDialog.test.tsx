// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioManuscriptLineExtractLauncher } from "../StudioOnnxLineExtractPanel";
import { createDefaultStudioBg3dSceneDocument } from "../bg3d/studio-bg3d-scene-document";
import { previewStudioManuscriptLines } from "./studio-manuscript-line-extract";
import { buildManuscriptLineLayerInsertion, resolveManuscriptLineMaterial } from "./studio-manuscript-line-target";

vi.mock("./studio-manuscript-line-extract", () => ({ previewStudioManuscriptLines: vi.fn() }));
afterEach(() => { cleanup(); vi.resetAllMocks(); });
const run = vi.mocked(previewStudioManuscriptLines);
const open = () => fireEvent.click(screen.getByRole("button", { name: "선화 추출" }));
const preview = () => fireEvent.click(screen.getByRole("button", { name: "미리보기" }));

describe("원고 선화 추출", () => {
  it("일반 이미지와 BG3D 묶음의 다른 레이어를 실제 원본 종류로 구분한다", () => {
    const image = { type: "image" as const, id: "base", src: "photo", width: 3, height: 2, rotation: 0, x: 0, y: 0 };
    const anchor = { ...image, bg3dLtBundleId: "cut", bg3dScene: createDefaultStudioBg3dSceneDocument() };
    expect(resolveManuscriptLineMaterial(image, [anchor]).kind).toBe("colorize-photo");
    expect(resolveManuscriptLineMaterial({ ...image, id: "ink", bg3dLtBundleId: "cut" }, [anchor])).toEqual({ kind: "bg3d-lt", output: anchor.bg3dScene.output });
  });

  it("선화는 LT 묶음 위에 삽입하고 기존 패스의 순서와 원본 연결을 보존한다", () => {
    const base = { type: "image" as const, id: "color", src: "capture", width: 100, height: 80, x: 10, y: 20, rotation: 5, bg3dLtBundleId: "bundle", frameClipId: "frame" };
    const pass = { ...base, id: "ink", src: "original-ink" };
    const foreground = { ...base, id: "foreground", bg3dLtBundleId: undefined };
    const input = [base, pass, foreground];
    const next = buildManuscriptLineLayerInsertion(base, input, "result", "preview-png");
    expect(next?.map((item) => item.id)).toEqual(["color", "ink", "result", "foreground"]);
    expect(next?.[2]).toMatchObject({ src: "preview-png", x: 10, y: 20, rotation: 5, frameClipId: "frame" });
    expect(next?.[2]).not.toHaveProperty("bg3dLtBundleId");
    expect(input).toEqual([base, pass, foreground]);
  });

  it("사진에서 전처리한 미리보기만 적용하고 다시 추출하지 않는다", async () => {
    const apply = vi.fn();
    run.mockResolvedValue({ original: "original", dataUrl: "developed" });
    render(<StudioManuscriptLineExtractLauncher src="photo" material={{ kind: "colorize-photo" }} onResult={apply} />);
    open();
    expect(screen.queryByRole("slider", { name: /선 굵기/ })).toBeNull();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "dehaze" } });
    preview();
    expect((await screen.findByRole("img", { name: "적용할 선화" })).getAttribute("src")).toBe("developed");
    expect(apply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "사진에 적용" }));
    expect(apply).toHaveBeenCalledExactlyOnceWith("developed");
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("3D 캡처에 맞는 옵션만 제공하고 설정이 바뀌면 이전 미리보기를 폐기한다", async () => {
    const apply = vi.fn();
    run.mockResolvedValue({ dataUrl: "scene-preview" });
    render(<StudioManuscriptLineExtractLauncher src="3d-capture" material={{ kind: "scene-3d" }} onResult={apply} />);
    open();
    expect(screen.queryByText("전처리 (사진 현상)")).toBeNull();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "canny" } });
    preview();
    await screen.findByRole("img", { name: "적용할 선화" });
    expect(run).toHaveBeenCalledWith(expect.objectContaining({ algorithm: "canny", material: { kind: "scene-3d" } }));
    fireEvent.change(screen.getByRole("slider", { name: /선 굵기/ }), { target: { value: "4" } });
    expect(screen.getByRole("button", { name: "선화 레이어 추가" }).hasAttribute("disabled")).toBe(true);
    expect(apply).not.toHaveBeenCalled();
  });

  it("이미지를 바꾼 뒤 완료한 이전 추출은 새 레이어에 적용하지 않는다", async () => {
    const apply = vi.fn();
    let finish: ((value: { dataUrl: string }) => void) | undefined;
    run.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const material = { kind: "bg3d-lt" as const, output: createDefaultStudioBg3dSceneDocument().output };
    const view = render(<StudioManuscriptLineExtractLauncher src="old" material={material} onResult={apply} />);
    open(); preview();
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    view.rerender(<StudioManuscriptLineExtractLauncher src="new" material={material} onResult={apply} />);
    expect(run.mock.calls[0]?.[0].signal.aborted).toBe(true);
    finish?.({ dataUrl: "stale" });
    expect(screen.getByRole("button", { name: "선화 레이어 추가" }).hasAttribute("disabled")).toBe(true);
  });
});
