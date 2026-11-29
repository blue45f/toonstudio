import { spawnSync } from "node:child_process";
import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  asepriteCelToRgba8,
  asepritePaletteAtFrame,
  importAsepriteSprite,
  inspectAsepriteSignature,
  resolveAsepriteLinkedCel,
} from "../../packages/studio-format-gateway/src/aseprite-sprite";
import { inspectClipContainerKind, parseClipContainer } from "../../packages/studio-format-gateway/src/chunked-sqlite-container";
import { CLIP_BY_DESIGN_UNSUPPORTED_CODES, importChunkedSqliteDocument } from "../../packages/studio-format-gateway/src/chunked-sqlite-document";
import { importGimpBrush, importGimpPattern, inspectGimpBrushFormat } from "../../packages/studio-format-gateway/src/gimp-brush";
import { importGimpBrushPipe } from "../../packages/studio-format-gateway/src/gimp-brush-pipe";
import { importGimpGeneratedBrush } from "../../packages/studio-format-gateway/src/gimp-generated-brush";
import { describeKraPixelFormat } from "../../packages/studio-format-gateway/src/kra-colorspace";
import { applyKraTransparencyMasks, importKra, inspectKraSignature } from "../../packages/studio-format-gateway/src/kra-document";
import { importXcf, inspectXcfHeader } from "../../packages/studio-format-gateway/src/xcf";
import { openNodeSqlite } from "../corpus/formats/node-sqlite-clip-reader";

/**
 * 사용자가 로컬에 둔 실제 샘플로 포맷 가정을 검증하는 코퍼스 테스트.
 * 샘플은 `tests/corpus/formats/local-samples/`에 두며 README.md만 Git이 추적한다. 샘플이 없으면 샘플별
 * 테스트와 그 `describe`는 등록되지 않고 Git 무시 규칙만 확인한다.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(HERE, "..", "..");
const SAMPLE_DIR = join(HERE, "..", "corpus", "formats", "local-samples");

function listSamples(pattern: RegExp): string[] {
  return existsSync(SAMPLE_DIR) ? readdirSync(SAMPLE_DIR).filter((name) => pattern.test(name)).sort() : [];
}

function codes(issues: readonly { readonly code: string }[]): string[] {
  return issues.map((entry) => entry.code);
}

const CLIP_SAMPLES = listSamples(/\.(clip|lip)$/i);
const XCF_SAMPLES = listSamples(/\.xcf$/i);
/** `.ase`는 Adobe Swatch Exchange도 쓰므로 서명이 Aseprite인 파일만 고른다. */
const ASEPRITE_SAMPLES = listSamples(/\.(aseprite|ase)$/i).filter(
  (name) => inspectAsepriteSignature(new Uint8Array(readFileSync(join(SAMPLE_DIR, name)).subarray(0, 256))) === "aseprite",
);
const GIMP_BRUSH_SAMPLES = listSamples(/\.(gbr|gih|pat|vbr)$/i);
/** `.kra`와 `.krz`는 둘 다 Krita 문서다. 서명이 Krita가 아닌 파일은 건너뛴다. */
const KRA_SAMPLES = listSamples(/\.(kra|krz)$/i).filter(
  (name) => inspectKraSignature(new Uint8Array(readFileSync(join(SAMPLE_DIR, name)).subarray(0, 256))) === "kra",
);
/** XCF 읽기 오라클로 쓰는 ImageMagick. 없으면 바이트 대조 테스트는 등록되지 않는다. */
const IMAGEMAGICK_AVAILABLE = spawnSync("convert", ["-version"]).status === 0;
const ORACLE_TIMEOUT_MS = 180_000;

describe("로컬 실샘플 코퍼스", () => {
  it("로컬 샘플 디렉터리는 Git이 무시하고 README만 추적한다", () => {
    const rules = readFileSync(join(REPO_ROOT, ".gitignore"), "utf8").split(/\r?\n/);

    expect(rules).toContain("/tests/corpus/formats/local-samples/*");
    expect(rules).toContain("!/tests/corpus/formats/local-samples/README.md");
  });
});

/** 실제 `.clip`에서 나와도 되는 경고: 외부 블록이 없어 저장된 데이터가 없는 것으로 본 오프스크린·벡터 목록(제3자 명세 S1·S2가 적은 정상 상태). */
const CLIP_ALLOWED_WARNING_CODES: ReadonlySet<string> = new Set(["clip-offscreen-external-absent", "clip-vector-external-absent"]);

/** 샘플 종류를 가리려고 파일 앞부분만 읽는다(시험을 등록할 때 큰 파일 전체를 읽지 않는다). */
function readPrefix(path: string, length: number): Uint8Array {
  const descriptor = openSync(path, "r");
  try {
    const buffer = new Uint8Array(length);
    const read = readSync(descriptor, buffer, 0, length, 0);
    return buffer.subarray(0, read);
  } finally {
    closeSync(descriptor);
  }
}

function registerClipSamples(): void {
  describe("청크형 SQLite 컨테이너 로컬 실샘플", () => {
    for (const name of CLIP_SAMPLES) {
      it(`${name}: 컨테이너 가정(제3자 명세 세 종과 일치한 항목)이 실제 파일과 맞는다`, () => {
        const bytes = new Uint8Array(readFileSync(join(SAMPLE_DIR, name)));
        const parsed = parseClipContainer(bytes);

        expect(parsed.truncated).toBe(false);
        expect(parsed.sqlite?.inspection.container).toBe("sqlite3");
        if (parsed.kind === "csfchunk") {
          // 제3자 명세가 적은 순서(길이 → 위치)가 실제 파일에서도 맞는다.
          expect(parsed.headerLayout).toBe("length-then-offset");
          const types = parsed.chunks.map((chunk) => chunk.type);
          expect(types).toContain("SQLi");
          expect(types.at(-1)).toBe("Foot");
          expect(parsed.head).not.toBeNull();
          expect(parsed.externalBlocks.every((block) => block.parsed && block.idWellFormed)).toBe(true);
          expect(parsed.issues).toEqual([]);
        }
      });

      if (inspectClipContainerKind(readPrefix(join(SAMPLE_DIR, name), 64)) !== "csfchunk") continue;

      it(
        `${name}: 문서 가져오기가 레이어 트리와 픽셀을 일관되게 읽는다`,
        async () => {
          const bytes = new Uint8Array(readFileSync(join(SAMPLE_DIR, name)));
          const result = await importChunkedSqliteDocument(bytes, { openSqlite: openNodeSqlite });

          expect(result.canvas.width).toBeGreaterThan(0);
          expect(result.canvas.height).toBeGreaterThan(0);
          expect(result.layers.length).toBeGreaterThan(0);
          // 경고는 허용 목록(저장된 데이터가 없는 오프스크린)만 통과한다. 연결·순환 같은 구조 진단, 컨테이너 진단, 미리보기·보조 표 경고는 모두 실제
          // 파일에서 가정이 어긋났다는 신호다. 코드별 총계(`diagnosticCounts`)로 본다: 진단 목록은 코드당 50건에서 접히기 때문이다.
          expect(Object.keys(result.diagnosticCounts.warnings).filter((code) => !CLIP_ALLOWED_WARNING_CODES.has(code))).toEqual([]);
          // 읽지 못한 레이어가 없다. 의도적으로 읽지 않는 종류·형식을 알리는 진단만 허용하고, 이것 말고 `unsupported`에 남는 항목은 실제
          // 파일에서 가정이 어긋났다는 신호다.
          expect(Object.keys(result.diagnosticCounts.unsupported).filter((code) => !CLIP_BY_DESIGN_UNSUPPORTED_CODES.has(code))).toEqual([]);
          // 외부 ID 대조 가정(16진 글자의 대소문자 등)이 어긋나면 모든 래스터 레이어가 "저장된 데이터 없음"으로 읽혀 조용히 투명해진다. 컨테이너에
          // 외부 블록이 있고 픽셀을 읽은 래스터 레이어가 있는데 저장된 블록을 푼 레이어가 하나도 없으면 그 가정을 의심한다(그림이 없는 문서나
          // 외부 블록이 벡터·텍스트용뿐인 문서는 이 단언이 틀릴 수 있으니 그 경우 샘플을 확인한다).
          const rasterWithPixels = result.layers.filter((layer) => layer.kind === "raster" && layer.pixels !== null);
          if (parseClipContainer(bytes).externalBlocks.length > 0 && rasterWithPixels.length > 0) {
            expect(
              rasterWithPixels.some((layer) => (layer.storedBlocks ?? 0) > 0),
              "픽셀을 읽은 래스터 레이어가 모두 저장된 블록 0개다: Offscreen.BlockData와 CHNKExta의 외부 ID 대조 가정을 확인하라",
            ).toBe(true);
          }
          // 벡터 목록도 같다: 외부 블록이 없다고 본 목록이 있는데 객체를 읽은 목록이 하나도 없으면 VectorData와 CHNKExta의 대조 가정을 의심한다.
          const vectorLists = result.layers.flatMap((layer) => layer.vector?.lists ?? []);
          if ((result.diagnosticCounts.warnings["clip-vector-external-absent"] ?? 0) > 0) {
            expect(
              vectorLists.some((list) => list.objects.length > 0),
              "외부 블록이 없다고 본 벡터 목록만 있고 객체를 읽은 목록이 없다: VectorObjectList.VectorData와 CHNKExta의 외부 ID 대조 가정을 확인하라",
            ).toBe(true);
          }
          for (const layer of result.layers) {
            if (layer.parentIndex !== null) expect(["folder", "frame-folder"]).toContain(result.layers[layer.parentIndex]?.kind);
            if (layer.pixels !== null) {
              expect(layer.extent, `${layer.index} 범위`).not.toBeNull();
              expect(layer.pixels.length).toBe(layer.extent!.width * layer.extent!.height * 4);
            }
          }
          // 미리보기가 있으면 캔버스와 가로세로비가 1% 안에서 같다(S1: 미리보기는 캔버스를 같은 비율로 줄인 것).
          if (result.previewPng !== null && result.previewPng.length >= 24) {
            const view = new DataView(result.previewPng.buffer, result.previewPng.byteOffset, result.previewPng.byteLength);
            const aspect = view.getUint32(16, false) / view.getUint32(20, false);
            const canvasAspect = result.canvas.width / result.canvas.height;
            expect(Math.abs(aspect - canvasAspect) / canvasAspect).toBeLessThan(0.01);
          }
        },
        ORACLE_TIMEOUT_MS,
      );
    }
  });
}

function registerXcfSamples(): void {
  describe("XCF 로컬 실샘플", () => {
    for (const name of XCF_SAMPLES) {
      const path = join(SAMPLE_DIR, name);

      it(
        `${name}: 구조가 일관되고 픽셀 디코드가 실패하지 않는다`,
        async () => {
          const result = await importXcf(new Uint8Array(readFileSync(path)));

          // 레이어를 하나도 잃지 않았다.
          expect(result.layers).toHaveLength(result.image.layerCount);
          // 구조·타일 오류 진단이 없다. 마스크는 의도적으로 읽지 않으므로 허용한다.
          const failures = result.unsupported.filter((entry) => entry.code !== "xcf-layer-mask-not-decoded");
          expect(failures).toEqual([]);
          for (const layer of result.layers) {
            if (layer.kind === "group") {
              expect(layer.pixels).toBeNull();
            } else {
              expect(layer.pixels).not.toBeNull();
              expect(layer.pixels?.length).toBe(layer.width * layer.height * 4);
            }
            // 부모는 같은 이미지의 그룹 레이어여야 한다.
            if (layer.parentIndex !== null) {
              expect(result.layers.find((candidate) => candidate.index === layer.parentIndex)?.kind).toBe("group");
            }
          }
          expect(codes(result.warnings)).not.toContain("xcf-group-path-unresolved");
        },
        ORACLE_TIMEOUT_MS,
      );

      // ImageMagick 6.9는 XCF를 읽기만 하며 인덱스드와 8비트 초과 정밀도는 거부한다. 지원하는 파일만 대조한다.
      const header = inspectXcfHeader(new Uint8Array(readFileSync(path)));
      if (IMAGEMAGICK_AVAILABLE && header.baseType !== "indexed" && header.precision === 150) {
        it(
          `${name}: 모든 레이어가 ImageMagick 디코드와 바이트 단위로 일치한다`,
          async () => {
            const result = await importXcf(new Uint8Array(readFileSync(path)));
            const frames = result.image.layerCount;

            for (const layer of result.layers) {
              if (layer.pixels === null) continue;
              // ImageMagick은 프레임을 파일 순서의 역순(맨 아래부터)으로 돌려준다.
              const frame = frames - 1 - layer.index;
              const decoded = spawnSync("convert", [`${path}[${frame}]`, "-depth", "8", "rgba:-"], {
                maxBuffer: 1 << 30,
              });
              expect(decoded.status, `${name}[${frame}] 디코드`).toBe(0);
              const reference = new Uint8Array(decoded.stdout);
              expect(reference.length, `${layer.name} 크기`).toBe(layer.pixels.length);
              // 완전히 투명한 픽셀의 RGB는 의미가 없으므로 비교에서 제외한다.
              let differences = 0;
              for (let offset = 0; offset < reference.length; offset += 4) {
                if (reference[offset + 3] === 0 && layer.pixels[offset + 3] === 0) continue;
                for (let channel = 0; channel < 4; channel += 1) {
                  if (reference[offset + channel] !== layer.pixels[offset + channel]) differences += 1;
                }
              }
              expect(differences, `레이어 ${layer.index} "${layer.name}" 채널 차이`).toBe(0);
            }
          },
          ORACLE_TIMEOUT_MS,
        );
      }
    }
  });
}

function registerAsepriteSamples(): void {
  describe("Aseprite 로컬 실샘플", () => {
    // 이 코덱이 구조 오류로 보고하는 진단. 파일이 새 버전의 청크를 담은 경우(`aseprite-chunk-type-unknown`)는 허용한다.
    const STRUCTURE_WARNINGS = [
      "aseprite-file-size-mismatch",
      "aseprite-frame-truncated",
      "aseprite-frame-count-mismatch",
      "aseprite-frame-trailing-bytes",
      "aseprite-trailing-bytes",
      "aseprite-chunk-trailing-bytes",
      "aseprite-user-data-orphan",
      "aseprite-layer-child-level-invalid",
      "aseprite-layer-parent-not-group",
    ];

    for (const name of ASEPRITE_SAMPLES) {
      it(`${name}: 구조가 일관되고 모든 셀과 타일셋을 해제한다`, async () => {
        const result = await importAsepriteSprite(new Uint8Array(readFileSync(join(SAMPLE_DIR, name))));
        const bytesPerPixel = result.header.colorDepth / 8;

        expect(result.truncated).toBe(false);
        expect(result.frames).toHaveLength(result.header.frameCount);
        expect(codes(result.unsupported).filter((code) => code !== "aseprite-chunk-type-unknown")).toEqual([]);
        expect(codes(result.warnings).filter((code) => STRUCTURE_WARNINGS.includes(code))).toEqual([]);

        const palette = asepritePaletteAtFrame(result, result.frames.length - 1);
        for (const cel of result.cels) {
          expect(cel.layerIndex).toBeLessThan(result.layers.length);
          const layer = result.layers[cel.layerIndex]!;
          if (cel.kind === "linked") {
            const target = resolveAsepriteLinkedCel(result, cel);
            expect(target, `프레임 ${cel.frameIndex} 레이어 ${cel.layerIndex}의 링크`).not.toBeNull();
          } else if (cel.kind === "image") {
            expect(cel.pixels?.length).toBe(cel.width! * cel.height! * bytesPerPixel);
            if (result.header.colorDepth === 8) {
              const converted = asepriteCelToRgba8({
                pixels: cel.pixels!,
                width: cel.width!,
                height: cel.height!,
                colorDepth: 8,
                palette,
                transparentIndex: result.header.transparentIndex,
                isBackgroundLayer: layer.flags.background,
              });
              expect(converted.outOfRangePaletteIndexCount).toBe(0);
            }
          } else if (cel.kind === "tilemap") {
            expect(cel.tilemap?.bytes?.length).toBe(cel.width! * cel.height! * (cel.tilemap!.bitsPerTile / 8));
          }
        }
        for (const tileset of result.tilesets) {
          if (tileset.externalLink === null && (tileset.flags & 2) !== 0) {
            expect(tileset.tilePixels?.length).toBe(tileset.tileWidth * tileset.tileHeight * tileset.tileCount * bytesPerPixel);
          }
        }
        // 레이어 트리: 부모는 같은 스프라이트의 그룹이다.
        for (const layer of result.layers) {
          if (layer.parentIndex !== null) expect(result.layers[layer.parentIndex]?.kind).toBe("group");
        }
      });
    }
  });
}

function registerGimpBrushSamples(): void {
  describe("GIMP 브러시 계열 로컬 실샘플", () => {
    for (const name of GIMP_BRUSH_SAMPLES) {
      it(`${name}: 확장자와 같은 형식으로 판별되고 진단 없이 끝까지 읽힌다`, async () => {
        const bytes = new Uint8Array(readFileSync(join(SAMPLE_DIR, name)));
        const extension = name.slice(name.lastIndexOf(".") + 1).toLowerCase();

        expect(inspectGimpBrushFormat(bytes)).toBe(extension);
        if (extension === "gbr") {
          const brush = await importGimpBrush(bytes);
          expect(brush.warnings).toEqual([]);
          expect(brush.unsupported).toEqual([]);
          expect(brush.byteLength).toBe(bytes.byteLength);
          expect(brush.pixels?.length).toBe(brush.width * brush.height * brush.bytesValue);
        } else if (extension === "pat") {
          const pattern = await importGimpPattern(bytes);
          expect(pattern.warnings).toEqual([]);
          expect(pattern.headerBytes + pattern.pixels.length).toBe(bytes.byteLength);
          expect(pattern.pixels.length).toBe(pattern.width * pattern.height * pattern.bytesPerPixel);
        } else if (extension === "gih") {
          const pipe = await importGimpBrushPipe(bytes);
          expect(pipe.truncated).toBe(false);
          expect(pipe.warnings).toEqual([]);
          expect(pipe.unsupported).toEqual([]);
          expect(pipe.brushes).toHaveLength(pipe.declaredBrushCount);
          expect(pipe.parameters.cellCount).toBe(pipe.declaredBrushCount);
          const last = pipe.brushes.at(-1)!;
          expect(last.byteOffset + last.byteLength).toBe(bytes.byteLength);
        } else {
          const generated = await importGimpGeneratedBrush(bytes);
          expect(generated.warnings).toEqual([]);
          expect(generated.radius).toBeGreaterThan(0);
        }
      });
    }
  });
}

function registerKraSamples(): void {
  describe("Krita 문서 로컬 실샘플", () => {
    // 구조 오류를 뜻하는 진단. 마스크·복제 레이어 같은 의미 손실(kra-mask-unsupported 등)과 새 Krita의 합성 연산 id는 허용한다.
    const STRUCTURAL_UNSUPPORTED = [
      "kra-layer-data-missing",
      "kra-layer-data-shared",
      "kra-layer-filename-invalid",
      "kra-layer-read-failed",
      "kra-layer-decode-failed",
      "kra-layer-limit-exceeded",
      "kra-layer-offset-invalid",
      // 마스크 값 파일(.pixelselection)이 깨졌거나 한도를 넘었다. 값 항목이 없는 마스크(kra-mask-data-missing)는 선택을 한 번도 만들지
      // 않은 정상 문서일 수 있어 구조 오류로 보지 않는다.
      "kra-mask-data-shared",
      "kra-mask-filename-invalid",
      "kra-mask-read-failed",
      "kra-mask-decode-failed",
      "kra-mask-limit-exceeded",
      "kra-mask-offset-invalid",
    ];
    // 관찰한 Krita 5.2.2 파일의 가정(첫 항목 mimetype, 타일 파일 끝, .defaultpixel, 속성 형식)이 실제 파일에서 깨졌다는 신호.
    const STRUCTURAL_WARNINGS = [
      "kra-attribute-invalid",
      "kra-default-pixel-missing",
      "kra-mimetype-missing",
      "kra-mimetype-not-first",
      "kra-mimetype-unexpected",
      "kra-png-signature-invalid",
      "kra-resource-read-failed",
      "kra-tile-trailing-bytes",
    ];

    for (const name of KRA_SAMPLES) {
      it(`${name}: 구조 진단 없이 읽히고 래스터 레이어 픽셀이 선언 크기와 맞는다`, async () => {
        const bytes = new Uint8Array(readFileSync(join(SAMPLE_DIR, name)));
        const result = await importKra(bytes);

        expect(codes(result.unsupported).filter((code) => STRUCTURAL_UNSUPPORTED.includes(code))).toEqual([]);
        expect(codes(result.warnings).filter((code) => STRUCTURAL_WARNINGS.includes(code))).toEqual([]);
        expect(result.layers.length).toBeGreaterThan(0);
        for (const layer of result.layers) {
          if (layer.parentIndex !== null) {
            expect(layer.parentIndex).toBeLessThan(layer.index);
            expect(result.layers[layer.parentIndex]?.kind).toBe("group");
          }
          for (const mask of layer.masks) {
            if (mask.values !== null) {
              expect(mask.extent).not.toBeNull();
              expect(mask.values.length).toBe(mask.extent!.width * mask.extent!.height);
              expect(mask.defaultValue).not.toBeNull();
            }
            if (mask.defaultValue !== null) {
              expect(mask.defaultValue).toBeGreaterThanOrEqual(0);
              expect(mask.defaultValue).toBeLessThanOrEqual(255);
            }
          }
          if (layer.masks.length > 0) {
            const masked = applyKraTransparencyMasks(layer);
            if (masked.status === "applied") expect(masked.pixels.length).toBe(layer.pixels!.length);
            else expect(["no-pixels", "mask-unreadable"]).toContain(masked.status);
          }
          if (layer.kind !== "raster") {
            expect(layer.pixels).toBeNull();
            continue;
          }
          if (layer.colorSpace !== null && describeKraPixelFormat(layer.colorSpace) === null) continue;
          if (layer.pixels === null) {
            // 타일이 하나도 없고 기본 픽셀이 투명한 빈 레이어만 픽셀이 없을 수 있다
            expect(layer.tileCount).toBe(0);
            expect(layer.defaultPixel?.[3]).toBe(0);
          } else {
            expect(layer.extent).not.toBeNull();
            expect(layer.pixels.length).toBe(layer.extent!.width * layer.extent!.height * 4);
          }
        }
      });
    }
  });
}

if (CLIP_SAMPLES.length > 0) registerClipSamples();
if (XCF_SAMPLES.length > 0) registerXcfSamples();
if (GIMP_BRUSH_SAMPLES.length > 0) registerGimpBrushSamples();
if (ASEPRITE_SAMPLES.length > 0) registerAsepriteSamples();
if (KRA_SAMPLES.length > 0) registerKraSamples();
