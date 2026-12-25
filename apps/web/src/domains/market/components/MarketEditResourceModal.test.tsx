// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MarketEditResourceModal } from "./MarketEditResourceModal";

import { consumeCreatorMarketplaceAuthoringHandoff } from "@/shared/lib/creator-marketplace-authoring-workshop";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";
import { CREATOR_MARKETPLACE_STARTER_RECORDS } from "@/shared/lib/creator-marketplace-starter-catalog";

const mocks = vi.hoisted(() => ({
  publish: vi.fn(),
  updateCustom: vi.fn(),
}));

vi.mock("@/platform/creator-marketplace-client", () => ({
  publishCreatorMarketplaceResource: mocks.publish,
}));

vi.mock("../models/market-custom-registry", () => ({
  updateCustomPublishedResource: mocks.updateCustom,
}));

function RouteProbe() {
  const location = useLocation();
  return <output data-testid="modal-route">{`${location.pathname}${location.search}`}</output>;
}

function makeRecord(
  overrides: Partial<CreatorMarketplaceResourceRecord> = {},
): CreatorMarketplaceResourceRecord {
  const base =
    CREATOR_MARKETPLACE_STARTER_RECORDS.find((item) => item.kind === "brush") ??
    CREATOR_MARKETPLACE_STARTER_RECORDS[0]!;
  return {
    ...base,
    id: "11111111-1111-4111-8111-111111111111",
    resourceVersion: "1.2.3",
    license: "toonstudio-standard",
    isOwner: true,
    ...overrides,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  sessionStorage.clear();
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  localStorage.clear();
});

describe("MarketEditResourceModal", () => {
  it("표준 사용권을 toonstudio-standard 단일 옵션으로 유지하고 toonspectrum-standard 중복을 제거한다", () => {
    const legacyRecord = makeRecord({ license: "toonspectrum-standard" });
    render(
      <MemoryRouter initialEntries={["/market/manage"]}>
        <MarketEditResourceModal
          open
          mode="server"
          record={legacyRecord}
          onClose={vi.fn()}
          onSaved={vi.fn()}
        />
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { name: "새 버전 배포" })).toBeTruthy();

    const licenseSelect = screen.getByLabelText("사용권 라이선스") as HTMLSelectElement;
    expect(licenseSelect.value).toBe("toonstudio-standard");

    const optionValues = Array.from(licenseSelect.options).map((option) => option.value);
    expect(optionValues).toContain("toonstudio-standard");
    expect(optionValues).not.toContain("toonspectrum-standard");
    expect(
      Array.from(licenseSelect.options).filter((option) =>
        option.textContent?.includes("ToonStudio 표준 사용권"),
      ),
    ).toHaveLength(1);
  });

  it("permissive 출처 리소스에서는 ToonStudio 표준 사용권 옵션을 숨긴다", () => {
    const permissiveRecord = makeRecord({
      license: "cc0-1.0",
      provenance: {
        origin: "permissive",
        authoredByPublisher: false,
        sourceName: "Open Sketch Archive",
        sourceUrl: "https://example.com/source",
        sourceLicenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
      },
    });
    render(
      <MemoryRouter initialEntries={["/market/manage"]}>
        <MarketEditResourceModal
          open
          mode="server"
          record={permissiveRecord}
          onClose={vi.fn()}
          onSaved={vi.fn()}
        />
      </MemoryRouter>,
    );

    const licenseSelect = screen.getByLabelText("사용권 라이선스") as HTMLSelectElement;
    const optionValues = Array.from(licenseSelect.options).map((option) => option.value);
    expect(optionValues).not.toContain("toonstudio-standard");
    expect(optionValues).not.toContain("toonspectrum-standard");
    expect(licenseSelect.disabled).toBe(true);
  });

  it("워크숍에서 소재·버전 상세 편집 버튼을 누르면 업데이트 초안을 스테이징하고 /market/publish?source=owned-release로 이동한다", () => {
    const onClose = vi.fn();
    const record = makeRecord({ resourceVersion: "2.1.4", license: "toonspectrum-standard" });

    render(
      <MemoryRouter initialEntries={["/market/manage"]}>
        <MarketEditResourceModal
          open
          mode="server"
          record={record}
          onClose={onClose}
          onSaved={vi.fn()}
        />
        <RouteProbe />
      </MemoryRouter>,
    );

    const versionInput = screen.getByLabelText("새 버전 번호") as HTMLInputElement;
    expect(versionInput.value).toBe("2.1.5");
    fireEvent.change(versionInput, { target: { value: "2.2.0" } });

    const workshopButton = screen.getByRole("button", { name: "워크숍에서 소재·버전 상세 편집" });
    expect(workshopButton.className).toContain("min-h-11");
    fireEvent.click(workshopButton);

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("modal-route").textContent).toBe(
      "/market/publish?source=owned-release",
    );

    const staged = consumeCreatorMarketplaceAuthoringHandoff();
    expect(staged).not.toBeNull();
    expect(staged?.release.mode).toBe("update");
    expect(staged?.release.previousResourceId).toBe(record.id);
    expect(staged?.release.version).toBe("2.2.0");
    expect(staged?.source.mode).toBe("marketplace-update");
    expect(staged?.source.sourceResourceId).toBe(record.id);
    expect(staged?.rights.license).toBe("toonstudio-standard");
  });

  it("서버 새 버전 배포 제출 시 정규화된 toonstudio-standard 라이선스로 게시한다", async () => {
    const record = makeRecord({
      resourceVersion: "1.0.0",
      license: "toonstudio-standard",
    });
    const publishedRecord: CreatorMarketplaceResourceRecord = {
      ...record,
      resourceVersion: "1.0.1",
      license: "toonstudio-standard",
    };
    mocks.publish.mockResolvedValue(publishedRecord);

    const onClose = vi.fn();
    const onSaved = vi.fn();

    render(
      <MemoryRouter initialEntries={["/market/manage"]}>
        <MarketEditResourceModal
          open
          mode="server"
          record={record}
          onClose={onClose}
          onSaved={onSaved}
        />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "새 버전 서버 게시" }));

    await waitFor(() => expect(mocks.publish).toHaveBeenCalledTimes(1));
    const submittedManifest = mocks.publish.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(submittedManifest.license).toBe("toonstudio-standard");
    expect(submittedManifest.resourceVersion).toBe("1.0.1");
    expect(submittedManifest.releaseNotes).toBeUndefined();
    expect(onSaved).toHaveBeenCalledWith(publishedRecord);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("서버 새 버전 배포 시 변경 사항을 description에 이어 붙이지 않고 전용 releaseNotes 필드에 담는다", async () => {
    const record = makeRecord({
      description: "원래 상세 설명",
      resourceVersion: "1.0.0",
      license: "toonstudio-standard",
    });
    const publishedRecord: CreatorMarketplaceResourceRecord = {
      ...record,
      resourceVersion: "1.0.1",
      releaseNotes: "필압 곡선과 끝단 보정을 다듬었어요.",
    };
    mocks.publish.mockResolvedValue(publishedRecord);

    render(
      <MemoryRouter initialEntries={["/market/resource/11111111-1111-4111-8111-111111111111"]}>
        <MarketEditResourceModal
          open
          mode="server"
          record={record}
          onClose={vi.fn()}
          onSaved={vi.fn()}
        />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText("변경 사항 (업데이트 메모)"), {
      target: { value: "  필압 곡선과 끝단 보정을 다듬었어요.  " },
    });
    fireEvent.click(screen.getByRole("button", { name: "새 버전 서버 게시" }));

    await waitFor(() => expect(mocks.publish).toHaveBeenCalledTimes(1));
    const submittedManifest = mocks.publish.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(submittedManifest.description).toBe("원래 상세 설명");
    expect(submittedManifest.releaseNotes).toBe("필압 곡선과 끝단 보정을 다듬었어요.");
  });

  it("로컬 편집 모드에서 자연스러운 한국어 레이블과 44px 터치 영역을 제공한다", () => {
    const record = makeRecord();
    render(
      <MemoryRouter initialEntries={["/market/resource/11111111-1111-4111-8111-111111111111"]}>
        <MarketEditResourceModal
          open
          mode="local"
          record={record}
          onClose={vi.fn()}
          onSaved={vi.fn()}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText("새 버전으로 판올림")).toBeTruthy();
    expect(screen.queryByText(/SemVer/)).toBeNull();
    const closeButton = screen.getByRole("button", { name: "닫기" });
    expect(closeButton.className).toContain("min-h-11");
    expect(closeButton.className).toContain("min-w-11");
  });
});
