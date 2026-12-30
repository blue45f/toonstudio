import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  ENGINEERING_LIBRARY_LICENSES,
  ENGINEERING_MODEL_ASSET_LICENSES,
} from "./engineering-license-inventory";

describe("라이브러리 라이선스 현황 데이터", () => {
  it("과거 스냅샷에서 외부 Mixbox·wasm-vips·pixi.js·embla-carousel-autoplay·html-to-image·multiformats·ky·socket.io-client·@automerge/automerge를 제외한 108개를 표면별로 담는다", () => {
    expect(ENGINEERING_LIBRARY_LICENSES).toHaveLength(108);
    const bySurface = new Map<string, number>();
    for (const library of ENGINEERING_LIBRARY_LICENSES) {
      bySurface.set(library.surface, (bySurface.get(library.surface) ?? 0) + 1);
    }
    expect(bySurface.get("web")).toBe(76);
    expect(bySurface.get("api")).toBe(22);
    expect(bySurface.get("mobile")).toBe(8);
    expect(bySurface.get("labs")).toBe(2);
  });

  it("이름은 유일하고 버전·라이선스·역할이 비어 있지 않다", () => {
    const names = ENGINEERING_LIBRARY_LICENSES.map((library) => library.name);
    expect(new Set(names).size).toBe(names.length);
    for (const library of ENGINEERING_LIBRARY_LICENSES) {
      expect(library.version.length, library.name).toBeGreaterThan(0);
      expect(library.license.length, library.name).toBeGreaterThan(0);
      expect(library.role.ko.length, library.name).toBeGreaterThan(0);
      expect(library.role.en.length, library.name).toBeGreaterThan(0);
    }
  });

  it("Rhino WASM 고지 버전은 실제 설치 선언을 따른다", () => {
    const manifest = JSON.parse(
      readFileSync(new URL("../../../../../../package.json", import.meta.url), "utf8"),
    ) as { dependencies: Record<string, string> };
    expect(ENGINEERING_LIBRARY_LICENSES.find(({ name }) => name === "rhino3dm")).toMatchObject({
      version: manifest.dependencies.rhino3dm,
      license: "MIT",
    });
  });

  it("강한 카피레프트(GPL·AGPL) 직접 의존성은 없다", () => {
    for (const library of ENGINEERING_LIBRARY_LICENSES) {
      expect(library.license, library.name).not.toMatch(/^(A?GPL|AGPL)/u);
      expect(library.license, library.name).not.toContain("AGPL");
    }
  });

  it("별도 확인이 필요한 잔존 항목은 플래그와 함께 정확히 여섯 개다", () => {
    const flagged = ENGINEERING_LIBRARY_LICENSES.filter((library) => library.flag);
    expect(flagged.map((library) => [library.name, library.license, library.flag])).toEqual(
      expect.arrayContaining([
        ["opencascade.js", "LGPL-2.1-only", "weak-copyleft"],
        ["@resvg/resvg-wasm", "MPL-2.0", "weak-copyleft"],
        ["web-ifc", "MPL-2.0", "weak-copyleft"],
        ["web-push", "MPL-2.0", "weak-copyleft"],
        ["remotion", "Remotion License", "custom-license"],
        ["@remotion/player", "Remotion License", "custom-license"],
      ]),
    );
    expect(flagged).toHaveLength(6);
    expect(ENGINEERING_LIBRARY_LICENSES.some((library) => library.name === "mixbox")).toBe(false);
    expect(ENGINEERING_LIBRARY_LICENSES.some((library) => library.name === "wasm-vips")).toBe(false);
    expect(ENGINEERING_LIBRARY_LICENSES.some((library) => library.name === "ky")).toBe(false);
    expect(ENGINEERING_LIBRARY_LICENSES.some((library) => library.name === "socket.io-client")).toBe(false);
    expect(ENGINEERING_LIBRARY_LICENSES.some((library) => library.name === "@automerge/automerge")).toBe(false);
  });
});

describe("AI 모델 자산 라이선스 데이터", () => {
  it("비상업 모델 제거 후 고지가 있는 허용형 모델 열한 개의 크기·역할과 권리 상태를 담는다", () => {
    expect(ENGINEERING_MODEL_ASSET_LICENSES).toHaveLength(11);
    const expectedLicenses = new Map([
      ["u2netp.onnx", "Apache-2.0"],
      ["teed.onnx", "MIT"],
      ["realesrgan-anime-6b.onnx", "BSD-3-Clause"],
      ["animegan2-face-paint-512-v2.onnx", "MIT (repository checkpoint)"],
      ["slimsam-77-vision-encoder-q8.onnx", "Apache-2.0"],
      ["slimsam-77-mask-decoder-q8.onnx", "Apache-2.0 (modified)"],
      ["comic-text-bubble-detector-v4s-int8.onnx", "Apache-2.0 (modified)"],
      ["korean-ppocrv5-mobile-rec.onnx", "Apache-2.0"],
      ["depth-anything-v2-small-q4f16.onnx", "Apache-2.0"],
      ["whisper-base-encoder-q8.onnx", "Apache-2.0"],
      ["whisper-base-decoder-merged-q8.onnx", "Apache-2.0"],
    ]);
    for (const model of ENGINEERING_MODEL_ASSET_LICENSES) {
      expect(model.license, model.file).toBe(expectedLicenses.get(model.file));
      expect(model.license.length, model.file).toBeGreaterThan(0);
      expect(model.bytes, model.file).toBeGreaterThan(0);
      expect(model.role.ko.length, model.file).toBeGreaterThan(0);
      expect(model.rightsStatus, model.file).toBe("declared-permissive");
    }
  });

  it("배포 차단 모델은 번들 목록에서 완전히 제거되고 학습 출처 검토 네 모델(MIT 체크포인트·말풍선 검출기·Whisper base 두 파일)만 유지된다", () => {
    const blocked = ENGINEERING_MODEL_ASSET_LICENSES.filter((model) => model.rightsStatus !== "declared-permissive");
    expect(blocked).toHaveLength(0);
    expect(ENGINEERING_MODEL_ASSET_LICENSES.some((model) => model.file === "tag2pix.onnx")).toBe(false);
    expect(ENGINEERING_MODEL_ASSET_LICENSES.some((model) => model.file === "animegan2-paprika.onnx")).toBe(false);
    const checkpointReview = ENGINEERING_MODEL_ASSET_LICENSES.filter((model) => model.license === "MIT (repository checkpoint)");
    expect(checkpointReview.map((model) => model.file)).toEqual(["animegan2-face-paint-512-v2.onnx"]);
    expect(checkpointReview[0]?.note?.ko).toContain("추가 검토");
    const provenanceReview = ENGINEERING_MODEL_ASSET_LICENSES.filter((model) => model.note?.ko.includes("학습 출처") === true && model.note.ko.includes("추가 검토"));
    expect(provenanceReview.map((model) => model.file)).toEqual([
      "animegan2-face-paint-512-v2.onnx",
      "comic-text-bubble-detector-v4s-int8.onnx",
      "whisper-base-encoder-q8.onnx",
      "whisper-base-decoder-merged-q8.onnx",
    ]);
  });

  it("말풍선 글자 검출기는 허용형 파생본이지만 학습 출처 추가 검토를 밝히고, 인식기는 원본 그대로의 Apache-2.0이다", () => {
    const detector = ENGINEERING_MODEL_ASSET_LICENSES.find((model) => model.file === "comic-text-bubble-detector-v4s-int8.onnx");
    const recognizer = ENGINEERING_MODEL_ASSET_LICENSES.find((model) => model.file === "korean-ppocrv5-mobile-rec.onnx");
    expect(detector?.rightsStatus).toBe("declared-permissive");
    expect(detector?.bytes).toBe(11_121_004);
    expect(detector?.note?.ko).toContain("추가 검토");
    expect(detector?.note?.ko).toContain("LICENSE·NOTICE 파일이 없어");
    expect(detector?.note?.ko).toContain("Cast 노드 두 개만 더한 파생본");
    expect(detector?.note?.en).toContain("additional review");
    expect(recognizer?.rightsStatus).toBe("declared-permissive");
    expect(recognizer?.bytes).toBe(13_418_787);
    expect(recognizer?.note?.ko).toContain("원본과 바이트까지 같습니다");
  });

  it("배포되는 라이선스 표가 파생 사전과 옮겨 온 comic-translate 코드의 출처·변경 사실을 싣는다(UL-9)", () => {
    const detector = ENGINEERING_MODEL_ASSET_LICENSES.find((model) => model.file === "comic-text-bubble-detector-v4s-int8.onnx");
    const recognizer = ENGINEERING_MODEL_ASSET_LICENSES.find((model) => model.file === "korean-ppocrv5-mobile-rec.onnx");
    // 소스 머리말의 고지는 압축 빌드에서 사라지므로, 앱의 라이선스 표(배포됨)에 같은 사실을 둔다.
    for (const needle of ["korean-ppocrv5-mobile-rec-dict.json(71,345 B)", "character_dict", "형식만 바꾼 파생본", "제4조 b"]) {
      expect(recognizer?.note?.ko, needle).toContain(needle);
    }
    for (const needle of ["korean-ppocrv5-mobile-rec-dict.json (71,345 B)", "derivative", "section 4(b)"]) {
      expect(recognizer?.note?.en, needle).toContain(needle);
    }
    for (const needle of ["comic-translate", "https://github.com/ogkalu2/comic-translate", "Apache-2.0", "8977b91a", "slicer.py", "바꾼 점"]) {
      expect(detector?.note?.ko, needle).toContain(needle);
    }
    for (const needle of ["comic-translate", "commit 8977b91a", "Changes:"]) {
      expect(detector?.note?.en, needle).toContain(needle);
    }
  });

  it("깊이 추정 모델은 Small만 쓰는 허용형이고 비상업(CC-BY-NC) 계열을 쓰지 않는다는 사실을 밝힌다", () => {
    const depth = ENGINEERING_MODEL_ASSET_LICENSES.find((model) => model.file === "depth-anything-v2-small-q4f16.onnx");
    expect(depth?.rightsStatus).toBe("declared-permissive");
    expect(depth?.bytes).toBe(19_126_267);
    expect(depth?.note?.ko).toContain("CC-BY-NC");
    expect(depth?.note?.ko).toContain("Small만 Apache-2.0");
    expect(depth?.note?.ko).toContain("바이트까지 같습니다");
    expect(depth?.note?.en).toContain("CC-BY-NC");
    expect(depth?.note?.ko).not.toContain("추가 검토");
  });

  it("비상업 Tag2Pix·Paprika 모델은 번들 목록에서 제외되고 Face Paint의 MIT 체크포인트·학습 출처 검토만 남는다", () => {
    expect(ENGINEERING_MODEL_ASSET_LICENSES.find((model) => model.file === "tag2pix.onnx")).toBeUndefined();
    expect(ENGINEERING_MODEL_ASSET_LICENSES.filter((model) => model.file.startsWith("animegan2-"))).toHaveLength(1);
    const face = ENGINEERING_MODEL_ASSET_LICENSES.find((model) => model.file === "animegan2-face-paint-512-v2.onnx");
    expect(face?.rightsStatus).toBe("declared-permissive");
    expect(face?.license).toBe("MIT (repository checkpoint)");
    expect(face?.note?.ko).toContain("별도 학습 모델");
    expect(face?.note?.ko).toContain("단정하지 않습니다");
    expect(face?.note?.ko).toContain("root MIT와 함께 배포");
    expect(face?.note?.ko).toContain("학습 출처는 일부만 공개");
  });
});
