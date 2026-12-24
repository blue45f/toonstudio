import { describe, expect, it } from "vitest";

import {
  STUDIO_BG3D_CAPTURE_ASPECT_MAX,
  STUDIO_BG3D_CAPTURE_ASPECT_MIN,
  STUDIO_BG3D_CAPTURE_ASPECT_PRESETS,
  STUDIO_BG3D_CAPTURE_VIEW_OFFSET_UNIT,
  createStudioBg3dDocumentCaptureAspectPreset,
  listStudioBg3dCaptureAspectPresets,
  matchStudioBg3dCaptureAspectPreset,
  normalizeStudioBg3dCaptureAspectRatio,
  resolveStudioBg3dCaptureFrame,
  resolveStudioBg3dCaptureFrameCameraSettings,
  resolveStudioBg3dCaptureViewOffset,
} from "./studio-bg3d-capture-frame-geometry";
import { resolveStudioBg3dLtCaptureSize } from "./studio-bg3d-lt-capture-size";
import { deriveStudioBg3dVanishingPoints } from "./studio-bg3d-perspective-bridge";

import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";

const CAMERA: StudioBg3dCameraSettings = {
  position: [6, 4, 9],
  target: [0, 1, 0],
  fovDegrees: 50,
  projection: "perspective",
  zoom: 1,
};

/** 실제 투영이 보는 반화각 탄젠트. 세로는 fov/zoom, 가로는 거기에 비율을 곱한 값이다. */
function halfTangents(camera: StudioBg3dCameraSettings, aspect: number) {
  const vertical = Math.tan((camera.fovDegrees * Math.PI) / 360) / (camera.zoom ?? 1);
  return { horizontal: vertical * aspect, vertical };
}

describe("resolveStudioBg3dCaptureFrame", () => {
  it("follows the viewport exactly when the document has no explicit aspect", () => {
    for (const aspectRatio of [undefined, null]) {
      expect(
        resolveStudioBg3dCaptureFrame({
          viewportWidth: 1_512,
          viewportHeight: 851,
          aspectRatio,
        }),
      ).toEqual({
        x: 0,
        y: 0,
        width: 1_512,
        height: 851,
        aspectRatio: 1_512 / 851,
        fit: "exact",
        followsViewport: true,
        scaleX: 1,
        scaleY: 1,
      });
    }
  });

  it("pillarboxes a capture narrower than the viewport and keeps full height", () => {
    const frame = resolveStudioBg3dCaptureFrame({
      viewportWidth: 1_600,
      viewportHeight: 900,
      aspectRatio: 1,
    });
    expect(frame).toEqual({
      x: 350,
      y: 0,
      width: 900,
      height: 900,
      aspectRatio: 1,
      fit: "pillarbox",
      followsViewport: false,
      scaleX: 1_600 / 900,
      scaleY: 1,
    });
  });

  it("letterboxes a capture wider than the viewport and keeps full width", () => {
    const frame = resolveStudioBg3dCaptureFrame({
      viewportWidth: 900,
      viewportHeight: 1_600,
      aspectRatio: 1,
    });
    expect(frame).toEqual({
      x: 0,
      y: 350,
      width: 900,
      height: 900,
      aspectRatio: 1,
      fit: "letterbox",
      followsViewport: false,
      scaleX: 1,
      scaleY: 1_600 / 900,
    });
  });

  it("never leaves the viewport and always stays centred", () => {
    for (const [viewportWidth, viewportHeight] of [[1_280, 720], [640, 1_136], [1_000, 1_000]] as const) {
      for (const aspectRatio of [0.25, 0.5625, 0.75, 1, 4 / 3, 16 / 9, 4]) {
        const frame = resolveStudioBg3dCaptureFrame({ viewportWidth, viewportHeight, aspectRatio });
        expect(frame).not.toBeNull();
        expect(frame!.width).toBeLessThanOrEqual(viewportWidth + 1e-9);
        expect(frame!.height).toBeLessThanOrEqual(viewportHeight + 1e-9);
        expect(frame!.x).toBeCloseTo((viewportWidth - frame!.width) / 2, 9);
        expect(frame!.y).toBeCloseTo((viewportHeight - frame!.height) / 2, 9);
        expect(frame!.width / frame!.height).toBeCloseTo(aspectRatio, 9);
        expect(frame!.scaleX).toBeGreaterThanOrEqual(1 - 1e-9);
        expect(frame!.scaleY).toBeGreaterThanOrEqual(1 - 1e-9);
        // contain-fit이므로 한 축은 반드시 뷰포트를 꽉 채운다.
        expect(Math.min(frame!.scaleX, frame!.scaleY)).toBeCloseTo(1, 9);
      }
    }
  });

  it("treats an explicit ratio equal to the viewport as an uncropped frame", () => {
    const frame = resolveStudioBg3dCaptureFrame({
      viewportWidth: 1_920,
      viewportHeight: 1_080,
      aspectRatio: 1_920 / 1_080,
    });
    expect(frame).toMatchObject({ fit: "exact", followsViewport: false, scaleX: 1, scaleY: 1 });
  });

  it("clamps an out-of-contract ratio and fails hostile input closed", () => {
    expect(resolveStudioBg3dCaptureFrame({ viewportWidth: 1_000, viewportHeight: 1_000, aspectRatio: 99 }))
      .toMatchObject({ aspectRatio: STUDIO_BG3D_CAPTURE_ASPECT_MAX });
    expect(resolveStudioBg3dCaptureFrame({ viewportWidth: 1_000, viewportHeight: 1_000, aspectRatio: 0.01 }))
      .toMatchObject({ aspectRatio: STUDIO_BG3D_CAPTURE_ASPECT_MIN });
    for (const input of [
      { viewportWidth: 0, viewportHeight: 100 },
      { viewportWidth: 100, viewportHeight: Number.NaN },
      { viewportWidth: Number.POSITIVE_INFINITY, viewportHeight: 100 },
      { viewportWidth: 100, viewportHeight: 100, aspectRatio: Number.NaN },
      { viewportWidth: 100, viewportHeight: 100, aspectRatio: 0 },
      { viewportWidth: 100, viewportHeight: 100, aspectRatio: -2 },
    ]) {
      expect(resolveStudioBg3dCaptureFrame(input)).toBeNull();
    }
  });

  it("is frozen", () => {
    const frame = resolveStudioBg3dCaptureFrame({
      viewportWidth: 1_600,
      viewportHeight: 900,
      aspectRatio: 1,
    });
    expect(Object.isFrozen(frame)).toBe(true);
  });
});

describe("capture frame FOV preservation", () => {
  it("keeps the vertical FOV when pillarboxing and the horizontal FOV when letterboxing", () => {
    const viewport = { width: 1_600, height: 900 };
    const viewportAspect = viewport.width / viewport.height;
    const base = halfTangents(CAMERA, viewportAspect);

    const pillarbox = resolveStudioBg3dCaptureFrame({
      viewportWidth: viewport.width,
      viewportHeight: viewport.height,
      aspectRatio: 1,
    })!;
    const pillarCamera = resolveStudioBg3dCaptureFrameCameraSettings(CAMERA, pillarbox);
    const pillar = halfTangents(pillarCamera, pillarbox.aspectRatio);
    expect(pillarbox.fit).toBe("pillarbox");
    expect(pillar.vertical).toBeCloseTo(base.vertical, 12);
    expect(pillar.horizontal).toBeLessThan(base.horizontal);
    expect(pillar.horizontal).toBeCloseTo(base.horizontal / pillarbox.scaleX, 12);

    const letterbox = resolveStudioBg3dCaptureFrame({
      viewportWidth: viewport.width,
      viewportHeight: viewport.height,
      aspectRatio: STUDIO_BG3D_CAPTURE_ASPECT_MAX,
    })!;
    const letterCamera = resolveStudioBg3dCaptureFrameCameraSettings(CAMERA, letterbox);
    const letter = halfTangents(letterCamera, letterbox.aspectRatio);
    expect(letterbox.fit).toBe("letterbox");
    expect(letter.horizontal).toBeCloseTo(base.horizontal, 12);
    expect(letter.vertical).toBeLessThan(base.vertical);
    expect(letter.vertical).toBeCloseTo(base.vertical / letterbox.scaleY, 12);
  });

  it("returns the same camera object for an uncropped frame", () => {
    const frame = resolveStudioBg3dCaptureFrame({ viewportWidth: 800, viewportHeight: 600 })!;
    expect(resolveStudioBg3dCaptureFrameCameraSettings(CAMERA, frame)).toBe(CAMERA);
  });

  it("reprojects vanishing points exactly onto the cropped raster", () => {
    const viewport = { width: 1_600, height: 900 };
    for (const aspectRatio of [1, 0.5625, 4 / 3, 4]) {
      const frame = resolveStudioBg3dCaptureFrame({
        viewportWidth: viewport.width,
        viewportHeight: viewport.height,
        aspectRatio,
      })!;
      const full = deriveStudioBg3dVanishingPoints(CAMERA, viewport.width, viewport.height);
      const cropped = deriveStudioBg3dVanishingPoints(
        resolveStudioBg3dCaptureFrameCameraSettings(CAMERA, frame),
        frame.width,
        frame.height,
      );
      expect(cropped).toHaveLength(full.length);
      expect(full.length).toBeGreaterThan(0);
      for (let index = 0; index < full.length; index += 1) {
        // 중앙 크롭은 뷰포트 픽셀 좌표에서 프레임 원점을 뺀 것과 같아야 한다.
        expect(cropped[index]!.x).toBeCloseTo(full[index]!.x - frame.x, 6);
        expect(cropped[index]!.y).toBeCloseTo(full[index]!.y - frame.y, 6);
      }
    }
  });

  it("scales a persisted lens shift with the crop so the shifted view stays put", () => {
    const shifted: StudioBg3dCameraSettings = { ...CAMERA, lensShift: [0.1, -0.05] };
    const viewport = { width: 1_600, height: 900 };
    const frame = resolveStudioBg3dCaptureFrame({
      viewportWidth: viewport.width,
      viewportHeight: viewport.height,
      aspectRatio: 1,
    })!;
    const full = deriveStudioBg3dVanishingPoints(shifted, viewport.width, viewport.height);
    const cropped = deriveStudioBg3dVanishingPoints(
      resolveStudioBg3dCaptureFrameCameraSettings(shifted, frame),
      frame.width,
      frame.height,
    );
    expect(full.length).toBeGreaterThan(0);
    for (let index = 0; index < full.length; index += 1) {
      expect(cropped[index]!.x).toBeCloseTo(full[index]!.x - frame.x, 6);
      expect(cropped[index]!.y).toBeCloseTo(full[index]!.y - frame.y, 6);
    }
  });
});

describe("resolveStudioBg3dCaptureViewOffset", () => {
  it("maps the safe-frame rectangle onto the renderer view window unchanged", () => {
    const viewport = { width: 1_600, height: 900 };
    const frame = resolveStudioBg3dCaptureFrame({
      viewportWidth: viewport.width,
      viewportHeight: viewport.height,
      aspectRatio: 1,
    })!;
    const offset = resolveStudioBg3dCaptureViewOffset({
      frame,
      viewportWidth: viewport.width,
      viewportHeight: viewport.height,
    })!;
    const unit = STUDIO_BG3D_CAPTURE_VIEW_OFFSET_UNIT;
    // 오버레이가 그리는 사각형과 렌더러가 자르는 창이 정규화 좌표에서 완전히 같아야 한다.
    expect(offset.offsetX / unit).toBeCloseTo(frame.x / viewport.width, 12);
    expect(offset.offsetY / unit).toBeCloseTo(frame.y / viewport.height, 12);
    expect(offset.width / unit).toBeCloseTo(frame.width / viewport.width, 12);
    expect(offset.height / unit).toBeCloseTo(frame.height / viewport.height, 12);
    expect(offset.fullWidth).toBe(unit);
    expect(offset.fullHeight).toBe(unit);
  });

  it("composes into an already-applied lens-shift window instead of replacing it", () => {
    const viewport = { width: 900, height: 1_600 };
    const frame = resolveStudioBg3dCaptureFrame({
      viewportWidth: viewport.width,
      viewportHeight: viewport.height,
      aspectRatio: 1,
    })!;
    const offset = resolveStudioBg3dCaptureViewOffset({
      frame,
      viewportWidth: viewport.width,
      viewportHeight: viewport.height,
      baseWindow: { offsetX: 0.2, offsetY: -0.1, width: 1, height: 1 },
    })!;
    const unit = STUDIO_BG3D_CAPTURE_VIEW_OFFSET_UNIT;
    expect(offset.offsetX / unit).toBeCloseTo(0.2 + frame.x / viewport.width, 12);
    expect(offset.offsetY / unit).toBeCloseTo(-0.1 + frame.y / viewport.height, 12);
    expect(offset.width / unit).toBeCloseTo(frame.width / viewport.width, 12);
  });

  it("rejects a frame that does not sit inside the viewport", () => {
    const frame = resolveStudioBg3dCaptureFrame({
      viewportWidth: 1_600,
      viewportHeight: 900,
      aspectRatio: 1,
    })!;
    expect(
      resolveStudioBg3dCaptureViewOffset({ frame, viewportWidth: 400, viewportHeight: 900 }),
    ).toBeNull();
    expect(
      resolveStudioBg3dCaptureViewOffset({
        frame: { ...frame, x: -10 },
        viewportWidth: 1_600,
        viewportHeight: 900,
      }),
    ).toBeNull();
  });
});

describe("capture frame ↔ capture size agreement", () => {
  it("resolves a capture raster whose aspect is the frame aspect, not the viewport aspect", () => {
    const viewport = { width: 1_512, height: 851 };
    const frame = resolveStudioBg3dCaptureFrame({
      viewportWidth: viewport.width,
      viewportHeight: viewport.height,
      aspectRatio: 1,
    })!;
    const size = resolveStudioBg3dLtCaptureSize({
      sourceWidth: viewport.width,
      sourceHeight: viewport.height,
      aspectRatio: frame.aspectRatio,
      requestedHeight: 1_080,
      maxPixels: 8_294_400,
    })!;
    expect(size).toMatchObject({ width: 1_080, height: 1_080 });
    expect(size.width / size.height).toBeCloseTo(frame.aspectRatio, 6);
  });

  it("produces the same raster for two different viewport sizes with the same fixed aspect", () => {
    const sizes = [
      { sourceWidth: 1_512, sourceHeight: 851 },
      { sourceWidth: 640, sourceHeight: 900 },
    ].map((viewport) => {
      const frame = resolveStudioBg3dCaptureFrame({
        viewportWidth: viewport.sourceWidth,
        viewportHeight: viewport.sourceHeight,
        aspectRatio: 16 / 9,
      })!;
      return resolveStudioBg3dLtCaptureSize({
        ...viewport,
        aspectRatio: frame.aspectRatio,
        requestedHeight: 1_080,
        maxPixels: 8_294_400,
      });
    });
    expect(sizes[0]).toEqual(sizes[1]);
    expect(sizes[0]).toMatchObject({ width: 1_920, height: 1_080 });
  });
});

describe("capture aspect presets", () => {
  it("offers the webtoon presets with the automatic entry first", () => {
    expect(STUDIO_BG3D_CAPTURE_ASPECT_PRESETS.map((preset) => preset.id)).toEqual([
      "viewport",
      "21-9",
      "16-9",
      "4-3",
      "1-1",
      "4-5",
      "3-4",
      "9-16",
    ]);
    expect(STUDIO_BG3D_CAPTURE_ASPECT_PRESETS[0]!.ratio).toBeNull();
    expect(STUDIO_BG3D_CAPTURE_ASPECT_PRESETS.map((preset) => preset.ratio).slice(1)).toEqual([
      21 / 9,
      16 / 9,
      4 / 3,
      1,
      4 / 5,
      3 / 4,
      9 / 16,
    ]);
    for (const preset of STUDIO_BG3D_CAPTURE_ASPECT_PRESETS) {
      expect(preset.label.length).toBeGreaterThan(0);
      if (preset.ratio === null) continue;
      expect(preset.ratio).toBeGreaterThanOrEqual(STUDIO_BG3D_CAPTURE_ASPECT_MIN);
      expect(preset.ratio).toBeLessThanOrEqual(STUDIO_BG3D_CAPTURE_ASPECT_MAX);
    }
  });

  it("keeps the preset ids unique and orders the fixed ratios from wide to tall", () => {
    const ids = STUDIO_BG3D_CAPTURE_ASPECT_PRESETS.map((preset) => preset.id);
    expect(new Set(ids).size).toBe(ids.length);
    const ratios = STUDIO_BG3D_CAPTURE_ASPECT_PRESETS.flatMap((preset) =>
      preset.ratio === null ? [] : [preset.ratio],
    );
    expect([...ratios].sort((a, b) => b - a)).toEqual(ratios);
  });

  it("adds the Instagram 4:5 and the 21:9 cinema ratios and labels them for authors", () => {
    const byId = new Map(STUDIO_BG3D_CAPTURE_ASPECT_PRESETS.map((preset) => [preset.id, preset]));
    expect(byId.get("4-5")).toMatchObject({ ratio: 0.8, label: "세로 4:5 (인스타)" });
    expect(byId.get("21-9")).toMatchObject({ ratio: 21 / 9, label: "와이드 21:9" });
    // 저장된 비율이 새 프리셋으로 되돌아오므로 선택 칸이 "직접 지정"으로 떨어지지 않는다.
    expect(matchStudioBg3dCaptureAspectPreset(4 / 5)).toBe("4-5");
    expect(matchStudioBg3dCaptureAspectPreset(21 / 9)).toBe("21-9");
    expect(matchStudioBg3dCaptureAspectPreset(2.35)).toBe("custom");
    // 문서 정규화가 두 비율을 그대로 보존한다(한도 0.25~4 안, 클램프 없음).
    expect(normalizeStudioBg3dCaptureAspectRatio(4 / 5)).toBe(4 / 5);
    expect(normalizeStudioBg3dCaptureAspectRatio(21 / 9)).toBe(21 / 9);
  });

  it("covers every ratio the cinematic director offers as a cut ratio", () => {
    // StudioBg3dCinematicDirectorPanelContent 의 컷 비율 선택지(9:16, 4:5, 1:1, 16:9, 21:9)가
    // 모두 캡처 프레임 프리셋의 비율과 일치해야 디렉터 선택을 캡처 프레임으로 이을 수 있다.
    const directorRatios: readonly (readonly [number, number])[] = [
      [9, 16],
      [4, 5],
      [1, 1],
      [16, 9],
      [21, 9],
    ];
    for (const [width, height] of directorRatios) {
      const presetId = matchStudioBg3dCaptureAspectPreset(width / height);
      expect(presetId, `${width}:${height}`).not.toBe("custom");
      expect(presetId).not.toBe("viewport");
    }
  });

  it("crops a 16:10 viewport into the 21:9 and 4:5 frames without leaving it", () => {
    const wide = resolveStudioBg3dCaptureFrame({
      viewportWidth: 1_600,
      viewportHeight: 1_000,
      aspectRatio: 21 / 9,
    })!;
    expect(wide.fit).toBe("letterbox");
    expect(wide.width).toBe(1_600);
    expect(wide.height).toBeCloseTo(1_600 / (21 / 9), 9);
    expect(wide.y).toBeCloseTo((1_000 - wide.height) / 2, 9);
    const portrait = resolveStudioBg3dCaptureFrame({
      viewportWidth: 1_600,
      viewportHeight: 1_000,
      aspectRatio: 4 / 5,
    })!;
    expect(portrait.fit).toBe("pillarbox");
    expect(portrait.height).toBe(1_000);
    expect(portrait.width).toBeCloseTo(800, 9);
    expect(portrait.x).toBeCloseTo(400, 9);
  });

  it("derives a document canvas preset and rejects unusable canvas sizes", () => {
    expect(createStudioBg3dDocumentCaptureAspectPreset(1_600, 2_400)).toMatchObject({
      id: "document",
      ratio: 1_600 / 2_400,
    });
    expect(createStudioBg3dDocumentCaptureAspectPreset(1_600, 2_400)!.label).toContain("1600×2400");
    expect(createStudioBg3dDocumentCaptureAspectPreset(0, 100)).toBeNull();
    expect(createStudioBg3dDocumentCaptureAspectPreset(undefined, undefined)).toBeNull();
  });

  it("does not repeat a ratio the fixed presets already offer, so the select keeps the entry the author picked", () => {
    // 인스타 4:5 캔버스: "문서 캔버스 비율"이 따로 있으면 "세로 4:5"를 골라도 선택 칸이 문서 캔버스로 바뀌어 보인다.
    expect(createStudioBg3dDocumentCaptureAspectPreset(1_080, 1_350)).toBeNull();
    for (const [width, height] of [[1_920, 1_080], [1_080, 1_920], [1_000, 1_000], [2_100, 900], [1_200, 900]] as const) {
      expect(createStudioBg3dDocumentCaptureAspectPreset(width, height), `${width}×${height}`).toBeNull();
    }
    // 목록에 문서 항목이 없으면 4:5 비율은 고정 프리셋 "4-5" 하나로만 맞는다.
    const withDocument = [
      STUDIO_BG3D_CAPTURE_ASPECT_PRESETS[0]!,
      ...[createStudioBg3dDocumentCaptureAspectPreset(1_080, 1_350)].filter((preset) => preset !== null),
      ...STUDIO_BG3D_CAPTURE_ASPECT_PRESETS.slice(1),
    ];
    expect(withDocument.map((preset) => preset.id)).toEqual(STUDIO_BG3D_CAPTURE_ASPECT_PRESETS.map((preset) => preset.id));
    expect(matchStudioBg3dCaptureAspectPreset(0.8, withDocument)).toBe("4-5");
    // 고정 프리셋에 없는 캔버스 비율(2:3)은 그대로 문서 항목으로 남는다.
    expect(createStudioBg3dDocumentCaptureAspectPreset(1_200, 1_800)).toMatchObject({ id: "document" });
  });

  it("컷을 고르고 열면 그 컷의 비율을 자동 다음에 두고, 같은 비율을 되풀이하지 않는다", () => {
    const ids = (input: Parameters<typeof listStudioBg3dCaptureAspectPresets>[0]) => listStudioBg3dCaptureAspectPresets(input).map(({ id }) => id).slice(0, 3);
    const canvas = { width: 720, height: 2_600 };
    expect(ids({ canvas })).toEqual(["viewport", "document", "21-9"]);
    expect(ids({ canvas, cut: { width: 600, height: 400 } })).toEqual(["viewport", "cut", "document"]);
    expect(ids({ cut: { width: 600, height: 400 } })).toEqual(["viewport", "cut", "21-9"]);
    // 정사각 컷은 «정사각 1:1», 페이지를 꽉 채운 컷은 컷 하나로만 보인다.
    expect(ids({ canvas, cut: { width: 500, height: 500 } })).toEqual(["viewport", "document", "21-9"]);
    expect(ids({ canvas, cut: canvas })).toEqual(["viewport", "cut", "21-9"]);
    const presets = listStudioBg3dCaptureAspectPresets({ canvas, cut: { width: 600.4, height: 400 } });
    expect(presets[1]).toMatchObject({ label: "고른 컷 비율 (600×400)", ratio: 600.4 / 400 });
    expect(matchStudioBg3dCaptureAspectPreset(600.4 / 400, presets)).toBe("cut");
  });

  it("matches a stored ratio back to its preset id", () => {
    expect(matchStudioBg3dCaptureAspectPreset(null)).toBe("viewport");
    expect(matchStudioBg3dCaptureAspectPreset(undefined)).toBe("viewport");
    expect(matchStudioBg3dCaptureAspectPreset(16 / 9)).toBe("16-9");
    expect(matchStudioBg3dCaptureAspectPreset(1)).toBe("1-1");
    expect(matchStudioBg3dCaptureAspectPreset(1.5)).toBe("custom");
    expect(matchStudioBg3dCaptureAspectPreset(Number.NaN)).toBe("custom");
  });
});

describe("normalizeStudioBg3dCaptureAspectRatio", () => {
  it("keeps in-range values, clamps out-of-range values, and drops corrupt values", () => {
    expect(normalizeStudioBg3dCaptureAspectRatio(16 / 9)).toBe(16 / 9);
    expect(normalizeStudioBg3dCaptureAspectRatio(1_000)).toBe(STUDIO_BG3D_CAPTURE_ASPECT_MAX);
    expect(normalizeStudioBg3dCaptureAspectRatio(0.001)).toBe(STUDIO_BG3D_CAPTURE_ASPECT_MIN);
    for (const corrupt of [null, undefined, "16/9", Number.NaN, Number.POSITIVE_INFINITY, 0, -1, {}]) {
      expect(normalizeStudioBg3dCaptureAspectRatio(corrupt)).toBeNull();
    }
  });

  it("is idempotent so canonical document round-trips stay stable", () => {
    for (const value of [16 / 9, 0.25, 4, 1, 1_000, 0.0001]) {
      const once = normalizeStudioBg3dCaptureAspectRatio(value);
      expect(normalizeStudioBg3dCaptureAspectRatio(once)).toBe(once);
    }
  });
});
