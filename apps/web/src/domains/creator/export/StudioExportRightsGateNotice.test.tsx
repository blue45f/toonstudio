// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createPanelImportRights } from "@toonstudio/contracts/panel-import-rights";
import {
  EXPORT_RIGHTS_OVERRIDE_AUDIT_KEY,
  evaluateExportRightsGate,
  listExportRightsOverrideAudits,
} from "./studio-export-rights-gate";
import type { StudioExportPreviewPageLike } from "./studio-export-composite-preview";
import type { ImageEl } from "../studio-element-model";
import { StudioExportPrimaryActionBar } from "./StudioExportPrimaryActionBar";

vi.mock("./studio-export", () => ({
  exportFormatLabel: (format: string) => (format === "jpg" ? "JPG" : format === "webp" ? "WebP" : "PNG"),
}));

afterEach(() => {
  cleanup();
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
});
