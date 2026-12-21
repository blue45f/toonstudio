# ToonStudio Google Colab 오프로드 노트북 안내

갱신일: 2026-12-21  
상태: `current` (오프라인·수동 실행용 노트북, 앱 런타임 자동 호출 없음)

이 디렉터리는 Google AI Ultra 구독의 **Colab Compute Units (월 2,000유닛 별도 지갑)**를 활용해 로컬 브라우저나 CI에서 처리하기 무거운 모델 양자화·3D LOD 베이킹·카탈로그 임베딩 배치·웹툰 OCR 및 다국어 말풍선 번역 검수를 안전하게 실행하는 노트북 4종을 보관합니다.

## 1. 노트북 목록

| 파일 | 역할 | 입력 | 주요 출력 |
| --- | --- | --- | --- |
| [toonstudio-onnx-int8-quantization.ipynb](toonstudio-onnx-int8-quantization.ipynb) | 웹툰 선화·자동채색·깊이 ONNX 모델의 Dynamic INT8 / Static INT8(QDQ) / FP16 양자화 및 지연·오차 벤치마크 | Drive `.onnx` 파일 (없으면 256×256 테스트 그래프 자동 생성) | `*.dynamic-int8.onnx`, `*.static-int8.onnx`, `*.fp16.onnx`, `quantization-benchmark-report.json` |
| [toonstudio-3d-glb-lod-baker.ipynb](toonstudio-3d-glb-lod-baker.ipynb) | 3D 배경·소품 `.glb` 수밀 토폴로지 검사, 바닥 `Y = 0` 정규화, `desktop-hero`·`mobile-hero` LOD 생성 | Drive `.glb` 파일 (없으면 수밀 아틀리에 책상 샘플 자동 생성) | `*.desktop-hero.glb`, `*.mobile-hero.glb`, `*.preview-512.png`, `lod-bake-report.json` |
| [toonstudio-catalog-gemini-embeddings.ipynb](toonstudio-catalog-gemini-embeddings.ipynb) | 60,229편 카탈로그 샤드(`apps/web/public/data/catalog/*.json`)의 `gemini-embedding-001` Batch JSONL 생성 및 Float16/Int8 인덱스 압축 | 카탈로그 샤드 JSON 또는 `apps/api/data/catalog.json.gz` (없으면 24편 드라이런 샘플 생성) | `gemini-batch-embeddings-requests.jsonl`, `catalog-embeddings-f16.bin`, `catalog-embeddings-i8.bin`, `catalog-embeddings-manifest.json` |
| [toonstudio-webtoon-ocr-balloon-translator.ipynb](toonstudio-webtoon-ocr-balloon-translator.ipynb) | 세로 웹툰 컷 말풍선 검출·클린 마스킹, 선택적 OCR, `gemini-2.5-flash` 6개국어(`EN·JA·ES·ZH-TW·ID·TH`) Structured Output Batch JSONL 및 `375px` 모바일 넘침 검수 | `/content/cuts/*.png\|webp` (없으면 3개 말풍선 합성 데모 컷 자동 생성) | `*-clean-balloon-mask.png`, `gemini-lettering-batch-requests.jsonl`, `toonstudio-multilingual-lettering-pack.json` |

## 2. GPU 런타임 설정 및 Compute Units 관리

1. Google Colab에서 노트북을 연 뒤 **런타임 → 런타임 유형 변경**으로 이동합니다.
   - ONNX 양자화·3D LOD 베이킹: 기본 CPU 또는 `T4 GPU`로 충분합니다.
   - 카탈로그 Batch JSONL 생성(`dry-run-jsonl`) 및 실시간 배치 임베딩(`live-embed`): CPU 런타임으로 실행해 GPU 유닛 소모를 막으세요.
   - 웹툰 OCR·말풍선 번역: 기본 드라이런 및 Batch JSONL 생성은 CPU 런타임으로 충분하며, `TOONSTUDIO_ENABLE_EASYOCR=1`로 EasyOCR을 켤 때만 `T4 GPU`를 선택하세요.
2. Colab Compute Units(월 2,000유닛)는 Flow Video·Flow Music·Gemini API 과금 지갑과 분리되어 있습니다. 작업이 끝나면 반드시 **런타임 → 연결 해제 및 삭제**를 눌러 유휴 소모를 멈추세요.

## 3. 시크릿 및 환경변수 위생 규칙

- **하드코딩 금지:** 노트북 코드 셀, 마크다운, 출력 셀에 `GEMINI_API_KEY`나 서비스 계정 키를 절대 직접 적지 마세요.
- **Colab Secrets 사용:** `toonstudio-catalog-gemini-embeddings.ipynb` 또는 `toonstudio-webtoon-ocr-balloon-translator.ipynb`에서 실시간 API 모드를 실행할 때만 Colab 왼쪽 열쇠 아이콘(**보안 비밀**)에 `GEMINI_API_KEY`를 등록하고 `google.colab.userdata.get("GEMINI_API_KEY")`로 읽습니다.
- **로컬 환경 동기화:** 로컬 저장소에서 키를 보관할 때는 Git-ignored `.env.infrastructure.local`(권한 `0600`)만 사용하고, 노트북을 다시 커밋하기 전 출력 셀을 비워 키나 개인 경로가 남지 않게 확인하세요.

## 4. 산출물 검증 절차

1. **ONNX 양자화:** `quantization-benchmark-report.json`에서 `cosineSimilarityVsFp32 >= 0.98`과 파일 크기 절감률(`sizeReductionPct`)을 확인한 뒤 브라우저 WebGPU/WASM 추론 회귀 테스트를 실행합니다.
2. **3D GLB LOD:** `lod-bake-report.json`에서 `nonManifoldEdges === 0`, `looseVertices === 0`, `degenerateFaces === 0`, `groundY === 0`, `gatePassed === true`를 확인하고, 로컬 `glbforge` MCP(`analyze_glb` / `audit_directory`)로 `desktop-hero@1`·`mobile-hero@1` 최종 게이트를 통과시킵니다.
3. **카탈로그 임베딩:** `catalog-embeddings-manifest.json`에서 `recallAt5.float16`과 `recallAt5.int8` 수치를 확인한 뒤 `apps/web/public/assets/` 또는 R2 정적 경로에 반영합니다.
4. **웹툰 OCR·다국어 식자:** `toonstudio-multilingual-lettering-pack.json`에서 `summary.overflowCount === 0`과 `summary.allPassedAt375px === true`를 확인한 뒤 클린 마스크 PNG와 번역 대사를 ToonStudio 식자 레이어에 반영합니다.
