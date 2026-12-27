/**
 * Google AI Ultra 8개 독립 지갑 생태계 허브 — 순수 로컬 생성기 및 공개 기준 모델.
 * 네트워크 요청, 계정 인증, 잔액 조회, 과금 차단을 수행하지 않는다 (`plan-only`).
 */

export const GOOGLE_ULTRA_HUB_POLICY = Object.freeze({
  executionMode: "plan-only" as const,
  accountVerified: false as const,
  billingGuardEnforced: false as const,
  checkedOn: "2026-12-21",
  noteKo:
    "공개 기준 안내와 로컬 문서·설정·프롬프트 생성기만 제공합니다. Google 계정 로그인·실제 잔액·과금 차단을 자동으로 조회하거나 강제하지 않아요.",
  noteEn:
    "Provides published allowance references and local config/prompt generators only. It does not verify Google account sign-in, live balances, or billing caps.",
});

export type GoogleUltraWalletId =
  | "flow-video"
  | "flow-image"
  | "flow-music"
  | "ai-studio-gemini-api"
  | "gdp-cloud-credits"
  | "gemini-cli-agy-mcp"
  | "colab-compute"
  | "ondevice-nano-notebooklm";

export interface GoogleUltraWalletEntry {
  readonly id: GoogleUltraWalletId;
  readonly visualPath: string;
  readonly nameKo: string;
  readonly nameEn: string;
  readonly allowanceBadgeKo: string;
  readonly allowanceBadgeEn: string;
  readonly isolationRuleKo: string;
  readonly isolationRuleEn: string;
  readonly toonstudioUseKo: string;
  readonly toonstudioUseEn: string;
  readonly officialUrl: string;
  readonly docsUrl: string;
  readonly ctaKo: string;
  readonly ctaEn: string;
  readonly docsLabelKo: string;
  readonly docsLabelEn: string;
}

export const GOOGLE_ULTRA_WALLETS: readonly GoogleUltraWalletEntry[] = Object.freeze([
  {
    id: "flow-video",
    visualPath: "/brand/atelier-editorial/ultra-wallet-flow-video.webp",
    nameKo: "Flow Video (영상 지갑)",
    nameEn: "Flow Video (Video wallet)",
    allowanceBadgeKo: "월 10,000~25,000cr + 일 50cr",
    allowanceBadgeEn: "10,000–25,000 cr/mo + 50/day",
    isolationRuleKo: "이미지·음악·API 지갑과 합산하지 않아요. Ultra 5× 10,000cr·20× 25,000cr/월과 일일 50cr(비이월)은 Omni Flash 1.2·Veo 3.1 Lite 실행 전 표시 비용을 확인하세요.",
    isolationRuleEn: "Never pooled with image, music, or API billing. Ultra 5x (10,000 cr/mo), 20x (25,000 cr/mo), and daily 50 cr do not roll over; check displayed cost before Omni Flash 1.2 or Veo 3.1 Lite.",
    toonstudioUseKo: "예고편 8초 모션·웹툰 하이라이트 클립",
    toonstudioUseEn: "8-second trailer & motion webtoon clips",
    officialUrl: "https://labs.google/fx/tools/flow",
    docsUrl: "https://support.google.com/flow/answer/16526234",
    ctaKo: "Google Flow 영상 이동",
    ctaEn: "Go to Flow Video",
    docsLabelKo: "영상 크레딧 기준",
    docsLabelEn: "Video credit rules",
  },
  {
    id: "flow-image",
    visualPath: "/brand/atelier-editorial/ultra-wallet-flow-image.webp",
    nameKo: "Flow Image · Nano Banana 3 · Whisk",
    nameEn: "Flow Image · Nano Banana 3 · Whisk",
    allowanceBadgeKo: "영상 0cr · 일 1K 600회 · 2K 300회",
    allowanceBadgeEn: "0 video cr · 600 (1K) · 300 (2K)/day",
    isolationRuleKo: "영상 크레딧을 차감하지 않는 별도 일일 이미지 한도예요. Google Whisk Subject·Scene·Style 조합과 워터마크 설정을 생성 전 확인하세요.",
    isolationRuleEn: "Separate daily image quota with 0 video credit deduction. Pair with Google Whisk Subject, Scene, and Style Ingredients and check watermark settings.",
    toonstudioUseKo: "Whisk 인물·배경·화풍 기준 컷 시트",
    toonstudioUseEn: "Whisk Subject/Scene/Style reference sheets",
    officialUrl: "https://labs.google/fx/tools/whisk",
    docsUrl: "https://support.google.com/flow/answer/16729550#imagequotas",
    ctaKo: "Google Whisk 이동",
    ctaEn: "Go to Google Whisk",
    docsLabelKo: "이미지 일일 한도",
    docsLabelEn: "Daily image quotas",
  },
  {
    id: "flow-music",
    visualPath: "/brand/atelier-editorial/ultra-wallet-flow-music.webp",
    nameKo: "Flow Music · Lyria 4",
    nameEn: "Flow Music · Lyria 4",
    allowanceBadgeKo: "월 30,000cr 별도 음악 지갑",
    allowanceBadgeEn: "30,000 cr/mo separate music wallet",
    isolationRuleKo: "Flow 영상 크레딧과 완전히 분리된 음악 전용 지갑이에요. 상업 배포 전 서비스 약관과 권리를 확인하세요.",
    isolationRuleEn: "Completely separate from Flow video credits. Review service music terms before commercial release.",
    toonstudioUseKo: "회차별 씬 스코어·예고편 -14 LUFS BGM",
    toonstudioUseEn: "Episode scores & -14 LUFS trailer BGM",
    officialUrl: "https://www.flowmusic.app/",
    docsUrl: "https://one.google.com/ai/activity",
    ctaKo: "Flow Music 사이트 이동",
    ctaEn: "Go to Flow Music",
    docsLabelKo: "구독 활동 확인",
    docsLabelEn: "Check subscription activity",
  },
  {
    id: "ai-studio-gemini-api",
    visualPath: "/brand/atelier-editorial/ultra-wallet-ai-studio.webp",
    nameKo: "AI Studio & Gemini API",
    nameEn: "AI Studio & Gemini API",
    allowanceBadgeKo: "무료 구간 · Search · Files · Batch",
    allowanceBadgeEn: "Free tier · Search · Files · Batch",
    isolationRuleKo: "Google AI 웹 구독에는 Gemini API 종량제 요금이 포함되지 않아요. Search Grounding·Files API·Context Cache·Batch 사용량은 Cloud 결제에서 분리 관리합니다.",
    isolationRuleEn: "Consumer web plans do not cover Gemini API metering. Manage Search Grounding, Files API, Context Cache, and Batch usage separately in Cloud Billing.",
    toonstudioUseKo: "콘티 검수·Batch 임베딩·6개국어 번역",
    toonstudioUseEn: "Storyboard checks, Batch embeddings & translation",
    officialUrl: "https://aistudio.google.com/",
    docsUrl: "https://ai.google.dev/gemini-api/docs/pricing",
    ctaKo: "AI Studio 콘솔 이동",
    ctaEn: "Go to AI Studio console",
    docsLabelKo: "Gemini API 요금표",
    docsLabelEn: "Gemini API pricing",
  },
  {
    id: "gdp-cloud-credits",
    visualPath: "/brand/atelier-editorial/ultra-wallet-gdp-cloud.webp",
    nameKo: "GDP Cloud · GenAI 크레딧",
    nameEn: "GDP Cloud & GenAI Credits",
    allowanceBadgeKo: "Pro $10 · Ultra $40/$100/월 (12개월)",
    allowanceBadgeEn: "Pro $10/mo · Ultra 5x $40/mo · 20x $100/mo",
    isolationRuleKo: "AI Studio·Google Developer Program(GDP) 프로필에서 직접 수령하는 Cloud·GenAI 크레딧이에요(12개월 유효). 선결제·예산 한도를 먼저 확인하고 초과 자동 과금을 켜지 마세요.",
    isolationRuleEn: "Claimable through your AI Studio / Google Developer Program (GDP) profile with 12-month validity. Check prepay and billing caps and do not auto-enable overage.",
    toonstudioUseKo: "Batch 번역·임베딩·Context Cache 비용 상계",
    toonstudioUseEn: "Offsets Batch, Context Cache & Search runs",
    officialUrl: "https://developers.google.com/program",
    docsUrl: "https://aistudio.google.com/billing",
    ctaKo: "GDP 프로필 이동",
    ctaEn: "Go to GDP profile",
    docsLabelKo: "AI Studio 결제 확인",
    docsLabelEn: "Check AI Studio billing",
  },
  {
    id: "gemini-cli-agy-mcp",
    visualPath: "/brand/atelier-editorial/ultra-wallet-gemini-cli.webp",
    nameKo: "Gemini CLI · Antigravity + MCP",
    nameEn: "Gemini CLI · Antigravity + MCP",
    allowanceBadgeKo: "CLI 무료 한도 · agy(useG1Credits: false)",
    allowanceBadgeEn: "CLI free tier · agy (useG1Credits: false)",
    isolationRuleKo: "무료 Google 계정 Gemini CLI 일일 한도와 agy 구독 사용량(useG1Credits: false)은 Flow·Cloud 과금과 별개예요. API 키 모드 전환 여부를 실행 전 확인하세요.",
    isolationRuleEn: "Free Google account Gemini CLI daily tier and agy subscription usage (useG1Credits: false) stay isolated from Flow and Cloud billing. Check auth mode before running.",
    toonstudioUseKo: "로컬 MCP로 원고·말풍선·프리플라이트 자동화",
    toonstudioUseEn: "Local STDIO MCP via tools/toonstudio-mcp/server.mjs",
    officialUrl: "https://github.com/google-gemini/gemini-cli",
    docsUrl: "https://antigravity.google/docs/cli/credits/",
    ctaKo: "Gemini CLI 안내 이동",
    ctaEn: "Go to Gemini CLI",
    docsLabelKo: "agy 크레딧 규칙",
    docsLabelEn: "agy credit rules",
  },
  {
    id: "colab-compute",
    visualPath: "/brand/atelier-editorial/ultra-wallet-colab-gpu.webp",
    nameKo: "Colab Compute Units",
    nameEn: "Colab Compute Units",
    allowanceBadgeKo: "월 2,000 Compute Units · 노트북 4종",
    allowanceBadgeEn: "2,000 Compute Units/mo · 4 notebooks",
    isolationRuleKo: "노트북 GPU/CPU 런타임 전용 단위예요. 작업 종료 후 런타임 연결을 해제해 유휴 소모를 막으세요.",
    isolationRuleEn: "Dedicated to Colab notebook runtimes only. Disconnect runtimes when done to avoid idle drain.",
    toonstudioUseKo: "ONNX INT8·GLB LOD·임베딩·웹툰 OCR 번역",
    toonstudioUseEn: "ONNX INT8, GLB LOD, embeddings & OCR lettering",
    officialUrl: "https://colab.research.google.com/",
    docsUrl: "https://colab.research.google.com/signup",
    ctaKo: "Google Colab 이동",
    ctaEn: "Go to Google Colab",
    docsLabelKo: "Colab 컴퓨팅 안내",
    docsLabelEn: "Colab compute guide",
  },
  {
    id: "ondevice-nano-notebooklm",
    visualPath: "/brand/atelier-editorial/ultra-wallet-nano-notebooklm.webp",
    nameKo: "Gemini Nano · NotebookLM",
    nameEn: "Gemini Nano & NotebookLM",
    allowanceBadgeKo: "Chrome 온디바이스 ₩0 · NotebookLM",
    allowanceBadgeEn: "Chrome on-device $0 · NotebookLM",
    isolationRuleKo: "Chrome 내장 Gemini Nano 웹 API는 네트워크 비용 ₩0이며, NotebookLM Audio Overview·Deep Research도 Flow 크레딧을 차감하지 않아요.",
    isolationRuleEn: "Chrome built-in Gemini Nano web APIs run locally at $0; NotebookLM Audio Overview and Deep Research do not deduct Flow credits.",
    toonstudioUseKo: "오프라인 교정·스토리 바이블 오디오·릴리스 대조",
    toonstudioUseEn: "Offline checks, Story Bible audio & release audits",
    officialUrl: "https://notebooklm.google.com/",
    docsUrl: "https://developer.chrome.com/docs/ai/built-in",
    ctaKo: "NotebookLM 이동",
    ctaEn: "Go to NotebookLM",
    docsLabelKo: "Chrome 온디바이스 AI",
    docsLabelEn: "Chrome built-in AI",
  },
]);

export type ColabRecipeId = "onnx-int8" | "glb-lod-baker" | "catalog-embeddings" | "ocr-balloon-translator";

export interface ColabRecipeDescriptor {
  readonly id: ColabRecipeId;
  readonly filename: string;
  readonly pythonFilename: string;
  readonly repoPath: string;
  readonly titleKo: string;
  readonly titleEn: string;
  readonly summaryKo: string;
  readonly summaryEn: string;
  readonly runtimeHintKo: string;
  readonly runtimeHintEn: string;
}

export const COLAB_NOTEBOOK_RECIPES: readonly ColabRecipeDescriptor[] = Object.freeze([
  {
    id: "onnx-int8",
    filename: "toonstudio-onnx-int8-quantization.ipynb",
    pythonFilename: "toonstudio_onnx_int8_quantization.py",
    repoPath: "tools/colab/toonstudio-onnx-int8-quantization.ipynb",
    titleKo: "ONNX INT8 · FP16 양자화 벤치마크",
    titleEn: "ONNX INT8 & FP16 Quantization Benchmark",
    summaryKo: "선화·자동채색·깊이 ONNX를 INT8·FP16으로 변환",
    summaryEn: "Quantizes lineart/depth ONNX models to INT8 & FP16.",
    runtimeHintKo: "CPU 또는 T4 GPU · API 키 불필요",
    runtimeHintEn: "CPU or T4 GPU · No API key needed",
  },
  {
    id: "glb-lod-baker",
    filename: "toonstudio-3d-glb-lod-baker.ipynb",
    pythonFilename: "toonstudio_3d_glb_lod_baker.py",
    repoPath: "tools/colab/toonstudio-3d-glb-lod-baker.ipynb",
    titleKo: "3D GLB LOD 베이커 · 수밀 게이트",
    titleEn: "3D GLB LOD Baker & Manifold Gate",
    summaryKo: "수밀·Y=0 검사 후 desktop/mobile GLB 생성",
    summaryEn: "Verifies manifold Y=0 and bakes hero LOD GLBs.",
    runtimeHintKo: "CPU 또는 T4 GPU · glbforge 연계",
    runtimeHintEn: "CPU or T4 GPU · Pairs with glbforge",
  },
  {
    id: "catalog-embeddings",
    filename: "toonstudio-catalog-gemini-embeddings.ipynb",
    pythonFilename: "toonstudio_catalog_gemini_embeddings.py",
    repoPath: "tools/colab/toonstudio-catalog-gemini-embeddings.ipynb",
    titleKo: "60,229편 카탈로그 Gemini 임베딩 빌더",
    titleEn: "60,229-Title Catalog Gemini Embeddings Builder",
    summaryKo: "카탈로그 샤드로 Gemini Batch 임베딩 인덱스 생성",
    summaryEn: "Builds gemini-embedding-001 Batch & cosine indexes.",
    runtimeHintKo: "CPU 권장 · Colab Secrets(GEMINI_API_KEY) 사용",
    runtimeHintEn: "CPU recommended · Reads Colab Secrets (GEMINI_API_KEY)",
  },
  {
    id: "ocr-balloon-translator",
    filename: "toonstudio-webtoon-ocr-balloon-translator.ipynb",
    pythonFilename: "toonstudio_webtoon_ocr_balloon_translator.py",
    repoPath: "tools/colab/toonstudio-webtoon-ocr-balloon-translator.ipynb",
    titleKo: "웹툰 OCR · 말풍선 6개국어 번역",
    titleEn: "Webtoon OCR & 6-Language Balloon Translator",
    summaryKo: "말풍선 마스킹·6개국어 번역·375px 넘침 검수",
    summaryEn: "Masks balloons, runs 6-lang Batch & 375px checks.",
    runtimeHintKo: "CPU 또는 T4 GPU · 키 없어도 드라이런 가능",
    runtimeHintEn: "CPU or T4 GPU · Dry-run works without API key",
  },
]);

interface NotebookCellSpec {
  readonly kind: "markdown" | "code";
  readonly id: string;
  readonly lines: readonly string[];
}

function buildIpynbDocument(cells: readonly NotebookCellSpec[], accelerator?: "GPU") {
  const withNewlines = (lines: readonly string[]) => lines.map((line, i, arr) => (i < arr.length - 1 ? `${line}\n` : line));
  const payload = {
    nbformat: 4,
    nbformat_minor: 5,
    metadata: {
      kernelspec: { display_name: "Python 3", language: "python", name: "python3" },
      language_info: { name: "python", version: "3.11.0" },
      colab: { provenance: [], ...(accelerator ? { gpuType: "T4" } : {}) },
      ...(accelerator ? { accelerator } : {}),
    },
    cells: cells.map((cell) =>
      cell.kind === "markdown"
        ? { cell_type: "markdown", id: cell.id, metadata: {}, source: withNewlines(cell.lines) }
        : { cell_type: "code", id: cell.id, metadata: {}, execution_count: null, outputs: [], source: withNewlines(cell.lines) },
    ),
  };
  const scriptParts: string[] = ["#!/usr/bin/env python3", "# Generated locally by ToonStudio Google AI Ultra Ecosystem Hub (plan-only, zero secrets)", ""];
  for (const cell of cells) {
    scriptParts.push(...(cell.kind === "markdown" ? [`# --- ${cell.id} ---`, ...cell.lines.map((l) => `# ${l}`)] : cell.lines.map((l) => (l.startsWith("!pip ") ? `# Run in shell: ${l.slice(1)}` : l))), "");
  }
  return { jsonText: JSON.stringify(payload, null, 2), pythonScript: scriptParts.join("\n") };
}

export interface ColabNotebookDownload {
  readonly recipe: ColabRecipeDescriptor;
  readonly filename: string;
  readonly pythonFilename: string;
  readonly jsonText: string;
  readonly pythonScript: string;
}

const mdCell = (id: string, source: string): NotebookCellSpec => ({ kind: "markdown", id, lines: source.split("\n") });
const pyCell = (id: string, source: string): NotebookCellSpec => ({ kind: "code", id, lines: source.split("\n") });

const COLAB_CELL_SPECS: Readonly<Record<ColabRecipeId, { readonly gpu?: true; readonly cells: readonly NotebookCellSpec[] }>> = {
  "onnx-int8": {
    gpu: true,
    cells: [
      mdCell("onnx-title", "# ToonStudio ONNX INT8 · FP16 양자화 및 추론 벤치마크\n\n웹툰 선화 추출(lineart), 자동 채색(auto-color), 깊이 추정(depth) ONNX 모델을 브라우저 WebGPU/WASM 및 경량 서버 배포용으로 변환합니다.\n\n- **지원 변환:** Dynamic INT8 (`QUInt8`), Static INT8 (캘리브레이션 리더), FP16 가중치 변환\n- **검증 산출물:** 파일 크기 절감률, 중앙값(p50)/p95 지연 시간(ms), FP32 기준 MAE/코사인 오차를 담은 `quantization-benchmark-report.json`\n- **보안 원칙:** 이 노트북은 API 키나 자격증명을 코드에 저장하지 않습니다."),
      pyCell("onnx-install", "# 1단계: ONNX 및 ONNX Runtime 설치\n!pip install -q onnx onnxruntime onnxconverter-common numpy pillow\n\nimport json\nimport os\nimport time\nfrom pathlib import Path\n\nimport numpy as np\nimport onnx\nimport onnxruntime as ort\nfrom onnx import TensorProto, helper, numpy_helper\nfrom onnxruntime.quantization import (\n    CalibrationDataReader,\n    QuantFormat,\n    QuantType,\n    quantize_dynamic,\n    quantize_static,\n)\n\nprint(\"ONNX version:\", onnx.__version__)\nprint(\"ONNX Runtime version:\", ort.__version__)\nprint(\"Available providers:\", ort.get_available_providers())"),
      mdCell("onnx-config-md", "## 2단계: 입력 모델 지정 또는 단독 실행용 웹툰 선화/깊이 테스트 ONNX 생성\n\nGoogle Drive에 올린 실제 `.onnx` 파일 경로를 `INPUT_MODEL_PATH`에 지정하면 해당 모델을 그대로 변환합니다.\n경로에 파일이 없으면 3채널 `512x512` 웹툰 컷 입력을 받아 선화·깊이 특징 맵을 출력하는 합성 ONNX 그래프를 생성해 끝까지 실행을 검증합니다."),
      pyCell("onnx-prepare-model", "WORK_DIR = Path(\"/content/toonstudio-onnx-quant\")\nWORK_DIR.mkdir(parents=True, exist_ok=True)\n\n# 실제 모델 경로가 있다면 아래 경로를 Drive 경로(예: /content/drive/MyDrive/toonstudio/lineart.onnx)로 바꾸세요.\nTASK_NAME = os.environ.get(\"TOONSTUDIO_ONNX_TASK\", \"lineart\")  # lineart | auto-color | depth\nINPUT_MODEL_PATH = Path(os.environ.get(\"TOONSTUDIO_ONNX_INPUT\", str(WORK_DIR / f\"webtoon_{TASK_NAME}_fp32.onnx\")))\nINPUT_RESOLUTION = int(os.environ.get(\"TOONSTUDIO_ONNX_SIZE\", \"256\"))\n\ndef create_sample_webtoon_onnx(output_path: Path, resolution: int = 256) -> Path:\n    rng = np.random.default_rng(42)\n    w1 = rng.normal(0.0, 0.12, size=(16, 3, 3, 3)).astype(np.float32)\n    b1 = np.zeros((16,), dtype=np.float32)\n    w2 = rng.normal(0.0, 0.08, size=(32, 16, 3, 3)).astype(np.float32)\n    b2 = np.zeros((32,), dtype=np.float32)\n    w3 = rng.normal(0.0, 0.06, size=(1, 32, 1, 1)).astype(np.float32)\n    b3 = np.zeros((1,), dtype=np.float32)\n\n    in_tensor = helper.make_tensor_value_info(\"image\", TensorProto.FLOAT, [1, 3, resolution, resolution])\n    out_tensor = helper.make_tensor_value_info(\"prediction\", TensorProto.FLOAT, [1, 1, resolution, resolution])\n\n    nodes = [\n        helper.make_node(\"Conv\", [\"image\", \"w1\", \"b1\"], [\"c1\"], pads=[1, 1, 1, 1], name=\"conv_edge_in\"),\n        helper.make_node(\"Relu\", [\"c1\"], [\"r1\"], name=\"relu_1\"),\n        helper.make_node(\"Conv\", [\"r1\", \"w2\", \"b2\"], [\"c2\"], pads=[1, 1, 1, 1], name=\"conv_mid\"),\n        helper.make_node(\"Relu\", [\"c2\"], [\"r2\"], name=\"relu_2\"),\n        helper.make_node(\"Conv\", [\"r2\", \"w3\", \"b3\"], [\"prediction\"], pads=[0, 0, 0, 0], name=\"conv_head\"),\n    ]\n    initializers = [\n        numpy_helper.from_array(w1, \"w1\"),\n        numpy_helper.from_array(b1, \"b1\"),\n        numpy_helper.from_array(w2, \"w2\"),\n        numpy_helper.from_array(b2, \"b2\"),\n        numpy_helper.from_array(w3, \"w3\"),\n        numpy_helper.from_array(b3, \"b3\"),\n    ]\n    graph = helper.make_graph(nodes, f\"toonstudio_{TASK_NAME}_sample\", [in_tensor], [out_tensor], initializers)\n    model = helper.make_model(graph, opset_imports=[helper.make_opsetid(\"\", 17)])\n    model.ir_version = 9\n    onnx.checker.check_model(model)\n    onnx.save(model, str(output_path))\n    return output_path\n\nif not INPUT_MODEL_PATH.exists():\n    create_sample_webtoon_onnx(INPUT_MODEL_PATH, INPUT_RESOLUTION)\n    print(f\"샘플 ONNX 모델 생성 완료: {INPUT_MODEL_PATH} ({INPUT_MODEL_PATH.stat().st_size:,} bytes)\")\nelse:\n    print(f\"기존 ONNX 모델 로드: {INPUT_MODEL_PATH} ({INPUT_MODEL_PATH.stat().st_size:,} bytes)\")"),
      mdCell("onnx-quant-md", "## 3단계: Dynamic INT8 · Static INT8 · FP16 변환 실행\n\n- **Dynamic INT8:** 별도 캘리브레이션 이미지 없이 가중치를 8비트로 압축해 배포 크기를 즉시 줄입니다.\n- **Static INT8:** 대표 웹툰 컷(선화·명암·배경) 캘리브레이션 배치를 통과시켜 활성값 스케일을 사전 계산합니다.\n- **FP16:** WebGPU shader `f16` 지원 기기에서 정밀도 손실을 최소화하면서 메모리 대역폭을 절반으로 줄입니다."),
      pyCell("onnx-run-quant", "from onnxconverter_common import float16\n\nfp32_session = ort.InferenceSession(str(INPUT_MODEL_PATH), providers=[\"CPUExecutionProvider\"])\ninput_meta = fp32_session.get_inputs()[0]\ninput_name = input_meta.name\nresolved_shape = [\n    dim if isinstance(dim, int) and dim > 0 else (1 if idx == 0 else INPUT_RESOLUTION)\n    for idx, dim in enumerate(input_meta.shape)\n]\nprint(f\"모델 입력 이름: {input_name}, 형태: {resolved_shape}\")\n\nclass WebtoonCalibrationReader(CalibrationDataReader):\n    def __init__(self, tensor_name: str, shape: list[int], samples: int = 12):\n        rng = np.random.default_rng(2026)\n        self._items = [\n            {tensor_name: rng.uniform(0.0, 1.0, size=shape).astype(np.float32)}\n            for _ in range(samples)\n        ]\n        self._iter = iter(self._items)\n\n    def get_next(self):\n        return next(self._iter, None)\n\n    def rewind(self):\n        self._iter = iter(self._items)\n\nDYNAMIC_INT8_PATH = WORK_DIR / f\"{INPUT_MODEL_PATH.stem}.dynamic-int8.onnx\"\nSTATIC_INT8_PATH = WORK_DIR / f\"{INPUT_MODEL_PATH.stem}.static-int8.onnx\"\nFP16_PATH = WORK_DIR / f\"{INPUT_MODEL_PATH.stem}.fp16.onnx\"\n\n# 1) Dynamic INT8\nquantize_dynamic(\n    model_input=str(INPUT_MODEL_PATH),\n    model_output=str(DYNAMIC_INT8_PATH),\n    weight_type=QuantType.QUInt8,\n)\n\n# 2) Static INT8 (QDQ 포맷 — WebGPU/ORTRuntime 호환성 우수)\nquantize_static(\n    model_input=str(INPUT_MODEL_PATH),\n    model_output=str(STATIC_INT8_PATH),\n    calibration_data_reader=WebtoonCalibrationReader(input_name, resolved_shape, samples=12),\n    quant_format=QuantFormat.QDQ,\n    activation_type=QuantType.QUInt8,\n    weight_type=QuantType.QInt8,\n)\n\n# 3) FP16 (입출력은 FP32 유지해 브라우저 파이프라인 호환성 확보)\nfp32_proto = onnx.load(str(INPUT_MODEL_PATH))\nfp16_proto = float16.convert_float_to_float16(fp32_proto, keep_io_types=True)\nonnx.save(fp16_proto, str(FP16_PATH))\n\nfor label, path in [\n    (\"FP32 원본\", INPUT_MODEL_PATH),\n    (\"Dynamic INT8\", DYNAMIC_INT8_PATH),\n    (\"Static INT8 (QDQ)\", STATIC_INT8_PATH),\n    (\"FP16\", FP16_PATH),\n]:\n    print(f\"{label:18s}: {path.stat().st_size:>10,} bytes\")"),
      mdCell("onnx-bench-md", "## 4단계: 지연 시간 · 용량 절감 · 수치 오차(Before vs After) JSON 리포트 생성\n\n동일 입력 텐서로 워밍업 3회 + 측정 15회를 실행해 중앙값(p50), p95 지연 시간, FP32 대비 MAE/코사인 유사도, 파일 크기 절감률을 계산합니다."),
      pyCell("onnx-benchmark", "def benchmark_onnx_model(\n    model_path: Path,\n    sample_input: np.ndarray,\n    baseline_output: np.ndarray | None = None,\n    baseline_bytes: int | None = None,\n    warmup: int = 3,\n    runs: int = 15,\n) -> dict:\n    providers = [\"CPUExecutionProvider\"]\n    sess = ort.InferenceSession(str(model_path), providers=providers)\n    feed = {sess.get_inputs()[0].name: sample_input}\n\n    for _ in range(warmup):\n        out = sess.run(None, feed)[0]\n\n    latencies_ms = []\n    for _ in range(runs):\n        t0 = time.perf_counter()\n        out = sess.run(None, feed)[0]\n        latencies_ms.append((time.perf_counter() - t0) * 1000.0)\n\n    size_bytes = model_path.stat().st_size\n    ref_bytes = baseline_bytes or size_bytes\n    reduction_pct = round((1.0 - (size_bytes / max(1, ref_bytes))) * 100.0, 2)\n\n    mae = 0.0\n    cosine_sim = 1.0\n    if baseline_output is not None:\n        a = baseline_output.astype(np.float64).ravel()\n        b = out.astype(np.float64).ravel()\n        mae = float(np.mean(np.abs(a - b)))\n        denom = float(np.linalg.norm(a) * np.linalg.norm(b))\n        cosine_sim = float(np.dot(a, b) / denom) if denom > 0 else 1.0\n\n    return {\n        \"file\": model_path.name,\n        \"sizeBytes\": size_bytes,\n        \"sizeReductionPct\": reduction_pct,\n        \"latencyP50Ms\": round(float(np.percentile(latencies_ms, 50)), 3),\n        \"latencyP95Ms\": round(float(np.percentile(latencies_ms, 95)), 3),\n        \"maeVsFp32\": round(mae, 6),\n        \"cosineSimilarityVsFp32\": round(cosine_sim, 6),\n        \"outputArray\": out,\n    }\n\nrng = np.random.default_rng(7)\ntest_input = rng.uniform(0.0, 1.0, size=resolved_shape).astype(np.float32)\n\nfp32_result = benchmark_onnx_model(INPUT_MODEL_PATH, test_input)\nfp32_out = fp32_result.pop(\"outputArray\")\nfp32_bytes = fp32_result[\"sizeBytes\"]\n\nvariants = {}\nfor key, path in [\n    (\"dynamicInt8\", DYNAMIC_INT8_PATH),\n    (\"staticInt8Qdq\", STATIC_INT8_PATH),\n    (\"fp16\", FP16_PATH),\n]:\n    res = benchmark_onnx_model(path, test_input, baseline_output=fp32_out, baseline_bytes=fp32_bytes)\n    res.pop(\"outputArray\", None)\n    variants[key] = res\n\nreport = {\n    \"schema\": \"toonstudio.onnx-quantization-benchmark/1\",\n    \"task\": TASK_NAME,\n    \"inputShape\": resolved_shape,\n    \"before\": fp32_result,\n    \"after\": variants,\n}\n\nREPORT_PATH = WORK_DIR / \"quantization-benchmark-report.json\"\nREPORT_PATH.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding=\"utf-8\")\nprint(json.dumps(report, ensure_ascii=False, indent=2))"),
      mdCell("onnx-next-steps", "## 5단계: ToonStudio 배치 및 검증 체크리스트\n\n1. `quantization-benchmark-report.json`에서 `cosineSimilarityVsFp32 >= 0.98` 및 `sizeReductionPct` 목표를 확인하세요.\n2. 대용량 모델은 Git에 직접 커밋하지 말고 R2 정적 버킷이나 로컬 `apps/web/public/models/` 테스트 경로에 배치한 뒤 브라우저 WebGPU/WASM 추론 회귀를 확인하세요.\n3. 작업이 끝나면 Colab 런타임 연결을 해제해 월간 Compute Units(2,000 유닛)를 절약하세요."),
    ],
  },
  "glb-lod-baker": {
    gpu: true,
    cells: [
      mdCell("glb-title", "# ToonStudio 3D 배경 · 소품 GLB LOD 베이커 및 토폴로지 게이트\n\nToonStudio 3D 배경(`bg3d`)·소품 `.glb` 에셋의 수밀 토폴로지와 스케일을 검사하고 `desktop-hero`·`mobile-hero` LOD 변형본과 `512x512` 4면 검수 그리드를 생성합니다.\n\n- **토폴로지 게이트:** 비매니폴드 엣지 `0건`, 느슨한 정점 `0건`, 영면적 퇴화 면 `0건`\n- **좌표·단위 규율:** 미터 단위(`1.0 = 1m`), glTF 바닥 접지 `Y = 0.0` (Blender 기준 `Z = 0.0`)\n- **LOD 예산:** `desktop-hero` (<= 35,000 tris), `mobile-hero` (<= 12,000 tris)\n- **시각 검수:** `512x512` 정면·측면·3/4·상단 직교/턴테이블 미리보기 그리드 PNG + JSON 리포트"),
      pyCell("glb-install", "# 1단계: trimesh, pygltflib, fast-simplification, matplotlib 설치\n!pip install -q trimesh pygltflib fast-simplification scipy pillow matplotlib\n\nimport json\nimport os\nimport shutil\nfrom pathlib import Path\n\nimport matplotlib\nmatplotlib.use(\"Agg\")\nimport matplotlib.pyplot as plt\nfrom mpl_toolkits.mplot3d.art3d import Poly3DCollection\nimport numpy as np\nfrom PIL import Image\nimport trimesh\n\nprint(\"trimesh version:\", trimesh.__version__)\nprint(\"Blender CLI detected:\", shutil.which(\"blender\") or \"미설치 (trimesh + fast-simplification 경로 사용)\")"),
      mdCell("glb-load-md", "## 2단계: 원본 GLB 로드 (또는 단독 실행용 아틀리에 책상·소품 샘플 메시 생성)\n\n`INPUT_GLB_PATH`에 원본 `.glb` 경로를 지정하세요. 파일이 없으면 미터 단위(`1.2m × 0.75m × 0.65m`)의 수밀 솔리드 아틀리에 책상·램프 샘플 `.glb`를 생성해 전체 LOD 파이프라인을 즉시 검증합니다."),
      pyCell("glb-load-or-build", "WORK_DIR = Path(\"/content/toonstudio-glb-lod\")\nWORK_DIR.mkdir(parents=True, exist_ok=True)\n\nINPUT_GLB_PATH = Path(os.environ.get(\"TOONSTUDIO_GLB_INPUT\", str(WORK_DIR / \"atelier_prop_source.glb\")))\nDESKTOP_MAX_TRIS = int(os.environ.get(\"TOONSTUDIO_DESKTOP_MAX_TRIS\", \"35000\"))\nMOBILE_MAX_TRIS = int(os.environ.get(\"TOONSTUDIO_MOBILE_MAX_TRIS\", \"12000\"))\n\ndef create_watertight_atelier_prop(path: Path) -> Path:\n    # 미터 단위(1.0 = 1m), Y-up glTF 좌표계에서 바닥 Y=0 접지\n    top = trimesh.creation.box(extents=[1.2, 0.06, 0.65]).subdivide().subdivide()\n    top.apply_translation([0.0, 0.72, 0.0])\n\n    parts = [top]\n    for lx in (-0.54, 0.54):\n        for lz in (-0.27, 0.27):\n            leg = trimesh.creation.cylinder(radius=0.028, height=0.69, sections=24)\n            # trimesh cylinder는 Z축 정렬이므로 X축 90도 회전해 Y축 수직으로 정렬\n            leg.apply_transform(trimesh.transformations.rotation_matrix(np.pi / 2, [1, 0, 0]))\n            leg.apply_translation([lx, 0.345, lz])\n            parts.append(leg)\n\n    lamp_base = trimesh.creation.cylinder(radius=0.09, height=0.03, sections=24)\n    lamp_base.apply_transform(trimesh.transformations.rotation_matrix(np.pi / 2, [1, 0, 0]))\n    lamp_base.apply_translation([0.38, 0.765, -0.15])\n    parts.append(lamp_base)\n\n    combined = trimesh.util.concatenate(parts)\n    combined.export(str(path))\n    return path\n\nif not INPUT_GLB_PATH.exists():\n    create_watertight_atelier_prop(INPUT_GLB_PATH)\n    print(f\"샘플 GLB 생성 완료: {INPUT_GLB_PATH} ({INPUT_GLB_PATH.stat().st_size:,} bytes)\")\nelse:\n    print(f\"원본 GLB 로드: {INPUT_GLB_PATH} ({INPUT_GLB_PATH.stat().st_size:,} bytes)\")"),
      mdCell("glb-audit-md", "## 3단계: 토폴로지 무결성 · 미터 스케일 · 바닥 접지(`Y = 0`) 정규화 및 LOD 베이킹\n\n각 엣지의 인접 면 개수가 정확히 2개가 아닌 비매니폴드 엣지, 느슨한 정점, 영면적 면을 검사한 뒤\n`desktop-hero.glb`와 `mobile-hero.glb`를 생성하고 바닥 `Y = 0.0` 접지를 재검증합니다."),
      pyCell("glb-bake-and-gate", "def load_as_merged_mesh(glb_path: Path) -> trimesh.Trimesh:\n    loaded = trimesh.load(str(glb_path), force=\"scene\")\n    if isinstance(loaded, trimesh.Scene):\n        meshes = [geom for geom in loaded.dump() if isinstance(geom, trimesh.Trimesh)]\n        if not meshes:\n            raise ValueError(\"GLB 파일에서 유효한 메시를 찾지 못했습니다.\")\n        mesh = trimesh.util.concatenate(meshes)\n    else:\n        mesh = loaded\n    mesh.merge_vertices()\n    mesh.remove_unreferenced_vertices()\n    return mesh\n\ndef ground_mesh_y_zero(mesh: trimesh.Trimesh) -> trimesh.Trimesh:\n    grounded = mesh.copy()\n    min_y = float(grounded.bounds[0][1])\n    center_x = float((grounded.bounds[0][0] + grounded.bounds[1][0]) * 0.5)\n    center_z = float((grounded.bounds[0][2] + grounded.bounds[1][2]) * 0.5)\n    grounded.apply_translation([-center_x, -min_y, -center_z])\n    return grounded\n\ndef audit_mesh_geometry(mesh: trimesh.Trimesh, profile_name: str, max_tris: int) -> dict:\n    edges_sorted = np.sort(mesh.edges, axis=1)\n    _, edge_counts = np.unique(edges_sorted, axis=0, return_counts=True)\n    non_manifold_edges = int(np.sum(edge_counts != 2))\n    referenced = np.unique(mesh.faces.ravel())\n    loose_vertices = int(len(mesh.vertices) - len(referenced))\n    degenerate_faces = int(np.sum(mesh.area_faces <= 1e-10))\n    min_bound, max_bound = mesh.bounds\n    extents = (max_bound - min_bound).tolist()\n    ground_y = round(float(min_bound[1]), 6)\n    tri_count = int(len(mesh.faces))\n    passed = (\n        non_manifold_edges == 0\n        and loose_vertices == 0\n        and degenerate_faces == 0\n        and abs(ground_y) <= 1e-4\n        and tri_count <= max_tris\n    )\n    return {\n        \"profile\": profile_name,\n        \"triangles\": tri_count,\n        \"maxTrianglesBudget\": max_tris,\n        \"vertices\": int(len(mesh.vertices)),\n        \"isWatertight\": bool(mesh.is_watertight),\n        \"nonManifoldEdges\": non_manifold_edges,\n        \"looseVertices\": loose_vertices,\n        \"degenerateFaces\": degenerate_faces,\n        \"metricExtentsMeters\": [round(v, 4) for v in extents],\n        \"groundY\": ground_y,\n        \"gatePassed\": passed,\n    }\n\ndef decimate_if_needed(mesh: trimesh.Trimesh, target_tris: int) -> trimesh.Trimesh:\n    if len(mesh.faces) <= target_tris:\n        return ground_mesh_y_zero(mesh)\n    simplified = mesh.simplify_quadric_decimation(face_count=target_tris)\n    simplified.merge_vertices()\n    simplified.remove_unreferenced_vertices()\n    return ground_mesh_y_zero(simplified)\n\nsource_mesh = ground_mesh_y_zero(load_as_merged_mesh(INPUT_GLB_PATH))\ndesktop_mesh = decimate_if_needed(source_mesh, DESKTOP_MAX_TRIS)\nmobile_mesh = decimate_if_needed(source_mesh, min(MOBILE_MAX_TRIS, max(200, int(len(source_mesh.faces) * 0.45))))\n\nDESKTOP_GLB = WORK_DIR / f\"{INPUT_GLB_PATH.stem}.desktop-hero.glb\"\nMOBILE_GLB = WORK_DIR / f\"{INPUT_GLB_PATH.stem}.mobile-hero.glb\"\ndesktop_mesh.export(str(DESKTOP_GLB))\nmobile_mesh.export(str(MOBILE_GLB))\n\naudit_report = {\n    \"schema\": \"toonstudio.glb-lod-bake-report/1\",\n    \"source\": INPUT_GLB_PATH.name,\n    \"desktopHero\": {\n        **audit_mesh_geometry(desktop_mesh, \"desktop-hero\", DESKTOP_MAX_TRIS),\n        \"outputFile\": DESKTOP_GLB.name,\n        \"sizeBytes\": DESKTOP_GLB.stat().st_size,\n    },\n    \"mobileHero\": {\n        **audit_mesh_geometry(mobile_mesh, \"mobile-hero\", MOBILE_MAX_TRIS),\n        \"outputFile\": MOBILE_GLB.name,\n        \"sizeBytes\": MOBILE_GLB.stat().st_size,\n    },\n}\n\nREPORT_PATH = WORK_DIR / \"lod-bake-report.json\"\nREPORT_PATH.write_text(json.dumps(audit_report, ensure_ascii=False, indent=2), encoding=\"utf-8\")\nprint(json.dumps(audit_report, ensure_ascii=False, indent=2))"),
      mdCell("glb-preview-md", "## 4단계: `512x512` 4면 직교/턴테이블 검수 그리드 렌더링\n\nX11 디스플레이가 없는 헤드리스 Colab 환경에서도 실루엣·비율·바닥 접지(`Y = 0`)를 눈으로 확인할 수 있도록 `512x512` PNG 미리보기 그리드를 저장합니다."),
      pyCell("glb-render-preview", "def render_512_turntable_grid(mesh: trimesh.Trimesh, out_png: Path) -> Path:\n    # glTF(X, Y-up, Z)를 matplotlib(X, Z-depth, Y-up) 축으로 매핑\n    verts = mesh.vertices\n    faces = mesh.faces\n    max_faces_plot = 3000\n    if len(faces) > max_faces_plot:\n        step = max(1, len(faces) // max_faces_plot)\n        faces = faces[::step]\n\n    mapped = np.column_stack([verts[:, 0], verts[:, 2], verts[:, 1]])\n    polys = mapped[faces]\n    min_v = mapped.min(axis=0)\n    max_v = mapped.max(axis=0)\n    span = float(np.max(max_v - min_v)) * 0.55 or 0.5\n    mid = (min_v + max_v) * 0.5\n\n    views = [\n        (\"Front (Y=0)\", 5, -90),\n        (\"Side\", 5, 0),\n        (\"3/4 Hero\", 22, -55),\n        (\"Top\", 88, -90),\n    ]\n\n    fig = plt.figure(figsize=(5.12, 5.12), dpi=100, facecolor=\"#FAF8F3\")\n    for idx, (label, elev, azim) in enumerate(views, start=1):\n        ax = fig.add_subplot(2, 2, idx, projection=\"3d\", facecolor=\"#F3F0E8\")\n        coll = Poly3DCollection(polys, facecolor=\"#C7B8A1\", edgecolor=\"#1F4435\", linewidths=0.22, alpha=0.95)\n        ax.add_collection3d(coll)\n        ax.set_xlim(mid[0] - span, mid[0] + span)\n        ax.set_ylim(mid[1] - span, mid[1] + span)\n        ax.set_zlim(0.0, max(0.2, mid[2] + span))\n        ax.view_init(elev=elev, azim=azim)\n        ax.set_title(label, fontsize=9, color=\"#1F4435\", pad=2)\n        ax.set_xticks([])\n        ax.set_yticks([])\n        ax.set_zticks([])\n\n    plt.tight_layout(pad=0.6)\n    fig.savefig(str(out_png), dpi=100)\n    plt.close(fig)\n    img = Image.open(out_png).resize((512, 512), Image.Resampling.LANCZOS)\n    img.save(out_png)\n    return out_png\n\nPREVIEW_PNG = WORK_DIR / f\"{INPUT_GLB_PATH.stem}.preview-512.png\"\nrender_512_turntable_grid(desktop_mesh, PREVIEW_PNG)\nprint(f\"512x512 4면 미리보기 저장 완료: {PREVIEW_PNG} ({PREVIEW_PNG.stat().st_size:,} bytes)\")"),
      mdCell("glb-verify-md", "## 5단계: 로컬 `glbforge` 최종 게이트 연계\n\n다운로드한 `.desktop-hero.glb`와 `.mobile-hero.glb`를 ToonStudio 저장소로 옮긴 뒤 로컬 MCP `glbforge`(`analyze_glb` / `audit_directory`)로 `desktop-hero@1`·`mobile-hero@1` 프로필을 최종 통과시켜 배포하세요."),
    ],
  },
  "catalog-embeddings": {
    cells: [
      mdCell("emb-title", "# ToonStudio 60,229편 카탈로그 Gemini 임베딩 인덱스 빌더\n\nToonStudio 정적 카탈로그 샤드(`apps/web/public/data/catalog/*.json` 또는 `apps/api/data/catalog.json.gz`)를 읽어 `gemini-embedding-001` 시맨틱 탐색 인덱스를 생성합니다.\n\n- **지원 실행 모드:**\n  1. `dry-run-jsonl` (기본값): API 호출 없이 Gemini Batch API 제출용 `.jsonl`을 생성하고 샘플 Float16/Int8 양자화 인덱스를 검증합니다.\n  2. `live-embed`: Colab Secrets(`userdata.get('GEMINI_API_KEY')`)를 읽어 `gemini-embedding-001` 배치 임베딩을 실행합니다.\n- **출력 산출물:** `gemini-batch-embeddings-requests.jsonl`, `catalog-embeddings-f16.bin`, `catalog-embeddings-i8.bin`, `catalog-embeddings-manifest.json`\n- **보안 원칙:** API 키를 코드 셀이나 출력 로그에 절대 기록하지 않습니다."),
      pyCell("emb-install", "# 1단계: Google GenAI SDK 및 수치 패키지 설치\n!pip install -q google-genai numpy tqdm\n\nimport gzip\nimport hashlib\nimport json\nimport os\nimport time\nfrom pathlib import Path\n\nimport numpy as np\nfrom tqdm.auto import tqdm\n\nMODEL_ID = \"gemini-embedding-001\"\nEMBED_DIM = 256  # Matryoshka 축소 차원 (256 / 768 중 선택)\nEXECUTION_MODE = os.environ.get(\"TOONSTUDIO_EMBED_MODE\", \"dry-run-jsonl\")  # dry-run-jsonl | live-embed\nWORK_DIR = Path(\"/content/toonstudio-catalog-embeddings\")\nWORK_DIR.mkdir(parents=True, exist_ok=True)\n\ndef read_gemini_api_key_safely() -> str | None:\n    # Colab Secrets 우선 조회 (코드에 키를 직접 넣지 않는다)\n    try:\n        from google.colab import userdata  # type: ignore\n        secret = userdata.get(\"GEMINI_API_KEY\")\n        if secret and secret.strip():\n            return secret.strip()\n    except Exception:\n        pass\n    env_key = os.environ.get(\"GEMINI_API_KEY\", \"\").strip()\n    return env_key or None\n\nhas_key = read_gemini_api_key_safely() is not None\nprint(f\"실행 모드: {EXECUTION_MODE} | GEMINI_API_KEY 감지: {'예 (마스킹됨)' if has_key else '아니오 (드라이런 가능)'}\")"),
      mdCell("emb-load-md", "## 2단계: `apps/web/public/data/catalog/*.json` 카탈로그 로드\n\n저장소 루트(또는 Google Drive에 올린 카탈로그 디렉터리)에서 샤드 JSON(`00.json`~`0f.json`)을 순차 로드합니다.\n카탈로그 디렉터리가 아직 마운트되지 않은 환경에서는 동일한 필드 스키마를 가진 테스트 샘플 24편으로 드라이런을 진행합니다."),
      pyCell("emb-load-catalog", "CATALOG_DIR = Path(os.environ.get(\"TOONSTUDIO_CATALOG_DIR\", \"apps/web/public/data/catalog\"))\nCATALOG_GZ = Path(os.environ.get(\"TOONSTUDIO_CATALOG_GZ\", \"apps/api/data/catalog.json.gz\"))\n\ndef load_catalog_titles() -> list[dict]:\n    if CATALOG_DIR.exists():\n        manifest_path = CATALOG_DIR / \"manifest.json\"\n        if manifest_path.exists():\n            manifest = json.loads(manifest_path.read_text(encoding=\"utf-8\"))\n            titles: list[dict] = []\n            for shard in manifest.get(\"shards\", []):\n                shard_path = CATALOG_DIR.parent / shard[\"file\"]\n                if shard_path.exists():\n                    chunk = json.loads(shard_path.read_text(encoding=\"utf-8\"))\n                    if isinstance(chunk, list):\n                        titles.extend(chunk)\n            if titles:\n                return titles\n        shard_files = sorted(p for p in CATALOG_DIR.glob(\"*.json\") if p.name != \"manifest.json\")\n        titles = []\n        for shard_file in shard_files:\n            data = json.loads(shard_file.read_text(encoding=\"utf-8\"))\n            if isinstance(data, list):\n                titles.extend(data)\n        if titles:\n            return titles\n\n    if CATALOG_GZ.exists():\n        with gzip.open(CATALOG_GZ, \"rt\", encoding=\"utf-8\") as fh:\n            data = json.load(fh)\n        if isinstance(data, list):\n            return data\n        if isinstance(data, dict) and isinstance(data.get(\"titles\"), list):\n            return data[\"titles\"]\n\n    # 단독 드라이런 샘플 (실제 60,229편 샤드와 동일한 필드 구조)\n    genres_pool = [[\"로맨스판타지\", \"회귀\"], [\"무협\", \"액션\"], [\"현대판타지\", \"헌터\"], [\"일상\", \"힐링\"], [\"스릴러\", \"미스터리\"], [\"학원\", \"성장\"]]\n    return [\n        {\n            \"id\": f\"sample-title-{i:04d}\",\n            \"title\": f\"샘플 웹툰 작품 {i + 1}\",\n            \"genres\": genres_pool[i % len(genres_pool)],\n            \"tags\": [\"세로스크롤\", \"주간연재\"],\n            \"synopsis\": f\"작품 {i + 1}의 세계관과 주인공 갈등을 요약한 시맨틱 탐색 테스트 시놉시스.\",\n        }\n        for i in range(24)\n    ]\n\ndef format_embedding_document(item: dict) -> str:\n    title = str(item.get(\"title\") or item.get(\"titleKo\") or item.get(\"id\") or \"\").strip()\n    genres = \", \".join(str(g) for g in (item.get(\"genres\") or [])[:6])\n    tags = \", \".join(str(t) for t in (item.get(\"tags\") or [])[:10])\n    synopsis = str(item.get(\"synopsis\") or \"\").replace(\"\\n\", \" \").strip()[:160]\n    return f\"제목: {title} | 장르: {genres} | 태그: {tags} | 줄거리: {synopsis}\"\n\ntitles = load_catalog_titles()\nprint(f\"로드된 작품 수: {len(titles):,}편\")\nprint(\"첫 항목 예시:\", format_embedding_document(titles[0]))"),
      mdCell("emb-batch-md", "## 3단계: Gemini Batch Embedding `.jsonl` 생성 및 선택적 실시간 배치 임베딩\n\n- 대량 카탈로그(60,229편)는 먼저 `gemini-batch-embeddings-requests.jsonl`로 내보내 Gemini Batch API를 활용하면 비용·할당량 효율이 높습니다.\n- `EXECUTION_MODE = \"live-embed\"`로 전환하면 Colab Secrets의 `GEMINI_API_KEY`로 `gemini-embedding-001`을 배치 호출합니다."),
      pyCell("emb-generate", "JSONL_PATH = WORK_DIR / \"gemini-batch-embeddings-requests.jsonl\"\nwith JSONL_PATH.open(\"w\", encoding=\"utf-8\") as out_file:\n    for idx, item in enumerate(titles):\n        record_id = str(item.get(\"id\") or f\"idx-{idx}\")\n        payload = {\n            \"key\": record_id,\n            \"request\": {\n                \"model\": f\"models/{MODEL_ID}\",\n                \"task_type\": \"RETRIEVAL_DOCUMENT\",\n                \"output_dimensionality\": EMBED_DIM,\n                \"content\": {\"parts\": [{\"text\": format_embedding_document(item)}]},\n            },\n        }\n        out_file.write(json.dumps(payload, ensure_ascii=False) + \"\\n\")\n\nprint(f\"Batch JSONL 저장 완료: {JSONL_PATH} ({len(titles):,} lines, {JSONL_PATH.stat().st_size:,} bytes)\")\n\ndef l2_normalize(matrix: np.ndarray) -> np.ndarray:\n    norms = np.linalg.norm(matrix, axis=1, keepdims=True)\n    norms = np.where(norms == 0, 1.0, norms)\n    return (matrix / norms).astype(np.float32)\n\ndef build_deterministic_dryrun_vectors(items: list[dict], dim: int) -> np.ndarray:\n    mat = np.zeros((len(items), dim), dtype=np.float32)\n    for i, item in enumerate(items):\n        seed = int.from_bytes(hashlib.sha256(format_embedding_document(item).encode(\"utf-8\")).digest()[:8], \"little\")\n        mat[i] = np.random.default_rng(seed).normal(0.0, 1.0, size=dim).astype(np.float32)\n    return l2_normalize(mat)\n\nif EXECUTION_MODE == \"live-embed\":\n    api_key = read_gemini_api_key_safely()\n    if not api_key:\n        raise RuntimeError(\"Colab Secrets에 GEMINI_API_KEY를 등록한 뒤 live-embed 모드를 실행하세요.\")\n    from google import genai\n    from google.genai import types\n\n    client = genai.Client(api_key=api_key)\n    batch_size = 64\n    vectors: list[np.ndarray] = []\n    for start in tqdm(range(0, len(titles), batch_size), desc=\"Gemini Embedding\"):\n        docs = [format_embedding_document(item) for item in titles[start : start + batch_size]]\n        resp = client.models.embed_content(\n            model=MODEL_ID,\n            contents=docs,\n            config=types.EmbedContentConfig(\n                task_type=\"RETRIEVAL_DOCUMENT\",\n                output_dimensionality=EMBED_DIM,\n            ),\n        )\n        for emb in resp.embeddings:\n            vectors.append(np.asarray(emb.values, dtype=np.float32))\n        time.sleep(0.15)\n    embeddings_f32 = l2_normalize(np.vstack(vectors))\n    index_source = \"gemini-live-api\"\nelse:\n    embeddings_f32 = build_deterministic_dryrun_vectors(titles, EMBED_DIM)\n    index_source = \"dry-run-synthetic\"\n\nprint(f\"임베딩 행렬 준비 완료: shape={embeddings_f32.shape}, source={index_source}\")"),
      mdCell("emb-quantize-md", "## 4단계: Float16 · Int8 스칼라 양자화 인덱스 및 매니페스트 출력\n\n정규화된 Float32 벡터를 브라우저 메모리 예산에 맞게 Float16(`2 bytes/dim`)과 대칭 Int8(`1 byte/dim` + 행별 `float16` 스케일)로 압축하고, Top-5 코사인 검색 재현율(Recall@5)을 확인합니다."),
      pyCell("emb-export-index", "F16_PATH = WORK_DIR / \"catalog-embeddings-f16.bin\"\nI8_PATH = WORK_DIR / \"catalog-embeddings-i8.bin\"\nI8_SCALE_PATH = WORK_DIR / \"catalog-embeddings-i8-scales.bin\"\nMANIFEST_PATH = WORK_DIR / \"catalog-embeddings-manifest.json\"\n\n# Float16 저장\nembeddings_f16 = embeddings_f32.astype(np.float16)\nembeddings_f16.tofile(str(F16_PATH))\n\n# Per-row symmetric Int8 저장\nrow_scales = np.max(np.abs(embeddings_f32), axis=1, keepdims=True) / 127.0\nrow_scales = np.where(row_scales == 0.0, 1.0, row_scales).astype(np.float32)\nembeddings_i8 = np.clip(np.rint(embeddings_f32 / row_scales), -127, 127).astype(np.int8)\nembeddings_i8.tofile(str(I8_PATH))\nrow_scales.astype(np.float16).tofile(str(I8_SCALE_PATH))\n\n# Recall@5 정밀도 검증\nsample_queries = min(10, len(titles))\nk = min(5, len(titles))\nreconstructed_i8 = embeddings_i8.astype(np.float32) * row_scales\nreconstructed_f16 = embeddings_f16.astype(np.float32)\n\nf16_hits = 0\ni8_hits = 0\nfor q in range(sample_queries):\n    qvec = embeddings_f32[q]\n    top_f32 = set(np.argsort(-(embeddings_f32 @ qvec))[:k].tolist())\n    top_f16 = set(np.argsort(-(reconstructed_f16 @ qvec))[:k].tolist())\n    top_i8 = set(np.argsort(-(reconstructed_i8 @ qvec))[:k].tolist())\n    f16_hits += len(top_f32 & top_f16)\n    i8_hits += len(top_f32 & top_i8)\n\nmanifest = {\n    \"schema\": \"toonstudio.catalog-gemini-embeddings/1\",\n    \"model\": MODEL_ID,\n    \"sourceMode\": index_source,\n    \"dimensions\": EMBED_DIM,\n    \"count\": len(titles),\n    \"files\": {\n        \"batchJsonl\": JSONL_PATH.name,\n        \"float16Bin\": F16_PATH.name,\n        \"float16Bytes\": F16_PATH.stat().st_size,\n        \"int8Bin\": I8_PATH.name,\n        \"int8Bytes\": I8_PATH.stat().st_size,\n        \"int8ScalesBin\": I8_SCALE_PATH.name,\n    },\n    \"recallAt5\": {\n        \"float16\": round(f16_hits / max(1, sample_queries * k), 4),\n        \"int8\": round(i8_hits / max(1, sample_queries * k), 4),\n    },\n    \"titleIdsPreview\": [str(t.get(\"id\", \"\")) for t in titles[:10]],\n}\n\nMANIFEST_PATH.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding=\"utf-8\")\nprint(json.dumps(manifest, ensure_ascii=False, indent=2))"),
    ],
  },
  "ocr-balloon-translator": {
    gpu: true,
    cells: [
      mdCell("ocr-guide", "# ToonStudio 웹툰 OCR · 말풍선 검출 · 6개국어 번역 파이프라인\n# ToonStudio Webtoon OCR, Speech Balloon Masking & 6-Language Translator\n\n세로 스크롤 웹툰 컷(PNG/WebP)에서 밝은 말풍선 영역을 검출·클린 마스킹하고, 선택적 OCR과 `gemini-2.5-flash` Structured Output 배치 번역을 거쳐 모바일 `375px` 가독성 넘침 여부까지 자동 검수하는 오프로드 노트북입니다.\n\n- **런타임 권장 (Runtime):** 기본 드라이런·Batch JSONL 생성은 **CPU 런타임**으로 충분합니다. `easyocr` GPU 추론을 켤 때만 **T4 GPU**를 선택하세요.\n- **과금 안전 원칙 (Zero-Overage Guardrail):** `GEMINI_API_KEY`는 코드 셀에 절대 적지 않습니다. 실시간 번역 모드를 쓸 때만 Colab 왼쪽 열쇠 아이콘(**보안 비밀 / Secrets**)에 `GEMINI_API_KEY`를 등록하세요. 키가 없어도 모든 셀이 드라이런 + Batch `.jsonl` 생성까지 끝까지 실행됩니다.\n- **주요 산출물 (Outputs):** `*-clean-balloon-mask.png`, `gemini-lettering-batch-requests.jsonl`, `toonstudio-multilingual-lettering-pack.json`"),
      pyCell("ocr-install", "# 1단계: 기본 패키지 설치 (선택적 easyocr 훅은 필요 시 주석 해제)\n!pip install -q pillow numpy google-genai\n# !pip install -q easyocr  # GPU 런타임에서 한국어 OCR을 직접 실행할 때만 활성화\n\nimport json\nimport os\nfrom collections import deque\nfrom pathlib import Path\n\nimport numpy as np\nfrom PIL import Image, ImageDraw\n\nMODEL_ID = \"gemini-2.5-flash\"\nTARGET_LANGS = [\"EN\", \"JA\", \"ES\", \"ZH-TW\", \"ID\", \"TH\"]\nEXECUTION_MODE = os.environ.get(\"TOONSTUDIO_TRANSLATE_MODE\", \"dry-run\")  # dry-run | live\nENABLE_EASYOCR = os.environ.get(\"TOONSTUDIO_ENABLE_EASYOCR\", \"0\") == \"1\"\nCUTS_DIR = Path(os.environ.get(\"TOONSTUDIO_CUTS_DIR\", \"/content/cuts\"))\nWORK_DIR = Path(\"/content/toonstudio-webtoon-lettering\")\nWORK_DIR.mkdir(parents=True, exist_ok=True)\n\ndef read_gemini_api_key_safely() -> str | None:\n    \"\"\"Colab Secrets 우선 조회 (코드·로그에 키 원문을 노출하지 않는다).\"\"\"\n    try:\n        from google.colab import userdata  # type: ignore\n        secret = userdata.get('GEMINI_API_KEY')\n        if secret and secret.strip():\n            return secret.strip()\n    except Exception:\n        pass\n    env_key = os.environ.get(\"GEMINI_API_KEY\", \"\").strip()\n    return env_key or None\n\nhas_key = read_gemini_api_key_safely() is not None\nprint(\n    f\"모델: {MODEL_ID} | 모드: {EXECUTION_MODE} | EasyOCR: {'켜짐' if ENABLE_EASYOCR else '꺼짐(기본)'} \"\n    f\"| GEMINI_API_KEY 감지: {'예 (마스킹됨)' if has_key else '아니오 (드라이런 JSONL 모드)'}\"\n)"),
      pyCell("ocr-load-or-demo", "# 2단계: /content/cuts 세로 웹툰 컷 로드 (파일이 없으면 3개 말풍선 합성 데모 컷 생성)\nSUPPORTED_EXTS = {\".png\", \".webp\", \".jpg\", \".jpeg\"}\n\ndef create_synthetic_webtoon_cut(out_path: Path) -> Path:\n    \"\"\"업로드된 컷이 없을 때 즉시 실행 검증용 800x1600 3말풍선 세로 컷을 생성한다.\"\"\"\n    width, height = 800, 1600\n    img = Image.new(\"RGB\", (width, height), (242, 236, 224))\n    draw = ImageDraw.Draw(img)\n\n    # 3개 세로 패널 배경 (아틀리에 톤 — 배경이 완전 흰색이 아니므로 말풍선과 뚜렷이 분리됨)\n    panels = [\n        ((36, 36, 764, 500), (206, 219, 212)),\n        ((36, 540, 764, 1020), (221, 210, 194)),\n        ((36, 1060, 764, 1556), (186, 200, 214)),\n    ]\n    for box, fill in panels:\n        draw.rectangle(box, fill=fill, outline=(31, 68, 53), width=4)\n\n    # 3개 밝은 흰색 말풍선 (어두운 외곽선 + 내부 대사 모사 획)\n    demo_balloons = [\n        (90, 82, 430, 250),\n        (330, 610, 710, 795),\n        (110, 1140, 560, 1345),\n    ]\n    for bx1, by1, bx2, by2 in demo_balloons:\n        draw.rounded_rectangle((bx1, by1, bx2, by2), radius=48, fill=(255, 255, 255), outline=(28, 36, 32), width=5)\n        mid_y = (by1 + by2) // 2\n        draw.line((bx1 + 42, mid_y - 16, bx2 - 42, mid_y - 16), fill=(40, 44, 42), width=6)\n        draw.line((bx1 + 56, mid_y + 16, bx2 - 64, mid_y + 16), fill=(40, 44, 42), width=6)\n\n    img.save(out_path)\n    return out_path\n\nuploaded_cuts = (\n    sorted(p for p in CUTS_DIR.iterdir() if p.is_file() and p.suffix.lower() in SUPPORTED_EXTS)\n    if CUTS_DIR.exists()\n    else []\n)\n\nif uploaded_cuts:\n    ACTIVE_CUT_PATH = uploaded_cuts[0]\n    IS_SYNTHETIC_DEMO = False\n    print(f\"업로드된 웹툰 컷 로드: {ACTIVE_CUT_PATH} (총 {len(uploaded_cuts)}장 중 1번)\")\nelse:\n    ACTIVE_CUT_PATH = create_synthetic_webtoon_cut(WORK_DIR / \"demo-episode01-cut01.png\")\n    IS_SYNTHETIC_DEMO = True\n    print(f\"/content/cuts 비어 있음 → 3말풍선 합성 데모 컷 자동 생성: {ACTIVE_CUT_PATH}\")\n\ncut_image = Image.open(ACTIVE_CUT_PATH).convert(\"RGB\")\nIMG_WIDTH, IMG_HEIGHT = cut_image.size\nprint(f\"활성 컷 해상도: {IMG_WIDTH}x{IMG_HEIGHT}px\")"),
      pyCell("ocr-detect-balloons", "# 3단계: 밝은 말풍선 바운딩 박스 검출 (Pillow + NumPy 연결 영역 휴리스틱) 및 클린 흰색 마스킹\ndef detect_bright_speech_balloons(image: Image.Image, downsample: int = 4, luma_threshold: int = 242) -> list[dict]:\n    \"\"\"밝은 흰색 내부 연결 영역을 탐색해 세로 읽기 순서의 말풍선 박스를 반환한다.\"\"\"\n    orig_w, orig_h = image.size\n    sw = max(32, orig_w // downsample)\n    sh = max(32, orig_h // downsample)\n    small = np.asarray(image.resize((sw, sh), Image.Resampling.BILINEAR), dtype=np.uint8)\n\n    # 채도가 낮고 매우 밝은 영역(순백 말풍선 내부) 마스크\n    bright = (small[:, :, 0] >= luma_threshold) & (small[:, :, 1] >= luma_threshold) & (small[:, :, 2] >= luma_threshold)\n    visited = np.zeros((sh, sw), dtype=bool)\n    boxes: list[dict] = []\n    min_pixels = max(60, int(sw * sh * 0.004))\n    max_pixels = int(sw * sh * 0.35)\n\n    for y in range(1, sh - 1):\n        for x in range(1, sw - 1):\n            if not bright[y, x] or visited[y, x]:\n                continue\n            queue = deque([(y, x)])\n            visited[y, x] = True\n            min_x = max_x = x\n            min_y = max_y = y\n            area = 0\n            touches_border = False\n            while queue:\n                cy, cx = queue.popleft()\n                area += 1\n                if cx == 0 or cy == 0 or cx == sw - 1 or cy == sh - 1:\n                    touches_border = True\n                if cx < min_x:\n                    min_x = cx\n                if cx > max_x:\n                    max_x = cx\n                if cy < min_y:\n                    min_y = cy\n                if cy > max_y:\n                    max_y = cy\n                for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):\n                    if 0 <= ny < sh and 0 <= nx < sw and bright[ny, nx] and not visited[ny, nx]:\n                        visited[ny, nx] = True\n                        queue.append((ny, nx))\n\n            if touches_border or area < min_pixels or area > max_pixels:\n                continue\n            bw = (max_x - min_x + 1) * downsample\n            bh = (max_y - min_y + 1) * downsample\n            aspect = bw / max(1, bh)\n            if 0.35 <= aspect <= 5.5 and bw >= 72 and bh >= 48:\n                boxes.append({\n                    \"x\": int(min_x * downsample),\n                    \"y\": int(min_y * downsample),\n                    \"w\": int(min(orig_w - min_x * downsample, bw)),\n                    \"h\": int(min(orig_h - min_y * downsample, bh)),\n                    \"fillRatio\": round(area / max(1, (max_x - min_x + 1) * (max_y - min_y + 1)), 3),\n                })\n\n    boxes.sort(key=lambda b: (b[\"y\"], b[\"x\"]))\n    for idx, box in enumerate(boxes, start=1):\n        box[\"balloonId\"] = f\"B{idx:02d}\"\n    return boxes\n\ndetected_balloons = detect_bright_speech_balloons(cut_image)\n\n# 대사 제거용 클린 화이트 채움 마스킹 이미지 저장\nmasked_cut = cut_image.copy()\nmask_draw = ImageDraw.Draw(masked_cut)\nfor box in detected_balloons:\n    pad = max(6, min(box[\"w\"], box[\"h\"]) // 14)\n    mask_draw.rounded_rectangle(\n        (box[\"x\"] + pad, box[\"y\"] + pad, box[\"x\"] + box[\"w\"] - pad, box[\"y\"] + box[\"h\"] - pad),\n        radius=max(12, pad * 2),\n        fill=(255, 255, 255),\n    )\n\nCLEAN_MASK_PATH = WORK_DIR / f\"{ACTIVE_CUT_PATH.stem}-clean-balloon-mask.png\"\nBOXES_JSON_PATH = WORK_DIR / f\"{ACTIVE_CUT_PATH.stem}-balloon-boxes.json\"\nmasked_cut.save(CLEAN_MASK_PATH)\nBOXES_JSON_PATH.write_text(json.dumps(detected_balloons, ensure_ascii=False, indent=2), encoding=\"utf-8\")\n\nprint(f\"검출된 말풍선 수: {len(detected_balloons)}개 | 클린 마스크 저장: {CLEAN_MASK_PATH}\")\nprint(json.dumps(detected_balloons, ensure_ascii=False, indent=2))"),
      pyCell("ocr-extract-dialogue", "# 4단계: 선택적 EasyOCR 훅 및 한국어 대사 라인 JSON 추출\nDEMO_KO_LINES = [\n    \"오늘 밤 옥상 정원에서 꼭 만나야 해.\",\n    \"지도에 없는 마지막 문이 열렸다고?\",\n    \"늦기 전에 잉크 등불부터 챙겨서 출발하자!\",\n]\n\ndef extract_dialogue_lines(image: Image.Image, balloons: list[dict]) -> list[dict]:\n    reader = None\n    if ENABLE_EASYOCR:\n        try:\n            import easyocr  # type: ignore\n            reader = easyocr.Reader([\"ko\", \"en\"], gpu=True)\n        except Exception as exc:\n            print(f\"EasyOCR 비활성 폴백 (미설치 또는 GPU 미지원): {exc}\")\n\n    records: list[dict] = []\n    for idx, box in enumerate(balloons):\n        extracted = \"\"\n        source = \"synthetic-demo\"\n        if reader is not None:\n            crop = image.crop((box[\"x\"], box[\"y\"], box[\"x\"] + box[\"w\"], box[\"y\"] + box[\"h\"]))\n            chunks = reader.readtext(np.asarray(crop), detail=0)\n            extracted = \" \".join(str(c).strip() for c in chunks if str(c).strip())\n            source = \"easyocr\"\n        if not extracted:\n            extracted = DEMO_KO_LINES[idx % len(DEMO_KO_LINES)]\n            source = \"synthetic-demo\" if IS_SYNTHETIC_DEMO else \"manual-review-needed\"\n        records.append({\n            \"balloonId\": box[\"balloonId\"],\n            \"box\": {\"x\": box[\"x\"], \"y\": box[\"y\"], \"w\": box[\"w\"], \"h\": box[\"h\"]},\n            \"sourceKo\": extracted,\n            \"ocrSource\": source,\n        })\n    return records\n\ndialogue_items = extract_dialogue_lines(cut_image, detected_balloons)\nDIALOGUE_PATH = WORK_DIR / \"dialogue-ko.json\"\nDIALOGUE_PATH.write_text(json.dumps(dialogue_items, ensure_ascii=False, indent=2), encoding=\"utf-8\")\nprint(f\"대사 JSON 저장 완료: {DIALOGUE_PATH} ({len(dialogue_items)}건)\")\nprint(json.dumps(dialogue_items, ensure_ascii=False, indent=2))"),
      pyCell("ocr-batch-translate", "# 5단계: gemini-2.5-flash 6개국어 Structured Output Batch JSONL 생성 및 선택적 실시간 번역\nRESPONSE_SCHEMA = {\n    \"type\": \"OBJECT\",\n    \"properties\": {\n        \"balloonId\": {\"type\": \"STRING\"},\n        \"translations\": {\n            \"type\": \"OBJECT\",\n            \"properties\": {lang: {\"type\": \"STRING\"} for lang in TARGET_LANGS},\n            \"required\": TARGET_LANGS,\n        },\n        \"toneNote\": {\"type\": \"STRING\"},\n    },\n    \"required\": [\"balloonId\", \"translations\"],\n}\n\ndef build_translation_prompt(item: dict) -> str:\n    return (\n        \"You are a professional webtoon localization letterer.\\n\"\n        f\"Balloon ID: {item['balloonId']} (box {item['box']['w']}x{item['box']['h']}px on {IMG_WIDTH}px cut).\\n\"\n        f\"Korean dialogue: {item['sourceKo']}\\n\"\n        \"Translate concisely for vertical-scroll speech balloons into EN, JA, ES, ZH-TW, ID, and TH. \"\n        \"Preserve character voice and keep lines short enough for 375px mobile screens.\"\n    )\n\nBATCH_JSONL_PATH = WORK_DIR / \"gemini-lettering-batch-requests.jsonl\"\nwith BATCH_JSONL_PATH.open(\"w\", encoding=\"utf-8\") as fh:\n    for item in dialogue_items:\n        batch_row = {\n            \"key\": f\"{ACTIVE_CUT_PATH.stem}-{item['balloonId']}\",\n            \"request\": {\n                \"model\": f\"models/{MODEL_ID}\",\n                \"contents\": [{\"role\": \"user\", \"parts\": [{\"text\": build_translation_prompt(item)}]}],\n                \"generationConfig\": {\n                    \"temperature\": 0.2,\n                    \"responseMimeType\": \"application/json\",\n                    \"responseSchema\": RESPONSE_SCHEMA,\n                },\n            },\n        }\n        fh.write(json.dumps(batch_row, ensure_ascii=False) + \"\\n\")\n\nprint(f\"Gemini Batch JSONL 저장 완료: {BATCH_JSONL_PATH} ({len(dialogue_items)} lines)\")\n\nDRY_RUN_TRANSLATIONS = [\n    {\n        \"EN\": \"Meet me at the rooftop garden tonight.\",\n        \"JA\": \"今夜、屋上庭園で必ず会おう。\",\n        \"ES\": \"Nos vemos esta noche en la azotea.\",\n        \"ZH-TW\": \"今晚一定要在屋頂花園見面。\",\n        \"ID\": \"Temui aku di taman atap malam ini.\",\n        \"TH\": \"คืนนี้เจอกันที่สวนดาดฟ้านะ\",\n    },\n    {\n        \"EN\": \"The unmapped final gate just opened?\",\n        \"JA\": \"地図にない最後の扉が開いたって？\",\n        \"ES\": \"¿Se abrió la última puerta sin mapa?\",\n        \"ZH-TW\": \"地圖上沒有的最後之門開了？\",\n        \"ID\": \"Gerbang terakhir di luar peta terbuka?\",\n        \"TH\": \"ประตูสุดท้ายที่ไม่มีในแผนที่เปิดแล้วเหรอ?\",\n    },\n    {\n        \"EN\": \"Grab the ink lantern before it's late!\",\n        \"JA\": \"遅れる前にインクランタンを持って行こう！\",\n        \"ES\": \"¡Toma la linterna de tinta ya!\",\n        \"ZH-TW\": \"趁還來得及，快帶上墨水提燈出發！\",\n        \"ID\": \"Ambil lentera tinta sebelum terlambat!\",\n        \"TH\": \"รีบหยิบตะเกียงหมึกแล้วไปกันเถอะ!\",\n    },\n]\n\napi_key = read_gemini_api_key_safely() if EXECUTION_MODE == \"live\" else None\ntranslated_items: list[dict] = []\ntranslation_mode_used = \"dry-run-jsonl\"\n\nif api_key:\n    from google import genai\n    from google.genai import types\n\n    client = genai.Client(api_key=api_key)\n    translation_mode_used = \"gemini-live-api\"\n    for item in dialogue_items:\n        resp = client.models.generate_content(\n            model=MODEL_ID,\n            contents=build_translation_prompt(item),\n            config=types.GenerateContentConfig(\n                temperature=0.2,\n                response_mime_type=\"application/json\",\n                response_schema=RESPONSE_SCHEMA,\n            ),\n        )\n        parsed = json.loads(resp.text)\n        translated_items.append({**item, \"translations\": parsed.get(\"translations\", {})})\nelse:\n    for idx, item in enumerate(dialogue_items):\n        translated_items.append({**item, \"translations\": DRY_RUN_TRANSLATIONS[idx % len(DRY_RUN_TRANSLATIONS)]})\n\nprint(f\"번역 실행 모드: {translation_mode_used} | 처리 말풍선: {len(translated_items)}건\")"),
      pyCell("ocr-mobile-validator", "# 6단계: 모바일 375px 가독성 · 말풍선 넘침(Overflow) 검증 및 통합 팩 저장\nMOBILE_VIEWPORT_PX = 375.0\nCJK_LANGS = {\"JA\", \"ZH-TW\"}\n\ndef validate_mobile_balloon_fit(item: dict, cut_width: int) -> dict:\n    scale = MOBILE_VIEWPORT_PX / max(1, cut_width)\n    mobile_w = round(item[\"box\"][\"w\"] * scale, 1)\n    mobile_h = round(item[\"box\"][\"h\"] * scale, 1)\n    usable_w = max(48.0, mobile_w * 0.78)\n    usable_h = max(28.0, mobile_h * 0.72)\n    font_px = 12.0 if mobile_w >= 135.0 else 11.0\n    max_lines = max(2, int(usable_h // (font_px * 1.38)))\n\n    checks: dict[str, dict] = {}\n    overflow_langs: list[str] = []\n    for lang, text in item[\"translations\"].items():\n        glyph_px = font_px * (1.02 if lang in CJK_LANGS else 0.58)\n        chars_per_line = max(6, int(usable_w // glyph_px))\n        recommended_max = chars_per_line * max_lines\n        actual_chars = len(text.strip())\n        overflow = actual_chars > recommended_max\n        if overflow:\n            overflow_langs.append(lang)\n        checks[lang] = {\n            \"text\": text,\n            \"actualChars\": actual_chars,\n            \"recommendedMaxChars\": recommended_max,\n            \"overflow\": overflow,\n        }\n\n    return {\n        **item,\n        \"mobile375px\": {\n            \"bubbleWidthPx\": mobile_w,\n            \"bubbleHeightPx\": mobile_h,\n            \"suggestedFontPx\": font_px,\n            \"maxLines\": max_lines,\n            \"overflowLanguages\": overflow_langs,\n            \"passed\": len(overflow_langs) == 0,\n        },\n        \"validationByLang\": checks,\n    }\n\nvalidated_balloons = [validate_mobile_balloon_fit(item, IMG_WIDTH) for item in translated_items]\noverflow_count = sum(len(b[\"mobile375px\"][\"overflowLanguages\"]) for b in validated_balloons)\n\nlettering_pack = {\n    \"schema\": \"toonstudio.webtoon-lettering-pack/1\",\n    \"model\": MODEL_ID,\n    \"translationMode\": translation_mode_used,\n    \"sourceCut\": ACTIVE_CUT_PATH.name,\n    \"cutDimensions\": {\"width\": IMG_WIDTH, \"height\": IMG_HEIGHT},\n    \"mobileViewportWidthPx\": int(MOBILE_VIEWPORT_PX),\n    \"targetLanguages\": TARGET_LANGS,\n    \"artifacts\": {\n        \"cleanBalloonMaskPng\": CLEAN_MASK_PATH.name,\n        \"balloonBoxesJson\": BOXES_JSON_PATH.name,\n        \"batchRequestsJsonl\": BATCH_JSONL_PATH.name,\n    },\n    \"summary\": {\n        \"balloonCount\": len(validated_balloons),\n        \"overflowCount\": overflow_count,\n        \"allPassedAt375px\": overflow_count == 0,\n    },\n    \"balloons\": validated_balloons,\n}\n\nPACK_PATH = WORK_DIR / \"toonstudio-multilingual-lettering-pack.json\"\nPACK_PATH.write_text(json.dumps(lettering_pack, ensure_ascii=False, indent=2), encoding=\"utf-8\")\nprint(f\"다국어 식자 팩 저장 완료: {PACK_PATH} | 375px 넘침 건수: {overflow_count}건\")\nprint(json.dumps(lettering_pack[\"summary\"], ensure_ascii=False, indent=2))"),
      mdCell("ocr-wrapup", "## 7단계: 산출물 정리 및 Colab Compute Units 절약 안내\n\n1. `/content/toonstudio-webtoon-lettering/`에서 아래 3개 산출물을 내려받으세요.\n   - `*-clean-balloon-mask.png`: 원문 대사를 비운 클린 말풍선 레이어\n   - `gemini-lettering-batch-requests.jsonl`: 대량 회차 일괄 제출용 `gemini-2.5-flash` Batch 요청 파일\n   - `toonstudio-multilingual-lettering-pack.json`: 6개국어(`EN·JA·ES·ZH-TW·ID·TH`) 대사 및 `375px` 모바일 넘침 검수 결과\n2. `summary.overflowCount`가 `0`보다 크면 넘침 표시된 언어의 대사를 다듬거나 말풍선 폭을 넓힌 뒤 ToonStudio 식자 레이어에 반영하세요.\n3. **중요 — 런타임 연결 해제:** 작업이 끝나면 반드시 상단 메뉴 **런타임 → 연결 해제 및 삭제 (Disconnect and delete runtime)**를 눌러 월 2,000 Colab Compute Units 유휴 소모를 멈추세요."),
    ],
  },
};

export function buildColabNotebookDownload(recipeId: ColabRecipeId): ColabNotebookDownload {
  const recipe = COLAB_NOTEBOOK_RECIPES.find((entry) => entry.id === recipeId) ?? COLAB_NOTEBOOK_RECIPES[0]!;
  const spec = COLAB_CELL_SPECS[recipe.id];
  const doc = buildIpynbDocument(spec.cells, spec.gpu ? "GPU" : undefined);
  return { recipe, filename: recipe.filename, pythonFilename: recipe.pythonFilename, ...doc };
}

export interface NotebookLmStoryBiblePack {
  readonly filename: string;
  readonly markdown: string;
  readonly audioOverviewPromptKo: string;
  readonly audioOverviewPromptEn: string;
}

export function buildNotebookLmStoryBiblePack(options: {
  readonly projectTitle?: string;
  readonly genre?: string;
  readonly episodeCount?: number;
} = {}): NotebookLmStoryBiblePack {
  const title = (options.projectTitle || "나의 웹툰 프로젝트").trim().slice(0, 80);
  const genre = (options.genre || "드라마 · 판타지").trim().slice(0, 60);
  const episodes = Math.max(1, Math.min(200, Math.round(options.episodeCount ?? 12)));
  const slug = title.replace(/[^\p{L}\p{N}-]+/gu, "-").replace(/^-+|-+$/gu, "").toLowerCase() || "toonstudio-story-bible";
  const midEnd = Math.max(5, Math.floor(episodes * 0.65));

  const markdown = [
    `# ${title} — ToonStudio 스토리 바이블 & 제작 온보딩 소스 팩`,
    "",
    `- 생성 기준일: ${GOOGLE_ULTRA_HUB_POLICY.checkedOn} | 장르·톤: ${genre} | 계획 회차 수: ${episodes}화`,
    "- 작성 용도: Google NotebookLM 소스 업로드 및 한국어 Audio Overview 브리핑용",
    "",
    "## 1. 세계관 핵심 규칙 (World Rules)",
    "- 공간·시대 배경: [핵심 무대와 시대 제약을 3줄로 정리하세요]",
    "- 금기·비용 규칙: [주인공의 능력·선택에 따르는 대가를 기록하세요]",
    "- 시각 팔레트(아틀리에 톤): [대표 색감, 낮/밤 조명 대비, 상징 소품]",
    "",
    "## 2. 주요 인물 시트 (Characters & Continuity)",
    "| 인물 | 역할 | 핵심 목표 | 말투·금지어 | 외형 고정 앵커 |",
    "| --- | --- | --- | --- | --- |",
    "| 주인공 | 리드 | 1화 갈등 해결 | 짧고 단정한 문장 | 헤어 실루엣·대표 의상·소품 |",
    "| 조력자/대립자 | 핵심 축 | 숨겨진 이해관계 | 대비되는 어조 | 시선 높이·상징 색상 |",
    "",
    "## 3. 회차 아크 및 클리프행어 맵",
    `- 1~3화(도입): 첫 3컷 후킹, 주인공 결핍 제시, 1차 반전`,
    `- 4~${midEnd}화(전개): 관계 변화, 복선 회수, 중간 위기`,
    `- ${midEnd + 1}~${episodes}화(절정·마무리): 핵심 선택과 다음 시즌 연결 고리`,
    "",
    "## 4. ToonStudio 협업·권리 체크리스트",
    "- SQLite WASM + OPFS 자동 저장 및 프로젝트 JSON 백업 점검",
    "- Rights BOM 외부 배경·폰트·음원 출처와 상업 허용 라이선스 출고 전 대조",
    "- 세로 스크롤 컷 분할, 말풍선 안전영역, 모션 웹툰 자막 SRT/VTT 동시 점검",
  ].join("\n");

  const audioOverviewPromptKo = [
    `업로드한 "${title}" ToonStudio 스토리 바이블 문서를 바탕으로 한국어 Audio Overview(2인 진행, 6~8분)를 만들어 주세요.`,
    "1) 첫 1분 안에 신규 어시스턴트와 편집자가 기억해야 할 세계관 금기 규칙과 시각 팔레트를 요약하세요.",
    "2) 인물별 말투 차이와 작화 일관성 앵커(헤어·복장·소품)가 어긋나기 쉬운 포인트를 짚어 주세요.",
    `3) ${episodes}화 전체 흐름에서 1~3화 클리프행어 구간과 복선 누락 위험을 질문-답변으로 점검하세요.`,
    "4) 문서에 없는 설정은 지어내지 말고 '[작가 확인 필요]'로 분리해 주세요.",
  ].join("\n");

  const audioOverviewPromptEn = [
    `Create a 6-8 minute Korean Audio Overview briefing from the uploaded "${title}" ToonStudio Story Bible.`,
    "1) Summarize world rules and visual palette anchors within the first minute for incoming assistants and editors.",
    "2) Highlight character speech distinctions and visual continuity anchors prone to drift.",
    `3) Review cliffhanger beats and foreshadowing gaps across the ${episodes}-episode arc.`,
    "4) Never invent missing lore; mark gaps explicitly as [Author verification needed].",
  ].join("\n");

  return { filename: `${slug}-notebooklm-story-bible.md`, markdown, audioOverviewPromptKo, audioOverviewPromptEn };
}

export interface DeepResearchComparePrompt {
  readonly targetRoute: "/compare/studio";
  readonly promptKo: string;
  readonly promptEn: string;
}

export function buildDeepResearchComparePrompt(checkedDate: string = GOOGLE_ULTRA_HUB_POLICY.checkedOn): DeepResearchComparePrompt {
  const promptKo = [
    `[ToonStudio /compare/studio 공개 릴리스 노트 대조 리서치 요청 · 기준일 ${checkedDate}]`,
    "대상 5개 그림 도구: Clip Studio Paint, Krita, ibisPaint, Adobe Photoshop, Procreate",
    "1. 각 벤더의 공식 릴리스 노트·도움말·공식 블로그만 근거로 사용하세요(루머 제외).",
    "2. 최근 6개월 내 공개 버전, 출시일(YYYY-MM-DD), 웹툰 제작 변경점(브러시·3D·말풍선·타임랩스·내보내기)을 표로 정리하세요.",
    "3. 요금제·플랫폼 변경 사항은 공식 URL과 함께 표시하고 미기재 사양은 '공식 문서 미기재'로 남기세요.",
  ].join("\n");
  const promptEn = [
    `[ToonStudio /compare/studio Official Release-Note Audit · As of ${checkedDate}]`,
    "Target 5 drawing tools: Clip Studio Paint, Krita, ibisPaint, Adobe Photoshop, Procreate",
    "1. Cite official vendor release notes, help docs, and official blogs only (no rumors).",
    "2. Tabulate version, release date (YYYY-MM-DD), and comics/webtoon changes over the past 6 months (brush, 3D, lettering, timelapse, export).",
    "3. Include pricing/OS updates with official URLs and mark unconfirmed specs as 'Not stated in official notes'.",
  ].join("\n");
  return { targetRoute: "/compare/studio", promptKo, promptEn };
}

export interface FlowMusicMoodPreset {
  readonly id: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly bpm: string;
  readonly instrumentsEn: string;
  readonly moodEn: string;
}

export const FLOW_MUSIC_16_MOODS: readonly FlowMusicMoodPreset[] = Object.freeze([
  { id: "atelier-focus", labelKo: "1. 작업실 집중 (Lo-Fi)", labelEn: "1. Atelier Focus (Lo-Fi)", bpm: "78-86", instrumentsEn: "warm felt piano, soft brushed snare, mellow upright bass", moodEn: "calm sunlit studio focus with gentle wooden acoustics" },
  { id: "rofan-waltz", labelKo: "2. 로판 황실 왈츠", labelEn: "2. Royal Romance Waltz", bpm: "96-108", instrumentsEn: "chamber strings, concert harp, delicate celesta, solo violin", moodEn: "elegant aristocratic romance waltz with luminous ballroom air" },
  { id: "murim-duel", labelKo: "3. 무협 비무 대결", labelEn: "3. Martial Arts Duel", bpm: "132-146", instrumentsEn: "taiko drums, gayageum plucks, bowed haegeum, crisp woodblocks", moodEn: "high-stakes martial arts duel with sharp rhythmic sword energy" },
  { id: "cyber-chase", labelKo: "4. 사이버 추격전", labelEn: "4. Cyber Chase", bpm: "128-140", instrumentsEn: "analog arpeggiator synth, tight punchy kicks, sub bass, electric guitar", moodEn: "kinetic neon urban pursuit with clean rhythmic drive" },
  { id: "school-breeze", labelKo: "5. 학원 오후 바람", labelEn: "5. Campus Afternoon Breeze", bpm: "102-114", instrumentsEn: "clean acoustic guitar, bright Rhodes piano, light shaker, warm bass", moodEn: "youthful breezy slice-of-life campus afternoon" },
  { id: "noir-alley", labelKo: "6. 누아르 골목 수사", labelEn: "6. Noir Alley Investigation", bpm: "70-82", instrumentsEn: "muted jazz trumpet, contrabass pizzicato, soft ride cymbal, Rhodes", moodEn: "rainy twilight mystery noir with understated investigative tension" },
  { id: "healing-cafe", labelKo: "7. 힐링 동네 카페", labelEn: "7. Healing Neighborhood Cafe", bpm: "82-92", instrumentsEn: "nylon acoustic guitar, mellow vibraphone, soft brush kit", moodEn: "cozy heartwarming afternoon coffee shop ambience" },
  { id: "boss-climax", labelKo: "8. 보스전 절정 오케스트라", labelEn: "8. Boss Battle Climax", bpm: "136-152", instrumentsEn: "staccato orchestral strings, low brass swells, hybrid war drums", moodEn: "dramatic webtoon season-finale clash with clear percussive hits" },
  { id: "sad-rain", labelKo: "9. 빗속 이별 서정", labelEn: "9. Rainy Farewell", bpm: "64-74", instrumentsEn: "solo felt piano, expressive solo cello, subtle airy string pad", moodEn: "tender melancholic farewell under quiet evening rain" },
  { id: "comedy-bounce", labelKo: "10. 개그 일상 바운스", labelEn: "10. Comedy Bounce", bpm: "114-126", instrumentsEn: "pizzicato strings, playful marimba, bouncy bassoon, finger snaps", moodEn: "witty upbeat webtoon gag timing with light syncopation" },
  { id: "horror-corridor", labelKo: "11. 공포 복도 서스펜스", labelEn: "11. Horror Corridor Suspense", bpm: "60-72", instrumentsEn: "low cello drone, sparse dissonant piano harmonics, distant metallic scrape", moodEn: "chilling quiet psychological dread with wide negative space" },
  { id: "world-opening", labelKo: "12. 세계관 오프닝 메인", labelEn: "12. Story World Opening", bpm: "92-106", instrumentsEn: "grand piano motif, sweeping string ensemble, French horn, soft timpani", moodEn: "expansive fantasy adventure opening revealing a vast world" },
  { id: "trailer-hook", labelKo: "13. 10초 쇼츠 훅 비트", labelEn: "13. 10s Shorts Hook Beat", bpm: "124-136", instrumentsEn: "crisp sub-drop, tight percussion risers, modern pluck synth", moodEn: "immediate 2-second opening hook tailored for short-form webtoon trailers" },
  { id: "ending-afterglow", labelKo: "14. 회차 엔딩 여운", labelEn: "14. Episode Ending Afterglow", bpm: "76-88", instrumentsEn: "warm electric piano, fingerpicked acoustic guitar, gentle cello tail", moodEn: "reflective resolving outro leaving anticipation for next week's episode" },
  { id: "fantasy-library", labelKo: "15. 고대 도서관 탐험", labelEn: "15. Ancient Library Discovery", bpm: "84-96", instrumentsEn: "plucked harp, wooden flute, warm cello ostinato, soft glockenspiel", moodEn: "curious arcane archive atmosphere with wonder and quiet mystery" },
  { id: "citypop-night", labelKo: "16. 도시 야경 시티팝", labelEn: "16. Midnight City Pop", bpm: "108-118", instrumentsEn: "funky slap bass, chorus electric guitar, warm FM synth brass, crisp snare", moodEn: "nostalgic late-night city drive with stylish groove" },
]);

export interface FlowMusicMoodResult {
  readonly mood: FlowMusicMoodPreset;
  readonly promptEn: string;
  readonly ffmpegTwoPassCommand: string;
  readonly clipboardText: string;
}

export function buildFlowMusicTwoPassMasteringCommand(
  inputFile = "flow-music-raw.wav",
  outputFile = "toonstudio-bgm-14lufs.mp3",
  lang: "ko" | "en" = "ko",
): string {
  const pass1 = lang === "en"
    ? "# Pass 1: Measure loudness (read measured_I, measured_TP, measured_LRA, measured_thresh from JSON)"
    : "# Pass 1: 측정 (출력 JSON의 measured_I, measured_TP, measured_LRA, measured_thresh 확인)";
  const pass2 = lang === "en"
    ? "# Pass 2: Linear -14 LUFS mastering (substitute measured values from Pass 1)"
    : "# Pass 2: 선형 -14 LUFS 마스터링 (Pass 1 측정값을 아래 변수에 대입)";
  return [
    pass1,
    `ffmpeg -i "${inputFile}" -af "loudnorm=I=-14:TP=-1.0:LRA=11:print_format=json" -f null -`,
    pass2,
    `ffmpeg -i "${inputFile}" -af "loudnorm=I=-14:TP=-1.0:LRA=11:measured_I=-16.0:measured_LRA=7.0:measured_TP=-1.5:measured_thresh=-26.0:offset=0.0:linear=true" -ar 48000 -c:a libmp3lame -b:a 192k "${outputFile}"`,
  ].join("\n");
}

export function buildFlowMusicMoodPrompt(
  moodId: string,
  options: { readonly durationSeconds?: number; readonly voiceoverHeadroom?: boolean; readonly lang?: "ko" | "en" } = {},
): FlowMusicMoodResult {
  const mood = FLOW_MUSIC_16_MOODS.find((item) => item.id === moodId) ?? FLOW_MUSIC_16_MOODS[0]!;
  const duration = Math.max(10, Math.min(240, Math.round(options.durationSeconds ?? 45)));
  const headroom = options.voiceoverHeadroom ?? true;
  const lang = options.lang ?? "ko";
  const promptEn = [
    `Instrumental webtoon soundtrack for Flow Music (Lyria 4): ${mood.moodEn}.`,
    `Tempo: ${mood.bpm} BPM, target duration ${duration}s, seamless loop-friendly tail.`,
    `Instrumentation: ${mood.instrumentsEn}.`,
    headroom
      ? "Keep clean mid-range headroom (300Hz-2.5kHz) for Korean dialogue voiceover ducking; strictly no vocals or lyrics."
      : "Clean broadcast-ready instrumental mix; strictly no vocals or lyrics.",
  ].join(" ");
  const ffmpegTwoPassCommand = buildFlowMusicTwoPassMasteringCommand(`flow-${mood.id}.wav`, `toonstudio-${mood.id}-14lufs.mp3`, lang);
  const clipboardText = [
    "=== TOONSTUDIO -> FLOW MUSIC (LYRIA 4) SCORE PROMPT ===",
    `Mood: ${lang === "en" ? mood.labelEn : `${mood.labelKo} (${mood.labelEn})`} | Tempo: ${mood.bpm} BPM | Duration: ${duration}s`,
    "Wallet: Separate Flow Music credits (30,000 cr Ultra pool; check track cost in service). https://www.flowmusic.app/",
    "",
    promptEn,
    "",
    "--- -14 LUFS 2-Pass FFmpeg Mastering ---",
    ffmpegTwoPassCommand,
  ].join("\n");
  return { mood, promptEn, ffmpegTwoPassCommand, clipboardText };
}

export interface GeminiCliMcpConfigPack {
  readonly filename: "settings.json";
  readonly targetPath: ".gemini/settings.json";
  readonly jsonText: string;
  readonly agyVerifyCommand: string;
  readonly note: string;
}

export function buildGeminiCliToonstudioMcpConfig(locale: "ko" | "en" = "ko"): GeminiCliMcpConfigPack {
  const settingsObj = {
    mcpServers: {
      toonstudio: {
        command: "node",
        args: [
          "${WORKSPACE_ROOT}/tools/toonstudio-mcp/server.mjs",
          "--state-file",
          "${WORKSPACE_ROOT}/.toonstudio-mcp-state.json",
        ],
        env: {
          TOONSTUDIO_MCP_DRY_RUN: "0",
        },
      },
    },
    privacy: {
      usageStatisticsEnabled: false,
    },
  };
  const jsonText = JSON.stringify(settingsObj, null, 2);
  const agyVerifyCommand =
    locale === "en"
      ? "agy --version && gemini --version # Keep useG1Credits: false in agy settings"
      : "agy --version && gemini --version # agy 설정에서 useG1Credits: false 유지";
  const note =
    locale === "en"
      ? "Replace ${WORKSPACE_ROOT} with your local ToonStudio checkout path. Keep API keys out of .gemini/settings.json and use free Google account login on Gemini CLI or agy subscription usage with useG1Credits: false."
      : "${WORKSPACE_ROOT}를 로컬 ToonStudio 저장소 경로로 바꾼 뒤 .gemini/settings.json에 저장하세요. 파일에 API 키를 넣지 말고 Gemini CLI 무료 Google 로그인 또는 agy 구독(useG1Credits: false)으로 실행하세요.";
  return { filename: "settings.json", targetPath: ".gemini/settings.json", jsonText, agyVerifyCommand, note };
}

export interface GdpCreditClaimChecklist {
  readonly checkedOn: string;
  readonly title: string;
  readonly tiersSummary: string;
  readonly steps: readonly string[];
  readonly warning: string;
  readonly clipboardText: string;
}

export function buildGdpCreditClaimChecklist(locale: "ko" | "en" = "ko"): GdpCreditClaimChecklist {
  const checkedOn = GOOGLE_ULTRA_HUB_POLICY.checkedOn;
  const title =
    locale === "en"
      ? "Google Developer Program (GDP) Cloud & GenAI Credit Claim Checklist"
      : "Google Developer Program(GDP) Cloud · GenAI 크레딧 수령 체크리스트";
  const tiersSummary =
    locale === "en"
      ? "Pro $10/mo · Ultra 5x $40/mo · Ultra 20x $100/mo · 12-month validity"
      : "Pro $10/월 · Ultra 5× $40/월 · Ultra 20× $100/월 · 수령 후 12개월 유효";
  const steps: readonly string[] =
    locale === "en"
      ? [
          "1. Open your Google Developer Program profile (https://developers.google.com/program) and check your eligible monthly GenAI/Cloud credit tier.",
          "2. Claim credits to the Cloud Billing account linked in AI Studio (https://aistudio.google.com/billing) and note the 12-month expiration date.",
          "3. Configure prepay/budget alerts and monthly caps before running Gemini Batch API, Context Cache, or Search Grounding workloads.",
          "4. Keep auto-overage off, keep agy useG1Credits: false, and store any API key only in local .env.infrastructure.local (never in repo files).",
        ]
      : [
          "1. Google Developer Program 프로필(https://developers.google.com/program)에서 구독 등급별 월간 Cloud·GenAI 크레딧 수령 자격을 확인하세요.",
          "2. AI Studio 결제(https://aistudio.google.com/billing)에 연결된 Cloud 결제 계정으로 크레딧을 수령하고 12개월 유효기간을 기록하세요.",
          "3. Gemini Batch API·Context Cache·Search Grounding 실행 전 Cloud 예산 알림과 선결제/지출 한도를 먼저 설정하세요.",
          "4. 초과 자동 과금은 켜지 말고 agy useG1Credits: false를 유지하며, API 키는 로컬 .env.infrastructure.local에만 보관하세요.",
        ];
  const warning =
    locale === "en"
      ? "Plan-only notice: ToonStudio cannot verify your GDP eligibility or enforce Cloud billing caps. Verify prepay limits and keep automatic overage disabled."
      : "계획 전용 안내: ToonStudio는 GDP 자격이나 Cloud 결제 한도를 자동 검증·차단하지 않아요. 선결제 한도를 직접 확인하고 초과 자동 과금을 켜지 마세요.";
  const clipboardText = [
    `=== ${title} (${checkedOn}) ===`,
    tiersSummary,
    "",
    ...steps,
    "",
    warning,
  ].join("\n");
  return { checkedOn, title, tiersSummary, steps, warning, clipboardText };
}
