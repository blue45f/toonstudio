// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { Blob as NodeBlob } from "node:buffer";
import { URL as NodeURL } from "node:url";

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { decodePng } from "image-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Box3, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

import { StudioMultiObjectPanel } from "../StudioMultiObjectPanel";
import { STUDIO_VRM_HAIR_CLIPS, getStudioVrmHairClip } from "../vrm/studio-vrm-hair-clips";
import { StudioMultiObjectLayoutManager } from "../workspace/multi-object-layout";

import v11Provenance from "../../../../public/studio-assets/kitbash-v11/provenance.json";
import v12Provenance from "../../../../public/studio-assets/blender-hero-v12/provenance.json";
import v13Provenance from "../../../../public/studio-assets/blender-modeler-kit-v13/provenance.json";
import v14Provenance from "../../../../public/studio-assets/blender-precision-bg-v14/provenance.json";
import v15Provenance from "../../../../public/studio-assets/blender-artisan-v15/provenance.json";
import v16Provenance from "../../../../public/studio-assets/blender-lumiere-v16/provenance.json";

import { StudioBg3dAuthoredEnvironmentCyclesPanel } from "./StudioBg3dAuthoredEnvironmentCyclesPanel";
import { StudioBg3dEssentialPosePropPanel } from "./StudioBg3dEssentialPosePropPanel";
import { StudioBg3dRoomBuilderPanel } from "./StudioBg3dRoomBuilderPanel";
import { StudioBg3dWebtoonBackgroundPicker } from "./StudioBg3dWebtoonBackgroundPicker";
import { STUDIO_BG3D_ASSET_REVIEW_RECEIPTS } from "./studio-bg3d-asset-review-receipts";
import {
  applyStudioBg3dCyclesLayerOverrides,
  buildStudioBg3dCyclesMultiPassPsd,
  compositeStudioBg3dCyclesLayers,
} from "./studio-bg3d-cycles-multipass-compositor";
import {
  STUDIO_BG3D_CC0_ENVIRONMENT_ASSETS,
  STUDIO_BG3D_ENVIRONMENT_ASSETS_AUTHORED_V1,
  STUDIO_BG3D_ENVIRONMENT_CANDIDATES,
  STUDIO_BG3D_ENVIRONMENT_CYCLES_PASSES,
  buildStudioBg3dCyclesCompositorLayerPlan,
} from "./studio-bg3d-environment-catalog";
import {
  STUDIO_BG3D_ESSENTIAL_ASSET_CATEGORIES,
  STUDIO_BG3D_ESSENTIAL_POSE_PROP_CATALOG,
  fetchStudioBg3dEssentialGlbAsFile,
  findStudioBg3dEssentialAsset,
  listStudioBg3dEssentialAssetsByCategory,
  resolveStudioBg3dRefinedV8PropCounterpart,
  searchStudioBg3dEssentialAssets,
} from "./studio-bg3d-essential-pose-prop-catalog";
import { clampStudioBg3dRoomSpec } from "./studio-bg3d-room-builder";

const WEB_PUBLIC_DIR = path.resolve(import.meta.dirname, "../../../../public");

vi.mock("../StudioUnifiedAssetPreviewSurface", () => ({
  StudioUnifiedAssetPreviewSurface: ({ preview }: { preview: { source: { url: string }; cacheKey: string } }) => (
    <div data-testid="selected-prop-preview" data-source={preview.source.url} data-cache-key={preview.cacheKey} />
  ),
}));

describe("studio-bg3d-essential-pose-prop-catalog & panels", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("배치 요청이 끝나도 실제 위치 확정 전에는 성공 상태를 만들지 않는다", async () => {
    let finishRequest: () => void = () => undefined;
    const request = new Promise<void>((resolve) => { finishRequest = resolve; });
    const onAdd = vi.fn(() => request);
    const rendered = render(<StudioBg3dAuthoredEnvironmentCyclesPanel onAdd={onAdd} defaultExpanded />);
    const authored = STUDIO_BG3D_ENVIRONMENT_ASSETS_AUTHORED_V1[0];
    if (!authored) throw new Error("자체 제작 배경 fixture 필요");
    const action = screen.getByTestId(`bg3d-authored-add-${authored.id}`);
    fireEvent.click(action);
    expect(onAdd).toHaveBeenCalledWith(authored.id);
    expect(action.textContent).toBe("배치 위치 고르기");
    expect(screen.queryByText(/배치됨/)).toBeNull();
    await act(async () => { finishRequest(); await request; });
    expect(action.textContent).toBe("배치 위치 고르기");
    expect(screen.queryByText(/배치됨/)).toBeNull();
    fireEvent.click(screen.getByTestId("bg3d-tab-cycles-v6"));
    const cyclesAction = screen.getByTestId("bg3d-cycles-v6-add-scene");
    fireEvent.click(cyclesAction);
    expect(cyclesAction.textContent).toContain("배치 위치 고르기");
    expect(screen.queryByText(/배치됨/)).toBeNull();
    rendered.rerender(<StudioBg3dAuthoredEnvironmentCyclesPanel onAdd={onAdd} defaultExpanded disabled />);
    fireEvent.click(cyclesAction);
    expect(onAdd).toHaveBeenCalledTimes(2);
  });

  it("V11~V16 블렌더 정밀·뤼미에르 아틀리에와 Meshy V1을 포함한 149종 GLB 정본을 빠짐없이 등록한다", () => {
    expect(STUDIO_BG3D_ESSENTIAL_POSE_PROP_CATALOG).toHaveLength(149);
    expect(STUDIO_BG3D_ESSENTIAL_ASSET_CATEGORIES).toHaveLength(14);

    const poses = listStudioBg3dEssentialAssetsByCategory("pose-3d");
    const essentialProps = listStudioBg3dEssentialAssetsByCategory("essential-prop-3d");
    const refinedV8Props = listStudioBg3dEssentialAssetsByCategory("refined-v8-prop-3d");
    const kitbashV9Props = listStudioBg3dEssentialAssetsByCategory("kitbash-v9-prop-3d");
    const kitbashV10Props = listStudioBg3dEssentialAssetsByCategory("kitbash-v10-prop-3d");
    const kitbashV11Props = listStudioBg3dEssentialAssetsByCategory("kitbash-v11-prop-3d");
    const blenderHeroV12Props = listStudioBg3dEssentialAssetsByCategory("blender-hero-v12-prop-3d");
    const blenderModelerV13Props = listStudioBg3dEssentialAssetsByCategory("blender-modeler-kit-v13-prop-3d");
    const blenderPrecisionBgV14Props = listStudioBg3dEssentialAssetsByCategory("blender-precision-bg-v14-prop-3d");
    const blenderArtisanV15Props = listStudioBg3dEssentialAssetsByCategory("blender-artisan-v15-prop-3d");
    const blenderLumiereV16Props = listStudioBg3dEssentialAssetsByCategory("blender-lumiere-v16-prop-3d");
    const meshyHeroV1Props = listStudioBg3dEssentialAssetsByCategory("meshy-hero-v1-prop-3d");
    const originalSceneProps = listStudioBg3dEssentialAssetsByCategory("original-scene-prop-3d");
    const originalHandWearProps = listStudioBg3dEssentialAssetsByCategory("original-hand-wear-prop-3d");

    expect(poses).toHaveLength(8);
    expect(essentialProps).toHaveLength(8);
    expect(refinedV8Props).toHaveLength(11);
    expect(kitbashV9Props).toHaveLength(6);
    expect(kitbashV10Props).toHaveLength(8);
    expect(kitbashV11Props).toHaveLength(6);
    expect(blenderHeroV12Props).toHaveLength(4);
    expect(blenderModelerV13Props).toHaveLength(8);
    expect(blenderPrecisionBgV14Props).toHaveLength(6);
    expect(blenderArtisanV15Props).toHaveLength(8);
    expect(blenderLumiereV16Props).toHaveLength(6);
    expect(meshyHeroV1Props).toHaveLength(2);
    expect(originalSceneProps).toHaveLength(33);
    expect(originalHandWearProps).toHaveLength(35);

    const diskRoot3dGlbs = fs
      .readdirSync(path.join(WEB_PUBLIC_DIR, "assets/3d"))
      .filter((name) => name.endsWith(".glb"))
      .map((name) => `/assets/3d/${name}`)
      .sort();
    const worn: { assets: { file: string; bytes: number; sha256: string }[] } = JSON.parse(
      fs.readFileSync(path.join(WEB_PUBLIC_DIR, "assets/3d/tripo-prop-manifest.json"), "utf8"),
    );
    expect(worn.assets).toHaveLength(12);
    const wearableUrls = worn.assets.map(asset => {
      expect(asset.file).toMatch(/^tripo_[a-z_0-9]+\.glb$/u);
      const content = fs.readFileSync(path.join(WEB_PUBLIC_DIR, "assets/3d", asset.file));
      expect(content.byteLength).toBe(asset.bytes);
      expect(createHash("sha256").update(content).digest("hex")).toBe(asset.sha256);
      return "/assets/3d/" + asset.file;
    });
    const hair: { assets: { id: string; file: string; thumbnail: string; thumbnailSha256: string; sha256: string; bytes: number }[] } =
      JSON.parse(fs.readFileSync(path.join(WEB_PUBLIC_DIR, "assets/3d/hair-accessory-manifest.json"), "utf8"));
    expect(hair.assets.map(asset => asset.id).sort()).toEqual(STUDIO_VRM_HAIR_CLIPS.map(clip => clip.id).sort());
    const hairUrls = hair.assets.map(asset => {
      const clip = getStudioVrmHairClip(asset.id);
      expect(clip?.assetUrl).toBe("/assets/3d/" + asset.file);
      expect(clip?.thumbnailUrl).toBe("/assets/3d/" + asset.thumbnail);
      expect(clip?.sha256).toBe(asset.sha256);
      const content = fs.readFileSync(path.join(WEB_PUBLIC_DIR, "assets/3d", asset.file));
      const preview = fs.readFileSync(path.join(WEB_PUBLIC_DIR, "assets/3d", asset.thumbnail));
      expect(content.byteLength).toBe(asset.bytes);
      expect(createHash("sha256").update(content).digest("hex")).toBe(asset.sha256);
      expect(createHash("sha256").update(preview).digest("hex")).toBe(asset.thumbnailSha256);
      return "/assets/3d/" + asset.file;
    });

    const catalogRoot3dGlbs = [...originalSceneProps, ...originalHandWearProps]
      .map((entry) => entry.glbUrl)
      .sort();
    expect(catalogRoot3dGlbs).toHaveLength(68);
    expect(diskRoot3dGlbs).toHaveLength(catalogRoot3dGlbs.length + wearableUrls.length + hairUrls.length);
    expect([...catalogRoot3dGlbs, ...wearableUrls, ...hairUrls].sort()).toEqual(diskRoot3dGlbs);

    for (const entry of STUDIO_BG3D_ESSENTIAL_POSE_PROP_CATALOG) {
      expect(findStudioBg3dEssentialAsset(entry.id)).toBe(entry);
      const glbDiskPath = path.join(WEB_PUBLIC_DIR, entry.glbUrl.replace(/^\//u, ""));
      expect(fs.existsSync(glbDiskPath)).toBe(true);

      if (entry.previewUrl !== null) {
        const previewDiskPath = path.join(WEB_PUBLIC_DIR, entry.previewUrl.replace(/^\//u, ""));
        expect(fs.existsSync(previewDiskPath)).toBe(true);
      }

      const glbBytes = fs.readFileSync(glbDiskPath);
      expect(glbBytes.byteLength).toBeGreaterThanOrEqual(24);
      const view = new DataView(glbBytes.buffer, glbBytes.byteOffset, glbBytes.byteLength);
      expect(view.getUint32(0, true)).toBe(0x46546c67); // "glTF"
      expect(view.getUint32(4, true)).toBe(2);

      if (entry.category === "pose-3d") {
        expect(entry.turnaround2dUrl).not.toBeNull();
        const turnaroundDiskPath = path.join(
          WEB_PUBLIC_DIR,
          entry.turnaround2dUrl!.replace(/^\//u, ""),
        );
        expect(fs.existsSync(turnaroundDiskPath)).toBe(true);
      } else {
        expect(entry.turnaround2dUrl).toBeNull();
      }
    }

    expect(searchStudioBg3dEssentialAssets(null, "포장마차").map((item) => item.id)).toContain(
      "original-3d-street-food-cart",
    );
    expect(searchStudioBg3dEssentialAssets("original-scene-prop-3d", "칠판").map((item) => item.id)).toContain(
      "original-3d-blackboard",
    );
  });

  it("V11 카탈로그의 6개 GLB는 출처·라이선스 원장과 같은 경로·바이트·SHA를 갖는다", () => {
    const entries = listStudioBg3dEssentialAssetsByCategory("kitbash-v11-prop-3d");
    const root = path.join(WEB_PUBLIC_DIR, "studio-assets/kitbash-v11");
    const files = fs.readdirSync(root).filter((name) => name.endsWith(".glb")).sort();
    expect(entries.map((entry) => path.basename(entry.glbUrl)).sort()).toEqual(files);
    expect(v11Provenance.files.map((record) => record.file).sort()).toEqual(files);
    expect(v11Provenance.thumbnails.map((record) => record.file).sort()).toEqual(entries.map((entry) => `thumbnails/${path.basename(entry.glbUrl, ".glb")}.png`).sort());
    expect(v11Provenance.license).toBe("CC0-1.0");
    expect(v11Provenance.externalSources).toEqual([]);
    const licenses = fs.readFileSync(path.join(root, "LICENSES.md"), "utf8");
    for (const record of v11Provenance.files) {
      const bytes = fs.readFileSync(path.join(root, record.file));
      expect(bytes.byteLength).toBe(record.bytes);
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(record.sha256);
      expect(licenses).toContain(record.file);
    }
    for (const record of v11Provenance.thumbnails) {
      const bytes = fs.readFileSync(path.join(root, record.file));
      expect(bytes.byteLength).toBe(record.bytes);
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(record.sha256);
    }
  });

  it("V12 플래그십 히어로 카탈로그의 4개 GLB는 출처·라이선스 원장과 같은 경로·바이트·SHA를 갖는다", async () => {
    const entries = listStudioBg3dEssentialAssetsByCategory("blender-hero-v12-prop-3d");
    expect(entries).toHaveLength(4);
    const root = path.join(WEB_PUBLIC_DIR, "studio-assets/blender-hero-v12");
    const files = fs.readdirSync(root).filter((name) => name.endsWith(".glb")).sort();
    expect(entries.map((entry) => path.basename(entry.glbUrl)).sort()).toEqual(files);
    expect(v12Provenance.files.map((record) => record.file).sort()).toEqual(files);
    expect(v12Provenance.thumbnails.map((record) => record.file).sort()).toEqual(
      entries.map((entry) => `thumbnails/${path.basename(entry.glbUrl, ".glb")}.png`).sort(),
    );
    expect(v12Provenance.license).toBe("CC0-1.0");
    expect(v12Provenance.externalSources).toEqual([]);
    const licenses = fs.readFileSync(path.join(root, "LICENSES.md"), "utf8");
    for (const record of v12Provenance.files) {
      const bytes = fs.readFileSync(path.join(root, record.file));
      expect(bytes.byteLength).toBe(record.bytes);
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(record.sha256);
      expect(licenses).toContain(record.file);
    }
    for (const record of v12Provenance.thumbnails) {
      const bytes = fs.readFileSync(path.join(root, record.file));
      expect(bytes.byteLength).toBe(record.bytes);
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(record.sha256);
    }
    const loader = new GLTFLoader();
    const bustBytes = fs.readFileSync(path.join(root, "webtoon-shaper-anime-bust-v12.glb"));
    const bustScene = (await loader.parseAsync(Uint8Array.from(bustBytes).buffer, "")).scene;
    const bustBounds = new Box3().setFromObject(bustScene);
    expect(bustBounds.getSize(new Vector3()).y).toBeGreaterThan(0.35);
  });

  it("V13 모델러 플래그십 카탈로그의 8개 GLB는 출처·라이선스 원장과 같은 경로·바이트·SHA를 갖는다", async () => {
    const entries = listStudioBg3dEssentialAssetsByCategory("blender-modeler-kit-v13-prop-3d");
    expect(entries).toHaveLength(8);
    const root = path.join(WEB_PUBLIC_DIR, "studio-assets/blender-modeler-kit-v13");
    const files = fs.readdirSync(root).filter((name) => name.endsWith(".glb")).sort();
    expect(entries.map((entry) => path.basename(entry.glbUrl)).sort()).toEqual(files);
    expect(v13Provenance.files.map((record) => record.file).sort()).toEqual(files);
    expect(v13Provenance.thumbnails.map((record) => record.file).sort()).toEqual(
      entries.map((entry) => `thumbnails/${path.basename(entry.glbUrl, ".glb")}.png`).sort(),
    );
    expect(v13Provenance.license).toBe("CC0-1.0");
    expect(v13Provenance.externalSources).toEqual([]);
    const licenses = fs.readFileSync(path.join(root, "LICENSES.md"), "utf8");
    for (const record of v13Provenance.files) {
      const bytes = fs.readFileSync(path.join(root, record.file));
      expect(bytes.byteLength).toBe(record.bytes);
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(record.sha256);
      expect(licenses).toContain(record.file);
    }
    for (const record of v13Provenance.thumbnails) {
      const bytes = fs.readFileSync(path.join(root, record.file));
      expect(bytes.byteLength).toBe(record.bytes);
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(record.sha256);
    }
    const loader = new GLTFLoader();
    for (const slug of ["webtoon-modular-arch-window-v13", "webtoon-hanok-paljak-pavilion-bay-v13", "webtoon-ornate-clocktower-gear-core-v13"]) {
      const glbBytes = fs.readFileSync(path.join(root, `${slug}.glb`));
      const glbScene = (await loader.parseAsync(Uint8Array.from(glbBytes).buffer, "")).scene;
      expect(new Box3().setFromObject(glbScene).getSize(new Vector3()).y).toBeGreaterThan(1.2);
    }
  });

  it("V14 정밀 배경 베이 카탈로그의 6개 GLB는 출처·라이선스 원장과 같은 경로·바이트·SHA를 갖고 전원 높이 2.5m 초과 미터 규격이다", async () => {
    const entries = listStudioBg3dEssentialAssetsByCategory("blender-precision-bg-v14-prop-3d");
    expect(entries).toHaveLength(6);
    const root = path.join(WEB_PUBLIC_DIR, "studio-assets/blender-precision-bg-v14");
    const files = fs.readdirSync(root).filter((name) => name.endsWith(".glb")).sort();
    expect(entries.map((entry) => path.basename(entry.glbUrl)).sort()).toEqual(files);
    expect(v14Provenance.files.map((record) => record.file).sort()).toEqual(files);
    expect(v14Provenance.thumbnails.map((record) => record.file).sort()).toEqual(
      entries.map((entry) => `thumbnails/${path.basename(entry.glbUrl, ".glb")}.png`).sort(),
    );
    expect(v14Provenance.license).toBe("CC0-1.0");
    expect(v14Provenance.units).toBe("meter");
    expect(v14Provenance.externalSources).toEqual([]);
    const licenses = fs.readFileSync(path.join(root, "LICENSES.md"), "utf8");
    const loader = new GLTFLoader();
    for (const record of v14Provenance.files) {
      const bytes = fs.readFileSync(path.join(root, record.file));
      expect(bytes.byteLength).toBe(record.bytes);
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(record.sha256);
      expect(licenses).toContain(record.file);
      const glbScene = (await loader.parseAsync(Uint8Array.from(bytes).buffer, "")).scene;
      const bounds = new Box3().setFromObject(glbScene);
      expect(bounds.getSize(new Vector3()).y, record.file).toBeGreaterThan(2.5);
    }
    for (const record of v14Provenance.thumbnails) {
      const bytes = fs.readFileSync(path.join(root, record.file));
      expect(bytes.byteLength).toBe(record.bytes);
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(record.sha256);
    }
  });

  it("V15 아티잔 아틀리에 카탈로그의 8개 GLB는 출처·라이선스 원장과 같은 경로·바이트·SHA를 갖는다", async () => {
    // jsdom에는 이미지 디코더가 없다. 노드의 blob URL로 내장 PNG를 실제로 읽는다.
    const decodeBitmap = vi.fn(async (source: Blob) => decodePng(new Uint8Array(await source.arrayBuffer())));
    vi.stubGlobal("Blob", NodeBlob);
    vi.stubGlobal("URL", NodeURL);
    vi.stubGlobal("createImageBitmap", decodeBitmap);
    const entries = listStudioBg3dEssentialAssetsByCategory("blender-artisan-v15-prop-3d");
    expect(entries).toHaveLength(8);
    const root = path.join(WEB_PUBLIC_DIR, "studio-assets/blender-artisan-v15");
    const files = fs.readdirSync(root).filter((name) => name.endsWith(".glb")).sort();
    expect(entries.map((entry) => path.basename(entry.glbUrl)).sort()).toEqual(files);
    expect(v15Provenance.files.map((record) => record.file).sort()).toEqual(files);
    expect(v15Provenance.thumbnails.map((record) => record.file).sort()).toEqual(
      entries.map((entry) => `thumbnails/${path.basename(entry.glbUrl, ".glb")}.png`).sort(),
    );
    expect(v15Provenance.license).toBe("CC0-1.0");
    expect(v15Provenance.units).toBe("meter");
    expect(v15Provenance.externalSources).toEqual([]);
    const licenses = fs.readFileSync(path.join(root, "LICENSES.md"), "utf8");
    const loader = new GLTFLoader();
    for (const record of v15Provenance.files) {
      const bytes = fs.readFileSync(path.join(root, record.file));
      expect(bytes.byteLength).toBe(record.bytes);
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(record.sha256);
      expect(licenses).toContain(record.file);
      const glbScene = (await loader.parseAsync(Uint8Array.from(bytes).buffer, "")).scene;
      expect(new Box3().setFromObject(glbScene).getSize(new Vector3()).y, record.file).toBeGreaterThan(0.3);
    }
    expect(decodeBitmap).toHaveBeenCalledTimes(2);
    for (const result of decodeBitmap.mock.results) {
      expect(await result.value).toMatchObject({ width: 512, height: 256 });
    }
    for (const record of v15Provenance.thumbnails) {
      const bytes = fs.readFileSync(path.join(root, record.file));
      expect(bytes.byteLength).toBe(record.bytes);
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(record.sha256);
    }
  });

  it("V16 블렌더 5.3 뤼미에르 아틀리에 카탈로그의 6개 GLB는 출처·라이선스 원장과 같은 경로·바이트·SHA를 갖는다", async () => {
    const entries = listStudioBg3dEssentialAssetsByCategory("blender-lumiere-v16-prop-3d");
    expect(entries).toHaveLength(6);
    const root = path.join(WEB_PUBLIC_DIR, "studio-assets/blender-lumiere-v16");
    const files = fs.readdirSync(root).filter((name) => name.endsWith(".glb")).sort();
    expect(entries.map((entry) => path.basename(entry.glbUrl)).sort()).toEqual(files);
    expect(v16Provenance.files.map((record) => record.file).sort()).toEqual(files);
    expect(v16Provenance.thumbnails.map((record) => record.file).sort()).toEqual(
      entries.map((entry) => `thumbnails/${path.basename(entry.glbUrl, ".glb")}.png`).sort(),
    );
    expect(v16Provenance.license).toBe("CC0-1.0");
    expect(v16Provenance.units).toBe("meter");
    expect(v16Provenance.blenderVersion).toBe("5.3.0");
    expect(v16Provenance.externalSources).toEqual([]);
    const licenses = fs.readFileSync(path.join(root, "LICENSES.md"), "utf8");
    const loader = new GLTFLoader();
    for (const record of v16Provenance.files) {
      const bytes = fs.readFileSync(path.join(root, record.file));
      expect(bytes.byteLength).toBe(record.bytes);
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(record.sha256);
      expect(licenses).toContain(record.file);
      const glbScene = (await loader.parseAsync(Uint8Array.from(bytes).buffer, "")).scene;
      expect(new Box3().setFromObject(glbScene).getSize(new Vector3()).y, record.file).toBeGreaterThan(0.5);
    }
    for (const record of v16Provenance.thumbnails) {
      const bytes = fs.readFileSync(path.join(root, record.file));
      expect(bytes.byteLength).toBe(record.bytes);
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(record.sha256);
    }
  });

  it("실제 V11 GLB에 높이 1.5m 블라인드와 방송 스피커의 장착부·그릴·드라이버가 들어 있다", async () => {
    const loader = new GLTFLoader();
    const load = async (slug: string) => {
      const bytes = fs.readFileSync(path.join(WEB_PUBLIC_DIR, `studio-assets/kitbash-v11/${slug}.glb`));
      return (await loader.parseAsync(Uint8Array.from(bytes).buffer, "")).scene;
    };
    const blind = await load("window-venetian-blind-pelmet");
    const bounds = new Box3().setFromObject(blind);
    expect(bounds.getSize(new Vector3()).y).toBeCloseTo(1.5, 6);
    expect(bounds.max.y).toBeCloseTo(0, 6);
    expect(blind.getObjectByName("BlindBottomRail")).toBeDefined();
    const classroom = await load("classroom-ceiling-speaker-projector");
    for (const component of ["BroadcastSpeakerMount", "BroadcastSpeakerCabinet", "BroadcastSpeakerGrille", "BroadcastSpeakerDriver"]) {
      expect(classroom.getObjectByName(component)).toBeDefined();
    }
  });

  it("fetches a verified GLB binary and wraps it in a model/gltf-binary File", async () => {
    const sample = findStudioBg3dEssentialAsset("pose-walking-3d")!;
    const glbDiskPath = path.join(WEB_PUBLIC_DIR, sample.glbUrl.replace(/^\//u, ""));
    const diskBytes = fs.readFileSync(glbDiskPath);
    const arrayBuffer = diskBytes.buffer.slice(
      diskBytes.byteOffset,
      diskBytes.byteOffset + diskBytes.byteLength,
    );

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      arrayBuffer: async () => arrayBuffer,
    });

    const file = await fetchStudioBg3dEssentialGlbAsFile(
      sample,
      mockFetch as unknown as typeof fetch,
    );
    expect(file.name).toBe("ToonStudio-pose-walking-3d.glb");
    expect(file.type).toBe("model/gltf-binary");
    expect(file.size).toBe(diskBytes.byteLength);
  });

  it("renders StudioBg3dEssentialPosePropPanel and toggles 3면도 turnaround guide, category filters, and search", () => {
    const onFile = vi.fn();
    render(<StudioBg3dEssentialPosePropPanel onFile={onFile} />);

    expect(screen.getByText(/포즈 3면도와 소품 미리보기/u)).toBeTruthy();
    expect(screen.getByRole("heading", { name: /147종/u })).toBeTruthy();
    fireEvent.click(screen.getByTestId("bg3d-essential-pose-prop-toggle"));
    expect(screen.getByTestId("bg3d-essential-item-pose-neutral-3d")).toBeTruthy();
    expect(screen.getByTestId("bg3d-essential-item-prop-desk")).toBeTruthy();
    expect(screen.getByTestId("bg3d-essential-item-refined-v8-blackboard")).toBeTruthy();
    expect(screen.getByTestId("bg3d-essential-item-original-3d-blackboard")).toBeTruthy();
    expect(screen.getByTestId("bg3d-essential-item-original-3d-cyber-katana")).toBeTruthy();

    fireEvent.click(screen.getByTestId("bg3d-essential-turnaround-btn-pose-neutral-3d"));
    expect(screen.getByTestId("bg3d-essential-turnaround-viewer")).toBeTruthy();

    fireEvent.click(screen.getByTestId("bg3d-essential-cat-kitbash-v10-prop-3d"));
    expect(screen.getByTestId("bg3d-essential-item-kitbash-v10-alley-ac-meter-pipe-wall-v10")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "천장·벽면 소품 (6)" }));
    expect(screen.getByTestId("bg3d-essential-item-kitbash-v11-window-venetian-blind-pelmet")).toBeTruthy();
    expect(screen.getAllByText("CC0-1.0 · 천장·벽면 소품")).toHaveLength(6);
    expect(screen.getByText("6종 표시")).toBeTruthy();
    expect(screen.queryByTestId("bg3d-essential-item-kitbash-v10-alley-ac-meter-pipe-wall-v10")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "건물·복도·승강장 (6)" }));
    expect(screen.getByTestId("bg3d-essential-item-blender-precision-bg-v14-modern-corner-bakery-cafe-bay-v14")).toBeTruthy();
    expect(screen.getAllByText("CC0-1.0 · 건물·복도·승강장")).toHaveLength(6);

    fireEvent.click(screen.getByTestId("bg3d-essential-cat-original-scene-prop-3d"));
    expect(screen.queryByTestId("bg3d-essential-item-pose-neutral-3d")).toBeNull();
    expect(screen.getByTestId("bg3d-essential-item-original-3d-street-food-cart")).toBeTruthy();

    fireEvent.change(screen.getByTestId("bg3d-essential-search-input"), {
      target: { value: "포장마차" },
    });
    expect(screen.getByTestId("bg3d-essential-item-original-3d-street-food-cart")).toBeTruthy();
    expect(screen.queryByTestId("bg3d-essential-item-original-3d-blackboard")).toBeNull();
  });

  it("원본 사진을 다른 모델로 대체하지 않고 선택한 GLB 한 개만 미리 본다", async () => {
    const onFile = vi.fn();
    render(<StudioBg3dEssentialPosePropPanel defaultExpanded onFile={onFile} />);
    expect(screen.queryByTestId("selected-prop-preview")).toBeNull();
    const original = screen.getByTestId("bg3d-essential-item-original-3d-mailbox");
    const refined = screen.getByTestId("bg3d-essential-item-refined-v8-mailbox");
    expect(original.querySelector("img")).toBeNull();
    expect(refined.querySelector("img")?.getAttribute("src")).toBe("/assets/3d/refined-v8/thumbnails/mailbox.png");
    expect(screen.queryByTestId("bg3d-essential-upgrade-v8-original-3d-mailbox")).toBeNull();
    fireEvent.click(screen.getByTestId("bg3d-essential-preview-original-3d-mailbox"));
    const preview = await screen.findByTestId("selected-prop-preview");
    expect(preview.getAttribute("data-source")).toBe("/assets/3d/mailbox.glb");
    expect(preview.getAttribute("data-cache-key")).toBe("gltf:/assets/3d/mailbox.glb");
    fireEvent.click(screen.getByTestId("bg3d-essential-preview-original-3d-royal-throne"));
    expect((await screen.findByTestId("selected-prop-preview")).getAttribute("data-source")).toBe("/assets/3d/royal_throne.glb");
    fireEvent.click(screen.getByTestId("bg3d-essential-cat-original-scene-prop-3d"));
    expect(screen.queryByTestId("selected-prop-preview")).toBeNull();
    const shortcut = screen.getByTestId("bg3d-essential-upgrade-v8-original-3d-mailbox");
    expect(shortcut.querySelector("img")?.getAttribute("src")).toBe("/assets/3d/refined-v8/thumbnails/mailbox.png");
    expect(shortcut.getAttribute("aria-label")).toBe("거리 우체통 · 정밀형 · 바닥에 배치");
    expect(onFile).not.toHaveBeenCalled();
  });

  it("모든 가져오기 버튼은 모델과 배치 방식을 구분하고 버전 표기 없이 좁은 패널에 맞춘다", () => {
    render(<StudioBg3dEssentialPosePropPanel defaultExpanded onFile={vi.fn()} />);
    const panel = screen.getByTestId("bg3d-essential-pose-prop-panel");
    expect(panel.textContent).not.toMatch(/\bv\d+\b/iu);
    expect(panel.querySelector(".truncate")).toBeNull();
    expect(screen.getByTestId("bg3d-essential-item-prop-desk").parentElement?.className).toContain("auto-fit");
    for (const button of panel.querySelectorAll("button")) {
      expect(button.classList.contains("min-h-11")).toBe(true);
      expect(button.classList.contains("min-w-11")).toBe(true);
    }
    const actions = screen.getAllByTestId(/^bg3d-essential-import-/u).map(button => button.getAttribute("aria-label"));
    expect(new Set(actions).size).toBe(147);
    expect(actions).toContain("거리 우편함 · 원본 · 바닥에 배치");
    expect(actions).toContain("상점 돌출 간판 · 정밀형 · 자유 배치");
    expect(actions).toContain("축제 여우 가면 · 정밀형 · 자유 배치");
  });

  it("원본 모델을 다시 찾을 수 있고 새 배치 목록과 검색에서는 결함이 있는 두 모델만 빠진다", () => {
    const onFile = vi.fn();
    render(<StudioBg3dEssentialPosePropPanel onFile={onFile} />);
    fireEvent.click(screen.getByRole("button", { name: "포즈·소품 147종 열기" }));
    expect(screen.getByTestId("bg3d-essential-cat-all").textContent).toBe("전체 (147)");
    expect(screen.getAllByTestId(/^bg3d-essential-item-/u)).toHaveLength(147);
    expect(screen.getByTestId("bg3d-essential-item-original-3d-atelier-shoulder-bag")).toBeTruthy();
    expect(screen.getByTestId("bg3d-essential-item-original-3d-fantasy-magic-chest")).toBeTruthy();
    const search = screen.getByTestId("bg3d-essential-search-input");
    for (const [slug, category, count] of [
      ["potted_monstera", "original-scene-prop-3d", 32],
      ["ramen_bowl", "original-hand-wear-prop-3d", 34],
    ] as const) {
      const id = `original-3d-${slug.replaceAll("_", "-")}`;
      const original = findStudioBg3dEssentialAsset(id);
      if (!original) throw new Error(`원고 복원용 모델 누락 ${id}`);
      expect(original).toMatchObject({ category, glbUrl: `/assets/3d/${slug}.glb` });
      expect(screen.queryByTestId(`bg3d-essential-item-${id}`)).toBeNull();
      const filter = screen.getByTestId(`bg3d-essential-cat-${category}`);
      expect(filter.textContent).toContain(`(${count})`);
      expect(filter.title).toContain(`${count}종`);
      fireEvent.click(filter);
      expect(screen.getAllByTestId(/^bg3d-essential-item-/u)).toHaveLength(count);
      fireEvent.change(search, { target: { value: original.labelKo } });
      expect(screen.getByText("0종 표시")).toBeTruthy();
      expect(screen.queryByTestId(`bg3d-essential-import-${id}`)).toBeNull();
      fireEvent.change(search, { target: { value: "" } });
      fireEvent.click(screen.getByTestId("bg3d-essential-cat-all"));
    }
    expect(onFile).not.toHaveBeenCalled();
  });

  it("다중 배치 패널에서 두 모델의 신규 추가만 숨기고 배치한 인스턴스의 제거는 유지한다", () => {
    const manager = new StudioMultiObjectLayoutManager();
    const plant = manager.addCatalogProp("prop_potted_monstera");
    const bowl = manager.addCatalogProp("prop_ramen_bowl");
    if (!plant || !bowl) throw new Error("다중 배치 원본 소품 누락");
    const props = {
      objects: [plant, bowl],
      onObjectsChange: vi.fn(),
      onDuplicate: vi.fn(),
      onRemove: vi.fn(),
      onSnapToFloor: vi.fn(),
      onApplyRoomPreset: vi.fn(),
    };
    const onAddCatalogProp = vi.fn();
    const { rerender } = render(<StudioMultiObjectPanel {...props} onAddCatalogProp={onAddCatalogProp} />);
    fireEvent.click(screen.getByText("전체 (288)"));
    expect(screen.queryByTitle(plant.name)).toBeNull();
    expect(screen.queryByTitle(bowl.name)).toBeNull();
    fireEvent.click(screen.getByTitle("마법 보물상자"));
    expect(onAddCatalogProp).toHaveBeenCalledExactlyOnceWith("prop_magic_chest");
    fireEvent.click(screen.getByText("가구·일상"));
    expect(screen.queryByTitle(plant.name)).toBeNull();
    rerender(<StudioMultiObjectPanel {...props} />);
    fireEvent.click(screen.getByText("음식·식기"));
    expect(screen.queryByTitle(bowl.name)).toBeNull();
    fireEvent.click(screen.getByTitle("세라믹 머그컵"));
    expect(props.onObjectsChange).toHaveBeenCalledExactlyOnceWith([
      plant, bowl, expect.objectContaining({ modelUrl: "/assets/3d/everyday_mug.glb" }),
    ]);
    for (const object of props.objects) {
      fireEvent.click(screen.getByLabelText(`${object.name} 삭제`));
      expect(props.onRemove).toHaveBeenLastCalledWith(object.id);
    }
  });

  it("원본 배경 10종과 Cycles 12세트(48 PNG)를 보존하고 검사를 통과한 장면만 패널에서 선택한다", () => {
    // 원본 41종은 복구용으로 보존하되, 토폴로지 검사에서 탈락한 8종은 새 선택에서 제외한다.
    const cc0Candidates = STUDIO_BG3D_ENVIRONMENT_CANDIDATES.filter(
      (asset) => asset.provenance.license === "CC0-1.0",
    );
    const blocked = STUDIO_BG3D_ASSET_REVIEW_RECEIPTS.filter(
      (receipt) => receipt.checks.topology === "failed",
    );
    expect(cc0Candidates).toHaveLength(41);
    expect(blocked).toHaveLength(8);
    expect(STUDIO_BG3D_CC0_ENVIRONMENT_ASSETS).toHaveLength(33);
    expect(STUDIO_BG3D_CC0_ENVIRONMENT_ASSETS).toEqual(
      cc0Candidates.filter((asset) => !blocked.some(
        (receipt) => receipt.assetId === asset.id && receipt.sha256 === asset.sha256,
      )),
    );
    expect(STUDIO_BG3D_ENVIRONMENT_ASSETS_AUTHORED_V1).toHaveLength(10);
    expect(STUDIO_BG3D_ENVIRONMENT_CYCLES_PASSES).toHaveLength(12);

    for (const authored of STUDIO_BG3D_ENVIRONMENT_ASSETS_AUTHORED_V1) {
      expect(fs.existsSync(path.join(WEB_PUBLIC_DIR, authored.url.replace(/^\//u, "")))).toBe(true);
      expect(
        fs.existsSync(path.join(WEB_PUBLIC_DIR, authored.thumbnailUrl.replace(/^\//u, ""))),
      ).toBe(true);
    }

    for (const passes of STUDIO_BG3D_ENVIRONMENT_CYCLES_PASSES) {
      const plan = buildStudioBg3dCyclesCompositorLayerPlan(passes.environmentId);
      expect(plan).toHaveLength(4);
      for (const layer of plan!) {
        expect(fs.existsSync(path.join(WEB_PUBLIC_DIR, layer.url.replace(/^\//u, "")))).toBe(true);
      }
    }

    const onAdd = vi.fn();
    render(<StudioBg3dAuthoredEnvironmentCyclesPanel onAdd={onAdd} />);

    fireEvent.click(screen.getByTestId("bg3d-authored-cycles-toggle"));
    expect(screen.getByTestId("bg3d-authored-v1-section")).toBeTruthy();

    const firstAuthoredId = STUDIO_BG3D_ENVIRONMENT_ASSETS_AUTHORED_V1[0]!.id;
    fireEvent.click(screen.getByTestId(`bg3d-authored-add-${firstAuthoredId}`));
    expect(onAdd).toHaveBeenCalledWith(firstAuthoredId);

    fireEvent.click(screen.getByTestId("bg3d-tab-cycles-v6"));
    expect(screen.getByTestId("bg3d-cycles-v6-section")).toBeTruthy();

    const cyclesSelect = screen.getByTestId<HTMLSelectElement>("bg3d-cycles-v6-select");
    expect([...cyclesSelect.options].map((option) => option.value)).not.toContain(
      "ts-bg3d-compact_apartment_interior-v6",
    );
    const firstSelectableScene = "ts-bg3d-stylized_cafe_interior-v6";
    expect(cyclesSelect.value).toBe(firstSelectableScene);
    fireEvent.click(screen.getByTestId("bg3d-cycles-pass-btn-depth"));
    expect(screen.getByTestId("bg3d-cycles-active-pass-preview").textContent).toContain(
      "Depth Mist Guide",
    );

    // Toggle depth pass visibility and adjust opacity, then export 4-layer PSD
    fireEvent.click(screen.getByTestId("bg3d-cycles-toggle-visible-depth"));
    fireEvent.change(screen.getByTestId("bg3d-cycles-opacity-depth"), {
      target: { value: "65" },
    });
    fireEvent.click(screen.getByTestId("bg3d-cycles-export-psd"));
    expect(screen.getByTestId("bg3d-cycles-psd-receipt").textContent).toContain(
      `PSD 생성 완료: ${firstSelectableScene}-cycles-4pass.psd (4레이어`,
    );

    fireEvent.click(screen.getByTestId("bg3d-cycles-v6-add-scene"));
    expect(onAdd).toHaveBeenLastCalledWith(firstSelectableScene);
  });

  it("resolves all 11 V8 refined hero prop counterparts and composites 4-pass Cycles PSD buffers accurately", () => {
    const matchingOriginals = STUDIO_BG3D_ESSENTIAL_POSE_PROP_CATALOG.filter(
      (entry) => resolveStudioBg3dRefinedV8PropCounterpart(entry) !== null,
    );
    expect(matchingOriginals).toHaveLength(11);
    expect(resolveStudioBg3dRefinedV8PropCounterpart("original-3d-blackboard")?.id).toBe(
      "refined-v8-blackboard",
    );
    expect(resolveStudioBg3dRefinedV8PropCounterpart("refined-v8-blackboard")).toBeNull();
    for (const original of matchingOriginals) {
      const refined = resolveStudioBg3dRefinedV8PropCounterpart(original);
      if (!refined) throw new Error(original.id + " 정밀형 누락");
      expect(original.previewUrl).toBeNull();
      expect(refined.previewUrl).toBe(refined.glbUrl.replace("/refined-v8/", "/refined-v8/thumbnails/").replace(".glb", ".png"));
      expect(refined.mount).toBe(original.mount);
      expect(refined.classification).toBe(original.classification);
    }

    const basePlan = buildStudioBg3dCyclesCompositorLayerPlan(
      "ts-bg3d-compact_apartment_interior-v6",
    )!;
    const overridden = applyStudioBg3dCyclesLayerOverrides(basePlan, {
      depth: { visible: true, opacity: 0.5 },
    });
    expect(overridden.find((l) => l.pass === "depth")?.visible).toBe(true);
    expect(overridden.find((l) => l.pass === "depth")?.opacity).toBe(0.5);

    const w = 4;
    const h = 4;
    const fill = (r: number, g: number, b: number) => {
      const arr = new Uint8ClampedArray(w * h * 4);
      for (let i = 0; i < arr.length; i += 4) {
        arr[i] = r;
        arr[i + 1] = g;
        arr[i + 2] = b;
        arr[i + 3] = 255;
      }
      return arr;
    };
    const buffers = {
      beauty: fill(200, 180, 160),
      ao: fill(128, 128, 128),
      normal: fill(128, 128, 255),
      depth: fill(220, 220, 240),
    };
    const composite = compositeStudioBg3dCyclesLayers(w, h, overridden, buffers);
    expect(composite).toHaveLength(w * h * 4);
    expect(composite[3]).toBe(255);

    const psdResult = buildStudioBg3dCyclesMultiPassPsd({
      environmentId: "ts-bg3d-compact_apartment_interior-v6",
      title: "Compact Apartment Cycles",
      width: w,
      height: h,
      layers: overridden,
      buffers,
    });
    expect(psdResult.layerNames).toHaveLength(4);
    expect(psdResult.visiblePassCount).toBe(3);
    expect(psdResult.byteLength).toBeGreaterThan(64);
  });

  it("renders 3D Shaper 8-Universe Customizer in StudioBg3dWebtoonBackgroundPicker and builds world with VARCO hero props", () => {
    const committed: unknown[] = [];
    const onBuild = vi.fn((buildParts: (existingCount: number, view: { position: readonly [number, number, number]; target: readonly [number, number, number] }) => unknown[]) => {
      const parts = buildParts(0, { position: [0, 2, 10], target: [0, 1, 0] });
      committed.push(parts);
      return true;
    });

    render(
      <StudioBg3dWebtoonBackgroundPicker
        autoCutaway={false}
        onAutoCutawayChange={vi.fn()}
        onBuild={onBuild}
      />,
    );

    fireEvent.click(screen.getByTestId("bg3d-world-shaper-toggle"));
    expect(screen.getByTestId("bg3d-world-shaper-section")).toBeTruthy();

    fireEvent.change(screen.getByTestId("bg3d-world-shaper-universe-select"), {
      target: { value: "romance-fantasy-palace" },
    });
    fireEvent.change(screen.getByTestId("bg3d-world-shaper-mood-select"), {
      target: { value: "sunset-romance" },
    });
    fireEvent.change(screen.getByTestId("bg3d-world-shaper-blend-range"), {
      target: { value: "75" },
    });

    fireEvent.click(screen.getByTestId("bg3d-world-shaper-build-btn"));
    expect(onBuild).toHaveBeenCalledTimes(1);
    expect(committed).toHaveLength(1);
    expect((committed[0] as unknown[]).length).toBeGreaterThan(20);
  });

  it("renders 6 Architectural Room Surface Kits and 82 CC0 2K PBR floor/wall selectors in StudioBg3dRoomBuilderPanel", () => {
    const onSpecChange = vi.fn();
    const initialSpec = clampStudioBg3dRoomSpec({ width: 6, depth: 5 });

    render(
      <StudioBg3dRoomBuilderPanel
        spec={initialSpec}
        onSpecChange={onSpecChange}
        onApplyPreset={vi.fn()}
        onInsert={() => []}
      />,
    );

    expect(screen.getByTestId("bg3d-room-surface-kit-bar")).toBeTruthy();
    fireEvent.click(screen.getByTestId("bg3d-room-surface-kit-classroom_wood_plaster"));
    expect(onSpecChange).toHaveBeenCalledWith(
      expect.objectContaining({
        floorMaterialId: "polyhaven-wood-floor",
        wallMaterialId: "polyhaven-white-rough-plaster",
      }),
    );

    fireEvent.change(screen.getByTestId("bg3d-room-floor-material-select"), {
      target: { value: "polyhaven-marble-tiles" },
    });
    expect(onSpecChange).toHaveBeenCalledWith(
      expect.objectContaining({
        floorMaterialId: "polyhaven-marble-tiles",
      }),
    );
  });
});
