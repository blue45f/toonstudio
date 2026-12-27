// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MarketplaceAuthoringWorkshop } from "./MarketplaceAuthoringWorkshop";
import { parseAuthoritativeMarketManifest } from "../models/market-authority";

import { persistSession } from "@/domains/auth/public/session/auth-session-state";
import {
  CREATOR_MARKETPLACE_AUTHORING_HANDOFF_KEY,
  CREATOR_MARKETPLACE_AUTHORING_STORAGE_KEY,
  authoringDraftStorageKey,
  createCreatorMarketplaceAuthoringDraft,
  createCreatorMarketplaceDraftFromBrushStudio,
  loadCreatorMarketplaceAuthoringDraft,
  saveCreatorMarketplaceAuthoringDraft,
  serializeCreatorMarketplaceAuthoringDraft,
} from "@/shared/lib/creator-marketplace-authoring-workshop";


describe("MarketplaceAuthoringWorkshop", () => {
  beforeEach(() => {
    persistSession(null);
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  afterEach(() => {
    cleanup();
    persistSession(null);
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it("restores a Brush Studio handoff without dropping native programs", () => {
    const draft = createCreatorMarketplaceDraftFromBrushStudio({
      name: "Pencil and glow",
      enginePrograms: [
        { id: "pencil", kind: "dry-media", grain: { scale: 0.5 } },
        { id: "glow", kind: "glow", opacity: 0.4 },
      ],
    });
    window.sessionStorage.setItem(
      CREATOR_MARKETPLACE_AUTHORING_HANDOFF_KEY,
      serializeCreatorMarketplaceAuthoringDraft(draft),
    );

    render(<MarketplaceAuthoringWorkshop />);

    const title = screen.getByTestId("market-authoring-title");
    expect(title).toBeInstanceOf(HTMLInputElement);
    expect((title as HTMLInputElement).value).toBe("Pencil and glow");
    fireEvent.click(screen.getByRole("tab", { name: /엔진·구성/u }));
    const list = screen.getByTestId("market-authoring-engine-list");
    expect(within(list).getAllByText("Studio 원본 보존")).toHaveLength(2);
  });

  it("adds and reorders multiple brush engine passes", () => {
    render(<MarketplaceAuthoringWorkshop />);
    fireEvent.click(screen.getByRole("tab", { name: /엔진·구성/u }));

    const add = screen.getByTestId("market-authoring-add-engine");
    const select = screen.getByLabelText("추가할 엔진");
    fireEvent.change(select, { target: { value: "watercolor-diffusion" } });
    fireEvent.click(add);
    fireEvent.change(select, { target: { value: "glow" } });
    fireEvent.click(add);

    const list = screen.getByTestId("market-authoring-engine-list");
    expect(within(list).getByText("수채 확산")).toBeTruthy();
    expect(within(list).getByText("글로우")).toBeTruthy();
    expect(within(list).getAllByRole("button", { name: "위로 이동" }).length).toBeGreaterThan(1);
  });

  it("shares the lifecycle with 3D assets while switching technical fields", () => {
    render(<MarketplaceAuthoringWorkshop />);
    fireEvent.click(screen.getByRole("button", { name: "3D 소재" }));
    fireEvent.click(screen.getByRole("tab", { name: /엔진·구성/u }));

    expect(screen.getByLabelText("polygonCount")).toBeTruthy();
    expect(screen.getByLabelText("lodCount")).toBeTruthy();
    expect(screen.queryByTestId("market-authoring-add-engine")).toBeNull();
  });

  it("keeps publish handoff disabled until blocking rights errors are resolved", () => {
    render(<MarketplaceAuthoringWorkshop />);
    const apply = screen.getByTestId("market-authoring-apply");
    expect(apply).toBeInstanceOf(HTMLButtonElement);
    expect((apply as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(screen.getByTestId("market-authoring-title"), {
      target: { value: "Production ink" },
    });
    fireEvent.click(screen.getByRole("tab", { name: /미리보기/u }));
    fireEvent.click(screen.getByRole("button", { name: /stroke-sheet/u }));
    fireEvent.click(screen.getByRole("tab", { name: /권리/u }));
    const confirmations = screen.getAllByRole("checkbox");
    for (const checkbox of confirmations.slice(-2)) fireEvent.click(checkbox);

    fireEvent.click(screen.getByRole("tab", { name: /검수·배포/u }));
    const errorMessages = within(screen.getByTestId("market-authoring-diagnostics"))
      .queryAllByText(/필요합니다|없습니다|아닙니다/u);
    expect(errorMessages.map((node) => node.textContent).join(" ")).not.toContain("원본 제작 권리");
  });

  it("hands off a valid workshop manifest directly to onApplyToServerPublish", () => {
    const onApplyToServerPublish = vi.fn();
    const base = createCreatorMarketplaceAuthoringDraft("brush");
    window.localStorage.setItem(
      CREATOR_MARKETPLACE_AUTHORING_STORAGE_KEY,
      JSON.stringify({
        ...base,
        title: "라운드트립 펜",
        technical: { qualityScenarios: ["brush-fast-slow", "brush-pressure", "brush-crossing"] },
        rights: { ...base.rights, originalWorkAttested: true, previewRightsAttested: true },
      }),
    );

    render(<MarketplaceAuthoringWorkshop onApplyToServerPublish={onApplyToServerPublish} />);
    const apply = screen.getByTestId("market-authoring-apply") as HTMLButtonElement;
    expect(apply.disabled).toBe(false);
    fireEvent.click(apply);

    expect(onApplyToServerPublish).toHaveBeenCalledTimes(1);
    const [manifestJson, fileName] = onApplyToServerPublish.mock.calls[0] as [string, string];
    expect(fileName).toBe("라운드트립-펜.toonmarket.json");
    expect(parseAuthoritativeMarketManifest(manifestJson).state).toBe("valid");
    expect(screen.getByText("공개 명세서로 변환해 서버 게시 화면으로 넘겼어요.")).toBeTruthy();
  });

  it("lets a creator complete required quality scenarios in the preview tab without localStorage seeding", () => {
    const onApplyToServerPublish = vi.fn();
    render(<MarketplaceAuthoringWorkshop onApplyToServerPublish={onApplyToServerPublish} />);

    const apply = screen.getByTestId("market-authoring-apply") as HTMLButtonElement;
    expect(apply.disabled).toBe(true);

    fireEvent.change(screen.getByTestId("market-authoring-title"), {
      target: { value: "현장 테스트 잉크펜" },
    });
    fireEvent.click(screen.getByRole("tab", { name: /미리보기/u }));
    fireEvent.click(screen.getByRole("button", { name: /stroke-sheet/u }));
    const matrix = screen.getByTestId("market-asset-quality-matrix");
    fireEvent.click(within(matrix).getByRole("button", { name: /빠른·느린 선/u }));
    fireEvent.click(within(matrix).getByRole("button", { name: /필압 전 구간/u }));
    fireEvent.click(within(matrix).getByRole("button", { name: /교차·급코너/u }));

    fireEvent.click(screen.getByRole("tab", { name: /권리/u }));
    const confirmations = screen.getAllByRole("checkbox");
    for (const checkbox of confirmations.slice(-2)) fireEvent.click(checkbox);

    expect(apply.disabled).toBe(false);
    fireEvent.click(apply);
    expect(onApplyToServerPublish).toHaveBeenCalledTimes(1);
    const [manifestJson] = onApplyToServerPublish.mock.calls[0] as [string, string];
    expect(parseAuthoritativeMarketManifest(manifestJson).state).toBe("valid");
  });

  it("renders plain Korean workshop eyebrow, rights toggle labels, and diagnostic badges", () => {
    render(<MarketplaceAuthoringWorkshop />);
    expect(screen.getByText("소재 제작 워크숍")).toBeTruthy();
    expect(screen.queryByText("Creator publishing workshop")).toBeNull();

    fireEvent.click(screen.getByRole("tab", { name: /권리/u }));
    expect(screen.getByLabelText("상업적 사용 허용")).toBeTruthy();
    expect(screen.getByLabelText("재배포 허용")).toBeTruthy();
    expect(screen.getByLabelText("AI 학습 허용")).toBeTruthy();
    expect(screen.getByLabelText("제3자 콘텐츠 포함")).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: /검수·배포/u }));
    const diagnostics = screen.getByTestId("market-authoring-diagnostics");
    expect(diagnostics.textContent).toContain("오류 · 제작 원본");
    expect(diagnostics.textContent).not.toContain("error · source");
  });

  it("populates default recipeIds and licenses on 3D and material tabs and publishes valid manifests", () => {
    const onApplyToServerPublish = vi.fn();
    render(<MarketplaceAuthoringWorkshop onApplyToServerPublish={onApplyToServerPublish} />);

    fireEvent.click(screen.getByRole("button", { name: "3D 소재" }));
    fireEvent.change(screen.getByTestId("market-authoring-title"), {
      target: { value: "거리 가로등 3D" },
    });
    fireEvent.click(screen.getByRole("tab", { name: /엔진·구성/u }));
    expect((screen.getByLabelText("연결 Studio 레시피 ID") as HTMLInputElement).value).toBe("polyhaven-street-lamp-02");

    fireEvent.click(screen.getByRole("tab", { name: /미리보기/u }));
    const matrix = screen.getByTestId("market-asset-quality-matrix");
    fireEvent.click(within(matrix).getByRole("button", { name: /단위·실제 스케일/u }));
    fireEvent.click(within(matrix).getByRole("button", { name: /재질·텍스처/u }));
    fireEvent.click(within(matrix).getByRole("button", { name: /LOD·폴리곤/u }));

    fireEvent.click(screen.getByRole("tab", { name: /권리/u }));
    expect((screen.getByLabelText("라이선스") as HTMLSelectElement).value).toBe("cc0-1.0");
    const confirmations = screen.getAllByRole("checkbox");
    for (const checkbox of confirmations.slice(-2)) fireEvent.click(checkbox);

    fireEvent.click(screen.getByTestId("market-authoring-apply"));
    expect(onApplyToServerPublish).toHaveBeenCalledTimes(1);
    const [manifestJson] = onApplyToServerPublish.mock.calls[0] as [string, string];
    const parsed = parseAuthoritativeMarketManifest(manifestJson);
    expect(parsed.state).toBe("valid");
    if (parsed.state === "valid") {
      expect(parsed.manifest.kind).toBe("3d-asset");
      expect(parsed.manifest.license).toBe("cc0-1.0");
    }

    fireEvent.click(screen.getByRole("button", { name: "복합 소재" }));
    fireEvent.click(screen.getByRole("tab", { name: /엔진·구성/u }));
    expect((screen.getByLabelText("연결 Studio 레시피 ID") as HTMLInputElement).value).toBe("original-adjustable-desk-lamp");
  });

  it("prevents recipeId cross-contamination and auto-CC0 lock-in across kind switches", () => {
    render(<MarketplaceAuthoringWorkshop />);

    // brush -> 3d -> brush must revert auto-applied cc0-1.0 back to free (redistribution: false)
    fireEvent.click(screen.getByRole("button", { name: "3D 소재" }));
    fireEvent.click(screen.getByRole("tab", { name: /권리/u }));
    expect((screen.getByLabelText("라이선스") as HTMLSelectElement).value).toBe("cc0-1.0");

    fireEvent.click(screen.getByRole("button", { name: "브러시" }));
    fireEvent.click(screen.getByRole("tab", { name: /권리/u }));
    expect((screen.getByLabelText("라이선스") as HTMLSelectElement).value).toBe("free");
    expect((screen.getByLabelText("재배포 허용") as HTMLInputElement).checked).toBe(false);

    // 3d -> brush -> material must not retain polyhaven-street-lamp-02
    fireEvent.click(screen.getByRole("button", { name: "3D 소재" }));
    fireEvent.click(screen.getByRole("button", { name: "브러시" }));
    fireEvent.click(screen.getByRole("button", { name: "복합 소재" }));
    fireEvent.click(screen.getByRole("tab", { name: /엔진·구성/u }));
    expect((screen.getByLabelText("연결 Studio 레시피 ID") as HTMLInputElement).value).toBe("original-adjustable-desk-lamp");

    // pose -> brush -> 3d must restore polyhaven-street-lamp-02
    fireEvent.click(screen.getByRole("button", { name: "포즈" }));
    fireEvent.click(screen.getByRole("button", { name: "브러시" }));
    fireEvent.click(screen.getByRole("button", { name: "3D 소재" }));
    fireEvent.click(screen.getByRole("tab", { name: /엔진·구성/u }));
    expect((screen.getByLabelText("연결 Studio 레시피 ID") as HTMLInputElement).value).toBe("polyhaven-street-lamp-02");
  });

  it("exposes all canonical license options, auto-syncs permissions, and provides WCAG labels", () => {
    render(<MarketplaceAuthoringWorkshop />);

    expect(screen.getByLabelText("원본 소재 또는 초안 파일 불러오기")).toBe(
      screen.getByTestId("market-authoring-source-file"),
    );

    fireEvent.click(screen.getByRole("tab", { name: /엔진·구성/u }));
    fireEvent.click(screen.getByRole("button", { name: "세부 설정" }));
    expect(screen.getAllByLabelText("입력 채널").length).toBeGreaterThan(0);
    expect(screen.getAllByLabelText("매핑 대상").length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("tab", { name: /권리/u }));
    const licenseSelect = screen.getByLabelText("라이선스") as HTMLSelectElement;
    const optionValues = Array.from(licenseSelect.options).map((option) => option.value);
    expect(optionValues).toEqual([
      "free",
      "commercial",
      "toonstudio-standard",
      "cc0-1.0",
      "cc-by-4.0",
      "cc-by-nc-4.0",
      "personal",
      "custom",
    ]);

    fireEvent.change(licenseSelect, { target: { value: "cc-by-nc-4.0" } });
    expect((screen.getByLabelText("상업적 사용 허용") as HTMLInputElement).checked).toBe(false);
    expect((screen.getByLabelText("재배포 허용") as HTMLInputElement).checked).toBe(true);
    expect(screen.getByLabelText("출처·저작자 표기")).toBeTruthy();

    fireEvent.change(licenseSelect, { target: { value: "cc-by-4.0" } });
    expect((screen.getByLabelText("상업적 사용 허용") as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText("재배포 허용") as HTMLInputElement).checked).toBe(true);
    expect(screen.getByLabelText("출처·저작자 표기")).toBeTruthy();

    fireEvent.change(licenseSelect, { target: { value: "toonstudio-standard" } });
    expect((screen.getByLabelText("상업적 사용 허용") as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText("재배포 허용") as HTMLInputElement).checked).toBe(false);
    expect(screen.queryByLabelText("출처·저작자 표기")).toBeNull();
  });

  it("includes intent=edit-market-brush when launching Brush Studio from the workshop", () => {
    const assign = vi.fn();
    const originalLocation = window.location;
    Object.defineProperty(window, "location", {
      configurable: true,
      value: {
        ...originalLocation,
        pathname: "/market/publish",
        search: "?tab=workshop",
        assign,
      },
    });
    try {
      render(<MarketplaceAuthoringWorkshop />);
      fireEvent.click(screen.getByRole("button", { name: /Brush Studio 열기/u }));
      expect(assign).toHaveBeenCalledTimes(1);
      const url = new URL(assign.mock.calls[0]?.[0] as string, "https://example.test");
      expect(url.pathname).toBe("/studio");
      expect(url.searchParams.get("workspace")).toBe("brush-studio");
      expect(url.searchParams.get("marketAuthoring")).toBeTruthy();
      expect(url.searchParams.get("returnTo")).toBe("/market/publish?tab=workshop");
      expect(url.searchParams.get("intent")).toBe("edit-market-brush");
    } finally {
      Object.defineProperty(window, "location", {
        configurable: true,
        value: originalLocation,
      });
    }
  });

  it("isolates workshop drafts by ownerKey and offers explicit guest-draft import upon login", () => {
    const guestDraft = {
      ...createCreatorMarketplaceAuthoringDraft("brush"),
      title: "게스트 작업 중이던 G펜",
    };
    saveCreatorMarketplaceAuthoringDraft(guestDraft, "guest");
    persistSession({
      user: { id: "creator-owner-1", name: "작가", email: "c@example.com", image: null, role: "user" },
      token: null,
    });

    render(<MarketplaceAuthoringWorkshop />);
    // 로그인 계정에 자동 병합하지 않고 빈 초안과 명시적 가져오기 배너를 보여준다.
    expect((screen.getByTestId("market-authoring-title") as HTMLInputElement).value).toBe("");
    const banner = screen.getByTestId("market-guest-workshop-import-banner");
    fireEvent.click(within(banner).getByRole("button", { name: "내 워크숍으로 가져오기" }));

    expect((screen.getByTestId("market-authoring-title") as HTMLInputElement).value).toBe("게스트 작업 중이던 G펜");
    expect(screen.queryByTestId("market-guest-workshop-import-banner")).toBeNull();
    expect(window.localStorage.getItem(authoringDraftStorageKey("guest"))).toBeNull();
    expect(window.localStorage.getItem(authoringDraftStorageKey("creator-owner-1"))).toContain("게스트 작업 중이던 G펜");
  });

  it("preserves a Studio handoff draft when session hydrates from guest to userId", () => {
    saveCreatorMarketplaceAuthoringDraft(
      { ...createCreatorMarketplaceAuthoringDraft("brush"), title: "이전 계정 초안" },
      "creator-hydrated-1",
    );
    const handoffDraft = createCreatorMarketplaceDraftFromBrushStudio({
      name: "스튜디오 4B 잉크",
      enginePrograms: [
        { id: "pencil", kind: "dry-media", grain: { scale: 0.4 } },
        { id: "glow", kind: "glow", opacity: 0.35 },
      ],
    });
    window.sessionStorage.setItem(
      CREATOR_MARKETPLACE_AUTHORING_HANDOFF_KEY,
      serializeCreatorMarketplaceAuthoringDraft(handoffDraft),
    );

    render(<MarketplaceAuthoringWorkshop />);
    expect((screen.getByTestId("market-authoring-title") as HTMLInputElement).value).toBe("스튜디오 4B 잉크");

    act(() => {
      persistSession({
        user: { id: "creator-hydrated-1", name: "작가", email: "h@example.com", image: null, role: "user" },
        token: null,
      });
    });

    expect((screen.getByTestId("market-authoring-title") as HTMLInputElement).value).toBe("스튜디오 4B 잉크");
    expect(loadCreatorMarketplaceAuthoringDraft("creator-hydrated-1")?.title).toBe("스튜디오 4B 잉크");
    fireEvent.click(screen.getByRole("tab", { name: /엔진·구성/u }));
    expect(within(screen.getByTestId("market-authoring-engine-list")).getAllByText("Studio 원본 보존")).toHaveLength(2);

    // 이후 로그아웃 시에는 계정 간 격리를 유지해 로그인 계정의 초안을 게스트로 흘리지 않는다.
    act(() => {
      persistSession(null);
    });
    fireEvent.click(screen.getByRole("tab", { name: /제작 원본/u }));
    expect((screen.getByTestId("market-authoring-title") as HTMLInputElement).value).toBe("");
  });

  it("disables both package download and apply buttons while blocking diagnostics remain", () => {
    const onApplyToServerPublish = vi.fn();
    const base = createCreatorMarketplaceAuthoringDraft("brush");
    window.localStorage.setItem(
      CREATOR_MARKETPLACE_AUTHORING_STORAGE_KEY,
      JSON.stringify({
        ...base,
        title: "차단 진단 테스트 펜",
        technical: { qualityScenarios: ["brush-fast-slow", "brush-pressure", "brush-crossing"] },
        rights: { ...base.rights, originalWorkAttested: true, previewRightsAttested: true },
        brush: {
          ...base.brush,
          engineNodes: base.brush.engineNodes.map((node) => ({ ...node, enabled: false })),
        },
      }),
    );

    render(<MarketplaceAuthoringWorkshop onApplyToServerPublish={onApplyToServerPublish} />);
    const download = screen.getByRole("button", { name: "패키지 내려받기" }) as HTMLButtonElement;
    const apply = screen.getByTestId("market-authoring-apply") as HTMLButtonElement;
    expect(download.disabled).toBe(true);
    expect(apply.disabled).toBe(true);
  });
});
