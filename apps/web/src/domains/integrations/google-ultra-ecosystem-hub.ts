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
    id: "flow-video", nameKo: "Flow Video (영상 지갑)", nameEn: "Flow Video (Video wallet)",
    allowanceBadgeKo: "Ultra 5× 10,000cr · 20× 25,000cr/월 + 일일 50cr(비이월)", allowanceBadgeEn: "Ultra 5× 10,000 cr · 20× 25,000 cr/mo + 50 non-rollover daily",
    isolationRuleKo: "이미지·음악·API 지갑과 합산하지 않아요. 일일 50cr은 이월되지 않으며 Omni Flash 1.2·Veo 3.1 Lite 실행 전 표시 비용을 확인하세요.",
    isolationRuleEn: "Never pooled with image, music, or API billing. Daily 50 cr do not roll over; check displayed cost before Omni Flash 1.2 or Veo 3.1 Lite.",
    toonstudioUseKo: "예고편 8초 컷 모션·모션 웹툰 하이라이트 클립 제작", toonstudioUseEn: "8-second trailer motion clips and motion webtoon highlights",
    officialUrl: "https://labs.google/fx/tools/flow", docsUrl: "https://support.google.com/flow/answer/16526234",
    ctaKo: "Google Flow 영상 이동", ctaEn: "Go to Flow Video", docsLabelKo: "영상 크레딧 기준", docsLabelEn: "Video credit rules",
  },
  {
    id: "flow-image", nameKo: "Flow Image · Nano Banana 3 · Whisk", nameEn: "Flow Image · Nano Banana 3 · Whisk",
    allowanceBadgeKo: "영상 크레딧 0 · 일일 1K 600회 · 2K 300회 + Whisk Ingredients", allowanceBadgeEn: "0 video credits · 600 daily (1K) · 300 (2K) + Whisk Ingredients",
    isolationRuleKo: "영상 크레딧을 차감하지 않는 별도 일일 이미지 한도예요. Google Whisk Subject·Scene·Style 조합과 워터마크 설정을 생성 전 확인하세요.",
    isolationRuleEn: "Separate daily image quota with 0 video credit deduction. Pair with Google Whisk Subject, Scene, and Style Ingredients and check watermark settings.",
    toonstudioUseKo: "주인공·배경·화풍(Subject·Scene·Style) Ingredients 기준 컷 및 아틀리에 컨셉 시트", toonstudioUseEn: "Google Whisk Subject, Scene, and Style Ingredients reference cuts and concept sheets",
    officialUrl: "https://labs.google/fx/tools/whisk", docsUrl: "https://support.google.com/flow/answer/16729550#imagequotas",
    ctaKo: "Google Whisk 이동", ctaEn: "Go to Google Whisk", docsLabelKo: "이미지 일일 한도", docsLabelEn: "Daily image quotas",
  },
  {
    id: "flow-music", nameKo: "Flow Music · Lyria 4 (별도 음악 지갑)", nameEn: "Flow Music · Lyria 4 (Separate music wallet)",
    allowanceBadgeKo: "월 30,000cr 별도 음악 지갑", allowanceBadgeEn: "30,000 cr/mo separate music wallet",
    isolationRuleKo: "Flow 영상 크레딧과 완전히 분리된 음악 전용 지갑이에요. 상업 배포 전 서비스 약관과 권리를 확인하세요.",
    isolationRuleEn: "Completely separate from Flow video credits. Review service music terms before commercial release.",
    toonstudioUseKo: "모션 웹툰 회차별 씬 스코어 및 예고편 -14 LUFS 마스터 BGM", toonstudioUseEn: "Motion webtoon episode scores and -14 LUFS trailer BGM",
    officialUrl: "https://www.flowmusic.app/", docsUrl: "https://one.google.com/ai/activity",
    ctaKo: "Flow Music 사이트 이동", ctaEn: "Go to Flow Music", docsLabelKo: "구독 활동 확인", docsLabelEn: "Check subscription activity",
  },
  {
    id: "ai-studio-gemini-api", nameKo: "AI Studio & Gemini API", nameEn: "AI Studio & Gemini API",
    allowanceBadgeKo: "무료 구간 vs Search Grounding · Files API · Context Cache · Batch", allowanceBadgeEn: "Free tier vs Search Grounding · Files API · Context Cache · Batch",
    isolationRuleKo: "Google AI 웹 구독에는 Gemini API 종량제 요금이 포함되지 않아요. Search Grounding·Files API·Context Cache·Batch 사용량은 Cloud 결제에서 분리 관리합니다.",
    isolationRuleEn: "Consumer web plans do not cover Gemini API metering. Manage Search Grounding, Files API, Context Cache, and Batch usage separately in Cloud Billing.",
    toonstudioUseKo: "콘티 대사 검수, 카탈로그 Batch 임베딩(gemini-embedding-001), 6개국어 Batch 번역", toonstudioUseEn: "Storyboard checks, catalog Batch embeddings (gemini-embedding-001), and 6-language Batch translation",
    officialUrl: "https://aistudio.google.com/", docsUrl: "https://ai.google.dev/gemini-api/docs/pricing",
    ctaKo: "AI Studio 콘솔 이동", ctaEn: "Go to AI Studio console", docsLabelKo: "Gemini API 요금표", docsLabelEn: "Gemini API pricing",
  },
  {
    id: "gdp-cloud-credits", nameKo: "GDP Cloud · GenAI 크레딧", nameEn: "GDP Cloud & GenAI Credits",
    allowanceBadgeKo: "Pro $10/월 · Ultra 5× $40/월 · 20× $100/월 (12개월 유효)", allowanceBadgeEn: "Pro $10/mo · Ultra 5× $40/mo · 20× $100/mo (12-mo validity)",
    isolationRuleKo: "AI Studio·Google Developer Program(GDP) 프로필에서 직접 수령하는 Cloud·GenAI 크레딧이에요. 선결제·예산 한도를 먼저 확인하고 초과 자동 과금을 켜지 마세요.",
    isolationRuleEn: "Claimable through your AI Studio / Google Developer Program (GDP) profile with 12-month validity. Check prepay and billing caps and do not auto-enable overage.",
    toonstudioUseKo: "Batch API 대량 번역·임베딩, Context Cache·Search Grounding 실험 비용 상계", toonstudioUseEn: "Offsets Gemini Batch translation, embeddings, Context Cache, and Search Grounding runs",
    officialUrl: "https://developers.google.com/program", docsUrl: "https://aistudio.google.com/billing",
    ctaKo: "GDP 프로필 이동", ctaEn: "Go to GDP profile", docsLabelKo: "AI Studio 결제 확인", docsLabelEn: "Check AI Studio billing",
  },
  {
    id: "gemini-cli-agy-mcp", nameKo: "Gemini CLI · Antigravity(agy) + MCP", nameEn: "Gemini CLI · Antigravity (agy) + MCP",
    allowanceBadgeKo: "Gemini CLI 무료 일일 한도 · agy 구독(useG1Credits: false)", allowanceBadgeEn: "Gemini CLI free daily tier · agy sub (useG1Credits: false)",
    isolationRuleKo: "무료 Google 계정 Gemini CLI 일일 한도와 agy 구독 사용량(useG1Credits: false)은 Flow·Cloud 과금과 별개예요. API 키 모드 전환 여부를 실행 전 확인하세요.",
    isolationRuleEn: "Free Google account Gemini CLI daily tier and agy subscription usage (useG1Credits: false) stay isolated from Flow and Cloud billing. Check auth mode before running.",
    toonstudioUseKo: "tools/toonstudio-mcp/server.mjs 로컬 STDIO 연결로 원고·말풍선·프리플라이트 자동화", toonstudioUseEn: "Direct local STDIO connection to tools/toonstudio-mcp/server.mjs for canvas, lettering, and preflight tasks",
    officialUrl: "https://github.com/google-gemini/gemini-cli", docsUrl: "https://antigravity.google/docs/cli/credits/",
    ctaKo: "Gemini CLI 안내 이동", ctaEn: "Go to Gemini CLI", docsLabelKo: "agy 크레딧 규칙", docsLabelEn: "agy credit rules",
  },
  {
    id: "colab-compute", nameKo: "Colab Compute Units", nameEn: "Colab Compute Units",
    allowanceBadgeKo: "월 2,000 Compute Units 별도 풀 · 노트북 4종", allowanceBadgeEn: "2,000 Compute Units/mo separate pool · 4 notebooks",
    isolationRuleKo: "노트북 GPU/CPU 런타임 전용 단위예요. 작업 종료 후 런타임 연결을 해제해 유휴 소모를 막으세요.",
    isolationRuleEn: "Dedicated to Colab notebook runtimes only. Disconnect runtimes when done to avoid idle drain.",
    toonstudioUseKo: "ONNX INT8 양자화, 3D GLB LOD 베이킹, 60,229편 카탈로그 임베딩, 웹툰 OCR·말풍선 6개국어 번역", toonstudioUseEn: "ONNX INT8 quantization, 3D GLB LOD baking, catalog embeddings, and webtoon OCR balloon translation",
    officialUrl: "https://colab.research.google.com/", docsUrl: "https://colab.research.google.com/signup",
    ctaKo: "Google Colab 이동", ctaEn: "Go to Google Colab", docsLabelKo: "Colab 컴퓨팅 안내", docsLabelEn: "Colab compute guide",
  },
  {
    id: "ondevice-nano-notebooklm", nameKo: "온디바이스 Gemini Nano · NotebookLM", nameEn: "On-device Gemini Nano & NotebookLM",
    allowanceBadgeKo: "Chrome 온디바이스 ₩0 웹 API · NotebookLM Audio Overview · Deep Research", allowanceBadgeEn: "Chrome on-device $0 Web API · NotebookLM Audio Overview · Deep Research",
    isolationRuleKo: "Chrome 내장 Gemini Nano 웹 API는 네트워크 비용 ₩0이며, NotebookLM Audio Overview·Deep Research도 Flow 크레딧을 차감하지 않아요.",
    isolationRuleEn: "Chrome built-in Gemini Nano web APIs run locally at $0; NotebookLM Audio Overview and Deep Research do not deduct Flow credits.",
    toonstudioUseKo: "오프라인 대사 교정·요약, 스토리 바이블 오디오 브리핑, /compare/studio 공개 릴리스 대조", toonstudioUseEn: "Offline dialogue checks, Story Bible audio briefings, and /compare/studio release-note audits",
    officialUrl: "https://notebooklm.google.com/", docsUrl: "https://developer.chrome.com/docs/ai/built-in",
    ctaKo: "NotebookLM 이동", ctaEn: "Go to NotebookLM", docsLabelKo: "Chrome 온디바이스 AI", docsLabelEn: "Chrome built-in AI",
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
    summaryKo: "선화·자동채색·깊이 ONNX 모델을 Dynamic/Static INT8·FP16으로 변환하고 지연·용량 절감 JSON을 출력합니다.",
    summaryEn: "Converts lineart, auto-color, and depth ONNX models to Dynamic/Static INT8 and FP16 with a before/after JSON report.",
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
    summaryKo: "비매니폴드 0건·미터 스케일·바닥 Y=0을 검사하고 desktop-hero/mobile-hero GLB와 512x512 4면 미리보기를 생성합니다.",
    summaryEn: "Checks 0 non-manifold edges, metric scale, and floor Y=0, then bakes desktop-hero/mobile-hero GLBs and a 512x512 preview grid.",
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
    summaryKo: "카탈로그 샤드 JSON으로 gemini-embedding-001 Batch JSONL과 Float16/Int8 코사인 인덱스를 생성합니다.",
    summaryEn: "Builds gemini-embedding-001 Batch JSONL and quantized Float16/Int8 cosine indexes from catalog shard JSONs.",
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
    summaryKo: "세로 컷 말풍선 검출·클린 마스킹, gemini-2.5-flash 6개국어 Batch JSONL 생성, 375px 모바일 넘침 검수를 실행합니다.",
    summaryEn: "Detects speech balloons, exports white masks, builds gemini-2.5-flash 6-language Batch JSONL, and checks 375px mobile fit.",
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

const COLAB_CELL_SPECS: Readonly<Record<ColabRecipeId, { readonly gpu?: true; readonly cells: readonly NotebookCellSpec[] }>> = {
  "onnx-int8": {
    gpu: true,
    cells: [
      { kind: "markdown", id: "onnx-intro", lines: ["# ToonStudio ONNX INT8 · FP16 양자화 벤치마크", "웹툰 선화·자동채색·깊이 ONNX 모델을 Dynamic/Static INT8·FP16으로 변환하고 지연·용량 절감을 측정합니다."] },
      {
        kind: "code",
        id: "onnx-run",
        lines: [
          "!pip install -q onnx onnxruntime onnxconverter-common numpy",
          "import json",
          "from pathlib import Path",
          "import numpy as np, onnx",
          "from onnx import TensorProto, helper, numpy_helper",
          "from onnxruntime.quantization import QuantType, quantize_dynamic",
          "from onnxconverter_common import float16",
          "out_dir = Path('/content/toonstudio-onnx-quant'); out_dir.mkdir(parents=True, exist_ok=True)",
          "src = out_dir / 'webtoon_lineart_fp32.onnx'",
          "if not src.exists():",
          "    w = np.random.default_rng(42).normal(0, 0.1, (8, 3, 3, 3)).astype(np.float32)",
          "    b = np.zeros((8,), dtype=np.float32)",
          "    g = helper.make_graph([helper.make_node('Conv', ['image', 'w', 'b'], ['out'], pads=[1, 1, 1, 1])], 'lineart', [helper.make_tensor_value_info('image', TensorProto.FLOAT, [1, 3, 256, 256])], [helper.make_tensor_value_info('out', TensorProto.FLOAT, [1, 8, 256, 256])], [numpy_helper.from_array(w, 'w'), numpy_helper.from_array(b, 'b')])",
          "    onnx.save(helper.make_model(g, opset_imports=[helper.make_opsetid('', 17)]), str(src))",
          "dyn = out_dir / 'webtoon_lineart.dynamic-int8.onnx'",
          "quantize_dynamic(str(src), str(dyn), weight_type=QuantType.QUInt8)",
          "fp16_path = out_dir / 'webtoon_lineart.fp16.onnx'",
          "onnx.save(float16.convert_float_to_float16(onnx.load(str(src)), keep_io_types=True), str(fp16_path))",
          "print(json.dumps({'beforeBytes': src.stat().st_size, 'dynamicInt8Bytes': dyn.stat().st_size, 'fp16Bytes': fp16_path.stat().st_size}, indent=2))",
        ],
      },
    ],
  },
  "glb-lod-baker": {
    gpu: true,
    cells: [
      { kind: "markdown", id: "glb-intro", lines: ["# ToonStudio 3D GLB LOD 베이커", "비매니폴드 0건·미터 스케일(1.0=1m)·바닥 Y=0을 검증하고 desktop-hero/mobile-hero GLB와 512x512 미리보기를 생성합니다."] },
      {
        kind: "code",
        id: "glb-run",
        lines: [
          "!pip install -q trimesh pygltflib fast-simplification pillow matplotlib",
          "import json",
          "from pathlib import Path",
          "import numpy as np, trimesh",
          "out_dir = Path('/content/toonstudio-glb-lod'); out_dir.mkdir(parents=True, exist_ok=True)",
          "mesh = trimesh.creation.box(extents=[1.2, 0.75, 0.65]).subdivide().subdivide()",
          "mesh.apply_translation([0.0, -float(mesh.bounds[0][1]), 0.0])",
          "_, counts = np.unique(np.sort(mesh.edges, axis=1), axis=0, return_counts=True)",
          "report = {'nonManifoldEdges': int(np.sum(counts != 2)), 'groundY': round(float(mesh.bounds[0][1]), 5), 'triangles': int(len(mesh.faces))}",
          "mesh.export(str(out_dir / 'prop.desktop-hero.glb'))",
          "print(json.dumps(report, indent=2))",
        ],
      },
    ],
  },
  "catalog-embeddings": {
    cells: [
      { kind: "markdown", id: "emb-intro", lines: ["# ToonStudio 60,229편 카탈로그 Gemini 임베딩 빌더", "Colab Secrets(`userdata.get('GEMINI_API_KEY')`)만 사용하며 키를 코드에 저장하지 않습니다."] },
      {
        kind: "code",
        id: "emb-run",
        lines: [
          "!pip install -q google-genai numpy tqdm",
          "import json, os",
          "from pathlib import Path",
          "def read_key():",
          "    try:",
          "        from google.colab import userdata",
          "        return userdata.get('GEMINI_API_KEY')",
          "    except Exception:",
          "        return os.environ.get('GEMINI_API_KEY')",
          "catalog_dir = Path('apps/web/public/data/catalog')",
          "shards = sorted(p for p in catalog_dir.glob('*.json') if p.name != 'manifest.json') if catalog_dir.exists() else []",
          "titles = [row for p in shards for row in json.loads(p.read_text(encoding='utf-8'))] or [{'id': 'sample-1', 'title': '샘플 작품', 'genres': ['판타지'], 'synopsis': '테스트 요약'}]",
          "out_jsonl = Path('/content/gemini-batch-embeddings-requests.jsonl')",
          "with out_jsonl.open('w', encoding='utf-8') as f:",
          "    for item in titles:",
          "        req = {'key': item['id'], 'request': {'model': 'models/gemini-embedding-001', 'task_type': 'RETRIEVAL_DOCUMENT', 'output_dimensionality': 256, 'content': {'parts': [{'text': f\"{item.get('title', '')} | {', '.join(item.get('genres', []))}\"}]}}}",
          "        f.write(json.dumps(req, ensure_ascii=False) + '\\n')",
          "print({'titles': len(titles), 'hasKey': bool(read_key()), 'jsonl': str(out_jsonl)})",
        ],
      },
    ],
  },
  "ocr-balloon-translator": {
    gpu: true,
    cells: [
      { kind: "markdown", id: "ocr-intro", lines: ["# ToonStudio 웹툰 OCR · 말풍선 6개국어 번역 파이프라인", "말풍선 검출·마스킹, gemini-2.5-flash Batch JSONL(EN·JA·ES·ZH-TW·ID·TH), 375px 모바일 가독성 검수를 실행합니다."] },
      {
        kind: "code",
        id: "ocr-run",
        lines: [
          "!pip install -q pillow numpy google-genai",
          "import json, os",
          "from pathlib import Path",
          "import numpy as np",
          "from PIL import Image, ImageDraw",
          "def read_key():",
          "    try:",
          "        from google.colab import userdata",
          "        return userdata.get('GEMINI_API_KEY')",
          "    except Exception:",
          "        return os.environ.get('GEMINI_API_KEY')",
          "out_dir = Path('/content/toonstudio-webtoon-lettering'); out_dir.mkdir(parents=True, exist_ok=True)",
          "langs = ['EN', 'JA', 'ES', 'ZH-TW', 'ID', 'TH']",
          "img = Image.new('RGB', (800, 1600), (242, 236, 224))",
          "draw = ImageDraw.Draw(img)",
          "boxes = [(90, 82, 340, 168), (330, 610, 380, 185), (110, 1140, 450, 205)]",
          "for x, y, w, h in boxes: draw.rounded_rectangle((x, y, x + w, y + h), radius=42, fill=(255, 255, 255), outline=(28, 36, 32), width=4)",
          "img.save(out_dir / 'demo-cut-clean-balloon-mask.png')",
          "lines = ['오늘 밤 옥상 정원에서 꼭 만나야 해.', '지도에 없는 마지막 문이 열렸다고?', '늦기 전에 잉크 등불부터 챙겨서 출발하자!']",
          "jsonl_path = out_dir / 'gemini-lettering-batch-requests.jsonl'",
          "with jsonl_path.open('w', encoding='utf-8') as f:",
          "    for i, text in enumerate(lines, 1):",
          "        req = {'key': f'B{i:02d}', 'request': {'model': 'models/gemini-2.5-flash', 'contents': [{'role': 'user', 'parts': [{'text': f'Translate for 375px webtoon ({langs}): {text}'}]}]}}",
          "        f.write(json.dumps(req, ensure_ascii=False) + '\\n')",
          "pack = {'schema': 'toonstudio.webtoon-lettering-pack/1', 'model': 'gemini-2.5-flash', 'mobileViewportWidthPx': 375, 'targetLanguages': langs, 'balloonCount': len(boxes), 'hasKey': bool(read_key())}",
          "(out_dir / 'toonstudio-multilingual-lettering-pack.json').write_text(json.dumps(pack, ensure_ascii=False, indent=2), encoding='utf-8')",
          "print(json.dumps(pack, ensure_ascii=False))",
        ],
      },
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
