// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { StudioAsyncKeyValueStore } from "../workspace/local-database";
import { listSerialReverseAssetMetadata } from "../assets/serial-reverse-asset-store";
import { createSerialAssetTestStore } from "../assets/serial-reverse-asset-store.fixture";
import { StudioReferenceStampsWidget } from "../reference-stamps/StudioReferenceStampsWidget";
import { StudioReverseAssetKitPanel, type StudioReverseAssetKitPanelProps } from "./StudioReverseAssetKitPanel";
import { REF_POSE_LIMITATION_NOTICE_KO } from "./user-pose-preset-store";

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
});
