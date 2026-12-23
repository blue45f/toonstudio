// @vitest-environment jsdom

import { createHash } from "node:crypto";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MARKET_KINDS } from "../models/market-kind";
import { DEFAULT_MANIFEST_BUILDER_ORIGINAL_2D_ID } from "../models/market-multi-kind-manifest";

import { MarketMultiKindManifestBuilder } from "./MarketMultiKindManifestBuilder";

import {
  CreatorMarketplaceResourceManifestSchema,
  canonicalizeCreatorMarketplaceJson,
} from "@/shared/lib/creator-marketplace-resource-contract";

afterEach(cleanup);

describe("MarketMultiKindManifestBuilder", () => {
  it("내장 참조 manifest의 해시를 서버 게시 계약의 정규 JSON과 일치시킨다", () => {
    const onApply = vi.fn();
    render(
      <MemoryRouter>
        <MarketMultiKindManifestBuilder onApplyManifest={onApply} />
      </MemoryRouter>,
    );

    const builtinKinds = MARKET_KINDS.filter((meta) =>
      meta.kind === "asset" || meta.kind === "3d-preset" || meta.kind === "3d-asset",
    );
    for (const meta of builtinKinds) {
      fireEvent.click(screen.getByRole("button", { name: meta.label }));
      fireEvent.change(screen.getByLabelText("전달 모드"), {
        target: { value: "builtin-ref" },
      });
      fireEvent.click(screen.getByRole("button", { name: "공개 Manifest JSON에 반영" }));
    }

    expect(onApply).toHaveBeenCalledTimes(3);
    for (const [json] of onApply.mock.calls as [string, string][]) {
      const manifest = CreatorMarketplaceResourceManifestSchema.parse(JSON.parse(json));
      const delivery = manifest.entries[0].delivery;
      expect(delivery.mode).toBe("builtin-ref");
      if (delivery.mode !== "builtin-ref") throw new Error("내장 참조 전달이 필요합니다.");
      const canonicalContent = canonicalizeCreatorMarketplaceJson({
        mode: "builtin-ref",
        runtimeRef: delivery.runtimeRef,
      });
      expect(delivery.sha256).toBe(createHash("sha256").update(canonicalContent).digest("hex"));
    }
  });

  it("builds contract-valid public manifests across all 7 marketplace resource kinds and opens quality/recipe panels", () => {
    const onApply = vi.fn();
    render(
      <MemoryRouter>
        <MarketMultiKindManifestBuilder onApplyManifest={onApply} />
      </MemoryRouter>,
    );

    for (const meta of MARKET_KINDS) {
      fireEvent.click(screen.getByRole("button", { name: meta.label }));
      fireEvent.click(screen.getByRole("button", { name: "공개 Manifest JSON에 반영" }));
    }

    expect(onApply).toHaveBeenCalledTimes(7);
    for (const [json] of onApply.mock.calls as [string, string][]) {
      const parsed = CreatorMarketplaceResourceManifestSchema.safeParse(JSON.parse(json));
      expect(parsed.success).toBe(true);
    }

    fireEvent.click(screen.getByRole("button", { name: "브러시" }));
    const stabilization = screen.getByLabelText("손떨림 보정 기본값") as HTMLInputElement;
    fireEvent.change(stabilization, { target: { value: "0" } });
    expect(stabilization.value).toBe("0");
    fireEvent.click(screen.getByRole("button", { name: "품질 시나리오·레시피 열기" }));
    expect(screen.getByTestId("market-asset-quality-matrix")).toBeTruthy();
    expect(screen.getByTestId("market-brush-recipe-lab")).toBeTruthy();
  });

  it("uses toonstudio-standard by default, deduplicates standard license options, and hides both standard licenses for permissive origin", () => {
    render(
      <MemoryRouter>
        <MarketMultiKindManifestBuilder onApplyManifest={vi.fn()} />
      </MemoryRouter>,
    );

    const licenseSelect = screen.getByLabelText("빌더 사용권") as HTMLSelectElement;
    expect(licenseSelect.value).toBe("toonstudio-standard");
    const originalOptionValues = Array.from(licenseSelect.options).map((opt) => opt.value);
    expect(originalOptionValues).toContain("toonstudio-standard");
    expect(originalOptionValues).not.toContain("toonspectrum-standard");
    expect(
      Array.from(licenseSelect.options).filter((opt) => opt.textContent === "ToonStudio 표준 사용권"),
    ).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: "외부 허용 출처" }));
    expect(licenseSelect.value).toBe("cc0-1.0");
    const permissiveOptionValues = Array.from(licenseSelect.options).map((opt) => opt.value);
    expect(permissiveOptionValues).not.toContain("toonstudio-standard");
    expect(permissiveOptionValues).not.toContain("toonspectrum-standard");
  });

  it("emits Studio-verified references for asset, 3d-preset, and 3d-asset with CC0 provenance auto-sync", () => {
    const onApply = vi.fn();
    render(
      <MemoryRouter>
        <MarketMultiKindManifestBuilder onApplyManifest={onApply} />
      </MemoryRouter>,
    );

    const labelFor = (kind: string) => MARKET_KINDS.find((meta) => meta.kind === kind)!.label;

    // 1. 2D asset (original verified asset)
    fireEvent.click(screen.getByRole("button", { name: labelFor("asset") }));
    fireEvent.click(screen.getByRole("button", { name: "공개 Manifest JSON에 반영" }));

    // 2. 3D preset (verified procedural starter kit)
    fireEvent.click(screen.getByRole("button", { name: labelFor("3d-preset") }));
    fireEvent.click(screen.getByRole("button", { name: "공개 Manifest JSON에 반영" }));

    // 3. 3D asset (auto-switches to permissive CC0 verified 3D model + builtin-ref)
    fireEvent.click(screen.getByRole("button", { name: labelFor("3d-asset") }));
    fireEvent.click(screen.getByRole("button", { name: "공개 Manifest JSON에 반영" }));

    expect(onApply).toHaveBeenCalledTimes(3);
    const [assetManifest, presetManifest, modelManifest] = (onApply.mock.calls as [string, string][]).map(
      ([raw]) => CreatorMarketplaceResourceManifestSchema.parse(JSON.parse(raw)),
    );

    expect(assetManifest.kind).toBe("asset");
    expect(assetManifest.entries[0]?.delivery.mode).toBe("procedural-recipe");
    if (assetManifest.entries[0]?.delivery.mode === "procedural-recipe") {
      expect(assetManifest.entries[0].delivery.payload.definition.recipeId).toBe(
        DEFAULT_MANIFEST_BUILDER_ORIGINAL_2D_ID,
      );
    }

    expect(presetManifest.kind).toBe("3d-preset");
    if (presetManifest.entries[0]?.delivery.mode === "procedural-recipe") {
      expect(presetManifest.entries[0].delivery.payload.definition.recipeId).toBe(
        "toonstudio-bg3d-procedural-starter-v1",
      );
    }

    expect(modelManifest.kind).toBe("3d-asset");
    expect(modelManifest.license).toBe("cc0-1.0");
    expect(modelManifest.provenance.origin).toBe("permissive");
    expect(modelManifest.entries[0]?.delivery.mode).toBe("builtin-ref");
    if (modelManifest.entries[0]?.delivery.mode === "builtin-ref") {
      expect(modelManifest.entries[0].delivery.runtimeRef).toMatch(/^studio-3d-asset:cc0\//u);
    }
  });
});
