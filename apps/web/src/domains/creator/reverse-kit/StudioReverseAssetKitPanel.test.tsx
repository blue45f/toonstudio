// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { StudioAsyncKeyValueStore } from "../workspace/local-database";
import { listSerialReverseAssetMetadata } from "../assets/serial-reverse-asset-store";
import { createSerialAssetTestStore } from "../assets/serial-reverse-asset-store.fixture";
import { StudioReferenceStampsWidget } from "../reference-stamps/StudioReferenceStampsWidget";
import { StudioReverseAssetKitPanel, type StudioReverseAssetKitPanelProps } from "./StudioReverseAssetKitPanel";
import { REF_POSE_LIMITATION_NOTICE_KO } from "./user-pose-preset-store";
import { REVERSE_EXTRACTED_STAMPS_KEY, extractPropWithSlimSam, listExtractedPropStamps, recoverExtractedSerialPropMetadata, saveExtractedPropStamp } from "./slimsam-prop-extractor";
import { createPanelImportRights } from "../panel-detect/panel-import-rights";

const PNG_1PX = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function makeKvStore(): StudioAsyncKeyValueStore {
  const map = new Map<string, string>();
  return {
    async get(key) { return map.get(key) ?? null; },
    async set(key, value) { map.set(key, value); },
    async delete(key) { map.delete(key); },
  };
}

describe("StudioReverseAssetKitPanel", () => {
  afterEach(() => {
    cleanup();
    sessionStorage.clear();
  });

  it("권리 미확인 상태에서 추출을 차단하고, 확인 후 추출·스탬프 저장·포저 핸드오프를 수행한다", async () => {
    const segmentPoint = vi.fn(async () => ({
      width: 2,
      height: 2,
      mask: Uint8Array.from([255, 255, 0, 0]),
      score: 0.91,
      executionProvider: "wasm",
    }));
    const onStampSaved = vi.fn<NonNullable<StudioReverseAssetKitPanelProps["onStampSaved"]>>();
    const onOpenPoserHref = vi.fn();
    const stampStore = makeKvStore();
    const serialStore = createSerialAssetTestStore();

    render(
      <StudioReverseAssetKitPanel
        initialSourceDataUrl={PNG_1PX}
        onStampSaved={onStampSaved}
        onOpenPoserHref={onOpenPoserHref}
        stampStore={stampStore}
        serialStore={serialStore}
        locationStore={makeKvStore()}
        poseStore={makeKvStore()}
        extractDeps={{
          decodeImageRgba: async () => ({
            width: 2,
            height: 2,
            rgba: Uint8ClampedArray.from([
              255, 100, 50, 255,
              255, 100, 50, 255,
              0, 0, 0, 0,
              0, 0, 0, 0,
            ]),
          }),
          segmentPoint,
          encodeRgbaToPng: async () => ({
            bytes: Uint8Array.from([137, 80, 78, 71]),
            dataUrl: PNG_1PX,
          }),
        }}
      />,
    );

    const panel = screen.getByTestId("studio-reverse-asset-kit-panel");
    expect(panel.textContent).toContain("약 14MB 모델");
    expect(screen.getByTestId("poser-ref-limitation-notice").textContent).toBe(REF_POSE_LIMITATION_NOTICE_KO);
    expect(panel.className).not.toMatch(/purple|indigo|violet|fuchsia/u);

    // 권리 체크 없이 클릭하면 모델 실행이 차단된다
    fireEvent.click(screen.getByTestId("reverse-kit-extract-canvas"));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(segmentPoint).not.toHaveBeenCalled();

    // 권리 체크 후 추출
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByTestId("reverse-kit-extract-canvas"));
    await waitFor(() => expect(segmentPoint).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole("button", { name: "스탬프로 저장" })).toBeTruthy();
    await waitFor(() => expect(screen.getByRole("button", { name: "스탬프로 저장" })).toHaveProperty("disabled", false));

    fireEvent.click(screen.getByRole("button", { name: "스탬프로 저장" }));
    await waitFor(() => expect(onStampSaved).toHaveBeenCalledTimes(1));
    const [stamp] = onStampSaved.mock.calls[0]!;
    const catalog = await listSerialReverseAssetMetadata("serial-prop", serialStore);
    expect(catalog).toMatchObject([{ assetId: stamp.stampId, contentHash: stamp.contentHash }]);

    fireEvent.click(screen.getByRole("button", { name: "포저 참고로 보내기" }));
    expect(onOpenPoserHref).toHaveBeenCalledTimes(1);
    expect(onOpenPoserHref.mock.calls[0]?.[0]).toMatch(/^\/studio\/poser\?refPose=/u);

    // 인계 키트 ZIP 탭: 저장된 자기 확인 스탬프로 인해 commercial 차단, personal-backup 체크박스 필수
    fireEvent.click(screen.getByRole("tab", { name: "인계 키트 ZIP" }));
    expect(await screen.findByTestId("export-rights-gate-blocked")).toBeTruthy();
    const downloadBtn = screen.getByTestId("reverse-kit-download-zip") as HTMLButtonElement;
    expect(downloadBtn.disabled).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "개인 백업·내부 인계" }));
    expect(await screen.findByTestId("export-rights-gate-override")).toBeTruthy();
    expect(downloadBtn.disabled).toBe(true);

    fireEvent.click(screen.getByTestId("export-rights-gate-ack-checkbox"));
    expect(downloadBtn.disabled).toBe(false);
  });

  it("저장소 A의 늦은 소재 저장 완료를 새로 열린 B 목록이나 콜백에 적용하지 않는다", async () => {
    const stampA = makeKvStore(), stampB = makeKvStore();
    const serialA = createSerialAssetTestStore(), serialB = createSerialAssetTestStore();
    const locationStore = makeKvStore(), poseStore = makeKvStore();
    const onStampSaved = vi.fn();
    const pendingWrite = Promise.withResolvers<void>();
    const commit = serialA.kvCompareAndSet;
    const delayedCommit = vi.spyOn(serialA, "kvCompareAndSet").mockImplementation(async (...args) => {
      await pendingWrite.promise;
      return commit(...args);
    });
    const panel = (stampStore: StudioAsyncKeyValueStore, serialStore: typeof serialA) =>
      <StudioReverseAssetKitPanel initialSourceDataUrl={PNG_1PX} stampStore={stampStore} serialStore={serialStore}
        locationStore={locationStore} poseStore={poseStore} onStampSaved={onStampSaved} extractDeps={{
          decodeImageRgba: async () => ({ width: 1, height: 1, rgba: Uint8ClampedArray.from([255, 0, 0, 255]) }),
          segmentPoint: async () => ({ width: 1, height: 1, mask: Uint8Array.from([255]), score: 1, executionProvider: "wasm" }),
          encodeRgbaToPng: async () => ({
            bytes: Uint8Array.from(atob(PNG_1PX.split(",")[1]!), char => char.charCodeAt(0)),
            dataUrl: PNG_1PX,
          }),
        }} />;
    const view = render(panel(stampA, serialA));
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByTestId("reverse-kit-extract-canvas"));
    const save = await screen.findByRole("button", { name: "스탬프로 저장" });
    await waitFor(() => expect(save).toHaveProperty("disabled", false));
    fireEvent.click(save);
    await waitFor(() => expect(delayedCommit).toHaveBeenCalledTimes(1));
    expect(await listExtractedPropStamps(stampA)).toHaveLength(1);
    expect(await listSerialReverseAssetMetadata("serial-prop", serialA)).toHaveLength(0);

    view.rerender(panel(stampB, serialB));
    await waitFor(() => expect(screen.getByRole("button", { name: "스탬프로 저장" })).toHaveProperty("disabled", false));
    fireEvent.click(screen.getByRole("tab", { name: "인계 키트 ZIP" }));
    const count = () => screen.getByText("스탬프 · 포즈").parentElement?.textContent;
    expect(count()).toContain("0 · 0");

    await act(async () => { pendingWrite.resolve(); });
    await waitFor(async () => expect(await listSerialReverseAssetMetadata("serial-prop", serialA)).toHaveLength(1));
    expect(await listExtractedPropStamps(stampA)).toHaveLength(1);
    expect(await listExtractedPropStamps(stampB)).toHaveLength(0);
    expect(await listSerialReverseAssetMetadata(undefined, serialB)).toHaveLength(0);
    expect(count()).toContain("0 · 0");
    expect(onStampSaved).not.toHaveBeenCalled();
    expect(screen.queryByText(/스탬프를 내 추출 스탬프함에 저장했어요/)).toBeNull();
  });

  it("부분 저장 후 다시 열면 등록 누락을 알리고 기존 스탬프만으로 복구한다", async () => {
    const stampStore = makeKvStore();
    const serialStore = createSerialAssetTestStore();
    const bytes = Uint8Array.from(atob(PNG_1PX.split(",")[1]!), char => char.charCodeAt(0));
    const sourceRights = createPanelImportRights({
      confirmed: true, attestedAt: "2026-12-28T00:00:00.000Z",
      source: { fileName: "source.png", mimeType: "image/png", sizeBytes: bytes.length, width: 1, height: 1, sha256: "a".repeat(64) },
    });
    const result = await extractPropWithSlimSam({
      sourceDataUrl: PNG_1PX, name: "복구 소품", role: "serial-prop", point: { x: 0, y: 0 }, sourceRights,
    }, {
      decodeImageRgba: async () => ({ width: 1, height: 1, rgba: Uint8ClampedArray.from([255, 0, 0, 255]) }),
      segmentPoint: async () => ({ width: 1, height: 1, mask: Uint8Array.from([255]), score: 1, executionProvider: "wasm" }),
      encodeRgbaToPng: async () => ({ bytes, dataUrl: PNG_1PX }),
    });
    await expect(saveExtractedPropStamp(result, { store: stampStore, serialStore: {
      kvGet: serialStore.kvGet, kvCompareAndSet: async () => { throw new Error("synthetic sidecar failure"); },
    } })).rejects.toThrow("synthetic sidecar failure");
    expect(await listExtractedPropStamps(stampStore)).toHaveLength(1);
    expect(await listSerialReverseAssetMetadata("serial-prop", serialStore)).toHaveLength(0);
    const onStampSaved = vi.fn();
    const locationStore = makeKvStore(), poseStore = makeKvStore();
    const panel = (local: StudioAsyncKeyValueStore, serial: typeof serialStore) =>
      <StudioReverseAssetKitPanel initialTab="bundle" stampStore={local} serialStore={serial}
        locationStore={locationStore} poseStore={poseStore} onStampSaved={onStampSaved} />;
    const view = render(panel(stampStore, serialStore));
    expect((await screen.findByTestId("serial-prop-registration-pending")).textContent).toContain("복구 소품 — 등록 기록 없음");
    const otherLocal = makeKvStore(), otherSerial = createSerialAssetTestStore();
    view.rerender(panel(otherLocal, otherSerial));
    expect(screen.queryByRole("button", { name: "연재 소재 등록 복구" })).toBeNull();
    expect(await listSerialReverseAssetMetadata(undefined, otherSerial)).toHaveLength(0);
    // 원래 저장소로 곧바로 돌아와도 이전 조회로 복구하거나 내보낼 수 없어야 한다.
    const read = Promise.withResolvers<string | null>();
    const original = await stampStore.get(REVERSE_EXTRACTED_STAMPS_KEY);
    const get = vi.spyOn(stampStore, "get").mockReturnValueOnce(read.promise);
    view.rerender(panel(stampStore, serialStore));
    expect(get).toHaveBeenCalledWith(REVERSE_EXTRACTED_STAMPS_KEY);
    expect(screen.queryByRole("button", { name: "연재 소재 등록 복구" })).toBeNull();
    expect(screen.getByTestId("reverse-kit-download-zip")).toHaveProperty("disabled", true);
    read.resolve(original);
    const pending = await screen.findByTestId("serial-prop-registration-pending");
    expect(pending.textContent).toContain("복구 소품 — 등록 기록 없음");
    expect(screen.getByTestId("reverse-kit-download-zip")).toHaveProperty("disabled", true);
    fireEvent.click(within(pending).getByRole("button", { name: "연재 소재 등록 복구" }));
    await waitFor(() => expect(screen.queryByTestId("serial-prop-registration-pending")).toBeNull());
    const receipts = await listSerialReverseAssetMetadata("serial-prop", serialStore);
    expect(receipts).toMatchObject([{ assetId: result.stampId, contentHash: result.contentHash, name: result.name,
      episode: "", tags: ["slimsam-stamp"], sourceRights: result.sourceRights, savedAt: result.savedAt }]);
    expect(await listExtractedPropStamps(stampStore)).toHaveLength(1);
    expect(await stampStore.get(REVERSE_EXTRACTED_STAMPS_KEY)).toBe(original);
    expect(await listSerialReverseAssetMetadata(undefined, otherSerial)).toHaveLength(0);
    expect(onStampSaved).not.toHaveBeenCalled();
    expect(screen.getByTestId("reverse-kit-download-zip")).toHaveProperty("disabled", true);
    const damaged = JSON.parse((await stampStore.get(REVERSE_EXTRACTED_STAMPS_KEY))!);
    damaged.records[0].dataUrl = "data:image/png;base64,AAAA";
    await stampStore.set(REVERSE_EXTRACTED_STAMPS_KEY, JSON.stringify(damaged));
    await expect(recoverExtractedSerialPropMetadata(result.stampId, result.contentHash, { store: stampStore, serialStore }))
      .rejects.toMatchObject({ code: "invalid-source" });
    expect(await listSerialReverseAssetMetadata("serial-prop", serialStore)).toEqual(receipts);
  });

  it("로케이션 뱅크 탭에서 수동 등록·역세계관 JSON import·삭제가 동작한다", async () => {
    render(
      <StudioReverseAssetKitPanel
        initialTab="locations"
        stampStore={makeKvStore()}
        locationStore={makeKvStore()}
        poseStore={makeKvStore()}
        serialStore={createSerialAssetTestStore()}
      />,
    );

    fireEvent.change(screen.getByLabelText("장소 이름"), { target: { value: "학교 옥상" } });
    fireEvent.change(screen.getByLabelText("등장 회차"), { target: { value: "1, 4" } });
    fireEvent.change(screen.getByLabelText("조명 메모"), { target: { value: "노을 역광" } });
    await waitFor(() => expect(screen.getByRole("button", { name: "장소 저장" })).toHaveProperty("disabled", false));
    fireEvent.click(screen.getByRole("button", { name: "장소 저장" }));
    const list = screen.getByRole("list", { name: "반복 로케이션 목록" });
    expect(await within(list).findByText(/학교 옥상/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText("역세계관 로케이션 JSON"), {
      target: {
        value: JSON.stringify([{ id: "loc-cafe", name: "심야 카페", kind: "location", count: 3, episodeNumbers: [2, 5], basis: "measured", evidence: [] }]),
      },
    });
    fireEvent.click(screen.getByRole("button", { name: /역세계관 빈도표 가져오기/ }));
    expect(await within(list).findByText(/심야 카페/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "심야 카페 삭제" }));
    await waitFor(() => expect(within(list).queryByText(/심야 카페/)).toBeNull());
  });

  it("StudioReferenceStampsWidget 에서 '내 추출 스탬프'와 '역자산 키트' 탭으로 진입할 수 있다", async () => {
    render(<StudioReferenceStampsWidget />);
    fireEvent.click(screen.getByRole("tab", { name: "내 추출 스탬프" }));
    expect(screen.getByText(/저장한 추출 스탬프가 없어요/)).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: "역자산 키트" }));
    expect(await screen.findByTestId("studio-reverse-asset-kit-panel")).toBeTruthy();
  });
});
