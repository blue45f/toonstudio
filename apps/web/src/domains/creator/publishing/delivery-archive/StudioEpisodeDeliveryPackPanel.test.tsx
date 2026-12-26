// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { unzipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import {
  createStudioProjectDocument,
  markStudioProjectDocumentOpened,
  readStudioProjectDocuments,
} from "../../project/project-document-store";
import { createStudioProject } from "../../project/project-library-store";
import { updateStudioProjectWorkspaceState } from "../../project/project-workspace-store";
import { DELIVERY_MANIFEST_PATH, MATERIAL_LIST_PATH } from "./delivery-pack-bundler";
import {
  StudioEpisodeDeliveryPackPanel,
  type DeliveryPackDownloadPayload,
} from "./StudioEpisodeDeliveryPackPanel";

const FIXED_TIME = "2026-11-22T03:30:00.000Z";
const textDecoder = new TextDecoder();

function plannedSliceNames(manifest: { episodes: readonly { slices: readonly { fileName: string }[] }[] }): string[] {
  return manifest.episodes.flatMap((episode) => episode.slices.map((slice) => slice.fileName));
}

beforeEach(() => {
  window.localStorage.clear();
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("StudioEpisodeDeliveryPackPanel", () => {
  it("올릴 곳을 바꾸고 납품 목록과 그 안의 두 파일을 받는다", () => {
    createStudioProject(window.localStorage, {
      id: "proj-pack-1",
      title: "별빛 서점",
      kind: "webtoon",
    });
    createStudioProjectDocument(window.localStorage, "proj-pack-1", {
      id: "doc-ep-1",
      title: "1화 개업",
      kind: "webtoon",
      width: 1380,
      height: 6400,
    });

    const downloads: DeliveryPackDownloadPayload[] = [];
    render(
      <StudioEpisodeDeliveryPackPanel
        projectId="proj-pack-1"
        locale="ko"
        generatedAt={FIXED_TIME}
        onDownloadFile={(payload) => downloads.push(payload)}
      />,
    );

    const naverBtn = screen.getByTestId("delivery-platform-naver_webtoon");
    const kakaoBtn = screen.getByTestId("delivery-platform-kakao_page");
    const lezhinBtn = screen.getByTestId("delivery-platform-lezhin");
    const globalBtn = screen.getByTestId("delivery-platform-global_webtoon");

    expect(naverBtn.getAttribute("aria-pressed")).toBe("true");
    expect(naverBtn.className).toContain("min-h-11");
    expect(screen.getByTestId("delivery-pack-ready-summary").textContent).toContain("네이버 웹툰");

    // 카카오페이지(720×1280px)로 전환
    fireEvent.click(kakaoBtn);
    expect(kakaoBtn.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("delivery-pack-ready-summary").textContent).toContain("카카오페이지");

    // 레진·글로벌 프리셋도 정상 전환된다
    fireEvent.click(lezhinBtn);
    expect(screen.getByTestId("delivery-pack-ready-summary").textContent).toContain("레진코믹스");
    fireEvent.click(globalBtn);
    expect(screen.getByTestId("delivery-pack-ready-summary").textContent).toContain("글로벌 웹툰");

    // 소재 목록·나눌 자리·둘을 묶은 납품 목록
    fireEvent.click(screen.getByTestId("delivery-pack-download-certificate"));
    fireEvent.click(screen.getByTestId("delivery-pack-download-manifest"));
    fireEvent.click(screen.getByTestId("delivery-pack-download-zip"));

    expect(downloads).toHaveLength(3);
    expect(downloads[0]?.fileName).toBe(MATERIAL_LIST_PATH);
    expect(String(downloads[0]?.content)).toContain("별빛 서점");
    expect(downloads[1]?.fileName).toBe(DELIVERY_MANIFEST_PATH);
    expect(JSON.parse(String(downloads[1]?.content)).platform.id).toBe("global_webtoon");

    const zipPayload = downloads[2];
    expect(zipPayload?.fileName).toBe("proj-pack-1-global_webtoon-delivery-list.zip");
    const unpacked = unzipSync(zipPayload?.content as Uint8Array);
    expect(textDecoder.decode(unpacked[MATERIAL_LIST_PATH])).toContain("글로벌 웹툰");
    const manifest = JSON.parse(textDecoder.decode(unpacked[DELIVERY_MANIFEST_PATH]));
    // 목록이 «담았다»고 적은 것은 실제로 담긴 두 파일뿐이다. 그림은 나눌 계획으로만 적는다.
    expect(manifest.files.map((entry: { zipPath: string }) => entry.zipPath).sort()).toEqual(Object.keys(unpacked).sort());
    expect(manifest.imagesIncluded).toBe(false);
    expect(manifest.episodes[0].slices[0].fileName).toBe("EP01_001.jpg");
    expect(screen.getByRole("status").textContent).toContain("그림은 들어 있지 않아요");
  });

  it("그림이 없고 용량은 어림이라고 알리고, 확인하지 않은 권리를 통과했다고 하지 않는다", () => {
    createStudioProject(window.localStorage, { id: "proj-pack-truth", title: "긴 원고", kind: "webtoon" });
    createStudioProjectDocument(window.localStorage, "proj-pack-truth", {
      id: "doc-long",
      title: "1화",
      kind: "webtoon",
      width: 800,
      height: 48_000,
    });
    const downloads: DeliveryPackDownloadPayload[] = [];
    const { container } = render(
      <StudioEpisodeDeliveryPackPanel
        projectId="proj-pack-truth"
        locale="ko"
        generatedAt={FIXED_TIME}
        onDownloadFile={(payload) => downloads.push(payload)}
      />,
    );

    expect(screen.getByRole("button", { name: "납품 목록 받기" })).toBeTruthy();
    expect(container.textContent).toContain("그림은 들어 있지 않아요");
    expect(screen.getByTestId("delivery-pack-ready-summary").textContent).toMatch(/26조각.*7\.6.*MB.*어림/u);
    expect(screen.getByTestId("delivery-pack-gate-badge").textContent).toContain("적은 소재 없음");
    expect(container.textContent).not.toMatch(/증명서|CLEARED|상업 납품 통과|납품 패키지|자체 창작/u);

    fireEvent.click(screen.getByTestId("delivery-pack-download-certificate"));
    const list = String(downloads[0]?.content);
    expect(list).toContain("작가가 적은 소재만");
    expect(list).toContain("- **작가 / 제작사**: 적지 않음");
    expect(list).not.toMatch(/증명서|적합|CLEARED|100%|ToonStudio 창작자/u);
  });

  it("연재처가 공개한 값인지 앱이 적어 둔 값인지 고른 곳마다 알린다", () => {
    render(<StudioEpisodeDeliveryPackPanel projectId="proj-pack-source" locale="ko" generatedAt={FIXED_TIME} />);
    expect(screen.getByTestId("delivery-pack-spec-source").textContent).toContain("앱이 적어 둔 값");
    fireEvent.click(screen.getByTestId("delivery-platform-global_webtoon"));
    expect(screen.getByTestId("delivery-pack-spec-source").textContent).toContain("공식 안내에서 확인한 값");
  });

  it("사용 조건을 바꿔도 작가가 적은 사용권 이름을 앱이 바꿔 적지 않는다", () => {
    const downloads: DeliveryPackDownloadPayload[] = [];
    render(
      <StudioEpisodeDeliveryPackPanel
        projectId="proj-pack-code"
        locale="ko"
        generatedAt={FIXED_TIME}
        onDownloadFile={(payload) => downloads.push(payload)}
      />,
    );
    fireEvent.change(screen.getByLabelText("소재명"), { target: { value: "골목 배경" } });
    fireEvent.change(screen.getByLabelText("상업 라이선스 상태"), { target: { value: "unknown" } });
    fireEvent.change(screen.getByLabelText("라이선스 코드"), { target: { value: "구매 영수증 0412" } });
    fireEvent.click(screen.getByTestId("delivery-bom-add-asset"));
    fireEvent.change(screen.getByLabelText("골목 배경 라이선스 상태"), { target: { value: "commercial-allowed" } });
    fireEvent.click(screen.getByTestId("delivery-pack-download-certificate"));
    expect(String(downloads[0]?.content)).toContain("구매 영수증 0412");
    expect(String(downloads[0]?.content)).not.toContain("COMMERCIAL-CLEARED");
  });

  it("비상업 전용이거나 출처를 적지 않은 소재가 있으면 목록을 막고, 고치면 다시 연다", () => {
    const downloads: DeliveryPackDownloadPayload[] = [];
    render(
      <StudioEpisodeDeliveryPackPanel
        projectId="proj-pack-bom"
        locale="ko"
        generatedAt={FIXED_TIME}
        onDownloadFile={(payload) => downloads.push(payload)}
      />,
    );

    // 1) 비상업 전용(non-commercial) 폰트 추가 → 즉시 차단
    fireEvent.change(screen.getByLabelText("소재명"), { target: { value: "개인용 필기체" } });
    fireEvent.change(screen.getByLabelText("상업 라이선스 상태"), {
      target: { value: "non-commercial" },
    });
    fireEvent.change(screen.getByLabelText("라이선스 코드"), { target: { value: "CC-BY-NC-4.0" } });
    fireEvent.click(screen.getByTestId("delivery-bom-add-asset"));

    expect(screen.getByTestId("delivery-pack-blocked-alert")).toBeTruthy();
    expect(screen.getByTestId("delivery-pack-blocked-alert").textContent).toContain("개인용 필기체");
    expect(
      (screen.getByTestId("delivery-pack-download-zip") as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (screen.getByTestId("delivery-pack-download-certificate") as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (screen.getByTestId("delivery-pack-download-manifest") as HTMLButtonElement).disabled,
    ).toBe(true);

    // 2) 상태만 상업+출처 필수로 바꿔도 적어 둔 코드가 비상업이면 여전히 차단
    fireEvent.change(screen.getByLabelText("개인용 필기체 라이선스 상태"), {
      target: { value: "commercial-attribution" },
    });
    expect(screen.getByTestId("delivery-pack-blocked-alert").textContent).toContain("CC-BY-NC-4.0");
    fireEvent.change(screen.getByLabelText("개인용 필기체 라이선스 코드"), { target: { value: "CC-BY-4.0" } });
    expect(screen.getByTestId("delivery-pack-blocked-alert").textContent).toContain("출처 문구가 누락");
    expect(
      (screen.getByTestId("delivery-pack-download-zip") as HTMLButtonElement).disabled,
    ).toBe(true);

    // 3) 출처 문구를 채우면 풀리고 목록에 출처가 들어간다
    fireEvent.change(screen.getByLabelText("개인용 필기체 출처 표기"), {
      target: { value: "폰트: 개인용 필기체 상업 라이선스 / StudioFont" },
    });
    expect(screen.queryByTestId("delivery-pack-blocked-alert")).toBeNull();
    expect(
      (screen.getByTestId("delivery-pack-download-zip") as HTMLButtonElement).disabled,
    ).toBe(false);
    expect(screen.getByTestId("delivery-pack-certificate-preview").textContent).toContain(
      "폰트: 개인용 필기체 상업 라이선스 / StudioFont",
    );

    fireEvent.click(screen.getByTestId("delivery-pack-download-certificate"));
    expect(downloads).toHaveLength(1);
  });

  it("워크스페이스에 차단된(blocked) 소재가 있으면 처음부터 목록을 막는다", () => {
    updateStudioProjectWorkspaceState(window.localStorage, "proj-pack-ws-blocked", (current) => ({
      ...current,
      assets: [{ id: "bg3d-restricted-campus", status: "blocked" }],
    }));

    render(
      <StudioEpisodeDeliveryPackPanel
        projectId="proj-pack-ws-blocked"
        locale="ko"
        generatedAt={FIXED_TIME}
      />,
    );

    expect(screen.getByTestId("delivery-pack-gate-badge").textContent).toContain("고칠 것 1건");
    expect(screen.getByTestId("delivery-pack-blocked-alert").textContent).toContain(
      "bg3d-restricted-campus",
    );
    expect(
      (screen.getByTestId("delivery-pack-download-zip") as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it("말풍선 보호 구간을 추가하면 안전 절단선 보정이 미리보기 테이블에 즉시 반영된다", () => {
    render(
      <StudioEpisodeDeliveryPackPanel
        projectId="proj-pack-zone"
        locale="ko"
        generatedAt={FIXED_TIME}
      />,
    );

    fireEvent.change(screen.getByLabelText("원고 가로 (px)"), { target: { value: "690" } });
    fireEvent.change(screen.getByLabelText("원고 세로 (px)"), { target: { value: "3600" } });
    fireEvent.click(screen.getByTestId("delivery-add-protected-zone"));

    expect(screen.getByText(/안전 여백 이동/u)).toBeTruthy();
    expect(screen.getByText("EP01_001.jpg")).toBeTruthy();
  });

  it("웹툰 문서가 여러 개면 EP01·EP02를 한 목록에 적는다", () => {
    createStudioProject(window.localStorage, {
      id: "proj-pack-batch",
      title: "연재 합본 테스트",
      kind: "webtoon",
    });
    createStudioProjectDocument(window.localStorage, "proj-pack-batch", {
      id: "doc-batch-1",
      title: "1화 시작",
      kind: "webtoon",
      width: 690,
      height: 3200,
      createdAt: "2026-11-20T03:30:00.000Z",
    });
    createStudioProjectDocument(window.localStorage, "proj-pack-batch", {
      id: "doc-batch-2",
      title: "2화 전개",
      kind: "webtoon",
      width: 690,
      height: 1600,
      createdAt: "2026-11-21T03:30:00.000Z",
    });
    expect(
      readStudioProjectDocuments(window.localStorage, "proj-pack-batch").documents.map(
        (doc) => doc.id,
      ),
    ).toEqual(["doc-batch-2", "doc-batch-1"]);

    const downloads: DeliveryPackDownloadPayload[] = [];
    render(
      <StudioEpisodeDeliveryPackPanel
        projectId="proj-pack-batch"
        locale="ko"
        generatedAt={FIXED_TIME}
        onDownloadFile={(payload) => downloads.push(payload)}
      />,
    );

    expect(screen.getByTestId("delivery-pack-ready-summary").textContent).toContain("2화 / 3조각");
    fireEvent.click(screen.getByTestId("delivery-pack-download-manifest"));

    const manifest = JSON.parse(String(downloads[0]?.content));
    expect(plannedSliceNames(manifest)).toEqual(["EP01_001.jpg", "EP01_002.jpg", "EP02_001.jpg"]);

    act(() => {
      markStudioProjectDocumentOpened(
        window.localStorage,
        "proj-pack-batch",
        "doc-batch-1",
        undefined,
        { at: FIXED_TIME, target: window },
      );
    });
    expect(
      readStudioProjectDocuments(window.localStorage, "proj-pack-batch").documents.map(
        (doc) => doc.id,
      ),
    ).toEqual(["doc-batch-1", "doc-batch-2"]);
    fireEvent.click(screen.getByTestId("delivery-pack-download-manifest"));
    expect(downloads).toHaveLength(2);
    const reopenedManifest = JSON.parse(String(downloads[1]?.content));
    expect(plannedSliceNames(reopenedManifest)).toEqual(["EP01_001.jpg", "EP01_002.jpg", "EP02_001.jpg"]);
  });

  it("생성 시각이 같은 문서는 제목과 ID 순서로 회차를 결정한다", () => {
    createStudioProject(window.localStorage, {
      id: "proj-pack-tied",
      title: "동일 시각 합본",
      kind: "webtoon",
    });
    for (const document of [
      { id: "doc-tied-b", title: "2화 같은 제목", height: 1600 },
      { id: "doc-tied-first", title: "1화 먼저", height: 3200 },
      { id: "doc-tied-a", title: "2화 같은 제목", height: 4800 },
    ]) {
      createStudioProjectDocument(window.localStorage, "proj-pack-tied", {
        ...document,
        kind: "webtoon",
        width: 690,
        createdAt: FIXED_TIME,
      });
    }

    const downloads: DeliveryPackDownloadPayload[] = [];
    render(
      <StudioEpisodeDeliveryPackPanel
        projectId="proj-pack-tied"
        locale="ko"
        generatedAt={FIXED_TIME}
        onDownloadFile={(payload) => downloads.push(payload)}
      />,
    );
    expect(screen.getByTestId("delivery-pack-ready-summary").textContent).toContain("3화 / 6조각");
    fireEvent.click(screen.getByTestId("delivery-pack-download-manifest"));
    expect(downloads).toHaveLength(1);
    const manifest = JSON.parse(String(downloads[0]?.content));
    expect(plannedSliceNames(manifest)).toEqual([
      "EP01_001.jpg",
      "EP01_002.jpg",
      "EP02_001.jpg",
      "EP02_002.jpg",
      "EP02_003.jpg",
      "EP03_001.jpg",
    ]);
  });

  it("자주 쓰는 사용권 칩이 상태와 코드를 채우며 CC BY 4.0은 출처 필수를 유지하고 추가 후 unknown으로 돌아간다", () => {
    render(
      <StudioEpisodeDeliveryPackPanel
        projectId="proj-pack-presets"
        locale="ko"
        generatedAt={FIXED_TIME}
      />,
    );

    const statusSelect = screen.getByLabelText("상업 라이선스 상태") as HTMLSelectElement;
    const codeInput = screen.getByLabelText("라이선스 코드") as HTMLInputElement;
    expect(statusSelect.value).toBe("unknown");

    for (const id of ["cc0", "cc-by-4", "ofl", "purchased"]) {
      expect(screen.getByTestId(`delivery-bom-preset-${id}`).className).toContain("min-h-11");
    }

    fireEvent.click(screen.getByTestId("delivery-bom-preset-cc-by-4"));
    expect(statusSelect.value).toBe("commercial-attribution");
    expect(codeInput.value).toBe("CC-BY-4.0");

    fireEvent.change(screen.getByLabelText("소재명"), { target: { value: "배경 텍스처" } });
    fireEvent.click(screen.getByTestId("delivery-bom-add-asset"));

    expect(statusSelect.value).toBe("unknown");
    expect(codeInput.value).toBe("");
    expect(screen.getByTestId("delivery-pack-blocked-alert").textContent).toContain("출처 문구가 누락");
  });
});
