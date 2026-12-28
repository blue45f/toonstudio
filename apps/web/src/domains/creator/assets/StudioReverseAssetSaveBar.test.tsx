// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createPanelImportRights } from "@toonstudio/contracts/panel-import-rights";

import { StudioReverseAssetSaveBar } from "./StudioReverseAssetSaveBar";
import {
  clearStudioAi3dSeedRequestsForTests,
  consumeStudioAi3dSeedRequest,
} from "../ai/studio-ai-3d-seed-handoff";

const mocks = vi.hoisted(() => ({
  saveAsset: vi.fn(),
  saveMetadata: vi.fn(),
  extractPalette: vi.fn(),
  navigate: vi.fn(),
}));

vi.mock("react-router-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router-dom")>()),
  useNavigate: () => mocks.navigate,
}));

vi.mock("./asset-library", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./asset-library")>()),
  saveAsset: mocks.saveAsset,
}));

vi.mock("./serial-reverse-asset-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./serial-reverse-asset-store")>()),
  saveSerialReverseAssetMetadata: mocks.saveMetadata,
}));

vi.mock("./serial-reverse-asset-palette", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./serial-reverse-asset-palette")>()),
  extractSerialReverseAssetPaletteFromDataUrl: mocks.extractPalette,
}));

const DATA_URL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO4H8xkAAAAASUVORK5CYII=";
const ORIGINAL_IMAGE = globalThis.Image;

beforeEach(() => {
  clearStudioAi3dSeedRequestsForTests();
  mocks.extractPalette.mockResolvedValue([{ hex: "#223344", count: 10, ratio: 1 }]);
  mocks.saveAsset.mockResolvedValue({
    id: "saved-asset-1",
    name: "12화 주인공",
    dataUrl: DATA_URL,
    contentHash: `sha256:${"c".repeat(64)}`,
    width: 64,
    height: 64,
    createdAt: 1,
  });
  mocks.saveMetadata.mockResolvedValue({});
  vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array([137, 80, 78, 71]), {
    status: 200,
    headers: { "Content-Type": "image/png" },
  })));
  vi.stubGlobal("Image", class MockImage {
    src = "";
    naturalWidth = 64;
    naturalHeight = 64;
    decode() {
      return Promise.resolve();
    }
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.stubGlobal("Image", ORIGINAL_IMAGE);
});

describe("StudioReverseAssetSaveBar", () => {
  it("sourceRights가 없으면 자기 확인 체크 전까지 저장을 막고 정직한 한계를 고지한다", async () => {
    render(
      <MemoryRouter>
        <StudioReverseAssetSaveBar src={DATA_URL} defaultName="주인공" />
      </MemoryRouter>,
    );

    expect(await screen.findByText("#223344")).not.toBeNull();
    const saveButton = screen.getByRole("button", { name: "내 소재 저장" }) as HTMLButtonElement;
    expect(saveButton.disabled).toBe(true);
    expect(screen.getByText(/단일 정면 부풀리기\/부조/u)).not.toBeNull();
    expect(screen.getByText(/2D→VRM 자동 리깅/u)).not.toBeNull();
    expect(screen.getByText(/법률 인증/u)).not.toBeNull();

    fireEvent.click(screen.getByRole("checkbox"));
    expect(saveButton.disabled).toBe(false);

    fireEvent.click(screen.getByRole("radio", { name: "연재 소품" }));
    fireEvent.change(screen.getByLabelText("화수"), { target: { value: "12화" } });
    fireEvent.change(screen.getByLabelText("태그 (쉼표 구분)"), { target: { value: "검, 야간" } });
    fireEvent.click(saveButton);

    await waitFor(() => expect(mocks.saveMetadata).toHaveBeenCalledTimes(1));
    expect(mocks.saveAsset).toHaveBeenCalledWith(expect.objectContaining({
      kind: "serial-prop",
      rights: expect.objectContaining({ rightsConfirmed: true, commercialUse: "unknown" }),
    }));
    expect(mocks.saveMetadata).toHaveBeenCalledWith(expect.objectContaining({
      role: "serial-prop",
      episode: "12화",
      tags: ["검", "야간"],
      palette: ["#223344"],
    }));
  });

  it("이미지가 저장된 뒤 소재 정보 저장에 실패하면 동일한 영수증으로 정보만 재시도한다", async () => {
    mocks.saveMetadata.mockRejectedValueOnce(new Error("synthetic storage unavailable"));
    const onSavedAsset = vi.fn();
    const { rerender } = render(
      <MemoryRouter>
        <StudioReverseAssetSaveBar src={DATA_URL} defaultName="이전 소재" onSavedAsset={onSavedAsset} />
      </MemoryRouter>,
    );
    await screen.findByText("#223344");
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("radio", { name: "연재 소품" }));
    fireEvent.change(screen.getByLabelText("화수"), { target: { value: "12화" } });
    fireEvent.click(screen.getByRole("button", { name: "내 소재 저장" }));
    expect((await screen.findByRole("alert")).textContent).toContain("이미지 '12화 이전 소재'은 내 소재함에 저장했어요");
    expect(mocks.saveAsset).toHaveBeenCalledTimes(1);
    expect(mocks.saveMetadata).toHaveBeenCalledTimes(1);
    expect(onSavedAsset).not.toHaveBeenCalled();
    const firstReceipt = mocks.saveMetadata.mock.calls[0]?.[0];
    expect(firstReceipt).toMatchObject({ assetId: "saved-asset-1", role: "serial-prop", episode: "12화" });

    rerender(
      <MemoryRouter>
        <StudioReverseAssetSaveBar src={DATA_URL + "#different"} defaultName="새 소재" onSavedAsset={onSavedAsset} />
      </MemoryRouter>,
    );
    expect(screen.getByText(/저장한 이미지: 12화 이전 소재/u)).not.toBeNull();
    const retry = screen.getByRole("button", { name: "저장한 소재 정보 다시 저장" }) as HTMLButtonElement;
    await waitFor(() => expect(retry.disabled).toBe(false));
    expect((screen.getByLabelText("화수") as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(retry);
    await waitFor(() => expect(onSavedAsset).toHaveBeenCalledTimes(1));
    expect(mocks.saveAsset).toHaveBeenCalledTimes(1);
    expect(mocks.saveMetadata).toHaveBeenCalledTimes(2);
    expect(mocks.saveMetadata.mock.calls[1]?.[0]).toBe(firstReceipt);
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    expect(onSavedAsset).toHaveBeenCalledWith(expect.objectContaining({ id: "saved-asset-1" }));
    expect(await screen.findByText("내 소재함에 역할·화수·대표 색과 함께 저장했어요.")).not.toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("기존 sourceRights가 있으면 바로 저장 가능하고 Lift3D·BYOK 3D 버튼이 핸드오프를 발행한다", async () => {
    const rights = createPanelImportRights({
      confirmed: true,
      attestedAt: "2026-12-27T10:00:00.000Z",
      source: { fileName: "bg.png", mimeType: "image/png", sizeBytes: 4, width: 64, height: 64, sha256: "d".repeat(64) },
    });
    const onOpenByok3d = vi.fn();
    render(
      <MemoryRouter>
        <StudioReverseAssetSaveBar src={DATA_URL} sourceRights={rights} onOpenByok3d={onOpenByok3d} />
      </MemoryRouter>,
    );

    const saveButton = screen.getByRole("button", { name: "내 소재 저장" }) as HTMLButtonElement;
    expect(saveButton.disabled).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: /BYOK 3D로 보내기/u }));
    await waitFor(() => expect(onOpenByok3d).toHaveBeenCalledTimes(1));
    const seed = consumeStudioAi3dSeedRequest();
    expect(seed?.sourceRights).toEqual(rights);

    fireEvent.click(screen.getByRole("button", { name: /Lift3D로 입체화/u }));
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledTimes(1));
    expect(String(mocks.navigate.mock.calls[0]?.[0])).toContain("/studio/lift3d?liftHandoff=");
  });

  it("미지원 MIME(image/svg+xml)은 저장·Lift3D·BYOK 3D 핸드오프를 모두 fail-closed로 거부한다", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<svg/>", {
      status: 200,
      headers: { "Content-Type": "image/svg+xml" },
    })));
    const rights = createPanelImportRights({
      confirmed: true,
      attestedAt: "2026-12-27T10:00:00.000Z",
      source: { fileName: "vec.svg", mimeType: "image/svg+xml", sizeBytes: 6, width: 64, height: 64, sha256: "e".repeat(64) },
    });
    const onOpenByok3d = vi.fn();
    render(
      <MemoryRouter>
        <StudioReverseAssetSaveBar
          src="data:image/svg+xml;base64,PHN2Zy8+"
          sourceRights={rights}
          onOpenByok3d={onOpenByok3d}
        />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "내 소재 저장" }));
    expect((await screen.findByRole("alert")).textContent).toContain("PNG, JPEG, WebP");
    expect(mocks.saveAsset).not.toHaveBeenCalled();
    expect(mocks.saveMetadata).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /Lift3D로 입체화/u }));
    expect((await screen.findByRole("alert")).textContent).toContain("PNG, JPEG, WebP");
    expect(mocks.navigate).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /BYOK 3D로 보내기/u }));
    expect((await screen.findByRole("alert")).textContent).toContain("PNG, JPEG, WebP");
    expect(onOpenByok3d).not.toHaveBeenCalled();
    expect(consumeStudioAi3dSeedRequest()).toBeNull();
  });

  it("blob.type이 비어 있으면 data URL 헤더가 png/jpeg/webp일 때만 허용한다", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), {
      status: 200,
    })));
    const onOpenByok3d = vi.fn();
    const { rerender } = render(
      <MemoryRouter>
        <StudioReverseAssetSaveBar src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" onOpenByok3d={onOpenByok3d} />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: /BYOK 3D로 보내기/u }));
    expect((await screen.findByRole("alert")).textContent).toContain("PNG, JPEG, WebP");
    expect(onOpenByok3d).not.toHaveBeenCalled();

    rerender(
      <MemoryRouter>
        <StudioReverseAssetSaveBar src="data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=" onOpenByok3d={onOpenByok3d} />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: /BYOK 3D로 보내기/u }));
    await waitFor(() => expect(onOpenByok3d).toHaveBeenCalledTimes(1));
    expect(consumeStudioAi3dSeedRequest()?.file.type).toBe("image/webp");
  });
});
