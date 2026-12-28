// @vitest-environment jsdom
import { cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createPanelImportRights } from "@toonstudio/contracts/panel-import-rights";
import * as serialReverseAssetStore from "../assets/serial-reverse-asset-store";
import { STUDIO_RASTER_ASSETS } from "../render/studio-raster-assets";
import {
  EXPORT_RIGHTS_OVERRIDE_AUDIT_KEY,
  evaluateExportRightsGate,
  listExportRightsOverrideAudits,
} from "./studio-export-rights-gate";
import type { StudioExportPreviewPageLike } from "./studio-export-composite-preview";
import type { ImageEl } from "../studio-element-model";
import { StudioExportPrimaryActionBar } from "./StudioExportPrimaryActionBar";
import { useStudioExportRightsGate } from "./studio-export-destinations";
import { useStudioExportPageRightsGate } from "./use-studio-export-page-rights-gate";

vi.mock("./studio-export", () => ({
  exportFormatLabel: (format: string) => (format === "jpg" ? "JPG" : format === "webp" ? "WebP" : "PNG"),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  serialReverseAssetStore.clearSerialReverseAssetCacheForTests();
  window.localStorage.removeItem(EXPORT_RIGHTS_OVERRIDE_AUDIT_KEY);
});

describe("StudioExportRightsGateNotice & StudioExportPrimaryActionBar", () => {
  it("commercial block 상태에서 사유 목록을 표시하고 내려받기 버튼을 차단한다", () => {
    const onDownload = vi.fn();
    const gate = evaluateExportRightsGate({
      mode: "commercial",
      assets: [
        { assetId: "bg-nc", name: "골목 배경", licenseCode: "CC-BY-NC", commercialAllowed: false, verified: true },
      ],
    });

    render(
      <StudioExportPrimaryActionBar
        exportFormat="png"
        exportTransparent={false}
        isExporting={false}
        locked={false}
        buttonRef={createRef<HTMLButtonElement>()}
        onDownload={onDownload}
        rightsGate={gate}
      />,
    );

    const alert = screen.getByTestId("export-rights-gate-blocked");
    expect(alert.textContent).toContain("골목 배경");
    expect(alert.textContent).toContain("CC-BY-NC");
    const button = screen.getByRole("button", { name: "권리 확인 전 저장 불가" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(onDownload).not.toHaveBeenCalled();
  });

  it("personal-backup require-override 상태에서 체크박스를 직접 체크해야 내려받기가 열린다", () => {
    const onDownload = vi.fn();
    const onAck = vi.fn();
    const gate = evaluateExportRightsGate({
      mode: "personal-backup",
      assets: [
        { assetId: "tex-unknown", name: "미분류 스크린톤", licenseCode: "UNKNOWN", commercialAllowed: false, verified: false },
      ],
    });

    const view = render(
      <StudioExportPrimaryActionBar
        exportFormat="png"
        exportTransparent={false}
        isExporting={false}
        locked={false}
        buttonRef={createRef<HTMLButtonElement>()}
        onDownload={onDownload}
        rightsGate={gate}
        personalBackupAcknowledged={false}
        onPersonalBackupAcknowledgeChange={onAck}
      />,
    );

    expect(screen.getByTestId("export-rights-gate-override")).toBeTruthy();
    const label = screen.getByTestId("export-rights-gate-ack-label");
    expect(label.className).toContain("min-h-11");
    const lockedBtn = screen.getByRole("button", { name: "백업 확인 후 내려받기" }) as HTMLButtonElement;
    expect(lockedBtn.disabled).toBe(true);

    const checkbox = screen.getByTestId("export-rights-gate-ack-checkbox") as HTMLInputElement;
    fireEvent.click(checkbox);
    expect(onAck).toHaveBeenCalledExactlyOnceWith(true);

    view.rerender(
      <StudioExportPrimaryActionBar
        exportFormat="png"
        exportTransparent={false}
        isExporting={false}
        locked={false}
        buttonRef={createRef<HTMLButtonElement>()}
        onDownload={onDownload}
        rightsGate={gate}
        personalBackupAcknowledged
        onPersonalBackupAcknowledgeChange={onAck}
      />,
    );

    const unlockedBtn = screen.getByRole("button", { name: "PNG로 내려받기" }) as HTMLButtonElement;
    expect(unlockedBtn.disabled).toBe(false);
    fireEvent.click(unlockedBtn);
    expect(onDownload).toHaveBeenCalledOnce();
    const audits = listExportRightsOverrideAudits();
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      mode: "personal-backup",
      blockedCount: 1,
      blockedAssetIds: ["tex-unknown"],
    });
  });

  it("소재 0건과 PNG 메타데이터 삽입 실패 경고를 정직하게 노출한다", () => {
    const emptyGate = evaluateExportRightsGate({ mode: "commercial", assets: [] });
    render(
      <StudioExportPrimaryActionBar
        exportFormat="png"
        exportTransparent={false}
        isExporting={false}
        locked={false}
        buttonRef={createRef<HTMLButtonElement>()}
        onDownload={vi.fn()}
        rightsGate={emptyGate}
        metadataEmbedNotice={{ embedded: false, warningKo: "PNG Rights BOM 청크 삽입 검증에 실패했어요." }}
      />,
    );

    expect(screen.getByTestId("export-rights-gate-empty").textContent).toContain("통과로 간주하지 않음");
    expect(screen.getByTestId("export-metadata-embed-warning").textContent).toContain("삽입 검증에 실패했어요");
  });

  it("rightsGate prop이 없으면 활성 페이지에서 자동 수집해 상업 출고를 차단하고 개인 백업 전환·명시 확인·감사 기록을 수행한다", () => {
    const onDownload = vi.fn();
    const selfAttestedImage: ImageEl = {
      id: "rev-cut-1",
      type: "image",
      name: "12화 주인공 역자산화 컷",
      src: "data:image/png;base64,iVBORw0KGgo=",
      x: 0,
      y: 0,
      width: 320,
      height: 480,
      rotation: 0,
      sourceRights: createPanelImportRights({
        confirmed: true,
        attestedAt: "2026-12-27T10:00:00.000Z",
        source: {
          fileName: "ep12-cut.png",
          mimeType: "image/png",
          sizeBytes: 120,
          width: 320,
          height: 480,
          sha256: "a".repeat(64),
        },
      }),
    };
    const activePage: StudioExportPreviewPageLike = {
      id: "page-12",
      elements: [selfAttestedImage],
    };

    render(
      <StudioExportPrimaryActionBar
        exportFormat="png"
        exportTransparent={false}
        activePage={activePage}
        isExporting={false}
        locked={false}
        buttonRef={createRef<HTMLButtonElement>()}
        onDownload={onDownload}
      />,
    );

    // 기본 commercial 모드: 자동 수집된 자기 확인 소재로 저장 차단
    const alert = screen.getByTestId("export-rights-gate-blocked");
    expect(alert.textContent).toContain("12화 주인공 역자산화 컷");
    const blockedBtn = screen.getByRole("button", { name: "권리 확인 전 저장 불가" }) as HTMLButtonElement;
    expect(blockedBtn.disabled).toBe(true);
    fireEvent.click(blockedBtn);
    expect(onDownload).not.toHaveBeenCalled();

    // 개인 백업 모드로 전환해도 명시 체크박스 전에는 여전히 차단
    const personalBtn = screen.getByTestId("export-rights-gate-mode-personal-backup");
    expect(personalBtn.className).toContain("min-h-11");
    fireEvent.click(personalBtn);
    expect(screen.getByTestId("export-rights-gate-override")).toBeTruthy();
    const lockedBackupBtn = screen.getByRole("button", { name: "백업 확인 후 내려받기" }) as HTMLButtonElement;
    expect(lockedBackupBtn.disabled).toBe(true);

    // 명시 체크박스 선택 후 내려받기 허용 + 감사 기록 저장
    fireEvent.click(screen.getByTestId("export-rights-gate-ack-checkbox"));
    const unlockedBtn = screen.getByRole("button", { name: "PNG로 내려받기" }) as HTMLButtonElement;
    expect(unlockedBtn.disabled).toBe(false);
    fireEvent.click(unlockedBtn);
    expect(onDownload).toHaveBeenCalledOnce();

    const audits = listExportRightsOverrideAudits();
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      mode: "personal-backup",
      blockedCount: 1,
    });

    // 다시 상업 출고 점검으로 돌아가면 체크 상태 초기화 후 재차단
    fireEvent.click(screen.getByTestId("export-rights-gate-mode-commercial"));
    expect(screen.getByTestId("export-rights-gate-blocked")).toBeTruthy();
    expect((screen.getByRole("button", { name: "권리 확인 전 저장 불가" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("제한·미확인 소재가 없는 일반 활성 페이지는 추가 경고를 띄우지 않고 저장을 허용한다", () => {
    const onDownload = vi.fn();
    const cleanPage: StudioExportPreviewPageLike = {
      id: "page-clean",
      elements: [{ id: "txt-1", type: "text", text: "대사", x: 10, y: 10 }],
    };

    render(
      <StudioExportPrimaryActionBar
        exportFormat="png"
        exportTransparent={false}
        activePage={cleanPage}
        isExporting={false}
        locked={false}
        buttonRef={createRef<HTMLButtonElement>()}
        onDownload={onDownload}
      />,
    );

    expect(screen.queryByTestId("export-rights-gate-blocked")).toBeNull();
    expect(screen.queryByTestId("export-rights-gate-override")).toBeNull();
    expect(screen.queryByTestId("export-rights-gate-empty")).toBeNull();
    const downloadBtn = screen.getByRole("button", { name: "PNG로 내려받기" }) as HTMLButtonElement;
    expect(downloadBtn.disabled).toBe(false);
    fireEvent.click(downloadBtn);
    expect(onDownload).toHaveBeenCalledOnce();
  });

  it("콜드 세션에서 loadSerialReverseAssetCache 완료 시 KV 전용 역자산화 소재를 즉시 감지해 차단한다", async () => {
    const hash = "b".repeat(64);
    const rights = createPanelImportRights({
      confirmed: true,
      attestedAt: "2026-12-27T11:00:00.000Z",
      source: {
        fileName: "kv-only-bg.png",
        mimeType: "image/png",
        sizeBytes: 512,
        width: 800,
        height: 600,
        sha256: hash,
      },
    });
    const kvRecord: serialReverseAssetStore.SerialReverseAssetMetadata = {
      assetId: "builtin-raster-kv-reverse-bg-1",
      contentHash: `sha256:${hash}`,
      name: "KV 전용 골목 배경",
      role: "serial-bg",
      episode: "14화",
      tags: ["배경"],
      palette: ["#223344"],
      sourceRights: rights,
      savedAt: 1_700_000_000_000,
    };
    const kvMap = new Map<string, string>();
    const db = {
      kvGet: async (ns: string, key: string) => kvMap.get(`${ns}:${key}`) ?? null,
      kvCompareAndSet: async (ns: string, key: string, expected: string | null, next: string) => {
        const full = `${ns}:${key}`;
        if ((kvMap.get(full) ?? null) !== expected) return false;
        kvMap.set(full, next);
        return true;
      },
    };
    await serialReverseAssetStore.saveSerialReverseAssetMetadata(
      {
        assetId: kvRecord.assetId,
        contentHash: kvRecord.contentHash,
        name: kvRecord.name,
        role: kvRecord.role,
        episode: kvRecord.episode,
        tags: kvRecord.tags,
        palette: kvRecord.palette,
        sourceRights: kvRecord.sourceRights,
      },
      db,
    );
    // 콜드 세션 재현: 메모리 캐시를 비우고 loadSerialReverseAssetCache가 KV에서 다시 적재하게 만든다.
    serialReverseAssetStore.clearSerialReverseAssetCacheForTests();
    const store = {
      get: async (key: string) => kvMap.get(`${serialReverseAssetStore.SERIAL_ASSET_PROVENANCE_KV_NAMESPACE}:${key}`) ?? null,
      set: async () => undefined,
      delete: async () => undefined,
    };
    const loadSpy = vi.spyOn(serialReverseAssetStore, "loadSerialReverseAssetCache").mockImplementation(
      () => serialReverseAssetStore.listSerialReverseAssetMetadata(undefined, store),
    );

    const kvOnlyImage: ImageEl = {
      id: "img-kv-1",
      type: "image",
      name: "KV 배경 컷",
      src: "data:image/png;base64,iVBORw0KGgo=",
      x: 0,
      y: 0,
      width: 400,
      height: 300,
      rotation: 0,
      builtinRasterAssetId: "builtin-raster-kv-reverse-bg-1",
    };
    const activePage: StudioExportPreviewPageLike = { id: "page-cold", elements: [kvOnlyImage] };

    render(
      <StudioExportPrimaryActionBar
        exportFormat="png"
        exportTransparent={false}
        activePage={activePage}
        isExporting={false}
        locked={false}
        buttonRef={createRef<HTMLButtonElement>()}
        onDownload={vi.fn()}
      />,
    );

    await waitFor(() => expect(loadSpy).toHaveBeenCalled());
    await waitFor(() => {
      const alert = screen.getByTestId("export-rights-gate-blocked");
      expect(alert.textContent).toContain("KV 전용 골목 배경");
    });
    expect((screen.getByRole("button", { name: "권리 확인 전 저장 불가" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("같은 소재의 라이선스 코드가 바뀌면 이전 개인 백업 확인 상태를 초기화한다", () => {
    const makeBundlePage = (licenseId: string): StudioExportPreviewPageLike => {
      const image: ImageEl = {
        id: "img-comm-1",
        type: "image",
        name: "외부 소품",
        src: "data:image/png;base64,iVBORw0KGgo=",
        x: 0,
        y: 0,
        width: 200,
        height: 200,
        rotation: 0,
        bundleSourceCredit: {
          schema: "toonstudio.bundle-source-credit.v1",
          assetId: "comm-asset-1",
          contentHash: `sha256:${"d".repeat(64)}`,
          ledgerPackId: "pack-1",
          renderPath: "/assets/studio/bundle-renders-v1/assets/comm-asset-1/prop.webp",
          provider: "제작자",
          sourceUrl: "https://example.test/asset-1",
          licenseId,
          licenseUrl: null,
          licenseName: licenseId,
          serve: "allow",
          commercialUse: true,
          attributionRequired: false,
          status: "licensed",
        },
      };
      return {
        id: "page-license-change",
        elements: [image],
      };
    };

    const view = render(
      <StudioExportPrimaryActionBar
        exportFormat="png"
        exportTransparent={false}
        activePage={makeBundlePage("CC-BY-NC")}
        isExporting={false}
        locked={false}
        buttonRef={createRef<HTMLButtonElement>()}
        onDownload={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByTestId("export-rights-gate-mode-personal-backup"));
    fireEvent.click(screen.getByTestId("export-rights-gate-ack-checkbox"));
    expect((screen.getByRole("button", { name: "PNG로 내려받기" }) as HTMLButtonElement).disabled).toBe(false);

    // 같은 assetId지만 licenseCode가 GPL-3.0으로 변경되면 이전 백업 확인이 초기화되고 재차단된다.
    view.rerender(
      <StudioExportPrimaryActionBar
        exportFormat="png"
        exportTransparent={false}
        activePage={makeBundlePage("GPL-3.0")}
        isExporting={false}
        locked={false}
        buttonRef={createRef<HTMLButtonElement>()}
        onDownload={vi.fn()}
      />,
    );

    const alert = screen.getByTestId("export-rights-gate-blocked");
    expect(alert.textContent).toContain("GPL-3.0");
    expect((screen.getByRole("button", { name: "권리 확인 전 저장 불가" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("commercialRightsLocked가 켜져 있어도 개인 백업 전환·명시 확인 시 내려받기를 열고, 페이지 자가 게이트가 없으면 상업 차단을 유지한다", () => {
    const onDownload = vi.fn();
    const selfAttestedImage: ImageEl = {
      id: "rev-cut-lock",
      type: "image",
      name: "역자산화 컷",
      src: "data:image/png;base64,iVBORw0KGgo=",
      x: 0,
      y: 0,
      width: 320,
      height: 480,
      rotation: 0,
      sourceRights: createPanelImportRights({
        confirmed: true,
        attestedAt: "2026-12-27T10:00:00.000Z",
        source: {
          fileName: "ep15-cut.png",
          mimeType: "image/png",
          sizeBytes: 120,
          width: 320,
          height: 480,
          sha256: "c".repeat(64),
        },
      }),
    };

    const view = render(
      <StudioExportPrimaryActionBar
        exportFormat="png"
        exportTransparent={false}
        activePage={{ id: "page-15", elements: [selfAttestedImage] }}
        isExporting={false}
        locked={false}
        commercialRightsLocked
        buttonRef={createRef<HTMLButtonElement>()}
        onDownload={onDownload}
      />,
    );

    expect((screen.getByRole("button", { name: "권리 확인 전 저장 불가" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByTestId("export-rights-gate-mode-personal-backup"));
    expect((screen.getByRole("button", { name: "백업 확인 후 내려받기" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByTestId("export-rights-gate-ack-checkbox"));
    const unlockedBtn = screen.getByRole("button", { name: "PNG로 내려받기" }) as HTMLButtonElement;
    expect(unlockedBtn.disabled).toBe(false);
    fireEvent.click(unlockedBtn);
    expect(onDownload).toHaveBeenCalledOnce();
    expect(listExportRightsOverrideAudits()).toHaveLength(1);

    // 현재 페이지에 제한 요소가 없더라도 commercialRightsLocked면 상업 차단 안내를 띄우고 저장을 막는다.
    view.rerender(
      <StudioExportPrimaryActionBar
        exportFormat="png"
        exportTransparent={false}
        activePage={{ id: "page-clean-2", elements: [{ id: "t-1", type: "text", text: "대사", x: 0, y: 0 }] }}
        isExporting={false}
        locked={false}
        commercialRightsLocked
        buttonRef={createRef<HTMLButtonElement>()}
        onDownload={onDownload}
      />,
    );
    expect(screen.getByTestId("export-rights-gate-blocked")).toBeTruthy();
    expect((screen.getByRole("button", { name: "권리 확인 전 저장 불가" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("콜드 KV 하이드레이션이 진행 중이면 KV 의존 이미지를 fail-closed로 차단하고 모드 전환을 숨긴다", () => {
    const onDownload = vi.fn();
    vi.spyOn(serialReverseAssetStore, "loadSerialReverseAssetCache").mockImplementation(
      () => new Promise(() => undefined),
    );
    const kvImage: ImageEl = {
      id: "img-kv-pending",
      type: "image",
      name: "로딩 중 KV 배경",
      src: "data:image/png;base64,iVBORw0KGgo=",
      x: 0,
      y: 0,
      width: 400,
      height: 300,
      rotation: 0,
      builtinRasterAssetId: "builtin-raster-kv-pending",
    };

    render(
      <StudioExportPrimaryActionBar
        exportFormat="png"
        exportTransparent={false}
        activePage={{ id: "page-kv-loading", elements: [kvImage] }}
        isExporting={false}
        locked={false}
        buttonRef={createRef<HTMLButtonElement>()}
        onDownload={onDownload}
      />,
    );

    const alert = screen.getByTestId("export-rights-gate-blocked");
    expect(alert.textContent).toContain("로컬 권리 기록을 확인하는 중이라 잠시 저장을 막았어요.");
    const blockedBtn = screen.getByRole("button", { name: "권리 확인 전 저장 불가" }) as HTMLButtonElement;
    expect(blockedBtn.disabled).toBe(true);
    expect(screen.queryByTestId("export-rights-gate-mode-personal-backup")).toBeNull();
    fireEvent.click(blockedBtn);
    expect(onDownload).not.toHaveBeenCalled();
  });

  it("콜드 KV 하이드레이션이 실패하면 KV 의존 이미지를 미확인 소재로 차단하고 개인 백업 확인 후 저장을 연다", async () => {
    const onDownload = vi.fn();
    vi.spyOn(serialReverseAssetStore, "loadSerialReverseAssetCache").mockRejectedValue(
      new Error("kv-unavailable"),
    );
    const kvImage: ImageEl = {
      id: "img-kv-error",
      type: "image",
      name: "KV 오류 배경",
      src: "data:image/png;base64,iVBORw0KGgo=",
      x: 0,
      y: 0,
      width: 400,
      height: 300,
      rotation: 0,
      builtinRasterAssetId: "builtin-raster-kv-error",
    };

    render(
      <StudioExportPrimaryActionBar
        exportFormat="png"
        exportTransparent={false}
        activePage={{ id: "page-kv-error", elements: [kvImage] }}
        isExporting={false}
        locked={false}
        buttonRef={createRef<HTMLButtonElement>()}
        onDownload={onDownload}
      />,
    );

    await waitFor(() => {
      const alert = screen.getByTestId("export-rights-gate-blocked");
      expect(alert.textContent).toContain("KV 오류 배경");
      expect(alert.textContent).toContain("UNKNOWN");
    });
    expect((screen.getByRole("button", { name: "권리 확인 전 저장 불가" }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(screen.getByTestId("export-rights-gate-mode-personal-backup"));
    expect((screen.getByRole("button", { name: "백업 확인 후 내려받기" }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(screen.getByTestId("export-rights-gate-ack-checkbox"));
    const unlockedBtn = screen.getByRole("button", { name: "PNG로 내려받기" }) as HTMLButtonElement;
    expect(unlockedBtn.disabled).toBe(false);
    fireEvent.click(unlockedBtn);
    expect(onDownload).toHaveBeenCalledOnce();
    const audits = listExportRightsOverrideAudits();
    expect(audits).toHaveLength(1);
    expect(audits[0]?.blockedAssetIds).toContain("builtin-raster-kv-error");
  });

  it("활성 페이지가 깨끗해도 documentRightsFindings를 공지·개인 백업 감사 기록에 반영한다", () => {
    const onDownload = vi.fn();
    const cleanPage: StudioExportPreviewPageLike = {
      id: "page-clean-doc",
      elements: [{ id: "txt-clean", type: "text", text: "1페이지 대사", x: 12, y: 12 }],
    };

    render(
      <StudioExportPrimaryActionBar
        exportFormat="png"
        exportTransparent={false}
        activePage={cleanPage}
        isExporting={false}
        locked={false}
        commercialRightsLocked
        documentRightsFindings={[
          {
            assetId: "doc-page2-nc-bg",
            name: "2페이지 비상업 배경",
            licenseCode: "CC-BY-NC",
            reasonKind: "non-commercial",
          },
        ]}
        buttonRef={createRef<HTMLButtonElement>()}
        onDownload={onDownload}
      />,
    );

    const alert = screen.getByTestId("export-rights-gate-blocked");
    expect(alert.textContent).toContain("2페이지 비상업 배경");
    expect(alert.textContent).toContain("CC-BY-NC");
    expect((screen.getByRole("button", { name: "권리 확인 전 저장 불가" }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(screen.getByTestId("export-rights-gate-mode-personal-backup"));
    fireEvent.click(screen.getByTestId("export-rights-gate-ack-checkbox"));
    const unlockedBtn = screen.getByRole("button", { name: "PNG로 내려받기" }) as HTMLButtonElement;
    expect(unlockedBtn.disabled).toBe(false);
    fireEvent.click(unlockedBtn);

    expect(onDownload).toHaveBeenCalledOnce();
    const audits = listExportRightsOverrideAudits();
    expect(audits).toHaveLength(1);
    expect(audits[0]?.blockedAssetIds).toContain("doc-page2-nc-bg");
  });

  it("personalBackupAllowed가 false이면 제한 소재가 있어도 모드 전환 버튼을 숨기고 상업 차단을 유지한다", () => {
    const onDownload = vi.fn();
    const restrictedImage: ImageEl = {
      id: "img-nc-webtoon",
      type: "image",
      name: "비상업 소품",
      src: "data:image/png;base64,iVBORw0KGgo=",
      x: 0,
      y: 0,
      width: 240,
      height: 240,
      rotation: 0,
      communityAssetCredit: {
        assetId: "comm-nc-webtoon",
        authorName: "제작자",
        licenseId: "cc-by-nc-4.0",
        licenseLabel: "CC-BY-NC",
        attributionRequired: true,
        commercialUse: false,
        containsAi: false,
        attributionText: "제작자",
      },
    };
    const restrictedPage: StudioExportPreviewPageLike = {
      id: "page-webtoon-locked",
      elements: [restrictedImage],
    };

    render(
      <StudioExportPrimaryActionBar
        exportFormat="jpg"
        exportTransparent={false}
        activePage={restrictedPage}
        isExporting={false}
        locked={false}
        commercialRightsLocked
        personalBackupAllowed={false}
        buttonRef={createRef<HTMLButtonElement>()}
        onDownload={onDownload}
      />,
    );

    const alert = screen.getByTestId("export-rights-gate-blocked");
    expect(alert.textContent).toContain("비상업 소품");
    expect(screen.queryByTestId("export-rights-gate-mode-personal-backup")).toBeNull();
    const blockedBtn = screen.getByRole("button", { name: "권리 확인 전 저장 불가" }) as HTMLButtonElement;
    expect(blockedBtn.disabled).toBe(true);
    fireEvent.click(blockedBtn);
    expect(onDownload).not.toHaveBeenCalled();
  });

  it("정본 내장 래스터 카탈로그 ID는 로컬 KV 로딩이 pending이어도 상업 저장을 차단하지 않는다", () => {
    vi.spyOn(serialReverseAssetStore, "loadSerialReverseAssetCache").mockImplementation(
      () => new Promise<readonly serialReverseAssetStore.SerialReverseAssetMetadata[]>(() => undefined),
    );
    const builtinId = STUDIO_RASTER_ASSETS[0]!.id;
    const builtinImage: ImageEl = {
      id: "img-builtin-catalog-1",
      type: "image",
      name: "내장 래스터 소재",
      src: "data:image/png;base64,iVBORw0KGgo=",
      x: 0,
      y: 0,
      width: 400,
      height: 400,
      rotation: 0,
      builtinRasterAssetId: builtinId,
    };
    const builtinPage: StudioExportPreviewPageLike = {
      id: "page-builtin-ok",
      elements: [builtinImage],
    };

    render(
      <StudioExportPrimaryActionBar
        exportFormat="png"
        exportTransparent={false}
        activePage={builtinPage}
        isExporting={false}
        locked={false}
        buttonRef={createRef<HTMLButtonElement>()}
        onDownload={vi.fn()}
      />,
    );

    expect(screen.queryByTestId("export-rights-gate-blocked")).toBeNull();
    const downloadBtn = screen.getByRole("button", { name: "PNG로 내려받기" }) as HTMLButtonElement;
    expect(downloadBtn.disabled).toBe(false);
  });

  it("빈 페이지(idle)에서 비내장 KV 의존 페이지로 전환할 때도 첫 렌더 프레임부터 즉시 fail-closed로 차단한다", () => {
    vi.spyOn(serialReverseAssetStore, "loadSerialReverseAssetCache").mockImplementation(
      () => new Promise<readonly serialReverseAssetStore.SerialReverseAssetMetadata[]>(() => undefined),
    );
    const onDownload = vi.fn();
    const kvImage: ImageEl = {
      id: "img-kv-late", type: "image", name: "전환 직후 KV 배경", src: "data:image/png;base64,iVBORw0KGgo=",
      x: 0, y: 0, width: 400, height: 300, rotation: 0, builtinRasterAssetId: "builtin-raster-kv-late",
    };

    const firstGateByPage = new Map<string, ReturnType<typeof useStudioExportPageRightsGate>["gate"]>();
    const initialProbePage: StudioExportPreviewPageLike = { id: "page-empty-probe", elements: [] };
    const probe = renderHook(({ page }: { page: StudioExportPreviewPageLike }) => {
      const result = useStudioExportPageRightsGate({ activePage: page });
      if (!firstGateByPage.has(page.id)) firstGateByPage.set(page.id, result.gate);
      return result;
    }, { initialProps: { page: initialProbePage } });
    probe.rerender({ page: { id: "page-kv-probe", elements: [kvImage] } });
    expect(firstGateByPage.get("page-kv-probe")?.canExport).toBe(false);
    probe.unmount();

    const view = render(
      <StudioExportPrimaryActionBar
        exportFormat="png" exportTransparent={false} activePage={{ id: "page-empty", elements: [] }}
        isExporting={false} locked={false} buttonRef={createRef<HTMLButtonElement>()} onDownload={onDownload}
      />,
    );
    expect(screen.queryByTestId("export-rights-gate-blocked")).toBeNull();

    view.rerender(
      <StudioExportPrimaryActionBar
        exportFormat="png" exportTransparent={false} activePage={{ id: "page-kv-late", elements: [kvImage] }}
        isExporting={false} locked={false} buttonRef={createRef<HTMLButtonElement>()} onDownload={onDownload}
      />,
    );

    const alert = screen.getByTestId("export-rights-gate-blocked");
    expect(alert.textContent).toContain("로컬 권리 기록을 확인하는 중이라 잠시 저장을 막았어요.");
    expect((screen.getByRole("button", { name: "권리 확인 전 저장 불가" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByTestId("export-rights-gate-mode-personal-backup")).toBeNull();
  });

  it("동일 커뮤니티 소재가 activePage와 documentRightsFindings에 동시에 들어와도 1건으로 통합 표시·감사한다", () => {
    const onDownload = vi.fn();
    const commImage: ImageEl = {
      id: "img-comm-dup", type: "image", name: "공용 배경 소품", src: "data:image/png;base64,iVBORw0KGgo=",
      x: 0, y: 0, width: 300, height: 300, rotation: 0,
      communityAssetCredit: {
        assetId: "comm-dup-1", authorName: "작가A", licenseId: "cc-by-nc-4.0", licenseLabel: "CC-BY-NC",
        attributionRequired: true, commercialUse: false, containsAi: false, attributionText: "작가A",
      },
    };

    const page = { id: "page-comm-dup", elements: [commImage] };
    const findings = renderHook(({ page }) => useStudioExportRightsGate([page], page), { initialProps: { page } });
    expect(findings.result.current.findings[0]?.canonicalAssetId).toBe("community:comm-dup-1");
    const view = render(
      <StudioExportPrimaryActionBar
        exportFormat="png" exportTransparent={false} activePage={page}
        isExporting={false} locked={false} commercialRightsLocked
        documentRightsFindings={findings.result.current.findings}
        buttonRef={createRef<HTMLButtonElement>()} onDownload={onDownload}
      />,
    );

    const items = screen.getByTestId("export-rights-gate-blocked").querySelectorAll("li");
    expect(items).toHaveLength(1);
    expect(items[0]?.textContent).toContain("공용 배경 소품");

    fireEvent.click(screen.getByTestId("export-rights-gate-mode-personal-backup"));
    fireEvent.click(screen.getByTestId("export-rights-gate-ack-checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "PNG로 내려받기" }));
    expect(onDownload).toHaveBeenCalledOnce();

    const audits = listExportRightsOverrideAudits();
    expect(audits).toHaveLength(1);
    expect(audits[0]?.blockedCount).toBe(1);
    expect(audits[0]?.blockedAssetIds).toEqual(["community:comm-dup-1"]);

    const aiImage: ImageEl = {
      id: "comm-dup-1", type: "image", name: "별도 AI 이미지", src: "/fixture-ai.png",
      x: 0, y: 0, width: 300, height: 300, rotation: 0,
      aiProvenance: { action: "generated", provider: "cloudflare", model: "test-lineart", transport: "server", promptVersion: 1 },
    };
    const nextPage = { ...page, elements: [commImage, aiImage] };
    findings.rerender({ page: nextPage });
    expect(findings.result.current.findings.map((finding) => finding.canonicalAssetId)).toEqual(["community:comm-dup-1", "ai-provenance:comm-dup-1"]);
    view.rerender(<StudioExportPrimaryActionBar
      exportFormat="png" exportTransparent={false} activePage={nextPage} isExporting={false}
      locked={false} commercialRightsLocked documentRightsFindings={findings.result.current.findings}
      buttonRef={createRef<HTMLButtonElement>()} onDownload={onDownload}
    />);
    expect(screen.getByTestId("export-rights-gate-blocked").querySelectorAll("li")).toHaveLength(2);
  });
});
