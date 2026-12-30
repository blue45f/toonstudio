// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { unzipSync } from "fflate";

import {
  createAssetRecord,
  ensureStudioAssetContentHash,
  installStudioAssetLibraryPortForTest,
  type StudioAssetWithContentHash,
} from "../assets/asset-library";
import type { SerialReverseAssetWriteDatabase } from "../assets/serial-reverse-asset-store";
import type { PanelDetectResult } from "../panel-detect/panel-detect-types";
import type { PanelSourceImage } from "../panel-detect/panel-source-image";
import type { StudioAsyncKeyValueStore } from "../workspace/local-database";
import { listSerialReverseAssetMetadata, saveSerialReverseAssetMetadata } from "../assets/serial-reverse-asset-store";
import { createSerialAssetTestStore } from "../assets/serial-reverse-asset-store.fixture";
import { StudioReferenceStampsWidget } from "../reference-stamps/StudioReferenceStampsWidget";
import { createPanelImportRights } from "../panel-detect/panel-import-rights";
import {
  REVERSE_EXTRACTED_STAMPS_KEY,
  extractPropWithSlimSam,
  listExtractedPropStamps,
  mapObjectContainClickToSourcePoint,
  recoverExtractedSerialPropMetadata,
  saveExtractedPropStamp,
} from "./slimsam-prop-extractor";
import { StudioReverseAssetKitPanel, type StudioReverseAssetKitPanelProps } from "./StudioReverseAssetKitPanel";
import {
  REF_POSE_LIMITATION_NOTICE_KO,
  consumeRefPoseOverlay,
} from "./user-pose-preset-store";

const PNG_1PX = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function makeKvStore(): StudioAsyncKeyValueStore & SerialReverseAssetWriteDatabase {
  const map = new Map<string, string>();
  return {
    async get(key) { return map.get(key) ?? null; },
    async set(key, value) { map.set(key, value); },
    async delete(key) { map.delete(key); },
    async kvGet(namespace, key) {
      return map.get(`${namespace}:${key}`) ?? null;
    },
    async kvCompareAndSet(namespace, key, expected, next) {
      const fullKey = `${namespace}:${key}`;
      if ((map.get(fullKey) ?? null) !== expected) return false;
      if (next === null) map.delete(fullKey);
      else map.set(fullKey, next);
      return true;
    },
  };
}

describe("StudioReverseAssetKitPanel", () => {
  it("개인이 선택한 역자산의 정확한 원본만 권리 확인과 함께 ZIP에 담는다", async () => {
    const serialStore = createSerialAssetTestStore();
    const asset = await ensureStudioAssetContentHash(createAssetRecord({ name: "배경 원본", dataUrl: PNG_1PX, width: 1, height: 1 }));
    const rights = createPanelImportRights({
      confirmed: true, attestedAt: "2026-12-28T00:00:00.000Z",
      source: { fileName: "source.png", mimeType: "image/png", sizeBytes: 70, width: 1, height: 1, sha256: "a".repeat(64) },
    });
    const aiProvenance = { action: "edited" as const, provider: "fixture-provider" };
    await saveSerialReverseAssetMetadata({ assetId: asset.id, contentHash: asset.contentHash, name: "배경 원본",
      role: "serial-bg", sourceRights: rights, aiProvenance }, serialStore);
    await saveSerialReverseAssetMetadata({ assetId: "other-asset", contentHash: "b".repeat(64), name: "별도 원본",
      role: "serial-fg", sourceRights: rights }, serialStore);
    const findByContentIdentities = vi.fn(async () => new Map([[asset.contentHash, [asset]]]));
    const list = vi.fn(async () => [asset]);
    installStudioAssetLibraryPortForTest({
      save: vi.fn(), list, findByContentIdentities, delete: vi.fn(), deleteIfIdentityMatches: vi.fn(), rename: vi.fn(),
    });

    const createUrl = URL.createObjectURL, revokeUrl = URL.revokeObjectURL;
    const createZip = vi.fn((_blob: Blob) => "blob:synthetic-selected-kit");
    URL.createObjectURL = createZip;
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    try {
      render(<StudioReverseAssetKitPanel initialTab="bundle" stampStore={makeKvStore()} locationStore={makeKvStore()}
        poseStore={makeKvStore()} serialStore={serialStore} />);
      const select = await screen.findByRole("button", { name: "키트 소재 배경 원본" });
      expect(findByContentIdentities).not.toHaveBeenCalled();
      expect(list).not.toHaveBeenCalled();
      fireEvent.click(select);
      await waitFor(() => expect(select.getAttribute("aria-pressed")).toBe("true"));
      expect(findByContentIdentities).toHaveBeenCalledTimes(1);
      expect(findByContentIdentities).toHaveBeenCalledWith([{ assetId: asset.id, contentHash: asset.contentHash }], undefined);
      expect(await screen.findByTestId("export-rights-gate-blocked")).toBeTruthy();
      expect(screen.getByTestId("reverse-kit-download-zip")).toHaveProperty("disabled", true);
      fireEvent.click(screen.getByRole("button", { name: "개인 백업·내부 인계" }));
      fireEvent.click(await screen.findByTestId("export-rights-gate-ack-checkbox"));
      fireEvent.click(screen.getByTestId("reverse-kit-download-zip"));
      await waitFor(() => expect(createZip).toHaveBeenCalledTimes(1));
      const blob = createZip.mock.calls[0]![0];
      const bytes = await new Promise<ArrayBuffer>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as ArrayBuffer);
        reader.onerror = reject;
        reader.readAsArrayBuffer(blob);
      });
      const zip = unzipSync(new Uint8Array(bytes));
      const imagePath = Object.keys(zip).find((key) => /^assets\/bg\/.*\.png$/u.test(key))!;
      const sidecarPath = imagePath.replace(/\.png$/u, ".rights.json");
      expect(zip[imagePath]).toEqual(Uint8Array.from(atob(PNG_1PX.split(",")[1]!), (char) => char.charCodeAt(0)));
      expect(JSON.parse(new TextDecoder().decode(zip[sidecarPath]!))).toMatchObject({
        assetId: asset.id, contentHash: asset.contentHash, sourceRights: rights, aiProvenance,
        licenseCode: "UNKNOWN", commercialAllowed: false,
      });
      expect(Object.keys(zip).some((key) => key.startsWith("assets/fg/"))).toBe(false);
      expect(list).not.toHaveBeenCalled();
    } finally {
      URL.createObjectURL = createUrl;
      URL.revokeObjectURL = revokeUrl;
      click.mockRestore();
    }
  });

  it("ZIP 검증 중 다른 곳에서 소재 정보가 변경되면 목록을 새로 고치고 변경된 선택만 해제한다", async () => {
    const serialStore = createSerialAssetTestStore();
    const changed = await ensureStudioAssetContentHash(createAssetRecord({ name: "변경 전 배경", dataUrl: PNG_1PX, width: 1, height: 1 }));
    const retained = await ensureStudioAssetContentHash(createAssetRecord({ name: "유지 배경", dataUrl: PNG_1PX, width: 1, height: 1 }));
    const rights = createPanelImportRights({
      confirmed: true, attestedAt: "2026-12-28T00:00:00.000Z",
      source: { fileName: "source.png", mimeType: "image/png", sizeBytes: 70, width: 1, height: 1, sha256: "a".repeat(64) },
    });
    await saveSerialReverseAssetMetadata({ assetId: changed.id, contentHash: changed.contentHash, name: changed.name,
      role: "serial-bg", sourceRights: rights }, serialStore);
    await saveSerialReverseAssetMetadata({ assetId: retained.id, contentHash: retained.contentHash, name: retained.name,
      role: "serial-bg", sourceRights: rights }, serialStore);
    const findByContentIdentities = vi.fn(async () => new Map([[changed.contentHash, [changed, retained]]]));
    installStudioAssetLibraryPortForTest({
      save: vi.fn(), list: vi.fn(async () => [changed, retained]), findByContentIdentities,
      delete: vi.fn(), deleteIfIdentityMatches: vi.fn(), rename: vi.fn(),
    });
    render(<StudioReverseAssetKitPanel initialTab="bundle" stampStore={makeKvStore()} locationStore={makeKvStore()}
      poseStore={makeKvStore()} serialStore={serialStore} />);
    const first = await screen.findByRole("button", { name: "키트 소재 변경 전 배경" });
    const second = screen.getByRole("button", { name: "키트 소재 유지 배경" });
    fireEvent.click(first);
    await waitFor(() => expect(first.getAttribute("aria-pressed")).toBe("true"));
    fireEvent.click(second);
    await waitFor(() => expect(second.getAttribute("aria-pressed")).toBe("true"));
    fireEvent.click(screen.getByRole("button", { name: "개인 백업·내부 인계" }));
    fireEvent.click(await screen.findByTestId("export-rights-gate-ack-checkbox"));
    // Another editor changes this catalog record before the export completes.
    await saveSerialReverseAssetMetadata({ assetId: changed.id, contentHash: changed.contentHash, name: "변경 후 배경",
      role: "serial-bg", sourceRights: rights }, serialStore);
    fireEvent.click(screen.getByTestId("reverse-kit-download-zip"));

    const refreshed = await screen.findByRole("button", { name: "키트 소재 변경 후 배경" });
    expect(screen.queryByRole("button", { name: "키트 소재 변경 전 배경" })).toBeNull();
    expect(refreshed.getAttribute("aria-pressed")).toBe("false");
    expect(second.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("export-rights-gate-ack-checkbox")).toHaveProperty("checked", false);
    expect(screen.getByTestId("reverse-kit-download-zip")).toHaveProperty("disabled", true);
    fireEvent.click(refreshed);
    await waitFor(() => expect(refreshed.getAttribute("aria-pressed")).toBe("true"));
  });

  afterEach(() => {
    cleanup();
    installStudioAssetLibraryPortForTest(null);
    sessionStorage.clear();
  });

  it("장면에서 원고와 파일을 바꾸면 같은 PNG여도 이용 동의를 새로 받으며 자동 배치하지 않는다", () => {
    const place = vi.fn(async () => true);
    const panel = (selectionOnly: boolean, initialSourceDataUrl: string) => (
      <StudioReverseAssetKitPanel propsOnly selectionOnly={selectionOnly} initialSourceDataUrl={initialSourceDataUrl}
        onPlaceProp={place} />
    );
    const ui = render(panel(true, PNG_1PX));
    const checkbox = () => screen.getByRole("checkbox", { name: /이용 허락을 받은/u });
    const lift = () => screen.queryByRole("button", { name: "투명 PNG로 바로 입체화" });
    expect(screen.queryByTestId("reverse-kit-source-file-input")).toBeNull();
    expect(screen.getByAltText("소품 추출 원본").getAttribute("src")).toBe(PNG_1PX);
    expect(checkbox()).toHaveProperty("checked", false);
    expect(lift()).toBeNull();
    fireEvent.click(checkbox());
    expect(lift()).toBeTruthy();

    ui.rerender(panel(false, PNG_1PX));
    expect(screen.getByTestId("reverse-kit-source-file-input")).toHaveProperty("type", "file");
    expect(checkbox()).toHaveProperty("checked", false);
    expect(lift()).toBeNull();
    fireEvent.click(checkbox());
    ui.rerender(panel(true, PNG_1PX));
    expect(checkbox()).toHaveProperty("checked", false);
    expect(lift()).toBeNull();
    ui.rerender(panel(true, ""));
    expect(screen.queryByAltText("소품 추출 원본")).toBeNull();
    expect(screen.getByTestId("reverse-kit-source-file-input")).toHaveProperty("type", "file");
    expect(place).not.toHaveBeenCalled();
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
    const saveButton = await screen.findByRole("button", { name: "스탬프로 저장" });
    await waitFor(() => expect(saveButton).toHaveProperty("disabled", false));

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
    const bytes = Uint8Array.from(atob(PNG_1PX.split(",")[1]!), (char) => char.charCodeAt(0));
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
    const panel = (local: StudioAsyncKeyValueStore, serial: typeof serialStore) => (
      <StudioReverseAssetKitPanel initialTab="bundle" stampStore={local} serialStore={serial}
        locationStore={locationStore} poseStore={poseStore} onStampSaved={onStampSaved} />
    );
    const view = render(panel(stampStore, serialStore));
    expect((await screen.findByTestId("serial-prop-registration-pending")).textContent).toContain("복구 소품 — 등록 기록 없음");
    const otherLocal = makeKvStore(), otherSerial = createSerialAssetTestStore();
    view.rerender(panel(otherLocal, otherSerial));
    expect(screen.queryByRole("button", { name: "연재 소재 등록 복구" })).toBeNull();
    expect(await listSerialReverseAssetMetadata(undefined, otherSerial)).toHaveLength(0);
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

  it("새 소품 원본을 고르면 권리 확인을 초기화하고 늦게 끝난 이전 추출 결과를 표시하지 않는다", async () => {
    let finishSegment!: () => void;
    const pendingSegment = new Promise<void>((resolve) => { finishSegment = resolve; });
    const segmentPoint = vi.fn(async () => {
      await pendingSegment;
      return {
        width: 2, height: 2,
        mask: Uint8Array.from([255, 255, 0, 0]),
        score: 0.91,
        executionProvider: "wasm",
      };
    });
    render(
      <StudioReverseAssetKitPanel
        initialSourceDataUrl={PNG_1PX}
        stampStore={makeKvStore()}
        serialStore={makeKvStore()}
        locationStore={makeKvStore()}
        poseStore={makeKvStore()}
        extractDeps={{
          decodeImageRgba: async () => ({
            width: 2, height: 2,
            rgba: new Uint8ClampedArray(16).fill(255),
          }),
          segmentPoint,
          encodeRgbaToPng: async () => ({
            bytes: Uint8Array.from([137, 80, 78, 71]),
            dataUrl: PNG_1PX,
          }),
        }}
      />,
    );
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByTestId("reverse-kit-extract-canvas"));
    await waitFor(() => expect(segmentPoint).toHaveBeenCalledTimes(1));
    fireEvent.change(screen.getByTestId("reverse-kit-source-file-input"), {
      target: { files: [new File([new Uint8Array([137, 80, 78, 71])], "next.png", { type: "image/png" })] },
    });
    expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
    await act(async () => { finishSegment(); });
    expect(screen.queryByRole("button", { name: "스탬프로 저장" })).toBeNull();
    expect(screen.queryByRole("button", { name: "포저 참고로 보내기" })).toBeNull();
    expect(segmentPoint).toHaveBeenCalledTimes(1);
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

  it("object-contain 레터박스 여백 클릭은 차단하고 안내하며, 이미지 내부 클릭만 정확한 원본 좌표로 변환한다", async () => {
    // 100x50 이미지가 200x200 박스에 object-contain 렌더링 -> scale=2, 200x100, offsetY=50
    const rect = { left: 10, top: 20, width: 200, height: 200 };
    expect(mapObjectContainClickToSourcePoint(110, 40, rect, { width: 100, height: 50 })).toBeNull();
    expect(mapObjectContainClickToSourcePoint(110, 120, rect, { width: 100, height: 50 })).toEqual({ x: 50, y: 25 });

    const segmentPoint = vi.fn();
    render(
      <StudioReverseAssetKitPanel
        initialSourceDataUrl={PNG_1PX}
        stampStore={makeKvStore()}
        serialStore={makeKvStore()}
        locationStore={makeKvStore()}
        poseStore={makeKvStore()}
        extractDeps={{
          decodeImageRgba: async () => ({ width: 512, height: 512, rgba: new Uint8ClampedArray(512 * 512 * 4) }),
          segmentPoint,
        }}
      />,
    );

    fireEvent.click(screen.getByRole("checkbox"));
    const canvasBtn = screen.getByTestId("reverse-kit-extract-canvas");
    vi.spyOn(canvasBtn, "getBoundingClientRect").mockReturnValue({
      left: 0, top: 0, width: 400, height: 200, right: 400, bottom: 200, x: 0, y: 0, toJSON: () => ({}),
    });
    // 512x512 원본이 400x200에 들어가면 rendered 200x200, offsetX = 100 -> clientX=20 은 좌측 여백!
    fireEvent.click(canvasBtn, { clientX: 20, clientY: 100 });
    expect(await screen.findByText(/이미지 바깥 여백을 눌렀어요/)).toBeTruthy();
    expect(segmentPoint).not.toHaveBeenCalled();
  });

  it("'3D 포즈 자동 추출 → 포저 열기'가 추출 결과를 sessionStorage 에 적재해 포저로 전달한다", async () => {
    const onOpenPoserHref = vi.fn();
    const world = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 0.9, presence: 0.9 }));
    const norm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.9, presence: 0.9 }));
    world[11] = { x: 0.2, y: -0.4, z: 0, visibility: 0.95, presence: 0.95 };
    world[12] = { x: -0.2, y: -0.4, z: 0, visibility: 0.95, presence: 0.95 };
    world[13] = { x: 0.35, y: -0.2, z: 0, visibility: 0.95, presence: 0.95 };
    world[14] = { x: -0.35, y: -0.2, z: 0, visibility: 0.95, presence: 0.95 };
    world[15] = { x: 0.4, y: 0, z: 0, visibility: 0.95, presence: 0.95 };
    world[16] = { x: -0.4, y: 0, z: 0, visibility: 0.95, presence: 0.95 };
    world[23] = { x: 0.1, y: 0, z: 0, visibility: 0.95, presence: 0.95 };
    world[24] = { x: -0.1, y: 0, z: 0, visibility: 0.95, presence: 0.95 };
    world[25] = { x: 0.1, y: 0.4, z: 0, visibility: 0.95, presence: 0.95 };
    world[26] = { x: -0.1, y: 0.4, z: 0, visibility: 0.95, presence: 0.95 };
    world[27] = { x: 0.1, y: 0.8, z: 0, visibility: 0.95, presence: 0.95 };
    world[28] = { x: -0.1, y: 0.8, z: 0, visibility: 0.95, presence: 0.95 };

    render(
      <StudioReverseAssetKitPanel
        initialSourceDataUrl={PNG_1PX}
        onOpenPoserHref={onOpenPoserHref}
        stampStore={makeKvStore()}
        serialStore={makeKvStore()}
        locationStore={makeKvStore()}
        poseStore={makeKvStore()}
        poseExtractDeps={{
          decodeImage: async () => ({ width: 512, height: 512 }),
          detectPose: async () => ({ landmarks: [norm], worldLandmarks: [world] }),
          detectHands: async () => ({ landmarks: [], worldLandmarks: [], handedness: [] }),
          detectFace: async () => ({
            faceBlendshapes: [{ categories: [{ categoryName: "mouthSmileLeft", score: 0.8 }, { categoryName: "mouthSmileRight", score: 0.82 }] }],
          }),
        }}
      />,
    );

    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByTestId("reverse-kit-auto-extract-pose"));
    await waitFor(() => expect(onOpenPoserHref).toHaveBeenCalledTimes(1), { timeout: 10_000 });

    const href = String(onOpenPoserHref.mock.calls[0]?.[0] ?? "");
    const refId = new URLSearchParams(href.split("?")[1]).get("refPose");
    const payload = consumeRefPoseOverlay(refId);
    expect(payload?.extractedPose?.status).toBe("extracted");
    expect(payload?.extractedPose?.expressionId).toBe("smile");
  });

  it("4번째 탭 '회차 일괄 분해'에서 컷 분해·반복 장소 저장·3D 배경 카메라 핸드오프를 수행한다", async () => {
    const onOpenBg3dHref = vi.fn();
    const serialStore = createSerialAssetTestStore();
    const assets: StudioAssetWithContentHash[] = [];
    installStudioAssetLibraryPortForTest({
      async save(input) {
        const asset = await ensureStudioAssetContentHash(createAssetRecord(input));
        assets.push(asset);
        return asset;
      },
      list: async () => assets,
      findByContentIdentities: vi.fn(),
      delete: vi.fn(),
      deleteIfIdentityMatches: vi.fn(),
      rename: vi.fn(),
    });
    const w = 32;
    const h = 64;
    const rgba = new Uint8ClampedArray(w * h * 4).fill(180);
    const fakeSource: PanelSourceImage = {
      fileName: "ep1.png",
      mimeType: "image/png",
      sizeBytes: 512,
      width: w,
      height: h,
      sha256: "b".repeat(64),
      drawable: { width: w, height: h, canvasImage: null, readRgba: () => rgba, close: () => undefined },
      readRaster: async () => ({ width: w, height: h, data: rgba }),
      receipt: () => ({ fileName: "ep1.png", mimeType: "image/png", sizeBytes: 512, width: w, height: h, sha256: "b".repeat(64) }),
      dispose: () => undefined,
    };
    const fakeDetect: PanelDetectResult = {
      version: 1,
      width: w,
      height: h,
      analysis: { width: w, height: h, step: 1 },
      gutter: { kind: "white", color: { r: 255, g: 255, b: 255 }, tolerance: 28, votes: 10 },
      readingOrder: "webtoon",
      panels: [
        { id: "p1", order: 1, x: 0, y: 0, width: w, height: 32, confidence: 0.9, level: "high", warnings: [] },
        { id: "p2", order: 2, x: 0, y: 32, width: w, height: 32, confidence: 0.9, level: "high", warnings: [] },
      ],
      undetectable: [],
      ignored: [],
      suggestions: [],
      confidence: 0.9,
      level: "high",
      warnings: [],
    };

    let finishFirstSource!: () => void;
    const pendingFirstSource = new Promise<void>((resolve) => { finishFirstSource = resolve; });
    const loadSource = vi.fn<NonNullable<NonNullable<StudioReverseAssetKitPanelProps["batchDeps"]>["loadSource"]>>()
      .mockImplementationOnce(async () => { await pendingFirstSource; return fakeSource; })
      .mockResolvedValue(fakeSource);

    render(
      <StudioReverseAssetKitPanel
        initialTab="batch"
        onOpenBg3dHref={onOpenBg3dHref}
        stampStore={makeKvStore()}
        serialStore={serialStore}
        locationStore={makeKvStore()}
        poseStore={makeKvStore()}
        batchDeps={{
          loadSource,
          detectPanels: async () => fakeDetect,
          cropCutToPng: async (_r, rect) => ({
            dataUrl: PNG_1PX,
            bytes: Uint8Array.from([137, 80, 78, 71, rect.y]),
            rgba: new Uint8ClampedArray(rect.width * rect.height * 4).fill(180),
            width: rect.width,
            height: rect.height,
          }),
        }}
      />,
    );

    const fileInput = screen.getByTestId("reverse-batch-file-input");
    fireEvent.change(fileInput, {
      target: { files: [new File([new Uint8Array([137, 80, 78, 71])], "ep1.png", { type: "image/png" })] },
    });
    fireEvent.click(screen.getByTestId("reverse-batch-rights-checkbox"));
    fireEvent.click(screen.getByTestId("reverse-batch-decompose-button"));
    await waitFor(() => expect(loadSource).toHaveBeenCalledTimes(1));
    fireEvent.change(fileInput, {
      target: { files: [new File([new Uint8Array([137, 80, 78, 71])], "ep2.png", { type: "image/png" })] },
    });
    expect((screen.getByTestId("reverse-batch-rights-checkbox") as HTMLInputElement).checked).toBe(false);
    await act(async () => { finishFirstSource(); });
    expect(screen.queryByTestId("reverse-batch-save-button")).toBeNull();
    fireEvent.click(screen.getByTestId("reverse-batch-decompose-button"));
    expect(loadSource).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("reverse-batch-rights-checkbox"));
    fireEvent.click(screen.getByTestId("reverse-batch-decompose-button"));

    expect(await screen.findByTestId("reverse-batch-bg3d-cluster-1")).toBeTruthy();
    expect(loadSource).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByTestId("reverse-batch-bg3d-cluster-1"));
    expect(onOpenBg3dHref).toHaveBeenCalledTimes(1);
    expect(onOpenBg3dHref.mock.calls[0]?.[0]).toMatch(/^\/studio\/bg3d\?refCamera=/u);

    expect(assets).toHaveLength(0);
    fireEvent.click(screen.getByTestId("reverse-batch-save-button"));
    expect(await screen.findByText(/한 번에 저장했어요/)).toBeTruthy();
    expect(assets).toHaveLength(2);
    const catalog = await listSerialReverseAssetMetadata("serial-bg", serialStore);
    for (const asset of assets) {
      expect(asset).toMatchObject({ dataUrl: PNG_1PX, kind: "serial-bg", rights: { rightsConfirmed: true } });
      expect(catalog).toContainEqual(expect.objectContaining({ assetId: asset.id, contentHash: asset.contentHash }));
    }
  });
});
