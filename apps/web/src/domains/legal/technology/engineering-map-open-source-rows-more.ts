import { AS_OF, same, t } from "./engineering-map-open-source-kit";

import type { EngineeringMapRow } from "./engineering-map-types";

/**
 * 기술 지도 · open-source 의 행 — AI·비전, 출력, 고쳐 쓴 것과 자체 제작.
 * 한 파일이 1,000줄을 넘지 않도록 engineering-map-open-source-rows.ts 에서 나눴고, 그쪽에서 이 배열을 이어 붙인다.
 * 작성 기준은 engineering-map-open-source-kit.ts 머리말을 따른다.
 */

/** AI·비전 */
const AI_VISION_ROWS: readonly EngineeringMapRow[] = [
  {
    id: "onnxruntime-web",
    name: "ONNX Runtime Web",
    status: "live",
    link: { title: "ONNX Runtime Web", url: "https://onnxruntime.ai/docs/tutorials/web/" },
    asOf: AS_OF,
    cells: {
      role: t(
        "AI 모델을 내 기기에서 돌리는 엔진. 배경 제거(U-2-Netp), 채색(Tag2Pix·사용자 가중치), 확대(Real-ESRGAN), 윤곽(TEED), 애니풍(AnimeGANv2), 물체 선택(SlimSAM), 말풍선 글자(검출기·PP-OCRv5), 명암 깊이(Depth Anything V2 Small), 오디오 전사(Whisper base, Transformers.js 경유)에 씁니다.",
        "Runs AI models on your device without a server: background removal (U-2-Netp), colorizing (Tag2Pix, user weights), upscaling (Real-ESRGAN), edges (TEED), anime style (AnimeGANv2), object select (SlimSAM), balloon text (detector, PP-OCRv5), shading depth (Depth Anything V2 Small) and audio transcription (Whisper base, via Transformers.js).",
      ),
      license: t("MIT (모델은 파일별)", "MIT (models: per file)"),
      mode: t("WASM·WebGPU · 지연 로드", "WASM and WebGPU · lazy"),
      note: t(
        "상업 허용형 모델 파일 11개(합계 165,812,665B)가 저장소 안에 있고, 바이트 길이와 SHA-256을 확인한 뒤 실행합니다(비상업 Tag2Pix·Paprika 가중치는 번들에서 제거). 모델별 원본, 라이선스, 학습 데이터는 *.LICENSE.md에 기록했습니다. WebGPU 또는 WASM(CPU)으로 돌고 결과에 어느 쪽인지 남깁니다.",
        "Eleven permissively licensed model files (165,812,665 bytes in total) live in the repository and run only after their byte length and SHA-256 are checked (non-commercial Tag2Pix and Paprika weights were removed from the bundle). Each model's origin, license and training data are recorded in a *.LICENSE.md. It runs on WebGPU or WASM (CPU) and the result records which one.",
      ),
    },
    evidence: [
      "apps/web/src/domains/creator/studio-onnx-runtime-assets.ts",
      "apps/web/src/domains/creator/studio-onnx-inference-provider.ts",
      "apps/web/src/domains/creator/assets/u2netp.LICENSE.md",
      "apps/web/src/domains/creator/assets/depth-anything-v2-small-q4f16.LICENSE.md",
    ],
  },
  {
    id: "transformers-js",
    name: "Transformers.js",
    status: "configured",
    link: { title: "Transformers.js", url: "https://github.com/huggingface/transformers.js" },
    asOf: AS_OF,
    cells: {
      role: t(
        "모션 웹툰 자막 패널에서 오디오를 자막 대사로 바꾸는 음성 인식 모델(Whisper base 8비트)을 전용 워커에서 돌립니다. 한글 검색어를 영어로 번역하는 작은 언어 모델(OPUS-MT)도 브라우저에서 돌립니다. 해외 소재 검색의 '모델 단계'이고, 번역 모델이 없으면 사전과 원문으로 대신합니다.",
        "Runs a speech recognition model (8-bit Whisper base) in a dedicated worker to turn audio into caption lines in the motion-webtoon caption panel. It also runs a small translation model (OPUS-MT) in the browser to turn Korean search words into English; that is the model step of the overseas-asset search, and without the translation model the search falls back to a dictionary and the original text.",
      ),
      license: same("Apache-2.0"),
      mode: t("WASM · 지연 로드 · 자체 호스팅", "WASM · lazy · self-hosted"),
      note: t(
        "Whisper base 모델 파일 7개(79,664,191B)는 저장소에 있고 길이와 SHA-256을 확인한 뒤 씁니다. 번역 모델 약 123MB는 저장소에 없고 배포할 때 dist/models/Xenova/opus-mt-ko-en/에 두어야 켜집니다. 배치 스크립트를 저장소에서 찾지 못해, 실제 배포에서 켜져 있는지는 확인하지 못했습니다.",
        "The seven Whisper base model files (79,664,191 bytes) live in the repository and are used after their length and SHA-256 are checked. The translation model (about 123 MB) is not in the repository and only turns on when placed under dist/models/Xenova/opus-mt-ko-en/ at deploy time. We found no placement script, so whether it is on in the real deployment is unverified.",
      ),
    },
    evidence: [
      "apps/web/src/domains/creator/motion-webtoon/on-device-asr/motion-webtoon-whisper-runtime-assets.ts",
      "apps/web/src/domains/creator-resources/research-query-mt.ts",
      "apps/web/src/domains/creator-resources/research-query-translation.ts",
      "package.json",
    ],
  },
  {
    id: "mediapipe",
    name: "MediaPipe Tasks Vision",
    status: "live",
    link: { title: "MediaPipe", url: "https://developers.google.com/edge/mediapipe/solutions/guide" },
    asOf: AS_OF,
    cells: {
      role: t(
        "웹캠으로 얼굴, 손, 자세를 읽어 VRM 마네킹을 움직이고, 사진에서 배경을 분리하고(selfie segmenter), 아바타 참고 이미지를 숫자 벡터(임베딩)로 바꿔 비슷한 것을 찾습니다.",
        "Reads face, hands and pose from a webcam to drive a VRM mannequin, separates backgrounds in photos (selfie segmenter), and turns avatar reference images into number vectors (embeddings) to find similar ones.",
      ),
      license: same("Apache-2.0"),
      mode: t("WASM · 지연 로드 · 모델 다운로드", "WASM · lazy · model download"),
      note: t(
        "WASM은 같은 출처의 해시 자산이지만 모델 파일은 Google 스토리지에서 런타임에 내려받습니다. SHA-256으로 고정된 것은 임베더 1개뿐이고 배경 분리 모델은 latest 리비전이라, '전부 로컬'이라고 말할 수 없습니다.",
        "The WASM is a same-origin hashed asset, but model files are downloaded from Google storage at runtime. Only the embedder is pinned by SHA-256, and the background-segmentation model uses the latest revision, so we cannot say everything is local.",
      ),
    },
    evidence: [
      "apps/web/src/domains/creator/workspace/mediapipe-vision-assets.ts",
      "apps/web/src/domains/creator/workspace/bg-remove.ts",
      "apps/web/src/domains/creator/vrm/studio-vrm-webcam-tracking.ts",
    ],
  },
  {
    id: "opencv-js",
    name: "OpenCV.js",
    status: "live",
    link: { title: "OpenCV.js", url: "https://github.com/TechStark/opencv-js" },
    asOf: AS_OF,
    cells: {
      role: t(
        "널리 쓰이는 컴퓨터 비전 도구 OpenCV를 WASM으로 옮긴 것. 마스크에서 윤곽선을 찾아 경로(벡터)로 바꾸는 이미지→벡터 변환에 씁니다.",
        "The widely used computer-vision toolkit OpenCV compiled to WASM. It finds contours in a mask and converts them into vector paths for image-to-vector conversion.",
      ),
      license: same("Apache-2.0"),
      mode: t("WASM · 지연 로드", "WASM · lazy"),
      note: t(
        "OpenCV 객체(Embind 핸들)를 만든 역순으로 모두 지워 메모리 누수를 막고, 입력은 가로세로 8,192px로 제한합니다. 스마트 선택용 Worker 경로는 제품 화면에 연결되지 않았습니다. 설치본 opencv.js는 약 13.3MB.",
        "Every OpenCV object (Embind handle) is deleted in reverse creation order to prevent memory leaks, and input is capped at 8,192 px per side. The Worker path for smart selection is not wired into a product screen. The installed opencv.js is about 13.3 MB.",
      ),
    },
    evidence: [
      "apps/web/src/domains/creator/studio-opencv-selection.ts",
      "apps/web/src/domains/creator/studio-image-trace.ts",
      "apps/web/src/domains/creator/StudioRasterVectorizeButton.tsx",
    ],
  },
];

/** 출력·변환 */
const OUTPUT_ROWS: readonly EngineeringMapRow[] = [
  {
    id: "wasm-vips",
    name: "ToonStudio Lanczos3",
    status: "live",
    link: { title: "ToonStudio", url: "https://github.com/blue45f/toonstudio" },
    asOf: "2026-11-05",
    cells: {
      role: t(
        "표준 Lanczos3 수식으로 독립 구현한 RGBA 축소기. 한 변이 8192px를 넘고 16,384² 화소 이내인 초대형 페이지를 최종 내보낼 때 줄입니다.",
        "An independently authored RGBA downsampler using standard Lanczos3 equations. It downsizes very large pages over 8192 px on a side and within 16,384² pixels during final export.",
      ),
      license: same("internal"),
      mode: t("자체 JS · 지연 로드 · 내보내기", "First-party JS · lazy · export"),
      note: t(
        "2026-11-05 wasm-vips의 제품 축소 기능을 자체 구현으로 이관합니다. 저장된 wasm-vips-pipeline ID는 호환성을 위해 유지하며 과거 libvips 측정치를 자체 코드의 성능으로 표기하지 않습니다. 속도·메모리 한도는 별도 검증합니다.",
        "The 2026-11-05 migration moves the product downscale function from wasm-vips to first-party code. The saved wasm-vips-pipeline ID remains for compatibility. Historical libvips measurements are not native-code performance claims; time and memory need separate validation.",
      ),
    },
    evidence: [
      "apps/web/src/domains/creator/export/studio-native-lanczos.ts",
      "apps/web/src/domains/creator/export/studio-vips-export.ts",
      "apps/web/src/domains/creator/render/studio-raster-export-orchestration-runtime.ts",
      "packages/studio-engine-registry/src/filter-providers.ts",
    ],
  },
  {
    id: "psd-pdf-formats",
    name: "ag-psd · pdf-lib · pdf.js",
    status: "live",
    link: { title: "ag-psd", url: "https://github.com/Agamnentzar/ag-psd" },
    asOf: AS_OF,
    cells: {
      role: t(
        "다른 프로그램과 주고받는 파일: Photoshop PSD 레이어 내보내기·가져오기와 ABR 브러시 가져오기(ag-psd), PDF 조립·편집(pdf-lib), PDF 보기·썸네일(pdf.js).",
        "Files exchanged with other programs: Photoshop PSD layer export and import plus ABR brush import (ag-psd), PDF assembly and editing (pdf-lib), and PDF viewing and thumbnails (pdf.js).",
      ),
      license: same("MIT · Apache-2.0"),
      mode: t("런타임 · 지연 로드", "Runtime · lazy"),
      note: t(
        "ag-psd는 pnpm 패치 1개로 ABR 오류 경로의 Node 전용 require('util')를 걷어냈습니다(브라우저 호환). 이 패치의 전용 회귀 테스트는 찾지 못했습니다.",
        "One pnpm patch removes a Node-only require('util') from ag-psd's ABR error path (browser compatibility). We found no dedicated regression test for that patch.",
      ),
    },
    evidence: [
      "patches/ag-psd@31.0.1.patch",
      "apps/web/src/domains/creator/export/studio-psd-export.ts",
      "apps/web/src/domains/creator/studio-abr-import.ts",
      "apps/web/src/domains/creator/pdf-workbench/pdf-workbench-engine.ts",
    ],
  },
  {
    id: "remotion",
    name: "Remotion",
    status: "live",
    link: { title: "Remotion", url: "https://www.remotion.dev/" },
    asOf: AS_OF,
    cells: {
      role: t(
        "React로 영상을 만드는 도구. 공개 '제품 투어' 영상을 웹에서 재생하고(@remotion/player), 홍보·브랜드 영상을 렌더하는 별도 도구에도 씁니다.",
        "A tool for making video with React. It plays the public product-tour video on the web (@remotion/player) and also powers a separate tool that renders promo and brand films.",
      ),
      license: t("Remotion License(SPDX 아님)", "Remotion License (not an SPDX ID)"),
      mode: t("런타임 · 마케팅 페이지", "Runtime · marketing page"),
      note: t(
        "4.0.541은 개인·직원 3명 이하 영리 조직의 무료 상업 사용을 허용해 설명된 개인·1인 운영 전제로 유지합니다. 일반 FAQ의 기준은 조직 전체 3명 이하이며, 실제 인원은 독립 검증하지 않았습니다. 무료 자격 밖이면 Company License가 필요합니다.",
        "Version 4.0.541 permits free commercial use for individuals and for-profit entities with up to 3 employees; retained under the stated individual, one-person premise. The general FAQ uses total organizational headcount of up to 3 people; actual headcount is not independently verified. A Company License applies outside free eligibility.",
      ),
    },
    evidence: [
      "THIRD_PARTY_NOTICES.md",
      "apps/web/src/domains/marketing/ProductTourPlayer.tsx",
      "scripts/generate-third-party-notices.mjs",
    ],
  },
  {
    id: "resvg-harfbuzz",
    name: "resvg · HarfBuzz",
    status: "experimental",
    link: { title: "resvg", url: "https://github.com/linebender/resvg" },
    asOf: AS_OF,
    cells: {
      role: t(
        "SVG 그림을 픽셀로 바꾸는 엔진(resvg)과 한글·세로쓰기 글자 모양을 잡는 엔진(HarfBuzz). 각각을 감싸는 provider 모듈과 테스트까지 만들었습니다.",
        "An engine that turns SVG drawings into pixels (resvg) and one that shapes Korean and vertical-writing glyphs (HarfBuzz). Each has a wrapping provider module and tests.",
      ),
      license: same("MPL-2.0 · MIT"),
      mode: t("WASM · 제품 미연결", "WASM · not wired in"),
      note: t(
        "제품 코드가 이 provider들을 import하지 않습니다(2026-10-07 스캔). SVG는 Vello 또는 ThorVG를 사전 계획으로 고르고, resvg는 시각 비교용 QA 기준일 뿐입니다. HarfBuzz는 나중에 따로 고를 수 있는 후보로 주석에 적혀 있습니다.",
        "Product code does not import these providers (scan of 2026-10-07). An SVG is planned onto Vello or ThorVG beforehand, and resvg is only a QA reference for visual comparison. A code comment lists HarfBuzz as a candidate that could be selected separately later.",
      ),
    },
    evidence: [
      "apps/web/src/domains/creator/workspace/resvg-svg-provider.ts",
      "apps/web/src/domains/creator/workspace/harfbuzz-shaping-provider.ts",
      "apps/web/src/domains/creator/studio-interchange-capabilities.ts",
      "apps/web/src/domains/creator/render/studio-canvaskit-quality-engine.ts",
    ],
  },
];

/** 패치·포크·자체 기여 */
const PATCH_FORK_OWN_ROWS: readonly EngineeringMapRow[] = [
  {
    id: "pnpm-patches-overrides",
    name: "pnpm patches · overrides",
    status: "live",
    link: { title: "pnpm patch", url: "https://pnpm.io/cli/patch" },
    asOf: AS_OF,
    cells: {
      role: t(
        "설치된 라이브러리를 정확한 버전에 묶어 고쳐 쓴 기록(패치 14개)과, 하위 의존성의 버전을 강제로 정한 규칙(override 76개 — 보안 권고 대응·도구 버전 통일·저장소 보안 대체본 지정). 설치할 때 pnpm이 자동으로 적용합니다.",
        "Records of installed libraries edited at exact versions (14 patches) and rules that force sub-dependency versions (76 overrides for security advisories, tool-version alignment and repository security replacements). pnpm applies both automatically at install time.",
      ),
      license: t("원본 라이선스를 따름", "Follows each original"),
      mode: t("설치 단계(pnpm)", "Install step (pnpm)"),
      note: t(
        "패치 14개: CSP 3(manifold-3d·ktx2-encoder의 new Function 제거, glTF Transform 지연 로드), ag-psd·R3F·p5.brush 각 1. 나머지 8개는 braces·minimatch 보안, Capacitor CLI·node-gyp tar 8, native-run plist 5, temp fs.rm 교체, sqlite-wasm 저장 복구, apitally 오류 원문·스택 차단입니다.",
        "14 patches: CSP 3 (manifold-3d/ktx2-encoder, glTF Transform), ag-psd 1, R3F 1, p5.brush 1; eight cover braces/minimatch security, Capacitor CLI/node-gyp tar 8, native-run plist 5, temp fs.rm, sqlite-wasm save recovery, and apitally error-payload suppression.",
      ),
    },
    evidence: [
      "pnpm-workspace.yaml",
      "patches/@react-three__fiber@9.6.1.patch",
      "patches/temp@0.9.4.patch",
      "patches/minimatch@3.1.5.patch",
      "scripts/minimatch-security-compat.test.mjs",
      "patches/braces@3.0.3.patch",
      "scripts/braces-security-compat.test.mjs",
      "patches/native-run@2.1.0.patch",
      "scripts/plist-security-compat.test.mjs",
    ],
  },
  {
    id: "wgpu-toon",
    name: "wgpu-toon",
    status: "configured",
    link: { title: "wgpu", url: "https://github.com/gfx-rs/wgpu" },
    asOf: AS_OF,
    cells: {
      role: t(
        "Rust 그래픽 라이브러리 wgpu 30.0.1에 기능 패치와 보안·도구 패치를 적용한 벤더 포크. 페이지가 이미 가진 GPU 장치를 wgpu가 넘겨받게 해, 그림 데이터를 CPU로 되읽지 않고 같은 장치 안에서 씁니다.",
        "A vendored fork of the Rust graphics library wgpu 30.0.1 with a feature patch and a security and tooling patch. It lets wgpu adopt the GPU device the page already owns, so image data is used on the same device instead of being read back to the CPU.",
      ),
      license: same("MIT OR Apache-2.0"),
      mode: t("Rust · 벤더 포크 · 피처 뒤", "Rust · vendored fork · behind a feature"),
      note: t(
        "GPU 장치 연결은 toon-fabric에서 켭니다. rustix 보안·빌드 도구 수정은 공통입니다. 같은 장치에서 읽은 바이트는 기존 경로와 일치했습니다. Chrome 153 실측(2026-09-23)은 256px 0.93배, 512px 3.29배, 1024px 3.12배입니다. 1.89~2.43배는 이전 측정(2026-08-08)이며 상류 PR은 확인되지 않았습니다.",
        "GPU device adoption requires toon-fabric. The rustix security update and build-tool fix apply to all builds. A path that uses the adopted device in place is open, and the bytes read match the old path. The speed-up varies with size: the canonical run (2026-09-23, Chrome 153) gives 0.93x at 256px (no gain), 3.29x at 512px and 3.12x at 1024px; the older 1.89x-2.43x (2026-08-08) is a prior record. We found no evidence of an upstream PR.",
      ),
    },
    evidence: [
      "crates/vendor/wgpu-toon/PATCHES/0001-webgpu-handle-adoption.patch",
      "crates/vendor/wgpu-toon/UPSTREAM.sha256",
      "docs/engines/vello-baseline.md",
      "tests/benchmarks/results/toon-vello-fork.json",
      "crates/studio-engine-vello/tests/vendor_patch_parity.rs",
    ],
  },
  {
    id: "own-wasm-builds",
    name: "Emscripten · wasm-pack builds",
    status: "live",
    link: { title: "Emscripten", url: "https://emscripten.org/" },
    asOf: AS_OF,
    cells: {
      role: t(
        "직접 컴파일한 WASM들. Google Ink·libmypaint는 C++를 Emscripten으로, Hokusai 래퍼·Vello 어댑터는 Rust를 wasm-pack으로 빌드했고, ThorVG는 npm의 wasm을 바이트 그대로 복사했습니다.",
        "WASM binaries we compile ourselves: Google Ink and libmypaint from C++ with Emscripten, and the Hokusai wrapper and Vello adapter from Rust with wasm-pack, while ThorVG's wasm is a byte-for-byte copy from npm.",
      ),
      license: t("원본 따름(Apache-2.0, ISC, MIT 등)", "Per upstream (Apache-2.0, ISC, MIT, ...)"),
      mode: t("빌드 · 해시 고정", "Build · hash-pinned"),
      note: t(
        "산출물마다 INTEGRITY.sha256를 두고 verify-studio-engine.mjs가 검증하며, Hokusai는 --rebuild로 바이트가 같은지까지 확인합니다. 다만 Ink 재빌드는 저장소 밖 ~/toolchains/ink가 있어야 해 저장소만으로는 재현되지 않습니다.",
        "Each artifact has an INTEGRITY.sha256 checked by verify-studio-engine.mjs, and Hokusai is also rebuilt with --rebuild to confirm identical bytes. The Ink rebuild, however, needs ~/toolchains/ink outside the repository, so it is not reproducible from the repo alone.",
      ),
    },
    evidence: [
      "packages/studio-hokusai-wasm/pkg/INTEGRITY.sha256",
      "packages/studio-engine-thorvg/wasm/INTEGRITY.sha256",
      "scripts/verify-studio-engine.mjs",
      "scripts/verify-studio-hokusai-wasm.mjs",
      "packages/studio-brush-platform/src/ink-mesh/README.md",
    ],
  },
  {
    id: "hand-ported-code",
    name: "dli/paint · croquis.js · Klecks · open-km",
    status: "live",
    link: { title: "dli/paint", url: "https://github.com/dli/paint" },
    asOf: AS_OF,
    cells: {
      role: t(
        "MIT 오픈소스의 알고리즘을 우리 환경(TypeScript·WGSL)에 맞게 손으로 옮기거나 다시 구현한 코드: 물감 셰이더, 캡슐 펜, 필터 커널, 혼색 수학. 원문 라이선스는 고지에 그대로 내장합니다.",
        "Code where we hand-ported or reimplemented algorithms from MIT-licensed open source for our own environment (TypeScript and WGSL): paint shaders, a capsule pen, filter kernels and color-mixing math. The original license texts are embedded in the notices.",
      ),
      license: t("MIT (원문 내장)", "MIT (text embedded)"),
      mode: t("자체 코드 · 고지 내장", "In-house code · notice embedded"),
      note: t(
        "Krita 분무 수식은 'math only, no code copy'로 GPL 코드를 가져오지 않았습니다. inkwash는 소유자 허락만 있고 근거 기록은 TODO라 '이식 안 함, 연구만'으로 적혀 있습니다. WebGL-Fluid-Simulation 원문은 third_party에 있으나 고지 내장 목록에는 없습니다.",
        "The Krita spray formula is 'math only, no code copy', so no GPL code was taken. For inkwash only the owner's permission exists and the evidence record is a TODO, so it is listed as research only, nothing ported. The WebGL-Fluid-Simulation license text sits in third_party but not in the embedded notice list.",
      ),
    },
    evidence: [
      "third_party/dli-paint/LICENSE",
      "scripts/generate-third-party-notices.mjs",
      "apps/web/src/domains/creator/studio-oss-brush-kernels.ts",
      "third_party/inkwash/README.md",
      "third_party/webgl-fluid-simulation/LICENSE",
    ],
  },
  {
    id: "toonbridge",
    name: "Local ToonBridge",
    status: "configured",
    asOf: AS_OF,
    cells: {
      role: t(
        "검토한 카탈로그 25종 중 G'MIC, GEGL, Blender, Inkscape, FFmpeg 같은 19종은 서비스에 넣지 않고 사용자가 자기 PC에 설치한 것을 로컬 브리지로만 호출하고, 5종은 서비스 커넥터이며 Mixbox 1종은 2026-11-05 외부 의존성 제거 기록으로 남깁니다.",
        "Of 25 catalogued tools, 19 such as G'MIC, GEGL, Blender, Inkscape and FFmpeg are never shipped in the service; only the copies users installed on their own PC are called through a local bridge. Five are service connectors; the remaining Mixbox entry records the removal of that external dependency on 2026-11-05.",
      ),
      license: t("혼합(GPL, AGPL, LGPL 등)", "Mixed (GPL, AGPL, LGPL, ...)"),
      mode: t("별도 프로세스 · 로컬 브리지", "Separate process · local bridge"),
      note: t(
        "설치·재배포하지 않고 shell:false와 허용된 작업 목록으로만 실행합니다. 문서는 이것이 '기술적 격리 경계이지 법적 결론이 아님'이라 밝힙니다. 로컬 19종은 사용자가 설치해야, 커넥터 5종은 사용자 소유 서비스 URL·자격증명이 있어야 동작합니다.",
        "Nothing is installed or redistributed; programs run only with shell:false and an allowlist of operations. The docs say this is a technical isolation boundary, not a legal conclusion. The 19 local tools need the user to install them, and the 5 connectors need a user-owned service URL and credentials.",
      ),
    },
    evidence: ["tools/toonbridge/README.md", "config/studio-production-toolchain.json", "docs/studio/production-toolchain.md"],
  },
  {
    id: "notice-generator",
    name: "generate-third-party-notices",
    status: "live",
    link: { title: "SPDX License List", url: "https://spdx.org/licenses/" },
    asOf: AS_OF,
    cells: {
      role: t(
        "빌드할 때 모든 의존성의 라이선스 고지를 자동으로 만들고 검사하는 우리 스크립트. 허용 목록에 없는 라이선스가 들어오면 감사가 실패하고, 앱 안 도움말의 라이선스 화면이 이 결과를 보여 줍니다.",
        "Our script that generates and checks license notices for every dependency at build time. A license outside the allowlist fails the audit, and the license screen in the in-app help shows its output.",
      ),
      license: same("—"),
      mode: t("빌드 · postbuild", "Build · postbuild"),
      note: t(
        "2026-10-08 감사는 pnpm 584건, Vello CPU 85·GPU 137 crate, 불투명 WASM 3종으로 통과했습니다. 2026-11-05에는 THIRD-PARTY-NOTICES.md 같은 내장 고지 파일의 수집 누락을 수정했습니다. 현재 목록은 각 빌드 산출물을 따릅니다.",
        "The 2026-10-08 audit passed with 584 pnpm entries, 85 Vello CPU and 137 GPU crates, and 3 opaque WASM inventories. The omission of embedded notices named like THIRD-PARTY-NOTICES.md was fixed on 2026-11-05. The current inventory comes from each build output.",
      ),
    },
    evidence: [
      "scripts/generate-third-party-notices.mjs",
      "THIRD_PARTY_NOTICES.md",
      "apps/web/src/domains/creator/workspace/third-party-notices.ts",
      "apps/web/src/domains/creator/StudioHelpCenterDialog.tsx",
    ],
  },
];

export const OPEN_SOURCE_ROWS_MORE: readonly EngineeringMapRow[] = [
  ...AI_VISION_ROWS,
  ...OUTPUT_ROWS,
  ...PATCH_FORK_OWN_ROWS,
];
