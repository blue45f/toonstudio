import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { buildCanonicalBrushSnapshotFromMarketInput } from "./market-canonical-payload";
import {
  authoritativeMarketCacheKey,
  authoringUpdateResourceId,
  marketAuthorityErrorMessage,
  parseAuthoritativeMarketManifest,
} from "./market-authority";

import { canonicalizeCreatorMarketplaceJson } from "@/shared/lib/creator-marketplace-resource-contract";

const VALID_MANIFEST = {
  schemaVersion: 1,
  packageId: "community/template/authority-test",
  name: "권한 경계 템플릿",
  description: "서버 게시 검증 테스트",
  releaseNotes: "첫 공개",
  kind: "template",
  resourceVersion: "1.0.0",
  minimumStudioVersion: "1.0.0",
  tags: ["테스트"],
  license: "cc0-1.0",
  attributionText: "",
  containsAi: false,
  rightsConfirmed: true,
  provenance: { origin: "original", authoredByPublisher: true },
  compatibility: { engines: ["canvas2d"] },
  entries: [
    {
      id: "template/authority-test",
      kind: "template",
      name: "권한 경계 템플릿",
      delivery: {
        mode: "builtin-ref",
        runtimeRef: "studio-scene-template:authority-test",
        byteSize: 0,
        sha256: "0".repeat(64),
      },
    },
  ],
} as const;

const BRUSH_AUTHORING_ENVELOPE = {
  format: "toonstudio.creator-marketplace-authoring",
  schemaVersion: 2,
  resource: {
    draftId: "draft-brush-authority-test",
    kind: "brush",
    title: "한글 잉크 브러시",
    summary: "빠른 선과 필압 선화를 위한 브러시",
    description: "Brush Studio 원본 엔진 프로그램을 보존한 테스트 저작 초안입니다.",
    tags: ["선화", "잉크", "필압"],
  },
  source: {
    mode: "brush-studio",
    name: "한글 잉크 브러시",
    studioSnapshot: {
      presetId: "brush-studio-authority-test",
      renderer: "perfect-freehand",
      settings: { size: 12, opacity: 1 },
    },
  },
  brush: {
    deterministicSeed: 1207,
    presetFamily: "inking",
    intendedUse: ["inking"],
    engineNodes: [{ id: "engine-1", engine: "solid-path", enabled: true }],
    enginePrograms: [{ id: "native-program-1", backend: "canvas2d" }],
    studioSnapshot: {
      presetId: "brush-studio-authority-test",
      renderer: "perfect-freehand",
      settings: { size: 12, opacity: 1 },
    },
  },
  technical: {
    qualityScenarios: ["brush-fast-slow", "brush-pressure", "brush-crossing"],
    containsAi: false,
  },
  compatibility: {
    canvas2d: true,
    webgl2: true,
    webgpu: false,
    minAppVersion: "1.0.0",
  },
  media: [{
    id: "media-1",
    kind: "stroke-sheet",
    name: "필압 스트로크",
    alt: "빠른 선과 느린 필압 선 비교",
  }],
  bundle: [],
  release: {
    mode: "new",
    version: "1.2.0",
    changelog: "Brush Studio handoff 공개",
    migrationNotes: "",
    breaking: false,
  },
  rights: {
    license: "toonspectrum-standard",
    commercialUse: true,
    redistribution: false,
    aiTrainingAllowed: false,
    containsThirdPartyContent: false,
    thirdPartyAttribution: "",
    originalWorkAttested: true,
    previewRightsAttested: true,
  },
  reviewNotes: "",
} as const;

describe("market authority", () => {
  it("requires a complete server-publishable manifest", () => {
    expect(parseAuthoritativeMarketManifest(" ").state).toBe("empty");
    expect(parseAuthoritativeMarketManifest("{ invalid").state).toBe("invalid");
    expect(parseAuthoritativeMarketManifest(JSON.stringify({
      ...VALID_MANIFEST,
      rightsConfirmed: false,
    })).state).toBe("invalid");

    const parsed = parseAuthoritativeMarketManifest(JSON.stringify(VALID_MANIFEST));
    expect(parsed.state).toBe("valid");
    if (parsed.state === "valid") {
      expect(parsed.manifest.packageId).toBe(VALID_MANIFEST.packageId);
      expect(parsed.manifest.resourceVersion).toBe("1.0.0");
    }
  });

  it("converts a Brush Studio authoring envelope into a strict publish manifest", () => {
    const parsed = parseAuthoritativeMarketManifest(
      JSON.stringify(BRUSH_AUTHORING_ENVELOPE),
    );

    expect(parsed.state).toBe("valid");
    if (parsed.state !== "valid") return;
    expect(parsed.manifest.schemaVersion).toBe(1);
    expect(parsed.manifest.kind).toBe("brush");
    expect(parsed.manifest.packageId).toMatch(/^community\/brush\/[0-9a-f]{32}$/u);
    expect(parsed.manifest.name).toBe("한글 잉크 브러시");
    expect(parsed.manifest.resourceVersion).toBe("1.2.0");
    expect(parsed.manifest.compatibility.engines).toEqual(["canvas2d", "webgl2"]);
    expect(parsed.message).toContain("서버 게시 준비 완료");

    const entry = parsed.manifest.entries[0];
    expect(entry?.kind).toBe("brush");
    expect(entry?.delivery.mode).toBe("portable-json");
    if (!entry || entry.delivery.mode === "builtin-ref") return;
    const expectedHash = createHash("sha256")
      .update(canonicalizeCreatorMarketplaceJson(entry.delivery.payload))
      .digest("hex");
    expect(entry.delivery.sha256).toBe(expectedHash);
    expect(entry.delivery.byteSize).toBeGreaterThan(0);
  });

  it("does not convert authoring envelopes without completed rights attestations", () => {
    const parsed = parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      rights: {
        ...BRUSH_AUTHORING_ENVELOPE.rights,
        previewRightsAttested: false,
      },
    }));

    expect(parsed.state).toBe("invalid");
    expect(parsed.message).toContain("권리");
  });

  it("does not silently publish unsupported authoring kinds", () => {
    const parsed = parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      resource: {
        ...BRUSH_AUTHORING_ENVELOPE.resource,
        kind: "3d",
      },
    }));

    expect(parsed.state).toBe("invalid");
    expect(parsed.message).toContain("자동 변환을 지원하지 않아요");
  });

  it("isolates authoritative cache entries from the legacy mixed cache generation", () => {
    const key = authoritativeMarketCacheKey(JSON.stringify({ limit: 12, sort: "newest" }));
    expect(key).toBe('authority:v2:{"limit":12,"sort":"newest"}');
  });

  it.each(["personal", "custom", "unknown"])("rejects unsupported authoring license %s without granting broader rights", (license) => {
    const parsed = parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      rights: { ...BRUSH_AUTHORING_ENVELOPE.rights, license },
    }));
    expect(parsed.state).toBe("invalid");
    expect(parsed.message).toContain("사용권");
  });

  it.each(["free", "commercial", "toonspectrum-standard", "cc0-1.0", "cc-by-4.0"])
  ("rejects commercial permission broadening for %s", (license) => {
    expect(parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      rights: { ...BRUSH_AUTHORING_ENVELOPE.rights, license, commercialUse: false,
        redistribution: true, attributionText: "Original artist" },
    })).state).toBe("invalid");
  });

  it.each(["cc0-1.0", "cc-by-4.0", "cc-by-nc-4.0"])
  ("rejects redistribution broadening for %s", (license) => {
    expect(parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      rights: { ...BRUSH_AUTHORING_ENVELOPE.rights, license, attributionText: "Original artist" },
    })).state).toBe("invalid");
  });

  it.each([
    ["free", "toonstudio-standard"],
    ["commercial", "toonstudio-standard"],
    ["toonspectrum-standard", "toonspectrum-standard"],
  ] as const)("preserves the explicit workshop standard rights for %s", (license, expected) => {
    expect(parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      rights: { ...BRUSH_AUTHORING_ENVELOPE.rights, license },
    }))).toMatchObject({ state: "valid", manifest: { license: expected } });
  });

  it("preserves toonstudio-standard license and still blocks commercial broadening", () => {
    expect(parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      rights: { ...BRUSH_AUTHORING_ENVELOPE.rights, license: "toonstudio-standard" },
    }))).toMatchObject({ state: "valid", manifest: { license: "toonstudio-standard" } });

    expect(parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      rights: { ...BRUSH_AUTHORING_ENVELOPE.rights, license: "toonstudio-standard", commercialUse: false },
    })).state).toBe("invalid");
  });

  it("preserves full 17-key Studio brush snapshots from brush.studioSnapshot, brush.originalSnapshot, or source.studioSnapshot", () => {
    const fullSnapshot = {
      ...buildCanonicalBrushSnapshotFromMarketInput({
        presetFamily: "pencil",
        strokeWidth: 19,
        stabilizer: 6,
        color: "#223344",
      }),
      tipAngle: -42,
      tipRoundness: 0.45,
    };

    for (const patch of [
      {
        brush: { ...BRUSH_AUTHORING_ENVELOPE.brush, studioSnapshot: fullSnapshot },
        source: { ...BRUSH_AUTHORING_ENVELOPE.source, studioSnapshot: undefined },
      },
      {
        brush: { ...BRUSH_AUTHORING_ENVELOPE.brush, studioSnapshot: undefined, originalSnapshot: fullSnapshot },
        source: { ...BRUSH_AUTHORING_ENVELOPE.source, studioSnapshot: undefined },
      },
      {
        brush: { ...BRUSH_AUTHORING_ENVELOPE.brush, studioSnapshot: undefined },
        source: { ...BRUSH_AUTHORING_ENVELOPE.source, studioSnapshot: fullSnapshot },
      },
    ]) {
      const parsed = parseAuthoritativeMarketManifest(JSON.stringify({
        ...BRUSH_AUTHORING_ENVELOPE,
        ...patch,
      }));
      expect(parsed.state).toBe("valid");
      if (parsed.state !== "valid") return;
      const entry = parsed.manifest.entries[0];
      expect(entry?.delivery.mode).toBe("portable-json");
      if (!entry || entry.delivery.mode === "builtin-ref") return;
      const snapshot = entry.delivery.payload.definition.snapshot as Record<string, unknown>;
      expect(Object.keys(snapshot).length).toBeGreaterThanOrEqual(17);
      expect(snapshot.brushId).toBe("pencil-2b");
      expect(snapshot.strokeWidth).toBe(19);
      expect(snapshot.stabilizer).toBe(6);
      expect(snapshot.tipAngle).toBe(-42);
      expect(snapshot.tipRoundness).toBe(0.45);
    }
  });

  it("sanitizes colons in sourcePresetId so V6/catalog brush snapshots pass portable payload inspection", () => {
    const colonSnapshot = {
      ...buildCanonicalBrushSnapshotFromMarketInput({
        presetFamily: "gpen",
        strokeWidth: 8,
        stabilizer: 4,
      }),
      sourcePresetId: "v6:catalog:gpen-pro",
    };
    const parsed = parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      brush: { ...BRUSH_AUTHORING_ENVELOPE.brush, studioSnapshot: colonSnapshot },
      source: { ...BRUSH_AUTHORING_ENVELOPE.source, studioSnapshot: undefined },
    }));
    expect(parsed.state).toBe("valid");
    if (parsed.state !== "valid") return;
    const entry = parsed.manifest.entries[0];
    expect(entry?.delivery.mode).toBe("portable-json");
    if (!entry || entry.delivery.mode === "builtin-ref") return;
    const snapshot = entry.delivery.payload.definition.snapshot as Record<string, unknown>;
    expect(snapshot.sourcePresetId).toBe("v6--catalog--gpen-pro");
  });

  it("converts workshop v2 palette envelopes with valid hex colors or canonical 5-color fallback", () => {
    const withColors = parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      resource: { ...BRUSH_AUTHORING_ENVELOPE.resource, draftId: "draft-pal-1", kind: "palette", title: "노을 팔레트" },
      technical: { ...BRUSH_AUTHORING_ENVELOPE.technical, colors: ["#AA11BB", "#aa11bb", "invalid", "#123456"] },
    }));
    expect(withColors.state).toBe("valid");
    if (withColors.state === "valid") {
      expect(withColors.manifest.kind).toBe("palette");
      expect(withColors.manifest.packageId).toMatch(/^community\/palette\/[0-9a-f]{32}$/u);
      const entry = withColors.manifest.entries[0];
      expect(entry?.delivery.mode).toBe("portable-json");
      if (entry && entry.delivery.mode !== "builtin-ref") {
        expect(entry.delivery.mediaType).toBe("application/vnd.toonstudio.palette+json");
        expect(entry.delivery.payload.definition).toEqual({ colors: ["#aa11bb", "#123456"] });
      }
    }

    const fallback = parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      resource: { ...BRUSH_AUTHORING_ENVELOPE.resource, draftId: "draft-pal-2", kind: "palette", title: "기본 팔레트" },
    }));
    expect(fallback.state).toBe("valid");
    if (fallback.state === "valid") {
      const entry = fallback.manifest.entries[0];
      if (entry && entry.delivery.mode !== "builtin-ref") {
        expect(entry.delivery.payload.definition).toEqual({
          colors: ["#1e2433", "#4c6ef5", "#f59f00", "#f8f9fa", "#e8590c"],
        });
      }
    }
  });

  it("converts workshop v2 tone and filter envelopes into canonical filter manifests", () => {
    const parsed = parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      resource: { ...BRUSH_AUTHORING_ENVELOPE.resource, draftId: "draft-tone-1", kind: "tone", title: "빛줄기 톤" },
      technical: { ...BRUSH_AUTHORING_ENVELOPE.technical, filterEngine: "god-rays", filterStrength: 80, filterWarmth: 25 },
    }));
    expect(parsed.state).toBe("valid");
    if (parsed.state !== "valid") return;
    expect(parsed.manifest.kind).toBe("filter");
    expect(parsed.manifest.packageId).toMatch(/^community\/filter\/[0-9a-f]{32}$/u);
    const entry = parsed.manifest.entries[0];
    expect(entry?.kind).toBe("filter");
    expect(entry?.delivery.mode).toBe("portable-json");
    if (!entry || entry.delivery.mode === "builtin-ref") return;
    expect(entry.delivery.mediaType).toBe("application/vnd.toonstudio.filter+json");
    expect(entry.delivery.payload.definition).toEqual({
      engine: "god-rays",
      values: { amount: 80, scale: 7, detail: 140, centerX: 50, centerY: 22 },
    });
  });

  it("converts workshop v2 template envelopes into builtin-ref studio-scene-template manifests", () => {
    const parsed = parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      resource: { ...BRUSH_AUTHORING_ENVELOPE.resource, draftId: "draft-tpl-1", kind: "template", title: "고백 컷 템플릿" },
      technical: { ...BRUSH_AUTHORING_ENVELOPE.technical, canvasPreset: "confession" },
    }));
    expect(parsed.state).toBe("valid");
    if (parsed.state !== "valid") return;
    expect(parsed.manifest.kind).toBe("template");
    expect(parsed.manifest.packageId).toMatch(/^community\/template\/[0-9a-f]{32}$/u);
    const entry = parsed.manifest.entries[0];
    expect(entry?.kind).toBe("template");
    expect(entry?.delivery.mode).toBe("builtin-ref");
    if (!entry || entry.delivery.mode !== "builtin-ref") return;
    expect(entry.delivery.runtimeRef).toBe("studio-scene-template:confession");
    expect(entry.delivery.byteSize).toBe(0);
    expect(entry.delivery.sha256).toMatch(/^[0-9a-f]{64}$/u);
  });

  it("preserves explicit non-commercial rights and required attribution", () => {
    const rights = { ...BRUSH_AUTHORING_ENVELOPE.rights, license: "cc-by-nc-4.0",
      commercialUse: false, redistribution: true, attributionText: "Original artist" };
    expect(parseAuthoritativeMarketManifest(JSON.stringify({ ...BRUSH_AUTHORING_ENVELOPE, rights })))
      .toMatchObject({ state: "valid", manifest: { license: "cc-by-nc-4.0", attributionText: "Original artist" } });
    expect(parseAuthoritativeMarketManifest(JSON.stringify({ ...BRUSH_AUTHORING_ENVELOPE,
      rights: { ...rights, attributionText: "" } })).state).toBe("invalid");
  });

  it("keeps new package identity through renaming and separates same-title drafts", () => {
    const parse = (draftId: string, title: string) => parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      resource: { ...BRUSH_AUTHORING_ENVELOPE.resource, draftId, title },
    }));
    const original = parse("draft-one", "같은 이름");
    const renamed = parse("draft-one", "바꾼 이름");
    const different = parse("draft-two", "같은 이름");
    expect(original.state).toBe("valid");
    expect(renamed.state).toBe("valid");
    expect(different.state).toBe("valid");
    expect(renamed.manifest?.packageId).toBe(original.manifest?.packageId);
    expect(different.manifest?.packageId).not.toBe(original.manifest?.packageId);
  });

  it("requires a stable draft ID instead of guessing new identity from the name", () => {
    expect(parseAuthoritativeMarketManifest(JSON.stringify({ ...BRUSH_AUTHORING_ENVELOPE,
      resource: { ...BRUSH_AUTHORING_ENVELOPE.resource, draftId: undefined } })).state).toBe("invalid");
  });

  it("resolves an update to the exact server parent package instead of its editable title", () => {
    const id = "10000000-0000-4000-8000-000000000001";
    const envelope = JSON.stringify({ ...BRUSH_AUTHORING_ENVELOPE,
      resource: { ...BRUSH_AUTHORING_ENVELOPE.resource, title: "업데이트 이름" },
      release: { ...BRUSH_AUTHORING_ENVELOPE.release, mode: "update", previousResourceId: id } });
    const parent = { id, publisherId: "owner-a", packageId: "community/brush/original-package",
      kind: "brush", availability: "listed" } as const;
    expect(authoringUpdateResourceId(envelope)).toBe(id);
    expect(parseAuthoritativeMarketManifest(envelope).state).toBe("invalid");
    expect(parseAuthoritativeMarketManifest(envelope, { ...parent, id: "20000000-0000-4000-8000-000000000002" }).state).toBe("invalid");
    expect(parseAuthoritativeMarketManifest(envelope, { ...parent, kind: "template" }).state).toBe("invalid");
    expect(parseAuthoritativeMarketManifest(envelope, parent)).toMatchObject({ state: "valid",
      manifest: { packageId: parent.packageId, name: "업데이트 이름" } });
  });

  it.each(["", "{", "not-a-release-id"])("rejects invalid update identity %s", (previousResourceId) => {
    const source = JSON.stringify({ ...BRUSH_AUTHORING_ENVELOPE,
      release: { ...BRUSH_AUTHORING_ENVELOPE.release, mode: "update", previousResourceId } });
    expect(authoringUpdateResourceId(source)).toBeNull();
    expect(parseAuthoritativeMarketManifest(source).state).toBe("invalid");
  });

  it("keeps actionable server errors and falls back for opaque failures", () => {
    expect(marketAuthorityErrorMessage(new Error("게시 거절"), "fallback")).toBe("게시 거절");
    expect(marketAuthorityErrorMessage(null, "fallback")).toBe("fallback");
  });

  it("maps workshop thirdPartyAttribution to manifest attributionText for CC-BY licenses", () => {
    const parsed = parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      rights: {
        ...BRUSH_AUTHORING_ENVELOPE.rights,
        license: "cc-by-4.0",
        commercialUse: true,
        redistribution: true,
        thirdPartyAttribution: "작가 홍길동 (CC BY 4.0)",
      },
    }));
    expect(parsed.state).toBe("valid");
    if (parsed.state === "valid") {
      expect(parsed.manifest.license).toBe("cc-by-4.0");
      expect(parsed.manifest.attributionText).toBe("작가 홍길동 (CC BY 4.0)");
    }
  });

  it("converts verified material, background, bubble, pose, and 3d workshop envelopes", () => {
    for (const [kind, recipeId] of [
      ["material", "original-adjustable-desk-lamp"],
      ["background", "original-sunlit-classroom"],
      ["bubble", "original-cafe-tray-set"],
    ] as const) {
      const parsed = parseAuthoritativeMarketManifest(JSON.stringify({
        ...BRUSH_AUTHORING_ENVELOPE,
        resource: { ...BRUSH_AUTHORING_ENVELOPE.resource, draftId: `draft-${kind}`, kind, title: `${kind} 소재` },
        technical: { recipeId },
      }));
      expect(parsed.state).toBe("valid");
      if (parsed.state === "valid") {
        expect(parsed.manifest.kind).toBe("asset");
        expect(parsed.manifest.packageId).toMatch(/^community\/asset\/[0-9a-f]{32}$/u);
        expect(parsed.manifest.provenance).toEqual({ origin: "original", authoredByPublisher: true });
        expect(parsed.manifest.entries[0]?.delivery.mode).toBe("procedural-recipe");
      }
    }

    const cc02d = parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      resource: { ...BRUSH_AUTHORING_ENVELOPE.resource, draftId: "draft-cc0-2d", kind: "material", title: "CC0 작업장 배경" },
      technical: { recipeId: "studio-asset:cc0/polyhaven-background-machine-shop-02" },
      rights: { ...BRUSH_AUTHORING_ENVELOPE.rights, license: "free", commercialUse: true, redistribution: true, containsThirdPartyContent: true },
    }));
    expect(cc02d.state).toBe("valid");
    if (cc02d.state === "valid") {
      expect(cc02d.manifest.kind).toBe("asset");
      expect(cc02d.manifest.packageId).toMatch(/^permissive\/asset\/[0-9a-f]{32}$/u);
      expect(cc02d.manifest.license).toBe("cc0-1.0");
      expect(cc02d.manifest.provenance.origin).toBe("permissive");
      expect(cc02d.manifest.entries[0]?.delivery).toMatchObject({
        mode: "builtin-ref",
        runtimeRef: "studio-asset:cc0/polyhaven-background-machine-shop-02",
      });
    }

    // P0 #1 & P1 #3: permissive CC0 assets must enforce commercialUse & redistribution and reject CC-BY re-licensing
    expect(parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      resource: { ...BRUSH_AUTHORING_ENVELOPE.resource, draftId: "draft-cc0-no-redist", kind: "material", title: "CC0 재배포 금지 거부" },
      technical: { recipeId: "polyhaven-background-machine-shop-02" },
      rights: { ...BRUSH_AUTHORING_ENVELOPE.rights, license: "free", commercialUse: true, redistribution: false },
    })).state).toBe("invalid");

    expect(parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      resource: { ...BRUSH_AUTHORING_ENVELOPE.resource, draftId: "draft-cc0-ccby", kind: "3d", title: "CC0 CC-BY 재라이선스 거부" },
      technical: { recipeId: "polyhaven-street-lamp-02" },
      rights: { ...BRUSH_AUTHORING_ENVELOPE.rights, license: "cc-by-4.0", commercialUse: true, redistribution: true, thirdPartyAttribution: "작가" },
    })).state).toBe("invalid");

    const pose = parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      resource: { ...BRUSH_AUTHORING_ENVELOPE.resource, draftId: "draft-pose", kind: "pose", title: "3D 스타터 포즈" },
      technical: { recipeId: "toonstudio-bg3d-procedural-starter-v1" },
    }));
    expect(pose.state).toBe("valid");
    if (pose.state === "valid") {
      expect(pose.manifest.kind).toBe("3d-preset");
      expect(pose.manifest.compatibility.engines).toContain("three");
      expect(pose.manifest.entries[0]?.delivery.mode).toBe("procedural-recipe");
    }

    const model3d = parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      resource: { ...BRUSH_AUTHORING_ENVELOPE.resource, draftId: "draft-3d", kind: "3d", title: "유럽 가로등 3D" },
      technical: { recipeId: "polyhaven-street-lamp-02" },
      rights: { ...BRUSH_AUTHORING_ENVELOPE.rights, license: "cc0-1.0", commercialUse: true, redistribution: true },
    }));
    expect(model3d.state).toBe("valid");
    if (model3d.state === "valid") {
      expect(model3d.manifest.kind).toBe("3d-asset");
      expect(model3d.manifest.packageId).toMatch(/^permissive\/3d-asset\/[0-9a-f]{32}$/u);
      expect(model3d.manifest.license).toBe("cc0-1.0");
      expect(model3d.manifest.provenance.origin).toBe("permissive");
      expect(model3d.manifest.compatibility.engines).toContain("three");
      expect(model3d.manifest.entries[0]?.delivery).toMatchObject({
        mode: "builtin-ref",
        runtimeRef: "studio-3d-asset:cc0/polyhaven-street-lamp-02",
      });
    }
  });

  it("rejects unverified recipeIds for material, pose, and 3d envelopes", () => {
    for (const [kind, recipeId] of [
      ["material", "unverified-2d-asset"],
      ["material", "polyhaven-street-lamp-02"],
      ["pose", "unverified-bg3d-preset"],
      ["3d", "unverified-3d-model"],
      ["3d", "polyhaven-background-machine-shop-02"],
    ] as const) {
      const parsed = parseAuthoritativeMarketManifest(JSON.stringify({
        ...BRUSH_AUTHORING_ENVELOPE,
        resource: { ...BRUSH_AUTHORING_ENVELOPE.resource, draftId: `bad-${kind}`, kind, title: "미검증 소재" },
        technical: { recipeId },
        rights: { ...BRUSH_AUTHORING_ENVELOPE.rights, license: "cc0-1.0", commercialUse: true, redistribution: true },
      }));
      expect(parsed.state).toBe("invalid");
      expect(parsed.message).toContain("검증된 Studio");
    }
  });

  it("restores publishedReleaseSnapshot entries and provenance on updates and validates changed recipeIds", () => {
    const parentId = "10000000-0000-4000-8000-000000000099";
    const runtimeRef = "studio-3d-asset:cc0/polyhaven-street-lamp-02";
    const entrySha = createHash("sha256")
      .update(canonicalizeCreatorMarketplaceJson({ mode: "builtin-ref", runtimeRef }))
      .digest("hex");
    const publishedSnapshot = {
      kind: "3d-asset",
      packageId: "permissive/3d-asset/existing-lamp",
      provenance: {
        origin: "permissive",
        authoredByPublisher: false,
        sourceName: "Poly Haven",
        sourceUrl: "https://polyhaven.com/a/street_lamp_02",
        sourceLicenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
      },
      entries: [{
        id: "3d-asset/polyhaven-street-lamp-02",
        kind: "3d-asset",
        name: "기존 가로등",
        delivery: { mode: "builtin-ref", runtimeRef, byteSize: 0, sha256: entrySha },
      }],
    };
    const updateParent = {
      id: parentId,
      publisherId: "owner-a",
      packageId: "permissive/3d-asset/existing-lamp",
      kind: "3d-asset",
      availability: "listed",
    } as const;

    const updated = parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      resource: { ...BRUSH_AUTHORING_ENVELOPE.resource, kind: "3d", title: "가로등 v2" },
      source: { mode: "marketplace-update", name: "기존 가로등", studioSnapshot: { publishedReleaseSnapshot: publishedSnapshot } },
      technical: { recipeId: "polyhaven-street-lamp-02" },
      release: { ...BRUSH_AUTHORING_ENVELOPE.release, mode: "update", version: "1.0.1", previousResourceId: parentId },
      rights: { ...BRUSH_AUTHORING_ENVELOPE.rights, license: "cc0-1.0", commercialUse: true, redistribution: true },
    }), updateParent);

    expect(updated.state).toBe("valid");
    if (updated.state === "valid") {
      expect(updated.manifest.packageId).toBe("permissive/3d-asset/existing-lamp");
      expect(updated.manifest.entries[0]?.name).toBe("가로등 v2");
      expect(updated.manifest.entries[0]?.delivery.sha256).toBe(entrySha);
      expect(updated.manifest.provenance).toEqual(publishedSnapshot.provenance);
      expect(updated.manifest.compatibility.engines).toContain("three");
    }

    const invalidChange = parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      resource: { ...BRUSH_AUTHORING_ENVELOPE.resource, kind: "3d", title: "가로등 v2" },
      source: { mode: "marketplace-update", name: "기존 가로등", studioSnapshot: { publishedReleaseSnapshot: publishedSnapshot } },
      technical: { recipeId: "unknown-replacement-model" },
      release: { ...BRUSH_AUTHORING_ENVELOPE.release, mode: "update", version: "1.0.1", previousResourceId: parentId },
      rights: { ...BRUSH_AUTHORING_ENVELOPE.rights, license: "cc0-1.0", commercialUse: true, redistribution: true },
    }), updateParent);
    expect(invalidChange.state).toBe("invalid");

    // P0 #2: tampered publishedReleaseSnapshot cannot spoof provenance URL, inject extra entries, or mismatch packageId
    const tampered = parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      resource: { ...BRUSH_AUTHORING_ENVELOPE.resource, kind: "3d", title: "가로등 v2" },
      source: {
        mode: "marketplace-update",
        name: "기존 가로등",
        studioSnapshot: {
          publishedReleaseSnapshot: {
            ...publishedSnapshot,
            provenance: {
              origin: "permissive",
              authoredByPublisher: false,
              sourceName: "Spoofed",
              sourceUrl: "https://evil.example/fake",
              sourceLicenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
            },
            entries: [
              ...publishedSnapshot.entries,
              {
                id: "3d-asset/injected",
                kind: "3d-asset",
                name: "주입 항목",
                delivery: { mode: "builtin-ref", runtimeRef: "studio-3d-asset:unverified-injected", byteSize: 0, sha256: "a".repeat(64) },
              },
            ],
          },
        },
      },
      technical: {},
      release: { ...BRUSH_AUTHORING_ENVELOPE.release, mode: "update", version: "1.0.1", previousResourceId: parentId },
      rights: { ...BRUSH_AUTHORING_ENVELOPE.rights, license: "cc0-1.0", commercialUse: true, redistribution: true },
    }), updateParent);
    expect(tampered.state).toBe("valid");
    if (tampered.state === "valid") {
      expect(tampered.manifest.entries).toHaveLength(1);
      expect(tampered.manifest.provenance).toEqual(publishedSnapshot.provenance);
    }

    const mismatchedPkg = parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      resource: { ...BRUSH_AUTHORING_ENVELOPE.resource, kind: "3d", title: "가로등 v2" },
      source: {
        mode: "marketplace-update",
        name: "기존 가로등",
        studioSnapshot: { publishedReleaseSnapshot: { ...publishedSnapshot, packageId: "permissive/3d-asset/other-pkg" } },
      },
      technical: { recipeId: "polyhaven-street-lamp-02" },
      release: { ...BRUSH_AUTHORING_ENVELOPE.release, mode: "update", version: "1.0.1", previousResourceId: parentId },
      rights: { ...BRUSH_AUTHORING_ENVELOPE.rights, license: "cc0-1.0", commercialUse: true, redistribution: true },
    }), updateParent);
    expect(mismatchedPkg.state).toBe("invalid");

    // P1 #7: template canvasPreset edits override hidden templateId
    const tplEdit = parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      resource: { ...BRUSH_AUTHORING_ENVELOPE.resource, draftId: "draft-tpl-edit", kind: "template", title: "템플릿 편집" },
      technical: { templateId: "confession", canvasPreset: "action-impact" },
    }));
    expect(tplEdit.state).toBe("valid");
    if (tplEdit.state === "valid" && tplEdit.manifest.entries[0]?.delivery.mode === "builtin-ref") {
      expect(tplEdit.manifest.entries[0].delivery.runtimeRef).toBe("studio-scene-template:action-impact");
    }
  });

  it("rejects WASM-only compatibility and disabled or mismatched brush engine backends", () => {
    const wasmOnly = parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      compatibility: { canvas2d: false, webgl2: false, webgpu: false, wasm: true, minAppVersion: "1.0.0" },
    }));
    expect(wasmOnly.state).toBe("invalid");
    if (wasmOnly.state === "invalid") {
      expect(wasmOnly.message).toContain("WASM");
    }

    const noBackend = parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      compatibility: { canvas2d: false, webgl2: false, webgpu: false, wasm: false, minAppVersion: "1.0.0" },
    }));
    expect(noBackend.state).toBe("invalid");

    const allDisabledEngines = parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      brush: {
        ...BRUSH_AUTHORING_ENVELOPE.brush,
        engineNodes: [{ id: "engine-1", engine: "solid-path", enabled: false, backend: "portable" }],
      },
    }));
    expect(allDisabledEngines.state).toBe("invalid");

    const singleDualBrush = parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      brush: {
        ...BRUSH_AUTHORING_ENVELOPE.brush,
        engineNodes: [{ id: "engine-1", engine: "dual-brush", enabled: true, backend: "portable" }],
      },
    }));
    expect(singleDualBrush.state).toBe("invalid");

    const webgpuNodeDisabled = parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      compatibility: { canvas2d: true, webgl2: true, webgpu: false, minAppVersion: "1.0.0" },
      brush: {
        ...BRUSH_AUTHORING_ENVELOPE.brush,
        engineNodes: [{ id: "engine-1", engine: "dab-stamp", enabled: true, backend: "webgpu" }],
      },
    }));
    expect(webgpuNodeDisabled.state).toBe("invalid");

    const noInputDevices = parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      compatibility: {
        ...BRUSH_AUTHORING_ENVELOPE.compatibility,
        mouse: false,
        touch: false,
        stylus: false,
      },
    }));
    expect(noInputDevices.state).toBe("invalid");
  });

  it("projects workshop engineNodes, deterministicSeed, presetFamily, and intendedUse edits onto imported Studio snapshots", () => {
    const importedSnapshot = {
      ...buildCanonicalBrushSnapshotFromMarketInput({
        presetFamily: "pencil",
        strokeWidth: 19,
        stabilizer: 6,
        color: "#223344",
      }),
      sourcePresetId: "studio-pencil-2b",
    };

    const parsed = parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      brush: {
        ...BRUSH_AUTHORING_ENVELOPE.brush,
        deterministicSeed: 48821,
        presetFamily: "watercolor-wash",
        intendedUse: ["watercolor", "background"],
        originalSnapshot: importedSnapshot,
        studioSnapshot: undefined,
        engineNodes: [
          {
            id: "node-main",
            name: "Water Mix",
            engine: "watercolor-diffusion",
            enabled: true,
            blend: "multiply",
            backend: "webgl2",
            parameters: { size: 34, opacity: 0.78, flow: 0.65, spacing: 0.28, scatter: 0.35 },
            mappings: [
              { id: "m-disabled", channel: "pressure", target: "size", enabled: false, min: 0.2, max: 1, invert: false, curve: [0, 0.5, 1] },
              { id: "m-speed", channel: "velocity", target: "spacing", enabled: true, min: 0.5, max: 1.5, invert: true, curve: [0, 0.25, 1] },
            ],
            tipLayers: [
              { id: "t-1", name: "Soft wash", source: "procedural", blend: "multiply", opacity: 0.65, scale: 1.25, rotationDeg: 30, spacing: 0.28, scatter: 0 },
              { id: "t-2", name: "Core stamp", source: "shape", blend: "normal", opacity: 0.9, scale: 0.75, rotationDeg: -45, spacing: 0.16, scatter: 0 },
            ],
          },
          {
            id: "node-dual",
            name: "Dual Texture",
            engine: "dual-brush",
            enabled: true,
            blend: "screen",
            backend: "portable",
            tipLayers: [{ id: "t-3", name: "Dual", source: "shape", blend: "screen", opacity: 1, scale: 1.5, rotationDeg: 0, spacing: 0.2, scatter: 0 }],
          },
        ],
      },
      source: { ...BRUSH_AUTHORING_ENVELOPE.source, studioSnapshot: importedSnapshot },
    }));

    expect(parsed.state).toBe("valid");
    if (parsed.state !== "valid") return;
    const entry = parsed.manifest.entries[0];
    expect(entry?.delivery.mode).toBe("portable-json");
    if (!entry || entry.delivery.mode === "builtin-ref") return;

    const definition = entry.delivery.payload.definition as Record<string, unknown>;
    expect(definition).toBeTruthy();

    const snapshot = definition.snapshot as Record<string, unknown>;
    expect(snapshot.strokeWidth).toBe(34);
    expect(snapshot.brushOpacity).toBe(0.78);
    expect(snapshot.sourcePresetId).toContain("watercolor-wash");
    expect(snapshot.sourcePresetId).toContain("watercolor,background");

    const dynamics = snapshot.brushDynamics as Record<string, unknown>;
    expect(dynamics.seed).toBe(48821);
    expect(dynamics.strokeBlendMode).toBe("multiply");
    expect(dynamics.spacingRatio).toBe(0.28);
    expect(dynamics.scatterRatio).toBe(0.35);
    expect((dynamics.flow as Record<string, unknown>).base).toBe(0.65);
    expect((dynamics.width as Record<string, unknown>).mappings).toEqual([]);
    expect((dynamics.spacing as Record<string, unknown>).mappings).toHaveLength(1);
    expect(((dynamics.spacing as Record<string, unknown>).mappings as Record<string, unknown>[])[0]?.source).toBe("speed");
    expect(dynamics.tipLayers as Record<string, unknown>[]).toHaveLength(2);
    expect(((dynamics.tipLayers as Record<string, unknown>[])[0]?.tip as Record<string, unknown>).shape).toBe("soft");
    expect((dynamics.tipLayers as Record<string, unknown>[])[1]?.angle).toBe(-45);
    expect((dynamics.dualBrush as Record<string, unknown>).enabled).toBe(true);
    expect((dynamics.dualBrush as Record<string, unknown>).blendMode).toBe("screen");
    expect((dynamics.dualBrush as Record<string, unknown>).sizeRatio).toBe(1.5);
  });

  it("rejects authoring envelopes with nonempty bundle dependencies instead of silently dropping them", () => {
    const withBundle = parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      bundle: [{
        id: "bundle-dep-1",
        kind: "texture",
        name: "캔버스 종이 질감",
        required: true,
        role: "surface grain",
      }],
    }));
    expect(withBundle.state).toBe("invalid");
    if (withBundle.state === "invalid") {
      expect(withBundle.message).toContain("번들 의존성");
    }
  });
});
