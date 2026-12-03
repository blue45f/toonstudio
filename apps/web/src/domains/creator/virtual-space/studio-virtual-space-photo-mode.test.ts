// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";

import { captureStudioVirtualPhoto } from "./studio-virtual-space-photo-mode";

const READY_OFFICE = '<div data-office2d-stage="ready"><canvas class="studio-office2d__canvas" width="640" height="480"></canvas></div>';
const READY_LEGACY = '<div class="studio-vspace-phaser-canvas" data-studio-engine-status="ready"><canvas width="320" height="240"></canvas></div>';
const IMAGE = new Blob(["png"], { type: "image/png" });

function mountStage(markup: string) {
  const stage = document.createElement("div");
  stage.innerHTML = markup;
  document.body.append(stage);
  return stage;
}

function mockDownload() {
  const create = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:virtual-studio");
  const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
  return { create, revoke, click };
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe("Virtual Studio photo mode", () => {
  it("downloads only the ready canvas belonging to the current Office2D stage", async () => {
    const otherStage = mountStage(READY_OFFICE);
    const stage = mountStage(READY_LEGACY + READY_OFFICE);
    const other = vi.spyOn(otherStage.querySelector("canvas")!, "toBlob");
    const legacy = vi.spyOn(stage.querySelector(".studio-vspace-phaser-canvas canvas") as HTMLCanvasElement, "toBlob");
    const office = vi.spyOn(stage.querySelector(".studio-office2d__canvas") as HTMLCanvasElement, "toBlob")
      .mockImplementation((callback) => callback(IMAGE));
    const { create, click, revoke } = mockDownload();

    const capture = await captureStudioVirtualPhoto(stage, "office2d", () => true, Date.UTC(2026, 8, 25, 8, 30));
    expect(capture).toEqual({
      filename: "toonstudio-virtual-studio-2026-09-25T08-30-00-000Z.png",
      bytes: 3,
    });
    expect(office).toHaveBeenCalledWith(expect.any(Function), "image/png");
    expect(legacy).not.toHaveBeenCalled();
    expect(other).not.toHaveBeenCalled();
    expect(create).toHaveBeenCalledOnce();
    expect(click).toHaveBeenCalledOnce();
    expect(revoke).toHaveBeenCalledWith("blob:virtual-studio");
  });

  it("retains downloads for the authorized ready legacy stage", async () => {
    const stage = mountStage(READY_LEGACY);
    const encode = vi.spyOn(stage.querySelector("canvas")!, "toBlob").mockImplementation((callback) => callback(IMAGE));
    const { click } = mockDownload();

    await captureStudioVirtualPhoto(stage, "legacy", () => true);
    expect(encode).toHaveBeenCalledOnce();
    expect(click).toHaveBeenCalledOnce();
  });

  it("refuses a loading canvas and never substitutes another renderer or stage", async () => {
    mountStage(READY_OFFICE);
    const stage = mountStage(READY_LEGACY + READY_OFFICE.replace('"ready"', '"loading"'));
    const { create, click } = mockDownload();

    await expect(captureStudioVirtualPhoto(stage, "office2d", () => true)).rejects.toThrow("photo-canvas-unavailable");
    expect(create).not.toHaveBeenCalled();
    expect(click).not.toHaveBeenCalled();
  });

  it.each(["owner-changed", "stage-replaced"] as const)("discards an encoding result after %s", async (reason) => {
    const stage = mountStage(READY_OFFICE);
    let encoded: BlobCallback | undefined;
    vi.spyOn(stage.querySelector("canvas")!, "toBlob").mockImplementation((callback) => { encoded = callback; });
    const { create, click } = mockDownload();
    let current = true;
    const photo = captureStudioVirtualPhoto(stage, "office2d", () => current);
    if (reason === "owner-changed") current = false;
    else stage.innerHTML = READY_OFFICE;
    encoded?.(IMAGE);

    await expect(photo).rejects.toThrow("photo-stage-changed");
    expect(create).not.toHaveBeenCalled();
    expect(click).not.toHaveBeenCalled();
  });
});
