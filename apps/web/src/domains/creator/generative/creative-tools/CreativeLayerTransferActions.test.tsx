// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CreativeArtifactGallery } from "./CreativeArtifactGallery";
import type { CreativeLayersHandoff } from "./CreativeLayerTransferActions";
import { createCreativeLayerPsd } from "./creative-layer-document";
import type { CreativeArtifact } from "./creative-provider-schema";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
vi.mock("./creative-layer-document", () => ({ createCreativeLayerPsd: vi.fn() }));
const savedPsd = () => new File(["8BPS"], "분리한-레이어.psd", { type: "image/vnd.adobe.photoshop" });
const layer = (index = 0): CreativeArtifact => ({ kind: "image", name: "같은-이름.png", layerIndex: index, blob: new Blob(["png"], { type: "image/png" }) });
function gallery(artifacts: readonly CreativeArtifact[], onLayers?: CreativeLayersHandoff, transferKey = "page-one") {
  return <CreativeArtifactGallery artifacts={artifacts} originId="job-one" onReuse={vi.fn()} onVideo={vi.fn()} onLayer={vi.fn()} onLayers={onLayers} transferKey={transferKey} />;
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(createCreativeLayerPsd).mockResolvedValue(savedPsd());
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = vi.fn(() => "blob:fixture");
    static revokeObjectURL = vi.fn();
  });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("분리한 레이어의 묶음 다운로드와 작업실 전달", () => {
  it("일반 이미지 후보를 레이어 묶음으로 잘못 표시하지 않는다", () => {
    render(gallery([{ kind: "image", name: "candidate.png", blob: new Blob(["png"], { type: "image/png" }) }]));
    expect(screen.queryByRole("button", { name: "전체 레이어 PSD" })).toBeNull();
    expect(screen.getByRole("button", { name: "다운로드" })).toBeTruthy();
  });

  it("선택한 순서로 전체 결과를 한 번 변환하고 적용 준비용 파일을 전달한다", async () => {
    const artifacts = [layer(0), layer(1)];
    const onLayers = vi.fn<CreativeLayersHandoff>().mockResolvedValue(undefined);
    render(gallery(artifacts, onLayers));
    fireEvent.change(screen.getByRole("combobox", { name: "레이어 겹침 순서" }), { target: { value: "first-at-top" } });
    fireEvent.click(screen.getByRole("button", { name: "레이어 작업실로" }));
    await waitFor(() => expect(onLayers).toHaveBeenCalledOnce());
    expect(createCreativeLayerPsd).toHaveBeenCalledWith(artifacts, "first-at-top", expect.any(AbortSignal));
    expect(onLayers.mock.calls[0]?.[0].name).toBe("분리한-레이어.psd");
    expect(onLayers.mock.calls[0]?.[1].aborted).toBe(false);
    expect(screen.getByRole("status").textContent).toContain("가져오기를 준비했어요");
    expect(screen.getAllByRole("button", { name: "다운로드" })).toHaveLength(2);
  });

  it("다운로드는 변환 결과 File을 사용하며 공급자 요청을 만들지 않는다", async () => {
    const file = savedPsd(); vi.mocked(createCreativeLayerPsd).mockResolvedValue(file);
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe(file.name);
    });
    render(gallery([layer(0)]));
    fireEvent.click(screen.getByRole("button", { name: "전체 레이어 PSD" }));
    await waitFor(() => expect(click).toHaveBeenCalledOnce());
    expect(URL.createObjectURL).toHaveBeenCalledWith(file);
    expect(screen.getByRole("status").textContent).toContain("다운로드를 요청했어요");
  });

  it("같은 이름의 새 결과로 바뀌면 이전 변환 완료를 전달하지 않는다", async () => {
    const pending = Promise.withResolvers<File>(); vi.mocked(createCreativeLayerPsd).mockReturnValueOnce(pending.promise);
    const onLayers = vi.fn<CreativeLayersHandoff>().mockResolvedValue(undefined);
    const view = render(gallery([layer()], onLayers));
    fireEvent.click(screen.getByRole("button", { name: "레이어 작업실로" }));
    await waitFor(() => expect(createCreativeLayerPsd).toHaveBeenCalledOnce());
    const oldSignal = vi.mocked(createCreativeLayerPsd).mock.calls[0]?.[2];
    view.rerender(gallery([layer()], onLayers));
    expect(oldSignal?.aborted).toBe(true);
    await act(async () => { pending.resolve(savedPsd()); });
    expect(onLayers).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("상위 탭·라우트가 바뀌면 같은 결과라도 진행 중인 변환을 중단한다", async () => {
    const pending = Promise.withResolvers<File>(); vi.mocked(createCreativeLayerPsd).mockReturnValueOnce(pending.promise);
    const artifacts = [layer()]; const onLayers = vi.fn<CreativeLayersHandoff>().mockResolvedValue(undefined);
    const view = render(gallery(artifacts, onLayers, "first-location"));
    fireEvent.click(screen.getByRole("button", { name: "레이어 작업실로" }));
    await waitFor(() => expect(createCreativeLayerPsd).toHaveBeenCalledOnce());
    view.rerender(gallery(artifacts, onLayers, "next-location"));
    expect(vi.mocked(createCreativeLayerPsd).mock.calls[0]?.[2].aborted).toBe(true);
    await act(async () => { pending.resolve(savedPsd()); });
    expect(onLayers).not.toHaveBeenCalled();
  });

  it("수동 중단 뒤 늦게 도착한 실패가 새 화면에 오류로 남지 않는다", async () => {
    const pending = Promise.withResolvers<File>(); vi.mocked(createCreativeLayerPsd).mockReturnValueOnce(pending.promise);
    render(gallery([layer()]));
    fireEvent.click(screen.getByRole("button", { name: "전체 레이어 PSD" }));
    await waitFor(() => expect(createCreativeLayerPsd).toHaveBeenCalledOnce());
    fireEvent.click(screen.getByRole("button", { name: "파일 만들기 중단" }));
    expect(vi.mocked(createCreativeLayerPsd).mock.calls[0]?.[2].aborted).toBe(true);
    await act(async () => { pending.reject(new Error("이전 파일 읽기 실패")); });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "전체 레이어 PSD" })).toHaveProperty("disabled", false);
  });

  it("실패 원인을 보여 주고 재시도가 성공하면 이전 오류를 지운다", async () => {
    vi.mocked(createCreativeLayerPsd).mockRejectedValueOnce(new Error("레이어 크기가 서로 달라요."));
    const onLayers = vi.fn<CreativeLayersHandoff>().mockResolvedValue(undefined);
    render(gallery([layer()], onLayers));
    fireEvent.click(screen.getByRole("button", { name: "레이어 작업실로" }));
    expect((await screen.findByRole("alert")).textContent).toBe("레이어 크기가 서로 달라요.");
    fireEvent.click(screen.getByRole("button", { name: "레이어 작업실로" }));
    await waitFor(() => expect(onLayers).toHaveBeenCalledOnce());
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
