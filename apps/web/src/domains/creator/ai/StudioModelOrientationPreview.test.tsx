// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioModelOrientationPreview } from "./StudioModelOrientationPreview";
import { useStudioGeneratedPreview } from "./studio-generated-model-preview";

const capture = vi.hoisted(() => vi.fn<(file: File, signal: AbortSignal, profile: string) => Promise<Blob[]>>());
vi.mock("./studio-model-orientation-renderer", () => ({ renderModelOrientations: capture }));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));

const previewFile = () => new File([new Uint8Array(24)], "책상.glb");
const snapshots = [0, 90, 180, 270].map(angle => new Blob([String(angle)], { type: "image/png" }));
const create = vi.fn((blob: Blob | MediaSource) => "blob:turn-" + snapshots.findIndex(item => item === blob));
const revoke = vi.fn();
const open = () => fireEvent.click(screen.getByRole("button", { name: "모델 미리보기" }));
const panel = (file: File, yawOffsetDegrees = 0, disabled = false) =>
  <StudioModelOrientationPreview file={file} profile="mobile" yawOffsetDegrees={yawOffsetDegrees} disabled={disabled} />;

beforeEach(() => {
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = create;
    static revokeObjectURL = revoke;
  });
  capture.mockResolvedValue(snapshots);
});

afterEach(() => {
  cleanup();
  capture.mockReset();
  create.mockClear();
  revoke.mockClear();
  vi.unstubAllGlobals();
});

const viewer = vi.hoisted(() => ({
  isCurrent: vi.fn(() => true),
  onChange: vi.fn<(listener: () => void) => () => void>(() => () => undefined),
}));
vi.mock("./studio-3d-handoff-account", () => ({ useStudio3dHandoffAccount: () => viewer }));
vi.mock("../bg3d/studio-stage-asset-profile", () => ({ chooseStageAssetProfile: () => "mobile" }));

const revision = {
  id: "model", modelId: "table", contentHashSha256: "a".repeat(64), byteLength: 24,
  mimeType: "model/gltf-binary", createdAtMs: 1, sourceJobId: "job",
};
const loadModel = vi.fn<(id: string, signal?: AbortSignal) => Promise<Blob>>();
const client = { downloadArtifact: loadModel };

function GeneratedPreview({ angle = 0, file = revision, insert = vi.fn() }) {
  const preview = useStudioGeneratedPreview(client, file);
  if (!preview) return null;
  return <>
    <StudioModelOrientationPreview file={preview.file} profile={preview.profile} yawOffsetDegrees={angle} disabled={false} />
    <button type="button" onClick={() => insert(preview.take())}>배치</button>
  </>;
}

describe("생성한 GLB를 장면에 놓기 전 확인", () => {
  beforeEach(() => {
    viewer.isCurrent.mockReturnValue(true);
    viewer.onChange.mockClear();
    loadModel.mockReset();
  });
  it("열 때만 검증본을 받아 네 방향과 첫 배치에 재사용하고 닫을 때 놓아준다", async () => {
    const insert = vi.fn();
    loadModel.mockResolvedValue(previewFile());
    const ui = render(<GeneratedPreview insert={insert} />);
    expect(loadModel).not.toHaveBeenCalled();
    open();
    await screen.findByRole("img");
    ui.rerender(<GeneratedPreview insert={insert} angle={90} />);
    expect(screen.getByRole("img").getAttribute("src")).toBe("blob:turn-1");
    expect(loadModel).toHaveBeenCalledExactlyOnceWith("model", expect.any(AbortSignal));
    expect(capture).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText("배치"));
    expect(insert).toHaveBeenCalledExactlyOnceWith(capture.mock.calls[0]?.[0]);
    fireEvent.click(screen.getByText("미리보기 닫기"));
    expect(revoke).toHaveBeenCalledTimes(4);
    open();
    await screen.findByRole("img");
    fireEvent.click(screen.getByText("미리보기 닫기"));
    fireEvent.click(screen.getByText("배치"));
    expect(insert).toHaveBeenLastCalledWith(undefined);
  });

  it("계정 변경으로 취소된 요청이 뒤늦게 끝나도 미리보기나 배치에 쓰지 않는다", async () => {
    let resolve: ((value: Blob) => void) | undefined;
    loadModel.mockReturnValueOnce(new Promise<Blob>(done => { resolve = done; }));
    const insert = vi.fn();
    render(<GeneratedPreview insert={insert} />);
    open();
    await waitFor(() => expect(loadModel).toHaveBeenCalledTimes(1));
    viewer.isCurrent.mockReturnValue(false);
    viewer.onChange.mock.calls[0]?.[0]();
    expect(loadModel.mock.calls[0]?.[1]?.aborted).toBe(true);
    await act(async () => { resolve?.(previewFile()); });
    expect(capture).not.toHaveBeenCalled();
    expect(screen.queryByRole("img")).toBeNull();
    fireEvent.click(screen.getByText("배치"));
    expect(insert).toHaveBeenCalledExactlyOnceWith(undefined);
  });

  it("결과 교체·다른 크기·한도 초과 시 이전 파일을 읽지 않는다", async () => {
    loadModel.mockResolvedValueOnce(new Blob(["short"]));
    const ui = render(<GeneratedPreview />);
    open();
    await screen.findByText("미리보기 다시 시도");
    expect(capture).not.toHaveBeenCalled();
    ui.rerender(<GeneratedPreview file={{ ...revision, id: "other" }} />);
    expect(screen.getByRole("button", { name: "모델 미리보기" }).getAttribute("aria-expanded")).toBe("false");
    ui.rerender(<GeneratedPreview file={{ ...revision, byteLength: 2 ** 32 }} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(loadModel).toHaveBeenCalledTimes(1);
  });
});

describe("기기 GLB 방향 미리보기", () => {
  it("열고 닫아도 토글에 초점이 남고 왼쪽 회전은 네 번째 이미지와 -90°로 표시한다", async () => {
    const file = previewFile();
    const ui = render(panel(file));
    expect(capture).not.toHaveBeenCalled();
    const toggle = screen.getByRole("button", { name: "모델 미리보기" });
    toggle.focus();
    open();
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(toggle);
    expect(screen.getByRole("status").textContent).toContain("이 기기");
    await screen.findByRole("img", { name: "모델 배치 방향 0°" });
    for (const [angle, index] of [[0, 0], [90, 1], [180, 2], [-90, 3], [360, 0]]) {
      ui.rerender(panel(file, angle));
      const image = screen.getByRole("img", { name: "모델 배치 방향 " + (angle === 360 ? 0 : angle) + "°" });
      expect(image.getAttribute("src")).toBe("blob:turn-" + index);
      expect(document.activeElement).toBe(toggle);
    }
    expect(capture).toHaveBeenCalledExactlyOnceWith(file, expect.any(AbortSignal), "mobile");
    expect(create).toHaveBeenCalledTimes(4);
    fireEvent.click(screen.getByRole("button", { name: "미리보기 닫기" }));
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(toggle);
    expect(screen.queryByRole("img")).toBeNull();
    expect(revoke.mock.calls.map(([url]) => url)).toEqual(snapshots.map((_, i) => "blob:turn-" + i));
  });

  it("같은 이름의 파일로 교체하거나 배치를 시작하면 늦게 도착한 결과를 버린다", async () => {
    const pending = Promise.withResolvers<Blob[]>();
    capture.mockReturnValueOnce(pending.promise);
    const ui = render(panel(previewFile()));
    const toggle = screen.getByRole("button", { name: "모델 미리보기" });
    toggle.focus();
    open();
    await waitFor(() => expect(capture).toHaveBeenCalledOnce());
    const next = previewFile();
    ui.rerender(panel(next));
    expect(capture.mock.calls[0][1].aborted).toBe(true);
    expect(document.activeElement).toBe(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("status")).toBeNull();
    expect(create).not.toHaveBeenCalled();
    open();
    const current = await screen.findByRole("img");
    expect(capture.mock.calls[1][0]).toBe(next);
    await act(async () => { pending.resolve(snapshots); });
    expect(screen.getByRole("img")).toBe(current);
    expect(create).toHaveBeenCalledTimes(4);
    expect(revoke).not.toHaveBeenCalled();
    ui.rerender(panel(next, 90, true));
    expect(capture.mock.calls[1][1].aborted).toBe(true);
    expect(revoke).toHaveBeenCalledTimes(4);
    ui.rerender(panel(next, 90));
    expect(screen.queryByRole("img")).toBeNull();
    expect(capture).toHaveBeenCalledTimes(2);
  });

  it("그래픽 기능이나 이미지 표시 실패 후 다시 시도하면 사라지는 버튼에서 토글로 초점을 돌린다", async () => {
    capture.mockRejectedValueOnce(new Error("preview-webgl"));
    const ui = render(panel(previewFile(), -90));
    open();
    const retry = await screen.findByRole("button", { name: "미리보기 다시 시도" });
    expect(screen.getByRole("status").textContent).toContain("바로 배치");
    const toggle = screen.getByRole("button", { name: "미리보기 닫기" });
    retry.focus();
    fireEvent.click(retry);
    expect(document.activeElement).toBe(toggle);
    expect(screen.getByRole("status").textContent).toContain("이 기기");
    const image = await screen.findByRole("img", { name: "모델 배치 방향 -90°" });
    expect(document.activeElement).toBe(toggle);
    fireEvent.error(image);
    expect(screen.queryByRole("img")).toBeNull();
    const again = screen.getByRole("button", { name: "미리보기 다시 시도" });
    again.focus();
    fireEvent.click(again);
    expect(document.activeElement).toBe(toggle);
    expect(revoke).toHaveBeenCalledTimes(4);
    await screen.findByRole("img", { name: "모델 배치 방향 -90°" });
    expect(capture).toHaveBeenCalledTimes(3);
    ui.unmount();
    expect(revoke).toHaveBeenCalledTimes(8);
  });
});
