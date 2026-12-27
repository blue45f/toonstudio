// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { evaluateExportRightsGate } from "./studio-export-rights-gate";
import { StudioExportPrimaryActionBar } from "./StudioExportPrimaryActionBar";

vi.mock("./studio-export", () => ({
  exportFormatLabel: (format: string) => (format === "jpg" ? "JPG" : format === "webp" ? "WebP" : "PNG"),
}));

afterEach(cleanup);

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
});
