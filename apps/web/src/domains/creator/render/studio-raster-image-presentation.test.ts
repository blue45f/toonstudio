// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  acknowledgeStudioRasterImagePresentation,
  acknowledgeStudioRasterImagePresentationDraw,
  expectStudioRasterImagePresentation,
  expectedStudioRasterImagePresentation,
  registerStudioMountedRasterImagePresentation,
  snapshotStudioMountedRasterImagePresentations,
  STUDIO_RASTER_IMAGE_PRESENTATION_PROBE_VERSION,
  waitForStudioRasterImagePresentations,
} from "./studio-raster-image-presentation";

function armProbe(): void {
  window.__studioRasterImagePresentationProbe = {
    version: STUDIO_RASTER_IMAGE_PRESENTATION_PROBE_VERSION,
    expectationEpoch: 0,
    expected: null,
    receiptEpoch: 0,
    receipt: null,
  };
}

afterEach(() => {
  delete window.__studioHotPathRenderCounters;
  delete window.__studioRasterImagePresentationProbe;
});

describe("studio raster image presentation probe", () => {
  // 레이어를 그릴 때마다 불린다. 그림이 수 MB 짜리 data URL 이면 열쇠 하나를 만드는 데도 몇 밀리초가 걸린다.
  it("기다리는 쪽이 없으면 그림 문자열로 열쇠를 만들지 않는다", async () => {
    const keyed = vi.spyOn(JSON, "stringify");
    try {
      acknowledgeStudioRasterImagePresentationDraw({ elementId: "image-1", src: "src-a", requestKey: "filter" });
      expect(keyed).not.toHaveBeenCalled();
      const drawn = waitForStudioRasterImagePresentations([{ elementId: "image-1", src: "src-a" }], () => undefined);
      acknowledgeStudioRasterImagePresentationDraw({ elementId: "image-1", src: "src-a", requestKey: "filter" });
      await expect(drawn).resolves.toBeUndefined();
    } finally {
      keyed.mockRestore();
    }
  });

  it("has no receipt work when the browser verifier is not armed", () => {
    expect(expectStudioRasterImagePresentation({ elementId: "image-1", src: "src-a" }))
      .toBeNull();
    expect(expectedStudioRasterImagePresentation({ elementId: "image-1", src: "src-a" }))
      .toBeNull();
  });

  it("rejects stale identities and receipts the exact current epoch with render counters", () => {
    armProbe();
    window.__studioHotPathRenderCounters = { "studio:canvas": 7, "studio:editor": 9 };
    const first = expectStudioRasterImagePresentation({ elementId: "image-1", src: "src-a" });
    const second = expectStudioRasterImagePresentation({ elementId: "image-1", src: "src-b" });

    expect(first?.epoch).toBe(1);
    expect(second?.epoch).toBe(2);
    expect(expectedStudioRasterImagePresentation({ elementId: "image-1", src: "src-a" }))
      .toBeNull();
    expect(acknowledgeStudioRasterImagePresentation(first!)).toBeNull();

    const receipt = acknowledgeStudioRasterImagePresentation(second!);
    expect(receipt).toMatchObject({
      elementId: "image-1",
      expectationEpoch: 2,
      receiptEpoch: 1,
      renderCounters: { "studio:canvas": 7, "studio:editor": 9 },
      src: "src-b",
    });
    expect(receipt?.presentedAt).toEqual(expect.any(Number));
    expect(receipt?.presentedWallClockMs).toEqual(expect.any(Number));
    expect(acknowledgeStudioRasterImagePresentation(second!)).toBe(receipt);
  });

  it("closes a product fence only after every exact identity is drawn after arming", async () => {
    const requestDraw = () => {
      acknowledgeStudioRasterImagePresentationDraw({ elementId: "line-1", src: "locator-a" });
      acknowledgeStudioRasterImagePresentationDraw({ elementId: "line-2", src: "stale" });
      queueMicrotask(() => {
        acknowledgeStudioRasterImagePresentationDraw({ elementId: "line-2", src: "locator-b" });
      });
    };

    await expect(waitForStudioRasterImagePresentations([
      { elementId: "line-1", src: "locator-a" },
      { elementId: "line-2", src: "locator-b" },
    ], requestDraw)).resolves.toBeUndefined();
  });

  it("releases a pending product fence when its capture operation is aborted", async () => {
    const controller = new AbortController();
    const pending = waitForStudioRasterImagePresentations(
      [{ elementId: "line-1", src: "locator-a" }],
      () => undefined,
      controller.signal,
    );
    controller.abort(new Error("capture cancelled"));
    await expect(pending).rejects.toThrow("capture cancelled");

    acknowledgeStudioRasterImagePresentationDraw({ elementId: "line-1", src: "locator-a" });
  });

  it("does not accept an older filter program for the same imported image", async () => {
    const source = { elementId: "import-1", src: "data:image/png;base64,import" };
    const first = { ...source, requestKey: "invert:1" };
    const latest = { ...source, requestKey: "invert:0.25" };
    let completed = false;
    const pending = waitForStudioRasterImagePresentations([latest], () => undefined)
      .then(() => { completed = true; });
    acknowledgeStudioRasterImagePresentationDraw(first);
    acknowledgeStudioRasterImagePresentationDraw(source);
    await Promise.resolve();
    const acceptedStale = completed;
    acknowledgeStudioRasterImagePresentationDraw(latest);
    await pending;
    expect(acceptedStale).toBe(false);
    expect(completed).toBe(true);
  });

  it("preserves source-only OPFS capture callers when the node acknowledges its filter request", async () => {
    const source = { elementId: "linked-1", src: `studio-opfs-cas:sha256:${"a".repeat(64)}` };
    await expect(waitForStudioRasterImagePresentations([source], () => {
      acknowledgeStudioRasterImagePresentationDraw({ ...source, requestKey: "current" });
    })).resolves.toBeUndefined();
  });

  it("snapshots only currently mounted canonical identities and reference-counts duplicate mounts", () => {
    const releaseFirst = registerStudioMountedRasterImagePresentation({
      elementId: "line-1",
      src: "locator-a",
    });
    const releaseDuplicate = registerStudioMountedRasterImagePresentation({
      elementId: "line-1",
      src: "locator-a",
    });
    const releaseSecond = registerStudioMountedRasterImagePresentation({
      elementId: "line-2",
      src: "locator-b",
    });
    expect(snapshotStudioMountedRasterImagePresentations()).toEqual([
      { elementId: "line-1", src: "locator-a" },
      { elementId: "line-2", src: "locator-b" },
    ]);

    releaseFirst();
    expect(snapshotStudioMountedRasterImagePresentations()).toContainEqual({
      elementId: "line-1",
      src: "locator-a",
    });
    releaseDuplicate();
    releaseSecond();
    expect(snapshotStudioMountedRasterImagePresentations()).toEqual([]);
  });

  it("같은 요소라도 무대마다 따로 적고, 그린 무대의 것만 끝낸다", async () => {
    const image = { elementId: "photo", src: "data:image/png;base64,photo", requestKey: "1:28" };
    const aside = { ...image, surface: "aside" };
    const release = [image, aside].map(registerStudioMountedRasterImagePresentation);
    expect([snapshotStudioMountedRasterImagePresentations(), snapshotStudioMountedRasterImagePresentations("aside")]).toEqual([[image], [aside]]);
    let isDrawn = false;
    const pending = waitForStudioRasterImagePresentations([image], () => undefined).then(() => { isDrawn = true; });
    acknowledgeStudioRasterImagePresentationDraw(aside);
    await Promise.resolve();
    expect(isDrawn).toBe(false);
    acknowledgeStudioRasterImagePresentationDraw(image);
    await pending;
    for (const done of release) done();
    expect(snapshotStudioMountedRasterImagePresentations("aside")).toEqual([]);
  });
});
