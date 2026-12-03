import { t } from "./engineering-glossary-more-kit";

import type { GlossaryTerm } from "./engineering-glossary-content";

/** 확장 용어집 · AI. 기계가 돕고 사람이 정하는 일에 쓰는 말들. */
export const GLOSSARY_MORE_AI: readonly GlossaryTerm[] = [
  {
    id: "llm",
    category: "ai",
    term: t("LLM (대규모 언어 모델)", "LLM (large language model)"),
    definition: t(
      "엄청난 양의 글을 읽고 배워서 ‘다음에 올 말’을 이어 쓰며 질문에 답하고 글을 만들어 주는 AI 모델입니다.",
      "An AI model trained on vast amounts of text that continues ‘what comes next’, answering questions and drafting writing.",
    ),
    analogy: t(
      "책을 수없이 읽은 자동 완성 기능과 같습니다. 문장의 앞부분을 보고 가장 그럴듯한 뒷부분을 이어 붙입니다. 그럴듯하다고 항상 맞는 것은 아닙니다.",
      "Like an autocomplete that has read countless books: it extends a sentence with the most plausible ending, and plausible is not always correct.",
    ),
    inToonstudio: t(
      "캐릭터 채팅(character-chat-engine.ts)과 홈 화면 Luna 패널 같은 글 대화에서 LLM 공급자를 부릅니다(shared/ai/user-ai-transport.ts). 공급자 이름을 코드에 흩어 두지 않고 ‘작업 의도’와 ‘공급자 API’를 분리해, 허용 목록의 무료 경로부터 시도합니다(shared/ai/free-ai-policy.ts의 프리셋 11개: 공급자 10곳과 사용자 지정 1개). 결과는 제안이고 확정은 사람이 합니다.",
      "LLM providers are called for text conversations such as character chat (character-chat-engine.ts) and the home Luna panel (shared/ai/user-ai-transport.ts). Rather than scattering provider names through the code, task intent is separated from the provider API and allowlisted free paths are tried first (11 presets in shared/ai/free-ai-policy.ts: 10 providers plus one user-defined endpoint). The output is a proposal; a person confirms.",
    ),
    chapters: ["ai-routing", "free-ai-routing"],
    atlasIds: ["free-first-ai-routing"],
  },
  {
    id: "token",
    category: "ai",
    term: t("토큰 (Token)", "Token"),
    definition: t(
      "AI가 글을 읽고 쓸 때 쓰는 계산 단위입니다. 대략 단어 한 개나 조각 한 개이며, 요금과 한도가 이 단위로 매겨집니다.",
      "The unit an AI reads and writes in: roughly a word or word fragment. Pricing and limits are counted in these.",
    ),
    analogy: t(
      "택시 미터기의 거리 칸과 같습니다. 말을 많이 할수록 칸이 올라가고, 한도는 ‘하루에 몇 칸까지’로 정합니다.",
      "Like the distance ticks on a taxi meter: the more is said, the higher it climbs, and the limit is how many ticks per day.",
    ),
    inToonstudio: t(
      "무료 경로에는 하루 한도를 둡니다. 브라우저 쪽은 요청 25회·예약 토큰 64,000·출력 1,024 토큰(MANAGED_FREE_*, shared/ai/free-ai-runtime-budget.ts)이고, 서버는 사용자당 1,000,000·전체 2,000,000 토큰이 코드 기본값입니다(studio-ai-usage.ts). 하루의 기준은 한국 시간이 아니라 UTC 자정(한국 시간 오전 9시)입니다.",
      "Free paths carry daily caps. In the browser: 25 requests, 64,000 reserved tokens and 1,024 output tokens (MANAGED_FREE_* in shared/ai/free-ai-runtime-budget.ts); on the server the code defaults are 1,000,000 tokens per user and 2,000,000 overall (studio-ai-usage.ts). A ‘day’ rolls over at UTC midnight (09:00 in Korea), not at Korean midnight.",
    ),
    chapters: ["free-ai-routing", "cost-engineering"],
    atlasIds: ["quota-ledger-budget"],
  },
  {
    id: "quota-ledger",
    category: "ai",
    term: t("쿼터 원장 (먼저 예약, 그다음 호출)", "Quota ledger (reserve first, then call)"),
    definition: t(
      "비용이 나가기 전에 하루 한도를 먼저 ‘예약’해 두고, 한도에 닿으면 호출 자체를 하지 않는 장부입니다.",
      "A ledger that reserves part of the daily budget before any cost is incurred and skips the call entirely once the limit is reached.",
    ),
    analogy: t(
      "식당 좌석 예약과 같습니다. 자리가 없으면 손님을 받은 뒤에 거절하지 않고 처음부터 예약을 받지 않습니다.",
      "Like restaurant seat booking: when full, you decline the booking up front rather than seating the guest and then turning them away.",
    ),
    inToonstudio: t(
      "브라우저는 guardFreeAiRuntimeRequest가 호출 전에 요청 수와 예약 토큰을 차감하고 원장 항목을 최대 64개(MAX_LEDGER_ENTRIES)까지 보관합니다. 여러 탭이 같은 한도를 동시에 깎지 않도록 Web Locks(‘toonstudio:user-ai:runtime-budget’)로 직렬화합니다. 서버도 사용자별·전체 하루 한도를 따로 갖습니다.",
      "In the browser, guardFreeAiRuntimeRequest deducts requests and reserved tokens before the call and keeps up to 64 ledger entries (MAX_LEDGER_ENTRIES). Web Locks (‘toonstudio:user-ai:runtime-budget’) serialize it so several tabs cannot cut the same budget at once. The server also keeps per-user and global daily caps of its own.",
    ),
    chapters: ["free-ai-routing", "cost-engineering"],
    atlasIds: ["quota-ledger-budget"],
  },
  {
    id: "byok",
    category: "ai",
    term: t("BYOK (내 키 가져오기)", "BYOK (bring your own key)"),
    definition: t(
      "서비스가 요금을 대신 내는 대신, 사용자가 자기 AI 계정의 키를 가져와 쓰는 방식입니다. 비용과 약관의 주인이 사용자입니다.",
      "Instead of the service paying, users bring the key of their own AI account, so cost and terms belong to them.",
    ),
    analogy: t(
      "남의 집 주방을 쓰되 식재료는 내가 가져가는 것과 같습니다. 열쇠(키)는 내 주머니에 두고, 주인은 열쇠를 보관하지 않습니다.",
      "Like cooking in someone's kitchen with your own groceries: the key stays in your pocket and the host never keeps it.",
    ),
    inToonstudio: t(
      "키는 사용자가 정한 보관함 비밀번호(12~1,024자)로 PBKDF2(310,000회, SHA-256)에서 만든 AES-GCM 256비트 키로 암호화합니다(shared/ai/user-ai-crypto.ts). 유료 경로는 allowPaidFallback 기본값이 false 라서 사용자가 허락해야 자동 순서에 들어옵니다(user-ai-types.ts). 키 값은 문서, 로그, 테스트에 넣지 않습니다.",
      "Keys are encrypted with an AES-GCM 256-bit key derived by PBKDF2 (310,000 rounds, SHA-256) from a vault passphrase of 12-1,024 characters (shared/ai/user-ai-crypto.ts). Paid routes have allowPaidFallback defaulting to false, so the user must opt in before they join the automatic order (user-ai-types.ts). Key values never go into documents, logs or tests.",
    ),
    chapters: ["ai-routing", "free-ai-routing"],
    atlasIds: ["byok-paid-approval-gate"],
  },
  {
    id: "ai-provider-allowlist",
    category: "ai",
    term: t("공급자 허용 목록 (무료 인정 기준)", "Provider allowlist (what counts as free)"),
    definition: t(
      "‘무료’라고 믿어도 되는 AI 호출 주소, 경로, 모델을 목록에 적어 두고, 정확히 같을 때만 무료로 인정하는 방식입니다.",
      "A list of the AI call addresses, paths and models trusted to be free; only an exact match counts as free.",
    ),
    analogy: t(
      "무료 시식 코너의 명단과 같습니다. 이름이 비슷하다고 공짜가 되지 않고, 명단에 있는 메뉴만 공짜입니다.",
      "Like the list of a free-tasting corner: a similar-looking dish is not free, only items on the list are.",
    ),
    inToonstudio: t(
      "주소, 경로, 모델이 FREE_AI_PRESETS와 정확히 같아야 무료로 보며, 코드 주석에 무료 허용 주소 검토일(2026-09-16)을 남깁니다(shared/ai/free-ai-policy.ts). 서버 공유 풀은 운영자가 확인해야 들어오므로 상태는 ‘설정됨’이며, 운영 키가 모두 준비됐다고 말하지 않습니다.",
      "Address, path and model must match FREE_AI_PRESETS exactly to count as free, and a code comment records the review date of the free-allowed addresses (2026-09-16) (shared/ai/free-ai-policy.ts). The server shared pool admits providers only after operator confirmation, so its status is ‘configured’ and nobody claims every production key is ready.",
    ),
    chapters: ["free-ai-routing", "ai-provider-contract"],
    atlasIds: ["free-ai-provider-allowlist"],
  },
  {
    id: "ambiguous-failure",
    category: "ai",
    term: t("모호한 실패 (다른 길로 재전송 금지)", "Ambiguous failure (no resend elsewhere)"),
    definition: t(
      "시간 초과나 서버 오류처럼 ‘요청이 처리됐는지 알 수 없는’ 실패는 다른 경로로 다시 보내지 않고, 분명한 거절만 다음 경로로 넘기는 규칙입니다.",
      "A rule that failures where you cannot tell whether the request was processed, like timeouts and server errors, are not resent elsewhere; only clear refusals move to the next route.",
    ),
    analogy: t(
      "송금 후 화면이 멈췄을 때 다른 계좌로 한 번 더 보내지 않는 것과 같습니다. 이미 갔을 수 있으니 확인부터 합니다.",
      "Like not wiring the money a second time from another account when the screen froze after sending: it may already have gone, so check first.",
    ),
    inToonstudio: t(
      "classifyStudioAiProviderFailure는 무료 풀 공급자의 402·429(와 Cloudflare 5035·Qwen 무료 한도 403)만 billingFailoverEligible로 보고 다음 공급자로 넘깁니다. 비무료 공급자의 429, 그 밖의 401/403, 5xx는 넘기지 않습니다(apps/api/src/modules/studio-ai/studio-ai-provider.ts). 서버 호출 기본 제한은 45,000ms, 브라우저 개인 키 호출은 180,000ms이고, 요청 영수증을 30분 보관해(studio-ai-idempotency.ts) 이중 실행을 막습니다.",
      "classifyStudioAiProviderFailure treats only a free-pool provider's 402 and 429 (plus Cloudflare 5035 and Qwen's free-quota 403) as billingFailoverEligible and moves them to the next provider. A 429 from a non-free provider, other 401/403 responses and 5xx are not passed on (apps/api/src/modules/studio-ai/studio-ai-provider.ts). The default server call limit is 45,000 ms and a browser personal-key call 180,000 ms, and request receipts are kept for 30 minutes (studio-ai-idempotency.ts) to prevent double execution.",
    ),
    chapters: ["free-ai-routing", "cost-engineering"],
    atlasIds: ["ambiguous-failure-no-retry"],
  },
  {
    id: "ai-proposal-review",
    category: "ai",
    term: t("AI 제안 · 사람 확정 (제안 검토 패널)", "AI proposes, people confirm (proposal review)"),
    definition: t(
      "AI가 만든 결과를 곧바로 작품에 넣지 않고 ‘제안’으로 보여 준 뒤, 사람이 살펴보고 적용을 눌러야 문서에 반영하는 방식입니다.",
      "AI output is shown as a proposal first and reaches the document only after a person reviews it and presses apply.",
    ),
    analogy: t(
      "편집자가 붉은 펜으로 고쳐 준 원고를 작가가 하나씩 받아들이거나 거절하는 교정지와 같습니다. 최종 원고의 주인은 작가입니다.",
      "Like proofs marked in red by an editor, which the author accepts or rejects one by one; the author owns the final manuscript.",
    ),
    inToonstudio: t(
      "획 제안은 studio-stroke-proposal.ts의 구조로 오고, 각 제안에 공급자, 모델, 시드, 프롬프트 해시·전송 경로(local/byom/byok/server)가 출처로 붙습니다. 사용자가 StudioStrokeProposalReviewPanel에서 검토한 뒤 onApplyTransaction으로 적용해야 문서가 바뀝니다. 돈이 드는 길도 같은 원칙으로 사람이 허락해야 열립니다.",
      "Stroke proposals arrive in the structure of studio-stroke-proposal.ts, each with provenance: provider, model, seed, prompt hash and transport (local/byom/byok/server). The document changes only when the user reviews it in StudioStrokeProposalReviewPanel and applies it through onApplyTransaction. Routes that cost money open under the same principle: a person must allow them.",
    ),
    chapters: ["ai-routing", "free-ai-cost-router"],
    atlasIds: ["ai-proposal-not-commit", "ai-provenance-rights"],
  },
  {
    id: "ai-inference",
    category: "ai",
    term: t("추론 (Inference)", "Inference"),
    definition: t(
      "이미 학습이 끝난 AI 모델에 새 입력을 넣어 결과를 얻는 일입니다. 학습(만들기)이 아니라 사용(돌리기)입니다.",
      "Feeding new input to an already trained AI model to get an answer: using it, not training it.",
    ),
    analogy: t(
      "요리 학교에서 레시피를 배우는 것이 학습이고, 주문이 들어올 때마다 그 레시피로 요리하는 것이 추론입니다.",
      "Learning recipes at cooking school is training; cooking from them whenever an order arrives is inference.",
    ),
    inToonstudio: t(
      "배경 제거(U-2-Netp)·선 추출(TEED)·업스케일(Real-ESRGAN)·인물 애니풍 변환(AnimeGAN Face Paint)·클릭 물체 선택(SlimSAM)·말풍선 글자 읽기(검출기·PP-OCRv5 인식기)·명암 깊이 추정(Depth Anything V2 Small)의 상업 허용 모델 파일 9개를 브라우저 안에서 돌립니다(studio-onnx-*.ts, onnx-comic-ocr/; 비상업 Tag2Pix·Paprika 기본 가중치는 번들에서 제거하고 BYO/클라우드 폴백으로 전환). 모델 파일은 모두 sha256으로 고정하고, 가장 큰 Depth Anything V2 Small은 19,126,267B입니다. 그림이 서버로 나가지 않는 것이 이유입니다(말풍선 글자 번역만 읽은 글자를 서버 AI로 보냅니다). 영상·3D 추론은 사용자가 연결한 GPU 서버가 맡고, 연결이 없으면 운영 API는 503(PERSONAL_CREATOR_RUNTIME_REQUIRED)으로 안내합니다.",
      "Nine commercially bundled model files run inside the browser: background removal (U-2-Netp), line extraction (TEED), upscaling (Real-ESRGAN), portrait anime style (AnimeGAN Face Paint), click-to-select objects (SlimSAM), balloon text reading (a detector and the Korean PP-OCRv5 recognizer) and AI depth for auto shading (Depth Anything V2 Small) (studio-onnx-*.ts, onnx-comic-ocr/; non-commercial Tag2Pix and Paprika weights were removed from the bundle in favor of BYO/cloud routes). Every model file is pinned by sha256, and the largest, Depth Anything V2 Small, is 19,126,267 B. The reason is that the drawing never leaves the device (only balloon text translation sends the recognized text to the server AI). Video and 3D inference run on a GPU server the user connects; without one the production API answers 503 (PERSONAL_CREATOR_RUNTIME_REQUIRED).",
    ),
    chapters: ["on-device-inference", "browser-local-compute"],
    atlasIds: ["onnx-runtime-web-inference", "creator-inference-service"],
  },
  {
    id: "quantization-q8",
    category: "ai",
    term: t("양자화 (q8)", "Quantization (q8)"),
    definition: t(
      "모델 속 숫자를 더 짧은 자릿수(예: 8비트 정수)로 줄여 파일을 작게 하고 속도를 올리는 기법입니다. 정밀도를 조금 내주는 대신 가벼워집니다.",
      "Shrinking the numbers inside a model to fewer digits (for example 8-bit integers) so the file is smaller and faster, trading a little precision for lightness.",
    ),
    analogy: t(
      "사진을 JPEG로 저장하는 것과 같습니다. 눈에 띄지 않는 정보는 덜어 내 용량을 크게 줄입니다.",
      "Like saving a photo as JPEG: details nobody notices are dropped, and the size shrinks a lot.",
    ),
    inToonstudio: t(
      "한글 검색어를 영어로 바꾸는 번역 모델 Xenova/opus-mt-ko-en을 q8로 씁니다. 필수 파일 합계는 RESEARCH_MT_MODEL_TOTAL_BYTES = 123,110,000B(2026-10-06 실측)입니다. 원격 다운로드는 꺼 두고(allowRemoteModels = false) 자체 호스팅 경로(/models/)에서만 읽으며, 이 모델 파일은 저장소에 없어 배포 때 배치해야 켜집니다.",
      "The Korean-to-English search-query translator Xenova/opus-mt-ko-en is used at q8. The required files total RESEARCH_MT_MODEL_TOTAL_BYTES = 123,110,000 B (measured 2026-10-06). Remote download is disabled (allowRemoteModels = false) and files are read only from the self-hosted /models/ path; the model is not in the repository and must be placed at deployment for the feature to switch on.",
    ),
    chapters: ["on-device-translation", "on-device-inference"],
    atlasIds: ["transformers-js-translation"],
  },
  {
    id: "execution-provider",
    category: "ai",
    term: t("실행 공급자 (Execution Provider)", "Execution provider"),
    definition: t(
      "ONNX Runtime이 모델을 실제로 계산할 장치(GPU의 WebGPU, CPU의 WASM 등)를 고르는 선택지입니다.",
      "The choice of device on which ONNX Runtime actually computes a model, such as WebGPU on the GPU or WASM on the CPU.",
    ),
    analogy: t(
      "같은 레시피를 가스레인지(GPU)로 할지 전기 포트(CPU)로 할지 고르는 것과 같습니다. 결과는 같아도 걸리는 시간이 다릅니다.",
      "Like choosing whether to cook one recipe on a gas stove (GPU) or an electric kettle (CPU): same dish, different time.",
    ),
    inToonstudio: t(
      "StudioOnnxExecutionProvider는 ‘webgpu’ | ‘wasm’ 두 가지이고 기본은 webgpu 입니다(studio-onnx-inference-provider.ts). 세션 하나는 provider 하나만 쓰고 실패하면 닫습니다(fail-closed). 다만 5개 기능 래퍼(예: studio-onnx-teed.ts)는 webgpu가 실패하면 그 경로를 접고 wasm으로 다시 시도하는데, 이는 ADR-0018 §12(실패 뒤 두 번째 provider 금지)와 어긋나는 현재 구현이며 도감 카드가 그 사실을 적어 둡니다.",
      "StudioOnnxExecutionProvider is ‘webgpu’ or ‘wasm’, defaulting to webgpu (studio-onnx-inference-provider.ts). One session uses a single provider and closes on failure (fail-closed). However, the five feature wrappers (for example studio-onnx-teed.ts) retire the webgpu route when it fails and retry on wasm, which conflicts with ADR-0018 section 12 (no second provider after a failure); this is the current implementation, and the atlas card records that fact.",
    ),
    chapters: ["on-device-inference", "browser-local-compute"],
    atlasIds: ["onnx-runtime-web-inference"],
  },
  {
    id: "embedding",
    category: "ai",
    term: t("임베딩 · 코사인 유사도", "Embedding · cosine similarity"),
    definition: t(
      "이미지나 글을 숫자 목록(벡터)으로 바꾸어 ‘얼마나 비슷한가’를 계산할 수 있게 한 것이 임베딩이고, 두 벡터의 방향이 얼마나 같은지를 재는 값이 코사인 유사도입니다.",
      "An embedding turns an image or text into a list of numbers so similarity can be computed; cosine similarity measures how closely two such lists point in the same direction.",
    ),
    analogy: t(
      "사람마다 취향을 좌표로 찍은 지도와 같습니다. 가까운 점끼리는 취향이 비슷하고, 두 사람이 같은 방향을 가리키면 코사인 유사도가 높습니다.",
      "Like a map where each person's taste is a point: nearby points like similar things, and two people pointing the same way score high on cosine similarity.",
    ),
    inToonstudio: t(
      "아바타 참조 이미지 추천 워커(vrm/studio-vrm-avatar-reference.worker.ts)가 MediaPipe ImageEmbedder로 이미지를 벡터로 바꾸고 cosineSimilarity로 비슷한 정도를 계산합니다. 모델 파일은 4,117,670B로 고정돼 있습니다(STUDIO_VRM_AVATAR_REFERENCE_MODEL_BYTE_LENGTH). 모델은 Google 저장소에서 런타임에 내려받으며, 이 경로를 ‘전부 로컬’이라고 말하지 않습니다.",
      "The avatar-reference recommendation worker (vrm/studio-vrm-avatar-reference.worker.ts) turns images into vectors with MediaPipe ImageEmbedder and scores likeness with cosineSimilarity. The model file is pinned at 4,117,670 B (STUDIO_VRM_AVATAR_REFERENCE_MODEL_BYTE_LENGTH). The model is downloaded at run time from a Google bucket, so this path is not described as ‘fully local’.",
    ),
    chapters: ["on-device-inference", "browser-local-compute"],
    atlasIds: ["mediapipe-webcam-pose"],
  },
  {
    id: "mcp",
    category: "ai",
    term: t("MCP (Model Context Protocol)", "MCP (Model Context Protocol)"),
    definition: t(
      "AI 비서가 외부 도구(예: Blender)를 같은 방식으로 불러 쓰게 하는 연결 규격입니다. AI 용 USB 단자처럼 도구마다 따로 연결 코드를 짤 필요를 줄입니다.",
      "A connection standard that lets an AI assistant call outside tools (for example Blender) in one common way, like a USB port for AI.",
    ),
    analogy: t(
      "만능 리모컨의 표준 단자와 같습니다. 어떤 기기든 같은 단자에 꽂으면 ‘켜기·끄기’ 같은 명령을 같은 방식으로 보낼 수 있습니다.",
      "Like the standard socket of a universal remote: plug in any device and send commands such as on and off the same way.",
    ),
    inToonstudio: t(
      "VRM 생성 경로에는 Blender·blender-mcp가 설치돼 있는지 --version(제한 4초)으로 점검하는 코드만 있고(studio-vrm-generate-blender-mcp.ts), blender-mcp는 VRM 바이트를 만들 수 없어 이 경로는 늘 ‘사용 불가’로 닫히며 가짜 VRM도 만들지 않습니다. 실제 VRM 생성은 Blender를 거치지 않는 toonstudio-vrm-generate 호스트가 맡고, Blender 연결은 ToonBridge+MCP 어댑터입니다(도감 blender-mcp-toonbridge, 상태 ‘설정됨’). 개발자용 MCP 외부 공개는 운영자 활성화 단계라 아직 계약 공개가 출발점입니다.",
      "The VRM generation path only has code that probes whether Blender and blender-mcp are installed with --version (4-second limit) (studio-vrm-generate-blender-mcp.ts). blender-mcp cannot produce VRM bytes, so this path always closes as ‘unavailable’ and never fabricates a VRM. Real VRM generation is done by the toonstudio-vrm-generate host, which does not go through Blender; the Blender connection is the ToonBridge plus MCP adapter (atlas card blender-mcp-toonbridge, status configured). Public MCP exposure for developers is an operator-activation step, so publishing the contract is the starting point.",
    ),
    chapters: ["blender-mcp", "blender-mcp-boundary"],
    atlasIds: ["blender-mcp-toonbridge"],
  },
  {
    id: "transformers-js",
    category: "ai",
    term: t("Transformers.js (브라우저 안의 언어 모델)", "Transformers.js (language models in the browser)"),
    definition: t(
      "허깅페이스의 모델을 서버 없이 브라우저에서 돌려 주는 자바스크립트 라이브러리입니다. 번역·분류 같은 작은 모델에 맞습니다.",
      "A JavaScript library that runs Hugging Face models in the browser without a server, suited to small models for translation or classification.",
    ),
    analogy: t(
      "통역사를 전화로 부르는 대신 포켓 번역기를 주머니에 넣고 다니는 것과 같습니다. 인터넷이 약해도, 내용이 밖으로 나가지 않아도 됩니다.",
      "Like carrying a pocket translator instead of phoning an interpreter: it works with weak internet and nothing leaves your device.",
    ),
    inToonstudio: t(
      "리서치 데스크의 한글 검색어를 ‘사전, 기기 안 번역 모델, 원문’ 순으로 영어로 바꿉니다(research-query-translation.ts의 resolveResearchQueryTranslation, research-query-mt.ts의 loadOpusMtTranslator). 모델은 세션당 한 번만 느리게 불러오고(lazy load) 결과를 캐시합니다. 상태는 ‘설정됨’입니다. 모델 파일을 배포 때 배치해야 켜집니다.",
      "A Korean research query becomes English in the order dictionary, then on-device translation model, then the original (resolveResearchQueryTranslation in research-query-translation.ts, loadOpusMtTranslator in research-query-mt.ts). The model is lazy-loaded once per session and the result cached. Status is ‘configured’: the model file must be placed at deployment before it turns on.",
    ),
    chapters: ["on-device-translation", "transformers-js"],
    atlasIds: ["transformers-js-translation"],
  },
  {
    id: "webnn-mltensor-zero-copy",
    category: "ai",
    term: t("WebNN MLTensor 제로카피 NPU·TPU 추론", "WebNN MLTensor zero-copy NPU/TPU inference"),
    definition: t(
      "브라우저의 WebNN 표준 텐서(MLTensor)로 GPU와 기기 내 AI 전용 칩(NPU·TPU)이 메모리를 CPU로 복사하지 않고 바로 넘겨 추론하는 실행 경로입니다.",
      "A WebNN execution path using MLTensor so the GPU and on-device AI chip (NPU or TPU) share tensor memory directly without copying buffers back through the CPU.",
    ),
    analogy: t(
      "음식을 접시에 옮겨 담지 않고 냄비 채로 다음 조리대에 건네는 것과 같습니다. 그림 데이터를 CPU로 되읽어 다시 포장하는 왕복 시간을 줄여 AI 필터와 열 부담을 낮춥니다.",
      "Like sliding a pot straight to the next counter instead of ladling it into bowls and back: skipping CPU staging copies cuts latency and heat during AI filters.",
    ),
    inToonstudio: t(
      "toon-silicon-engine.ts가 Google Tensor TPU, Snapdragon, Dimensity, Exynos, Apple ANE, Intel, AMD, NVIDIA 8대 실리콘의 WebNN/MLTensor 배정표를 만들고, webnn-npu-thermal-engine.ts가 연산 융합과 PID 열 제어 계획을 계산합니다. 현재는 아키텍처·해석 모델 단계이며, 미지원 브라우저에서는 WebGPU·WASM으로 폴백합니다.",
      "toon-silicon-engine.ts models WebNN/MLTensor dispatch across eight silicon families (Tensor TPU, Snapdragon, Dimensity, Exynos, Apple ANE, Intel, AMD and NVIDIA), while webnn-npu-thermal-engine.ts plans operator fusion and PID thermal control. Today these are deterministic architecture models; unsupported browsers fall back to WebGPU or WASM.",
    ),
    chapters: ["on-device-inference", "browser-local-compute"],
    atlasIds: ["onnx-runtime-web-inference", "capability-detection-registry-27"],
  },
  {
    id: "five-tier-zero-cost-storage-nine-pool-ai",
    category: "ai",
    term: t("5계층 ₩0 무료 저장소 연합 & 9단 무료 AI 가중 분산", "5-tier zero-cost storage federation & 9-pool free AI cascade"),
    definition: t(
      "파일 무게와 보안 성격에 따라 저장소를 5개 무료 계층으로 나누고, AI 요청은 온디바이스 0-토큰 선행 뒤 무료 공급자 9곳을 순서대로 두드려 유료 전환을 막는 비용 설계입니다.",
      "A zero-cost design federating storage across five free tiers by data weight while routing AI through an on-device zero-token layer and nine free-only provider pools without paid auto-upgrade.",
    ),
    analogy: t(
      "무거운 원고는 내 책상(OPFS)과 개인 드라이브(BYO)에 두고 공용 파일만 무료 서랍 다섯 곳에 나눠 보관하며, AI는 내 기기에서 먼저 풀고 모자랄 때만 무료 창구 9곳을 차례로 이용하는 살림법입니다.",
      "Like keeping heavy drafts on your desk (OPFS) and personal drive (BYO) while splitting shared files across five free drawers, and checking your own device before visiting nine free AI counters in order.",
    ),
    inToonstudio: t(
      "저장소는 로컬 OPFS·BYO 클라우드·R2(10GB 무료)·서울 onpod+D1·Cloudflare Static Assets 5계층으로 분담하고, AI는 ondevice-zero-token-router.ts와 studio-free-ai-provider-catalog.ts(9단 무료 풀·90% 차단선)로 ₩0 경계를 지킵니다(운영 키 활성은 배포 설정 범위).",
      "Storage splits across local OPFS, BYO Cloud, R2 (10 GB free), Seoul onpod+D1 and Cloudflare Static Assets, while AI enforces zero-bill boundaries via ondevice-zero-token-router.ts and studio-free-ai-provider-catalog.ts (9 free pools, 90% cutoff; live keys are deployment config).",
    ),
    chapters: ["free-first-infra", "free-ai-routing"],
    atlasIds: ["zero-cost-4lane-edge-5tier-storage", "free-first-ai-routing"],
  },
  {
    id: "korean-pii-guard-zero-cost-starter",
    category: "ai",
    term: t("한국형 PII 사전 차단 & 영구 ₩0 오프라인 AI 스타터 팩", "Korean PII pre-send guard & permanent ₩0 offline AI starter pack"),
    definition: t(
      "외부 LLM 송신 전 한국형 계좌, 주민번호, 도로명/건물주소, 메신저 핸들을 가려 유출을 막고, 오프라인 256차원 코사인 색인과 증류 에셋으로 토큰 0개에서도 창작을 이어 가는 구성입니다.",
      "A safety and zero-cost pairing that blocks Korean bank accounts, resident IDs, addresses and SNS handles before LLM egress while resolving catalog lookups via a 256D offline cosine index.",
    ),
    analogy: t(
      "외부 번역가에게 보내기 전에 연락처와 주소를 먼저 가리는 보안 검수대와, 자주 쓰는 참고 자료 884건을 아예 책상 서랍에 꽂아 무료로 바로 찾는 사전 세트를 함께 두는 방식입니다.",
      "Like redacting addresses and phone numbers before emailing an advisor while keeping 884 common references right in your desk drawer at zero cost.",
    ),
    inToonstudio: t(
      "전용 평가 트랙에서 gpt-6.2-astra, 5.5, 4.1 3모델 105/105·Round-3 고난도 23건 100%(평균 94.13·안전성 100·PII 유출 0건)를 검증했고, 40 WebP·20 MP3·13 카탈로그·884건 256차원 코사인 엔진(semantic-cosine-index.ts)을 결합했습니다.",
      "On the live-eval track, gpt-6.2-astra/5.5/4.1 passed 105/105 and Round-3 23/23 (94.13 avg, 100 safety, 0 PII leaks), paired with 40 WebP, 20 MP3, 13 catalogs and the 884-item 256D semantic-cosine-index.ts engine.",
    ),
    chapters: ["free-ai-routing", "on-device-inference"],
    atlasIds: ["openai-flagship-eval-korean-pii-starter", "free-first-ai-routing"],
  },
  {
    id: "ondevice-copilot-rag-style-profiler",
    category: "ai",
    term: t("0-토큰 로컬 코파일럿 RAG · 화풍 프로파일러 · 1줄 씬 합성", "0-token local copilot RAG, style profiler & 1-line scene"),
    definition: t(
      "클라우드 토큰 없이 BM25+256차원 코사인으로 이전 회차 메모리를 검색하고, 작가 화풍(선, OKLCH, 톤)을 추출하며 한 줄 지시문을 3D 씬 구조로 합성하는 온디바이스 도구군입니다.",
      "Zero-token on-device tools combining BM25+256D episode memory RAG, canvas style profiling (line/OKLCH/tone) and offline 1-line 3D semantic scene composition.",
    ),
    analogy: t(
      "외부 AI 서버에 원고를 올리지 않고 내 책상 위 설정집 색인 카드(RAG)·물감표(화풍)·무대 사전(1줄 씬)을 1ms 만에 찾아 꺼내 쓰는 비서입니다.",
      "Like looking up your own indexed lore cards, palette swatch book and stage lexicon on your desk in 1 ms with zero cloud uploads.",
    ),
    inToonstudio: t(
      "OnDeviceCreativeCopilot(30화 150컷 1.222ms·선택적 Chrome Built-in AI 훅), ArtistStyleProfiler(0토큰 화풍 프리셋), composeSemanticSceneOffline(0.09ms)을 단위 테스트로 검증했습니다.",
      "Verified via OnDeviceCreativeCopilot (30-ep/150-cut in 1.222 ms + optional Chrome Built-in AI), ArtistStyleProfiler and composeSemanticSceneOffline (0.09 ms).",
    ),
    chapters: ["on-device-inference", "free-ai-routing"],
    atlasIds: ["ondevice-creative-copilot-rag-style-profiler"],
  },
  {
    id: "oklch-continuity-diff-retention-plot-graph",
    category: "ai",
    term: t("OKLCH 연속성 Diff · 이탈 히트맵 · 120화 모순 그래프", "OKLCH continuity diff, retention heatmap & 120-ep plot graph"),
    definition: t(
      "OKLCH 색차 작붕·클립보드 C2PA 차단, 40컷 모바일 이탈 히트맵, 64컷 양방향 대사 시트, 120화 인물·복선 모순 감사를 토큰 0개로 실행하는 사전 검수 파이프라인입니다.",
      "A zero-token pre-publish QA suite uniting OKLCH color drift & C2PA clipboard guards, a 40-cut mobile retention heatmap, a 64-cut dialogue binder and a 120-episode plot graph.",
    ),
    analogy: t(
      "편집자가 색상표·저작권 점검표·모바일 스크롤 스톱워치·120화 인물 관계도를 한 번에 훑어 10ms 안에 작붕과 복선 누락을 잡아 주는 자동 검수대입니다.",
      "Like an editor scanning color swatches, copyright stamps, a scroll stopwatch and a 120-episode lore chart in under 10 ms.",
    ),
    inToonstudio: t(
      "continuity-diff-and-clipboard-guard.ts(PNG/JPEG/WebP C2PA), mobile-retention-heatmap.ts(40컷 2ms), dialogue-spreadsheet-binder.ts(64컷 7ms), EpisodeContinuityGraphDb(120화 2ms)를 검증했습니다.",
      "Verified across continuity-diff-and-clipboard-guard.ts, mobile-retention-heatmap.ts (2 ms), dialogue-spreadsheet-binder.ts (7 ms) and EpisodeContinuityGraphDb (2 ms).",
    ),
    chapters: ["on-device-inference", "quality"],
    atlasIds: ["zero-token-continuity-diff-retention-plot-graph"],
  },
  {
    id: "webgpu-nf4-paged-attention-vram-pager",
    category: "ai",
    term: t("WebGPU NF4 행렬곱 & PagedAttention KV VRAM 페이저", "WebGPU NF4 MatMul & PagedAttention KV VRAM pager"),
    definition: t(
      "4비트 NF4·INT4 가중치와 256토큰 단위의 KV 페이지를 쓰는 로컬 LLM 메모리 관리 방식입니다.",
      "A local LLM memory-management approach combining 4-bit NF4 and INT4 weights with 256-token KV pages.",
    ),
    analogy: t(
      "작은 책상(VRAM) 위에는 첫 장 요약본(싱크 토큰)과 지금 읽는 쪽만 펼쳐 두고, 가운데 장들은 번호표를 붙여 옆 서랍(백킹 풀)에 보관하며 필요할 때 꺼내 보는 독서대입니다.",
      "Like keeping chapter one and the current page on a compact desk while filing middle pages in a numbered side drawer until needed.",
    ),
    inToonstudio: t(
      "인메모리 단위 테스트에서 1.6 GiB 가상 예산과 8,704토큰을 입력해 반출·복원과 페이저의 OOM 카운터 0을 확인했습니다. /studio 실행 연결과 실제 GPU 검증은 후속 단계입니다.",
      "An in-memory unit test used a simulated 1.6 GiB budget and 8,704 tokens to verify swaps and a pager OOM counter of zero. /studio integration and physical GPU testing are follow-up work.",
    ),
    chapters: ["on-device-inference", "free-ai-routing"],
    atlasIds: ["webgpu-llm-nf4-paged-attention-vram-pager"],
  },
  {
    id: "korean-josa-lore-linter-voice-vrm",
    category: "ai",
    term: t("한국어 받침 조사 호응 로어 린터 & 음성→52 VRM 표정", "Batchim-aware Korean Josa lore linter & Voice→52 VRM animator"),
    definition: t(
      "Aho-Corasick 트라이로 세계관 고유명사 오기·시대착오 어휘를 찾아 종성 받침(ㄹ 예외 포함)에 맞춰 조사를 자동 교정하고, 더빙 음성 포먼트를 52종 VRM 표정으로 바꾸는 로컬 도구입니다.",
      "Finds multi-episode lore typos and era anachronisms via Aho-Corasick while harmonizing Korean Batchim particles, paired with offline voice-to-52 VRM expression animation.",
    ),
    analogy: t(
      "사극·판타지 설정집과 한국어 맞춤법을 꿰고 있는 전속 교열 기자와, 성우 목소리만으로 인형 입모양·눈썹을 움직이는 조종사가 인터넷 없이 내 기기 안에서 일하는 것과 같습니다.",
      "Like an offline script copy-editor fluent in period lore and Korean grammar working alongside a voice-driven VRM puppeteer.",
    ),
    inToonstudio: t(
      "series-lore-consistency-linter.ts(은/는, 이/가, 으로/로 6쌍 조사 호응·시대착오 탐지), VoiceToVrmExpressionAnimator(52 블렌드셰이프), O(N) 적분 가이드 소프트 매트를 토큰 ₩0으로 검증했습니다.",
      "Verified at ₩0 token cost across series-lore-consistency-linter.ts (6 Korean particle pairs), VoiceToVrmExpressionAnimator (52 blendshapes) and O(N) guided soft matting.",
    ),
    chapters: ["on-device-inference", "sound-generation"],
    atlasIds: ["wave8-to-19-voice-vrm-lore-josa-linter"],
  },
  {
    id: "korean-choseong-jamo-bm25f-search",
    category: "ai",
    term: t("무서버 한글 초성·자모 분해 & 1자모 오타 허용 BM25F 검색", "Serverless Korean Choseong/Jamo & 1-Jamo fuzzy BM25F search"),
    definition: t(
      "유니코드 한글 음절을 초, 중, 종성 자모로 분해하고 격조사·보조사를 떼어 내어, 외부 검색 서버 없이 초성 질의와 단일 자모 오타까지 4필드 가중 BM25F로 1ms 미만에 찾는 엔진입니다.",
      "Decomposes Hangul syllables into Choseong/Jamo and strips particles to run Choseong and 1-Jamo typo-tolerant 4-field BM25F manuscript search in <1 ms with zero servers.",
    ),
    analogy: t(
      "초성 세 글자나 받침 오타가 섞인 쪽지만 건네도 대사, 인물, 연출 노트·효과음 서랍 네 칸을 순식간에 뒤져 정확한 컷 번호를 펼쳐 주는 원고실 사서와 같습니다.",
      "Like an in-browser manuscript librarian who resolves shorthand initials, inflected Korean nouns and single-key typos across 300 cuts in under a millisecond.",
    ),
    inToonstudio: t(
      "korean-jamo-bm25f-manuscript-search.ts가 어근 음운 결합 검증 기반 조사 분리, SymSpell 1-자모 삭제 역색인, 대사(3.0)·인물(2.6)·노트(1.8)·효과음(1.4) 300컷 <1ms 검색을 검증했습니다.",
      "korean-jamo-bm25f-manuscript-search.ts verified phonologically guarded Josa stripping, SymSpell 1-Jamo delete keys and <1 ms 4-field BM25F ranking across 300 cuts.",
    ),
    chapters: ["on-device-inference", "storage"],
    atlasIds: ["wave23-korean-choseong-jamo-bm25f-search"],
  },
];
