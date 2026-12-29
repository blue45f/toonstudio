// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioBg3dAssetLibraryPanel } from "./StudioBg3dAssetLibraryPanel";
import {
  STUDIO_BG3D_ASSET_METADATA_VERSION,
  normalizeStudioBg3dAssetMetadata,
  type StudioBg3dAssetMetadata,
} from "./studio-bg3d-asset-metadata";
import { buildStudioBg3dAssetRightsViews } from "./studio-bg3d-asset-rights-view";

import type { Bg3dModelLibraryEntry } from "./bg3d-model-library";
import type { StudioBg3dAttachmentRights } from "./studio-bg3d-scene-document-types";
import type { ComponentProps } from "react";

// 번들 환경 카탈로그는 정적 자산 매니페스트에 기대므로, 같은 모양의 가짜로 대체해 어느 체크아웃에서도 돌게 한다.
vi.mock("./studio-bg3d-environment-catalog", () => {
  const provenance = (patch: Record<string, unknown>) => ({
    origin: "original-procedural",
    author: "ToonStudio",
    license: "CC0-1.0",
    commercialUse: true,
    attributionRequired: false,
    ...patch,
  });
  const assets: Record<string, { id: string; description: string; tags: string[]; provenance: unknown }> = {
    "ts-bg3d-fake-cc0": { id: "ts-bg3d-fake-cc0", description: "공개 이용 환경", tags: [], provenance: provenance({}) },
    "ts-bg3d-fake-ai": {
      id: "ts-bg3d-fake-ai",
      description: "AI 생성 환경",
      tags: [],
      provenance: provenance({
        origin: "ai-generated-free-wallet",
        license: "Tripo Terms of Service - Free User Output",
        provider: "Tripo",
      }),
    },
  };
  return {
    getStudioBg3dEnvironmentAsset: (id: string) => assets[id],
    getStudioBg3dBundledAssetKind: (id: string) => (assets[id] ? "environment" : null),
    isStudioBg3dEnvironmentAssetId: (id: string) => id in assets,
  };
});

type PanelProps = ComponentProps<typeof StudioBg3dAssetLibraryPanel>;
const hash = (digit: string) => `sha256:${digit.repeat(64)}` as const;

function entry(id: string, name: string, digit: string, patch: Partial<Bg3dModelLibraryEntry> = {}): Bg3dModelLibraryEntry {
  return {
    id,
    name,
    format: "glb",
    source: "sqlite-opfs",
    thumbnail: null,
    createdAt: 1,
    updatedAt: 2,
    status: "verified",
    canUse: true,
    statusMessage: "검증된 GLB 모델입니다.",
    contentHash: hash(digit),
    byteSize: 1_024,
    commercialUse: false,
    ...patch,
  };
}

function metadata(digit: string, rights: unknown): StudioBg3dAssetMetadata {
  const value = normalizeStudioBg3dAssetMetadata({
    version: STUDIO_BG3D_ASSET_METADATA_VERSION,
    contentHash: hash(digit),
    name: "기록",
    format: "glb",
    createdAt: 1,
    updatedAt: 1,
    byteSize: 1_024,
    triangles: null,
    textures: null,
    favorite: false,
    collections: [],
    tags: [],
    rights,
  });
  if (!value) throw new Error("invalid fixture");
  return value;
}

const BOUGHT: StudioBg3dAttachmentRights = {
  status: "licensed",
  commercialUse: true,
  attributionRequired: true,
  attribution: "모델 제작자 · 표준",
  licenseName: "ACON3D 구매 라이선스",
};
const OWNED: StudioBg3dAttachmentRights = { status: "owned", commercialUse: true, attributionRequired: false };
const UNKNOWN: StudioBg3dAttachmentRights = { status: "unknown", commercialUse: false, attributionRequired: false };

const ENTRIES: readonly Bg3dModelLibraryEntry[] = [
  entry("env-cc0", "공개 환경", "a", { source: "sample", commercialUse: true }),
  entry("env-ai", "AI 환경", "b", { source: "sample", commercialUse: true }),
  entry("bought", "구매한 의자", "c", { commercialUse: true }),
  entry("owned", "내가 만든 책상", "d", { commercialUse: true }),
  entry("mystery", "출처 모를 소품", "e"),
  entry("legacy", "옛 가져오기", "0", { contentHash: null, byteSize: null, status: "legacy-reimport-required", canUse: false }),
];
// 번들 소재의 id 는 모의 카탈로그와 맞춘다.
const ENTRY_IDS: Readonly<Record<string, string>> = { "env-cc0": "ts-bg3d-fake-cc0", "env-ai": "ts-bg3d-fake-ai" };
const LIBRARY: readonly Bg3dModelLibraryEntry[] = ENTRIES.map((item) => ({ ...item, id: ENTRY_IDS[item.id] ?? item.id }));

function views(entries = LIBRARY, failed?: { readonly library: boolean; readonly metadata: boolean }) {
  return buildStudioBg3dAssetRightsViews(entries, {
    failed,
    provenanceOf: (id) => (id === "ts-bg3d-fake-cc0"
      ? { origin: "original-procedural", license: "CC0-1.0", commercialUse: true, attributionRequired: false, author: "ToonStudio" }
      : id === "ts-bg3d-fake-ai"
        ? { origin: "ai-generated-free-wallet", license: "Tripo Terms of Service - Free User Output", commercialUse: true, attributionRequired: false, provider: "Tripo" }
        : undefined),
    libraryRightsById: new Map([["bought", BOUGHT], ["owned", OWNED], ["mystery", UNKNOWN]]),
    metadataByHash: new Map([
      [hash("d"), metadata("d", { status: "owned", commercialUse: true, teamShareAllowed: false, aiGenerated: "no", aiTraining: "prohibited" })],
      [hash("c"), metadata("c", { status: "licensed", commercialUse: true, teamShareAllowed: false, license: "ACON3D 구매 라이선스", provider: "ACON 3D", purchaseOrDownloadDate: "2026-07-22" })],
    ]),
  });
}

function renderPanel(overrides: Partial<PanelProps> = {}) {
  const props: PanelProps = {
    entries: LIBRARY,
    libraryStatus: "ready",
    deletingModelId: null,
    isUploading: false,
    importProgress: null,
    isRestoringScene: false,
    deviceProfileLabel: "데스크톱",
    onFileChange: vi.fn(),
    onCancelImport: vi.fn(),
    onAdd: vi.fn(),
    onDelete: vi.fn(),
    rightsViews: views(),
    ...overrides,
  };
  return { props, ...render(<StudioBg3dAssetLibraryPanel {...props} />) };
}

const shown = () => screen.getByText(/^표시 \d+\/\d+개/u).textContent;
const chip = (group: string, label: string) =>
  within(screen.getByRole("group", { name: group })).getByRole("button", { name: new RegExp(`^${label},`, "u") });
const RIGHTS_GROUPS = ["라이선스 종류", "출처 종류", "상업 사용", "AI 생성 표기", "AI 학습 표기"] as const;
const openFilters = () => fireEvent.click(screen.getByText("권리 필터"));

afterEach(() => cleanup());

describe("카드의 한 줄 권리 요약", () => {
  it("라이선스·상업 사용·표기 의무·AI 표기를 한 줄로 보이고, 모르는 칸은 '미확인'으로 쓴다", () => {
    renderPanel();
    expect(screen.getByText("구매·허가 · 상업 가능 · 표기 필요 · AI 미확인")).toBeTruthy();
    // 표기가 필요하거나 모르는 경우만 요약에 적는다. '표기 불필요'는 상세에서 확인한다.
    expect(screen.getByText("직접 제작 · 상업 가능 · AI 아님")).toBeTruthy();
    expect(screen.getByText("공개 이용 · 상업 가능 · AI 아님")).toBeTruthy();
    expect(screen.getByText("구매·허가 · 상업 가능 · AI 생성")).toBeTruthy();
    // 권리를 모르는 소재(기록이 미확인이거나 해시가 없는 옛 항목)는 허용처럼 쓰지 않는다.
    expect(screen.getAllByText("권리 미확인 · AI 미확인")).toHaveLength(2);
  });

  it("권리를 모르는 소재의 요약은 허용처럼 보이는 색이 아니라 확인이 필요한 경고색이다(선택 칩의 강조색과 다르다)", () => {
    renderPanel();
    for (const unknown of screen.getAllByText("권리 미확인 · AI 미확인")) {
      expect(unknown.className).toContain("text-warn");
      expect(unknown.className).not.toContain("text-accent");
      expect(unknown.className).not.toContain("text-good");
      expect(unknown.textContent).not.toMatch(/가능|허용/u);
    }
  });

  it("권리 보기를 넘기지 않아도 목록 항목만으로 계산해 가져온 소재를 모두 미확인으로 보인다", () => {
    renderPanel({ rightsViews: undefined });
    expect(screen.getAllByText("권리 미확인 · AI 미확인").length).toBeGreaterThanOrEqual(4);
    // 번들 소재는 카탈로그 출처 기록으로 읽는다.
    expect(screen.getByText("공개 이용 · 상업 가능 · AI 아님")).toBeTruthy();
  });

  it("카드를 누르는 기존 동작은 그대로이고 요약은 접근 가능한 설명에 포함된다", () => {
    const { props } = renderPanel();
    const add = screen.getByRole("button", { name: "구매한 의자 장면에 추가" });
    expect(add.getAttribute("aria-describedby")).toContain("bg3d-model-rights-summary-bought");
    expect(document.getElementById("bg3d-model-rights-summary-bought")?.textContent).toContain("구매·허가");
    fireEvent.click(add);
    expect(props.onAdd).toHaveBeenCalledWith("bought");
  });

  it("구매·허가 소재의 '표기 필요' 칸이 비어 있으면(false) 요약은 '표기 미확인', 상세의 표기 의무는 '미확인'이다", () => {
    const unticked = buildStudioBg3dAssetRightsViews(LIBRARY, {
      libraryRightsById: new Map([["bought", { status: "licensed", commercialUse: true, attributionRequired: false, licenseName: "표준 약관" }]]),
    });
    renderPanel({ rightsViews: unticked });
    expect(document.getElementById("bg3d-model-rights-summary-bought")?.textContent).toBe("구매·허가 · 상업 가능 · 표기 미확인 · AI 미확인");
    fireEvent.click(screen.getByRole("button", { name: "구매한 의자 권리 상세" }));
    const region = screen.getByRole("region", { name: "구매한 의자 권리 상세" });
    expect(within(region).getByText("표기 의무").nextElementSibling?.textContent).toBe("미확인");
    expect(region.textContent).not.toContain("표기 불필요");
  });

  it("직접 제작 소재의 '표기 필요' 칸 false 는 기록대로 '표기 불필요'로 보인다", () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "내가 만든 책상 권리 상세" }));
    const region = screen.getByRole("region", { name: "내가 만든 책상 권리 상세" });
    expect(within(region).getByText("표기 의무").nextElementSibling?.textContent).toBe("표기 불필요");
  });

  it("카탈로그 라이선스가 CC0 가 아닌 번들 환경에는 CC0 라고 쓰지 않는다", () => {
    renderPanel();
    expect(screen.getByText("환경 · CC0")).toBeTruthy();
    expect(screen.getByText("환경 · 제공자 약관")).toBeTruthy();
  });
});

describe("권리 상세 펼치기", () => {
  it("버튼이 열림 상태를 노출하고 출처·라이선스·표기 의무·상업 사용·AI 표기를 보인다", () => {
    renderPanel();
    const toggle = screen.getByRole("button", { name: "구매한 의자 권리 상세" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("region", { name: "구매한 의자 권리 상세" })).toBeNull();

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    const region = screen.getByRole("region", { name: "구매한 의자 권리 상세" });
    expect(toggle.getAttribute("aria-controls")).toBe(region.id);
    const text = region.textContent ?? "";
    for (const expected of ["출처", "내가 가져온 파일", "ACON 3D", "라이선스", "구매·허가", "ACON3D 구매 라이선스", "표기 의무", "표기 필요", "모델 제작자 · 표준", "상업 사용", "가능", "AI 생성 여부", "AI 학습 이용", "2026-07-22"]) {
      expect(text).toContain(expected);
    }
    // 기록되지 않은 칸은 '미확인'이라고 쓴다.
    expect(within(region).getAllByText("미확인").length).toBeGreaterThanOrEqual(2);
    // 법률 자문이 아니라는 고지와, 프로젝트 권리 요약에는 아직 이어지지 않는다는 안내가 함께 보인다.
    expect(text).toContain("법률 자문이나 권리 인증이 아니에요");
    expect(text).toContain("프로젝트 권리 요약에는 아직 반영되지 않아요");

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("region", { name: "구매한 의자 권리 상세" })).toBeNull();
  });

  it("권리를 모르는 소재의 상세는 라이선스·표기 의무·상업 사용을 모두 미확인으로 쓴다", () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "출처 모를 소품 권리 상세" }));
    const region = screen.getByRole("region", { name: "출처 모를 소품 권리 상세" });
    const rows = within(region);
    for (const label of ["라이선스", "표기 의무", "상업 사용", "AI 생성 여부", "AI 학습 이용"]) {
      const term = rows.getByText(label);
      expect(term.nextElementSibling?.textContent).toBe("미확인");
    }
  });

  describe("권리 기록을 읽지 못했다는 안내는 실제로 읽지 못한 소재에만 붙는다", () => {
    const regionText = (name: string) => {
      fireEvent.click(screen.getByRole("button", { name: `${name} 권리 상세` }));
      return screen.getByRole("region", { name: `${name} 권리 상세` }).textContent ?? "";
    };
    const noRecords = (failed?: { readonly library: boolean; readonly metadata: boolean }) =>
      buildStudioBg3dAssetRightsViews(LIBRARY, {
        failed,
        provenanceOf: () => undefined,
      });

    it("두 원천을 모두 읽지 못한 가져온 소재에는 그 사실과 다음 행동을 알린다", () => {
      renderPanel({ rightsViews: noRecords({ library: true, metadata: true }) });
      const text = regionText("구매한 의자");
      expect(text).toContain("저장된 권리 기록을 읽지 못해서 모두 미확인으로 보여요");
      expect(text).toContain("다시 열어 주세요");
    });

    it("읽는 중에는(원천이 아직 없으면) 소재 카드에 '읽지 못했다'고 하지 않는다", () => {
      renderPanel({ rightsViews: noRecords(undefined), rightsLoadState: "loading" });
      expect(regionText("구매한 의자")).not.toContain("읽지 못해");
    });

    it("읽기는 성공했는데 기록이 없을 뿐인 소재에도 '읽지 못했다'고 하지 않는다", () => {
      renderPanel({ rightsViews: noRecords({ library: false, metadata: false }), rightsLoadState: "ready" });
      expect(regionText("구매한 의자")).not.toContain("읽지 못해");
    });

    it("해시가 없는 옛 항목은 저장소 기록(메타데이터)만 못 읽었을 때 '읽지 못했다'고 하지 않는다", () => {
      renderPanel({ rightsViews: views(LIBRARY, { library: false, metadata: true }), rightsLoadState: "partial" });
      expect(regionText("옛 가져오기")).not.toContain("읽지 못해");
    });

    it("라이브러리를 읽지 못하고 저장된 기록만 읽었으면 권리 상태가 미확인인 이유를 알린다", () => {
      renderPanel({
        rightsViews: buildStudioBg3dAssetRightsViews(LIBRARY, {
          failed: { library: true, metadata: false },
          metadataByHash: new Map([[hash("c"), metadata("c", { status: "licensed", commercialUse: true, teamShareAllowed: false, license: "ACON3D 구매 라이선스" })]]),
        }),
        rightsLoadState: "partial",
      });
      const text = regionText("구매한 의자");
      expect(text).toContain("라이브러리에 저장된 권리 기록을 읽지 못해서 권리 상태와 상업 사용은 미확인으로 보여요");
      // 저장된 기록이 구매·허가·상업 가능이라고 해도 카드는 미확인이다.
      expect(document.getElementById("bg3d-model-rights-summary-bought")?.textContent).toBe("권리 미확인 · AI 미확인");
    });
  });

  it("여는 버튼에서 Esc 를 누르면 접고 포커스는 그 버튼에 남는다", () => {
    renderPanel();
    const toggle = screen.getByRole("button", { name: "구매한 의자 권리 상세" });
    toggle.focus();
    fireEvent.click(toggle);
    expect(screen.getByRole("region", { name: "구매한 의자 권리 상세" })).toBeTruthy();
    fireEvent.keyDown(toggle, { key: "Escape" });
    expect(screen.queryByRole("region", { name: "구매한 의자 권리 상세" })).toBeNull();
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(toggle);
    // 닫혀 있을 때의 Esc 는 아무 일도 하지 않는다.
    fireEvent.keyDown(toggle, { key: "Escape" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
  });

  it("라이선스 이름처럼 사용자가 입력한 값은 고정 문구와 별개 노드로 그린다", () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "구매한 의자 권리 상세" }));
    const licenseName = screen.getByText("ACON3D 구매 라이선스");
    expect(licenseName.tagName).toBe("SPAN");
    expect(licenseName.parentElement?.tagName).toBe("DD");
  });
});

describe("권리 필터 칩", () => {
  it("그룹 이름과 칩 이름·개수·선택 상태를 접근성 트리에 노출한다", () => {
    renderPanel();
    openFilters();
    for (const group of RIGHTS_GROUPS) {
      expect(screen.getByRole("group", { name: group })).toBeTruthy();
    }
    const bought = chip("라이선스 종류", "구매·허가");
    expect(bought.getAttribute("aria-label")).toBe("구매·허가, 2개");
    expect(bought.getAttribute("aria-pressed")).toBe("false");
    expect(bought.getAttribute("aria-controls")).toBe("bg3d-model-library-results");
    expect(chip("라이선스 종류", "미확인").getAttribute("aria-label")).toBe("미확인, 2개");
  });

  it("그룹 이름은 화면의 제목 하나에서만 가져오고(aria-labelledby) 칩 이름에 그룹 이름을 되풀이하지 않는다", () => {
    renderPanel();
    openFilters();
    for (const name of RIGHTS_GROUPS) {
      const group = screen.getByRole("group", { name });
      expect(group.hasAttribute("aria-label")).toBe(false);
      const titleId = group.getAttribute("aria-labelledby");
      expect(titleId).toBeTruthy();
      expect(document.getElementById(titleId ?? "")?.textContent).toBe(name);
      for (const button of within(group).getAllByRole("button")) {
        expect(button.getAttribute("aria-label")).not.toContain(name);
      }
    }
  });

  it("칩은 키보드로 닿는 버튼이고 44px 탭 대상 규칙을 지킨다", () => {
    renderPanel();
    openFilters();
    const chips = RIGHTS_GROUPS.flatMap((name) => within(screen.getByRole("group", { name })).getAllByRole("button"));
    // 상업 사용에는 "불가" 칩이 없다(가능·미확인 둘뿐).
    expect(chips).toHaveLength(4 + 2 + 2 + 3 + 3);
    for (const target of chips) {
      expect(target.tagName).toBe("BUTTON");
      expect(target.getAttribute("type")).toBe("button");
      expect(target.tabIndex).toBeGreaterThanOrEqual(0);
      expect(target.className).toContain("min-h-11");
      // 데스크톱 폭에서도 탭 대상을 줄이지 않는다.
      expect(target.className).not.toMatch(/sm:min-h-/u);
      expect(target.className).toContain("focus-visible:outline");
    }
    const first = chips[0];
    first.focus();
    expect(document.activeElement).toBe(first);
  });

  it("한 그룹 안에서는 OR, 그룹끼리는 AND 로 거르고 개수 표시도 따라간다", () => {
    renderPanel();
    openFilters();
    expect(shown()).toBe("표시 6/6개 · 데스크톱 기준");

    fireEvent.click(chip("라이선스 종류", "직접 제작"));
    expect(chip("라이선스 종류", "직접 제작").getAttribute("aria-pressed")).toBe("true");
    expect(shown()).toBe("표시 1/1개 · 데스크톱 기준");
    expect(screen.getByRole("button", { name: "내가 만든 책상 장면에 추가" })).toBeTruthy();

    fireEvent.click(chip("라이선스 종류", "구매·허가"));
    expect(shown()).toBe("표시 3/3개 · 데스크톱 기준");

    fireEvent.click(chip("AI 생성 표기", "AI 생성"));
    expect(shown()).toBe("표시 1/1개 · 데스크톱 기준");
    expect(screen.getByRole("button", { name: "AI 환경 장면에 추가" })).toBeTruthy();
  });

  it("출처 종류로 기본 제공과 내가 가져온 소재를 가른다", () => {
    renderPanel();
    openFilters();
    fireEvent.click(chip("출처 종류", "기본 제공"));
    expect(shown()).toBe("표시 2/2개 · 데스크톱 기준");
    fireEvent.click(chip("출처 종류", "기본 제공"));
    fireEvent.click(chip("출처 종류", "내가 가져옴"));
    expect(shown()).toBe("표시 4/4개 · 데스크톱 기준");
  });

  it("'미확인' 칩은 기록이 없거나 해시가 없는 옛 항목까지 함께 모으고, 확인된 값만 고르면 빠진다", () => {
    renderPanel();
    openFilters();
    fireEvent.click(chip("라이선스 종류", "미확인"));
    expect(shown()).toBe("표시 2/2개 · 데스크톱 기준");
    expect(screen.getByRole("button", { name: "출처 모를 소품 장면에 추가" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "옛 가져오기 장면에 추가" })).toBeTruthy();

    fireEvent.click(chip("라이선스 종류", "미확인"));
    for (const label of ["직접 제작", "구매·허가", "공개 이용"]) fireEvent.click(chip("라이선스 종류", label));
    expect(screen.queryByRole("button", { name: "옛 가져오기 장면에 추가" })).toBeNull();
  });

  it("필터를 모두 풀면 목록이 그대로 돌아오고, 필터가 비어 있을 땐 정보 없는 항목도 사라지지 않는다", () => {
    renderPanel();
    expect(screen.getByRole("button", { name: "옛 가져오기 장면에 추가" })).toBeTruthy();
    openFilters();
    fireEvent.click(chip("상업 사용", "가능"));
    expect(shown()).toBe("표시 4/4개 · 데스크톱 기준");
    fireEvent.click(screen.getByRole("button", { name: "권리 필터 해제" }));
    expect(shown()).toBe("표시 6/6개 · 데스크톱 기준");
    expect(screen.getByRole("button", { name: "옛 가져오기 장면에 추가" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "권리 필터 해제" })).toBeNull();
  });

  it("결과가 0건이면 안내와 필터 해제 동작을 보이고, 해제하면 목록이 돌아온다", () => {
    renderPanel();
    openFilters();
    fireEvent.click(chip("라이선스 종류", "직접 제작"));
    fireEvent.click(chip("AI 생성 표기", "AI 생성"));

    const status = screen.getByRole("status");
    expect(status.textContent).toContain("검색, 상태, 종류 필터와 일치하는 3D 모델이 없어요.");
    expect(status.textContent).toContain("권리 필터가 켜져 있어요");
    expect(shown()).toBe("표시 0/0개 · 데스크톱 기준");

    fireEvent.click(within(status).getByRole("button", { name: "필터 모두 해제" }));
    expect(shown()).toBe("표시 6/6개 · 데스크톱 기준");
    expect(chip("라이선스 종류", "직접 제작").getAttribute("aria-pressed")).toBe("false");
    expect(chip("AI 생성 표기", "AI 생성").getAttribute("aria-pressed")).toBe("false");
  });

  it("'필터 모두 해제'는 검색어와 상태·종류 필터도 함께 푼다", () => {
    renderPanel();
    fireEvent.change(screen.getByLabelText("3D 모델 라이브러리 검색"), { target: { value: "없는 소재" } });
    const status = screen.getByRole("status");
    expect(status.textContent).not.toContain("권리 필터가 켜져 있어요");
    fireEvent.click(within(status).getByRole("button", { name: "필터 모두 해제" }));
    expect((screen.getByLabelText("3D 모델 라이브러리 검색") as HTMLInputElement).value).toBe("");
    expect(shown()).toBe("표시 6/6개 · 데스크톱 기준");
  });

  it("검색은 라이선스 이름·제공처로도 소재를 찾는다", () => {
    renderPanel();
    fireEvent.change(screen.getByLabelText("3D 모델 라이브러리 검색"), { target: { value: "acon3d" } });
    expect(shown()).toBe("표시 1/1개 · 데스크톱 기준");
    fireEvent.change(screen.getByLabelText("3D 모델 라이브러리 검색"), { target: { value: "ACON 3D" } });
    expect(shown()).toBe("표시 1/1개 · 데스크톱 기준");
  });

  it("권리 기록을 읽는 중이거나 읽지 못했다면 알리되 목록은 그대로 쓸 수 있다", () => {
    const { rerender, props } = renderPanel({ rightsLoadState: "loading" });
    expect(screen.getByRole("status").textContent).toContain("권리 기록을 읽는 중");
    rerender(<StudioBg3dAssetLibraryPanel {...props} rightsLoadState="error" />);
    expect(screen.getByRole("status").textContent).toContain("권리 기록을 읽지 못했어요");
    expect(screen.getByRole("status").textContent).toContain("다시 열어 주세요");
    rerender(<StudioBg3dAssetLibraryPanel {...props} rightsLoadState="partial" />);
    expect(screen.getByRole("status").textContent).toContain("일부를 읽지 못했어요");
    expect(screen.getByRole("status").textContent).toContain("다시 열어 주세요");
    expect(shown()).toBe("표시 6/6개 · 데스크톱 기준");
    expect(screen.getByRole("button", { name: "구매한 의자 장면에 추가" })).toHaveProperty("disabled", false);
  });
});

describe("가져오기 권리 폼의 AI 사용 표기", () => {
  function chooseLicensed() {
    fireEvent.click(screen.getByText("이용 권리 기록"));
    fireEvent.click(screen.getByRole("radio", { name: /구매·허가/u }));
    fireEvent.change(screen.getByLabelText(/라이선스·구매처 이름/u), { target: { value: "ACON3D 구매 라이선스" } });
  }

  it("두 질문이 라디오로 노출되고 기본값은 '모름'이며 고르지 않으면 AI 필드를 보내지 않는다", () => {
    const { props } = renderPanel();
    fireEvent.click(screen.getByText("이용 권리 기록"));
    const generated = screen.getByRole("group", { name: "AI로 생성한 소재인가요?" });
    const training = screen.getByRole("group", { name: "라이선스가 AI 학습 이용을 허용하나요?" });
    expect((within(generated).getByRole("radio", { name: "모름" }) as HTMLInputElement).checked).toBe(true);
    expect((within(training).getByRole("radio", { name: "모름" }) as HTMLInputElement).checked).toBe(true);
    expect(within(generated).getAllByRole("radio")).toHaveLength(3);

    chooseLicensed();
    fireEvent.change(screen.getByLabelText("3D 모델 및 연결 파일 선택"), {
      target: { files: [new File(["glb"], "a.glb", { type: "model/gltf-binary" })] },
    });
    const sent = vi.mocked(props.onFileChange).mock.calls[0]?.[1] as Record<string, unknown>;
    expect(sent).toMatchObject({ status: "licensed", licenseName: "ACON3D 구매 라이선스" });
    expect("aiGenerated" in sent).toBe(false);
    expect("aiTraining" in sent).toBe(false);
  });

  it("고른 AI 표기를 가져오기에 실어 보낸다", () => {
    const { props } = renderPanel();
    chooseLicensed();
    fireEvent.click(screen.getByRole("radio", { name: "AI로 만듦" }));
    fireEvent.click(screen.getByRole("radio", { name: "금지" }));
    expect((screen.getByRole("radio", { name: "AI로 만듦" }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole("radio", { name: "AI 아님" }) as HTMLInputElement).checked).toBe(false);

    fireEvent.change(screen.getByLabelText("3D 모델 및 연결 파일 선택"), {
      target: { files: [new File(["glb"], "a.glb", { type: "model/gltf-binary" })] },
    });
    expect(props.onFileChange).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ status: "licensed", aiGenerated: "yes", aiTraining: "prohibited" }),
    );
  });

  it("라디오는 44px 탭 대상 규칙을 지킨다", () => {
    renderPanel();
    fireEvent.click(screen.getByText("이용 권리 기록"));
    const label = screen.getByRole("radio", { name: "AI로 만듦" }).parentElement;
    expect(label?.querySelector("span")?.className).toContain("min-h-11");
  });
});

describe("원클릭 배치 레시피", () => {
  it("배치 핸들러가 없으면 배치 방식 버튼을 내놓지 않는다", () => {
    renderPanel();
    expect(screen.queryByRole("button", { name: /배치 방식/u })).toBeNull();
  });

  it("버튼이 열림 상태를 노출하고 일반 모델에는 네 가지 방식을 보인다", () => {
    renderPanel({ onPlaceWithRecipe: vi.fn() });
    const toggle = screen.getByRole("button", { name: "구매한 의자 배치 방식" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(toggle.className).toContain("min-h-11");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    const menu = screen.getByRole("group", { name: "배치 방식" });
    expect(toggle.getAttribute("aria-controls")).toBe(menu.id);
    expect(within(menu).getAllByRole("button").map((button) => button.getAttribute("aria-label"))).toEqual([
      "구매한 의자 바닥에 놓기",
      "구매한 의자 벽에 붙이기",
      "구매한 의자 사람 키에 맞춤",
      "구매한 의자 장면 중앙",
    ]);
    for (const button of within(menu).getAllByRole("button")) expect(button.className).toContain("min-h-11");
  });

  it("번들 환경에는 크기를 바꾸거나 벽에 붙이는 방식을 보이지 않는다", () => {
    renderPanel({ onPlaceWithRecipe: vi.fn() });
    fireEvent.click(screen.getByRole("button", { name: "공개 환경 배치 방식" }));
    expect(within(screen.getByRole("group", { name: "배치 방식" })).getAllByRole("button").map((button) => button.getAttribute("aria-label")))
      .toEqual(["공개 환경 바닥에 놓기", "공개 환경 장면 중앙"]);
  });

  it("방식을 고르면 소재와 방식을 넘기고 메뉴를 닫으며, 포인터 배치(장면에 추가)는 부르지 않는다", () => {
    const onPlaceWithRecipe = vi.fn();
    const { props } = renderPanel({ onPlaceWithRecipe });
    const toggle = screen.getByRole("button", { name: "구매한 의자 배치 방식" });
    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole("button", { name: "구매한 의자 벽에 붙이기" }));

    expect(onPlaceWithRecipe).toHaveBeenCalledOnce();
    expect(onPlaceWithRecipe).toHaveBeenCalledWith("bought", "wall");
    expect(props.onAdd).not.toHaveBeenCalled();
    expect(screen.queryByRole("group", { name: "배치 방식" })).toBeNull();
    expect(document.activeElement).toBe(toggle);
  });

  it("메뉴 안에서 Esc 를 누르면 메뉴를 닫고 포커스를 토글로 돌려보내며 배치하지 않는다", () => {
    const onPlaceWithRecipe = vi.fn();
    renderPanel({ onPlaceWithRecipe });
    const toggle = screen.getByRole("button", { name: "구매한 의자 배치 방식" });
    fireEvent.click(toggle);
    const first = screen.getByRole("button", { name: "구매한 의자 바닥에 놓기" });
    first.focus();
    fireEvent.keyDown(first, { key: "Escape" });
    expect(screen.queryByRole("group", { name: "배치 방식" })).toBeNull();
    expect(document.activeElement).toBe(toggle);
    expect(onPlaceWithRecipe).not.toHaveBeenCalled();

    fireEvent.click(toggle);
    fireEvent.keyDown(toggle, { key: "Escape" });
    expect(screen.queryByRole("group", { name: "배치 방식" })).toBeNull();
    expect(onPlaceWithRecipe).not.toHaveBeenCalled();
  });

  it("가져오기·복원 같은 다른 작업 중이거나 쓸 수 없는 소재에서는 배치 방식을 막는다", () => {
    const onPlaceWithRecipe = vi.fn();
    const { rerender, props } = renderPanel({ onPlaceWithRecipe });
    expect(screen.getByRole("button", { name: "옛 가져오기 배치 방식" })).toHaveProperty("disabled", true);
    rerender(<StudioBg3dAssetLibraryPanel {...props} onPlaceWithRecipe={onPlaceWithRecipe} isUploading />);
    expect(screen.getByRole("button", { name: "구매한 의자 배치 방식" })).toHaveProperty("disabled", true);
    rerender(<StudioBg3dAssetLibraryPanel {...props} onPlaceWithRecipe={onPlaceWithRecipe} isRestoringScene />);
    expect(screen.getByRole("button", { name: "구매한 의자 배치 방식" })).toHaveProperty("disabled", true);
    // 읽기 전용인 권리 상세는 막지 않는다.
    expect(screen.getByRole("button", { name: "구매한 의자 권리 상세" })).toHaveProperty("disabled", false);
  });

  it("한 번에 한 카드의 한 영역만 펼치고 펼친 카드는 두 칸을 쓴다", () => {
    renderPanel({ onPlaceWithRecipe: vi.fn() });
    const rights = screen.getByRole("button", { name: "구매한 의자 권리 상세" });
    const recipes = screen.getByRole("button", { name: "구매한 의자 배치 방식" });
    fireEvent.click(rights);
    expect(rights.closest("div.relative")?.className).toContain("col-span-2");
    fireEvent.click(recipes);
    expect(rights.getAttribute("aria-expanded")).toBe("false");
    expect(recipes.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "내가 만든 책상 권리 상세" }));
    expect(recipes.getAttribute("aria-expanded")).toBe("false");
    expect(rights.closest("div.relative")?.className).not.toContain("col-span-2");
  });
});

describe("필터를 푸는 버튼이 사라질 때의 포커스", () => {
  it("'권리 필터 해제' 를 누르면 버튼이 사라지므로 포커스를 필터 제목 줄로 옮긴다", () => {
    renderPanel();
    openFilters();
    fireEvent.click(chip("라이선스 종류", "직접 제작"));
    const clear = screen.getByRole("button", { name: "권리 필터 해제" });
    clear.focus();
    fireEvent.click(clear);
    expect(screen.queryByRole("button", { name: "권리 필터 해제" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByText("권리 필터").closest("summary"));
  });

  it("'필터 모두 해제' 를 누르면 버튼이 사라지므로 포커스를 검색칸으로 옮긴다", () => {
    renderPanel();
    openFilters();
    fireEvent.click(chip("라이선스 종류", "직접 제작"));
    fireEvent.click(chip("AI 생성 표기", "AI 생성"));
    const clearAll = within(screen.getByRole("status")).getByRole("button", { name: "필터 모두 해제" });
    clearAll.focus();
    fireEvent.click(clearAll);
    expect(screen.queryByRole("button", { name: "필터 모두 해제" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByLabelText("3D 모델 라이브러리 검색"));
  });
});

describe("고지·안내 문단과 카드 컨트롤의 크기", () => {
  it("고지 문단은 12px 이상이고 가장 옅은 본문색을 쓰지 않으며, 프로젝트 권리 요약과 이어지지 않는다는 안내를 함께 보인다", () => {
    renderPanel();
    openFilters();
    const filterNotice = screen.getByText(/법률 자문이나 권리 인증이 아니에요/u);
    fireEvent.click(screen.getByRole("button", { name: "구매한 의자 권리 상세" }));
    const detailNotice = within(screen.getByRole("region", { name: "구매한 의자 권리 상세" }))
      .getByText(/법률 자문이나 권리 인증이 아니에요/u);
    for (const notice of [filterNotice, detailNotice]) {
      expect(notice.className).toContain("text-xs");
      expect(notice.className).toContain("text-fg-2");
      expect(notice.className).not.toContain("text-fg-3");
      expect(notice.className).not.toMatch(/text-\[0\.\d+rem\]/u);
      expect(notice.textContent).toContain("프로젝트 권리 요약에는 아직 반영되지 않아요");
    }
  });

  it("카드의 권리 상세·배치 방식 버튼은 데스크톱 폭에서도 44px 탭 대상을 줄이지 않는다", () => {
    renderPanel({ onPlaceWithRecipe: vi.fn() });
    for (const name of ["구매한 의자 권리 상세", "구매한 의자 배치 방식"]) {
      const { className } = screen.getByRole("button", { name });
      expect(className).toContain("min-h-11");
      expect(className).not.toMatch(/sm:min-h-/u);
    }
  });

  it("배치 방식 목록은 menu 역할을 쓰지 않는 평범한 버튼 묶음이고 설명 글자는 12px 이상이다", () => {
    renderPanel({ onPlaceWithRecipe: vi.fn() });
    fireEvent.click(screen.getByRole("button", { name: "구매한 의자 배치 방식" }));
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.queryAllByRole("menuitem")).toEqual([]);
    const group = screen.getByRole("group", { name: "배치 방식" });
    expect(group.textContent).toContain("실행 취소로 되돌릴 수 있어요");
    for (const button of within(group).getAllByRole("button")) {
      expect(button.className).not.toMatch(/sm:min-h-/u);
      const description = document.getElementById(button.getAttribute("aria-describedby") ?? "");
      expect(description?.className).toContain("text-xs");
      expect(description?.className).not.toContain("text-fg-3");
    }
    // 벽 방식의 설명은 숨긴 벽을 제외한다는 점을 밝힌다.
    expect(group.textContent).toContain("숨긴 벽은 제외돼요");
  });
});

describe("가져오기 권리 폼의 AI 답은 가져오기를 시작하면 비워진다", () => {
  const pick = (name: string, files = [new File(["glb"], name, { type: "model/gltf-binary" })]) =>
    fireEvent.change(screen.getByLabelText("3D 모델 및 연결 파일 선택"), { target: { files } });
  const header = () => screen.getByText(/AI 표기:/u).textContent ?? "";

  it("머리글에 지금 고른 AI 표기가 보이고, 가져온 뒤에는 이 화면에서 고칠 수 없다는 안내가 있다", () => {
    renderPanel();
    expect(header()).toContain("AI 표기: 미확인");
    fireEvent.click(screen.getByText("이용 권리 기록"));
    fireEvent.click(screen.getByRole("radio", { name: "AI 아님" }));
    expect(header()).toContain("AI 표기: AI 아님");
    fireEvent.click(screen.getByRole("radio", { name: "AI로 만듦" }));
    expect(header()).toContain("AI 표기: AI 생성");
    expect(screen.getByText(/가져온 뒤에는 이 화면에서 고칠 수 없어요/u).textContent).toContain("지금 가져오는 모델에만 적용돼요");
  });

  it("머리글은 AI 학습 이용 답도 함께 보이고, 좁은 폭에서 잘려도 title 로 전체를 읽을 수 있다", () => {
    renderPanel();
    expect(header()).toContain("AI 학습 미확인");
    fireEvent.click(screen.getByText("이용 권리 기록"));
    fireEvent.click(screen.getByRole("radio", { name: "금지" }));
    expect(header()).toContain("AI 표기: 미확인 · AI 학습 금지");
    fireEvent.click(screen.getByRole("radio", { name: "AI 아님" }));
    fireEvent.click(screen.getByRole("radio", { name: "허용" }));
    const text = header();
    expect(text).toContain("AI 표기: AI 아님 · AI 학습 허용");
    expect(screen.getByText(/AI 표기:/u).getAttribute("title")).toBe(text);
  });

  it("A 를 가져온 뒤 B 를 가져올 때 A 의 AI 답이 따라가지 않는다", () => {
    const { props } = renderPanel();
    fireEvent.click(screen.getByText("이용 권리 기록"));
    fireEvent.click(screen.getByRole("radio", { name: "AI로 만듦" }));
    fireEvent.click(screen.getByRole("radio", { name: "금지" }));

    pick("a.glb");
    expect(vi.mocked(props.onFileChange).mock.calls[0]?.[1]).toMatchObject({ aiGenerated: "yes", aiTraining: "prohibited" });
    // 가져오기를 시작하면 폼이 '모름' 으로 돌아오고 머리글도 미확인으로 돌아온다.
    expect((screen.getByRole("radio", { name: "AI로 만듦" }) as HTMLInputElement).checked).toBe(false);
    for (const radio of screen.getAllByRole("radio", { name: "모름" })) expect((radio as HTMLInputElement).checked).toBe(true);
    expect(header()).toContain("AI 표기: 미확인 · AI 학습 미확인");

    pick("b.glb");
    const second = vi.mocked(props.onFileChange).mock.calls[1]?.[1] as Record<string, unknown>;
    expect("aiGenerated" in second).toBe(false);
    expect("aiTraining" in second).toBe(false);
  });

  it("파일을 고르지 않고 대화상자를 닫은 경우(빈 선택)에는 고른 답을 그대로 둔다", () => {
    renderPanel();
    fireEvent.click(screen.getByText("이용 권리 기록"));
    fireEvent.click(screen.getByRole("radio", { name: "AI 아님" }));
    pick("none.glb", []);
    expect((screen.getByRole("radio", { name: "AI 아님" }) as HTMLInputElement).checked).toBe(true);
    expect(header()).toContain("AI 표기: AI 아님");
  });
});

describe("예전 '상업 이용' 배지는 새 권리 요약과 모순되지 않는다", () => {
  const commercialBadges = (text: string) => screen.queryAllByText(text);

  it("권리 기록을 모두 읽으면 새 보기도 허용으로 읽는 소재만 긍정 표시를 한다", () => {
    renderPanel();
    expect(commercialBadges("상업 이용 가능")).toHaveLength(4);
    expect(commercialBadges("상업 이용 확인 필요")).toHaveLength(2);
  });

  it("읽는 중이거나 읽지 못해 가져온 소재가 미확인이면 예전 배지도 중립이다(번들 소재만 긍정)", () => {
    for (const rightsLoadState of ["loading", "error"] as const) {
      cleanup();
      renderPanel({ rightsViews: undefined, rightsLoadState });
      expect(commercialBadges("상업 이용 가능")).toHaveLength(2);
      const neutral = commercialBadges("상업 이용 확인 필요");
      expect(neutral).toHaveLength(4);
      for (const badge of neutral) {
        expect(badge.className).toContain("bg-raised");
        expect(badge.className).not.toContain("text-good");
      }
    }
  });
});

describe("권리 상세의 근거 안내와 사용자 입력 줄", () => {
  it("라이브러리와 저장된 기록이 달라 더 제한적인 쪽을 보일 때 그 사실을 알린다", () => {
    const conflicting = buildStudioBg3dAssetRightsViews(LIBRARY, {
      libraryRightsById: new Map([["bought", BOUGHT]]),
      metadataByHash: new Map([[hash("c"), metadata("c", { status: "unknown" })]]),
    });
    renderPanel({ rightsViews: conflicting });
    expect(document.getElementById("bg3d-model-rights-summary-bought")?.textContent).toBe("권리 미확인 · AI 미확인");
    fireEvent.click(screen.getByRole("button", { name: "구매한 의자 권리 상세" }));
    const region = screen.getByRole("region", { name: "구매한 의자 권리 상세" });
    expect(region.textContent).toContain("서로 달라서 더 제한적인 쪽으로 보여요");
    expect(region.textContent).toContain("원본 라이선스를 확인해 주세요");
  });

  it("제공처와 작성자가 같은 글이어도 중복 키 경고 없이 두 줄을 모두 보인다", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const same = buildStudioBg3dAssetRightsViews(LIBRARY, {
      libraryRightsById: new Map([["bought", BOUGHT]]),
      metadataByHash: new Map([[hash("c"), metadata("c", {
        status: "licensed", commercialUse: true, teamShareAllowed: false, license: "ACON3D 구매 라이선스", provider: "ACON 3D", author: "ACON 3D",
      })]]),
    });
    renderPanel({ rightsViews: same });
    fireEvent.click(screen.getByRole("button", { name: "구매한 의자 권리 상세" }));
    const region = screen.getByRole("region", { name: "구매한 의자 권리 상세" });
    expect(within(region).getAllByText("ACON 3D")).toHaveLength(2);
    expect(error.mock.calls.map((call) => String(call[0])).filter((message) => message.includes("same key"))).toEqual([]);
    error.mockRestore();
  });
});

describe("원탭 상업 안전 필터와 접이식 형식 안내", () => {
  it("권리 필터를 펼치지 않고도 상업 이용 가능만 버튼 한 번으로 허용 모델을 거르고 상세 칩과 동기화한다", () => {
    renderPanel();
    const quickToggle = screen.getByTestId("bg3d-commercial-quick-filter");
    expect(quickToggle.getAttribute("type")).toBe("button");
    expect(quickToggle).toBe(screen.getByRole("button", { name: "상업 이용 가능만" }));
    expect(quickToggle.getAttribute("aria-pressed")).toBe("false");
    expect(quickToggle.getAttribute("aria-controls")).toBe("bg3d-model-library-results");
    expect(quickToggle.className).toContain("min-h-11");
    expect(within(quickToggle).getByText("4개").className).toContain("tabular-nums");

    // 1클릭으로 상업 허용 모델 4개만 남기고 미확인 항목은 숨긴다.
    fireEvent.click(quickToggle);
    expect(quickToggle.getAttribute("aria-pressed")).toBe("true");
    expect(shown()).toBe("표시 4/4개 · 데스크톱 기준");
    expect(screen.queryByRole("button", { name: "출처 모를 소품 장면에 추가" })).toBeNull();
    expect(screen.queryByRole("button", { name: "옛 가져오기 장면에 추가" })).toBeNull();

    // 권리 필터 상세 패널을 열면 상업 사용 '가능' 칩과 활성 개수가 동기화돼 있다.
    openFilters();
    expect(chip("상업 사용", "가능").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("1개 적용 중").className).toContain("tabular-nums");

    // 권리 필터 해제로도 원탭 토글이 함께 풀리고 목록 6개가 복구된다.
    fireEvent.click(screen.getByRole("button", { name: "권리 필터 해제" }));
    expect(quickToggle.getAttribute("aria-pressed")).toBe("false");
    expect(shown()).toBe("표시 6/6개 · 데스크톱 기준");

    // 다시 켜고 한 번 더 누르면 원탭 토글만으로 해제된다.
    fireEvent.click(quickToggle);
    expect(quickToggle.getAttribute("aria-pressed")).toBe("true");
    expect(shown()).toBe("표시 4/4개 · 데스크톱 기준");
    fireEvent.click(quickToggle);
    expect(quickToggle.getAttribute("aria-pressed")).toBe("false");
    expect(shown()).toBe("표시 6/6개 · 데스크톱 기준");
  });

  it("상업 이용 가능만은 미확인과 혼합 선택을 허용하지 않고 다른 권리 그룹은 유지한다", () => {
    renderPanel();
    openFilters();
    const quickToggle = screen.getByTestId("bg3d-commercial-quick-filter");
    fireEvent.click(chip("출처 종류", "내가 가져옴"));
    fireEvent.click(chip("상업 사용", "미확인"));
    expect(shown()).toBe("표시 2/2개 · 데스크톱 기준");
    expect(quickToggle.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(quickToggle);
    expect(quickToggle.getAttribute("aria-pressed")).toBe("true");
    expect(chip("상업 사용", "가능").getAttribute("aria-pressed")).toBe("true");
    expect(chip("상업 사용", "미확인").getAttribute("aria-pressed")).toBe("false");
    expect(chip("출처 종류", "내가 가져옴").getAttribute("aria-pressed")).toBe("true");
    expect(shown()).toBe("표시 2/2개 · 데스크톱 기준");
    expect(screen.queryByRole("button", { name: "출처 모를 소품 장면에 추가" })).toBeNull();
    expect(screen.queryByRole("button", { name: "옛 가져오기 장면에 추가" })).toBeNull();

    // 상세 칩에서는 여전히 한 그룹 안의 OR 선택을 지원하지만 원탭 상태는 꺼진다.
    fireEvent.click(chip("상업 사용", "미확인"));
    expect(shown()).toBe("표시 4/4개 · 데스크톱 기준");
    expect(quickToggle.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(quickToggle);
    expect(shown()).toBe("표시 2/2개 · 데스크톱 기준");
    expect(quickToggle.getAttribute("aria-pressed")).toBe("true");
    expect(chip("상업 사용", "미확인").getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(quickToggle);
    expect(quickToggle.getAttribute("aria-pressed")).toBe("false");
    expect(shown()).toBe("표시 4/4개 · 데스크톱 기준");
    expect(chip("출처 종류", "내가 가져옴").getAttribute("aria-pressed")).toBe("true");
  });

  it("기술 설명 문단을 닫힌 접이식 안내로 정리하고 원문·중첩 없음·안쪽 선·tabular-nums를 유지한다", () => {
    const { container } = renderPanel();
    expect(container.querySelectorAll("details details")).toHaveLength(0);

    const formatSummary = screen.getByText("지원 형식 · 로컬 변환 기준").closest("summary");
    const formatDetails = formatSummary?.closest("details");
    expect(formatDetails instanceof HTMLDetailsElement && formatDetails.open).toBe(false);
    expect(formatDetails?.className).toContain("group/bg3d-format-guide");
    expect(formatSummary?.className).toContain("min-h-11");
    const formatChevron = formatSummary?.querySelector("svg");
    expect(formatChevron?.getAttribute("class")).toContain("group-open/bg3d-format-guide:rotate-180");
    expect(formatChevron?.getAttribute("class")).toContain("motion-reduce:transition-none");

    const bodyText = document.body.textContent ?? "";
    expect(bodyText).toContain("DAE·OBJ를 포함해 GLB, glTF, FBX, STL, PLY, 3DS를 지원해요.");
    expect(bodyText).toContain("SKP(.skp) 파일도 브라우저 안에서 GLB로 변환해 가져오며");
    expect(bodyText).toContain("원본 FBX·OBJ를 확장자만 바꾸는 기능이 아니라");

    const rightsDetails = screen.getByText("이용 권리 기록").closest("details");
    expect(rightsDetails?.className).toContain("group/bg3d-rights");
    const rightsChevron = rightsDetails?.querySelector("summary svg:last-of-type");
    expect(rightsChevron?.getAttribute("class")).toContain("group-open/bg3d-rights:rotate-180");
    expect(rightsChevron?.getAttribute("class")).toContain("motion-reduce:transition-none");

    for (const checkboxLabel of ["상업 작품에 사용할 수 있음", "작품에 출처 표기가 필요함"]) {
      const row = screen.getByLabelText(checkboxLabel).closest("label");
      expect(row?.className).toContain("min-h-11");
      expect(row?.className).toContain("bg-panel/80");
      expect(row?.className).not.toContain("border-line");
    }

    const filterDetails = screen.getByText("권리 필터").closest("details");
    expect(filterDetails?.className).toContain("group/bg3d-rights-filter");
    const filterChevron = filterDetails?.querySelector("summary svg:last-of-type");
    expect(filterChevron?.getAttribute("class")).toContain("group-open/bg3d-rights-filter:rotate-180");
    expect(filterChevron?.getAttribute("class")).toContain("motion-reduce:transition-none");

    expect(screen.getByText(/^표시 \d+\/\d+개/u).className).toContain("tabular-nums");

    const preview = container.querySelector(".aspect-square");
    expect(preview?.className).toContain("outline-1");
    expect(preview?.className).toContain("-outline-offset-1");
    expect(preview?.className).toContain("outline-black/10");
    expect(preview?.className).toContain("dark:outline-white/10");
    expect(preview?.className).toContain("[[data-theme=light]_&]:outline-black/10");
    expect(preview?.className).toContain("[[data-theme=dark]_&]:outline-white/10");
  });
});
