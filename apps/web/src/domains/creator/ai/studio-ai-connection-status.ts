/**
 * AI 패널 연결 상태 — 전수 판정 정본 (E1/E2, 2026-10-22).
 *
 * 문제: AI 패널마다 실행 연결이 다르다(사용자 키로 실제 호출 / 기기·브라우저
 * 로컬 실행 / 외부 제공자 연결 전 / 생성 없이 편집·조회만)인데 화면에서
 * 구분할 수 없어, 눌러도 실행되지 않는 패널이 실데이터·실행처럼 보였다.
 *
 * 이 모듈이 단일 기준이다.
 * - `StudioAiConnectionStatusKind`: 화면 배지가 쓰는 5가지 상태.
 * - `STUDIO_AI_PANEL_CONNECTION_REGISTRY`: 사용자 대면 AI 패널 전수의 판정표.
 *   `execution`에는 판정 근거(실제 실행 함수·클라이언트·호스트)를 적는다.
 *   새 AI 패널을 만들면 여기에 먼저 등록하고 배지를 단다.
 *
 * 유료 제공자 실연결(E3)은 이 모듈의 범위가 아니다 — 연결 전인 표면은
 * `not-connected`로 정직하게 표기하고 로컬 폴백만 동작시킨다.
 */

export type StudioAiConnectionStatusKind =
  /** 제공자(BYOK·서버·외부 런타임)가 연결돼 지금 실행할 수 있다. */
  | "provider-ready"
  /** 제공자 실행 경로·호스트는 있으나 키/로그인/런타임이 없어 지금은 실행되지 않는다. */
  | "provider-unconfigured"
  /** 제공자 없이 기기·브라우저 안에서 바로 실행된다(ONNX·결정적 로컬 알고리즘). */
  | "local"
  /** 외부 제공자 계약만 있고 실연결이 없다. 로컬 폴백이 있으면 그쪽만 동작한다. */
  | "not-connected"
  /** 생성을 실행하지 않는 편집·조회·기록 전용 표면. */
  | "editor-only";

export interface StudioAiConnectionStatusMeta {
  readonly kind: StudioAiConnectionStatusKind;
  readonly labelKo: string;
  readonly labelEn: string;
  /** 실행되지 않는 경우 그 사유, 동작하는 경우 실행 위치를 한 줄로. */
  readonly detailKo: string;
  readonly detailEn: string;
}

export const STUDIO_AI_CONNECTION_STATUS_META: Readonly<
  Record<StudioAiConnectionStatusKind, StudioAiConnectionStatusMeta>
> = Object.freeze({
  "provider-ready": Object.freeze({
    kind: "provider-ready",
    labelKo: "실행 가능 · AI 연결됨",
    labelEn: "Ready · AI connected",
    detailKo: "연결된 AI 제공자로 지금 실행돼요.",
    detailEn: "Runs now on the AI service you connected.",
  }),
  "provider-unconfigured": Object.freeze({
    kind: "provider-unconfigured",
    labelKo: "연결 필요 · 아직 실행 안 됨",
    labelEn: "Not connected yet",
    detailKo: "통합 AI 설정에서 키·모델(또는 로그인/런타임)을 연결하면 실행돼요. 지금 눌러도 생성되지 않아요.",
    detailEn: "Add a key and a model in AI settings (or sign in) to run this. Pressing it now makes nothing.",
  }),
  local: Object.freeze({
    kind: "local",
    labelKo: "로컬 실행 · 바로 동작",
    labelEn: "Runs on this device",
    detailKo: "외부 AI를 부르지 않고 이 기기·브라우저 안에서 실행돼요.",
    detailEn: "Runs in this browser without calling an outside AI.",
  }),
  "not-connected": Object.freeze({
    kind: "not-connected",
    labelKo: "연결 전 · 외부 AI 미연결",
    labelEn: "Outside AI not connected",
    detailKo: "외부 AI 제공자가 아직 연결되지 않았어요. 아래 로컬 폴백만 동작해요.",
    detailEn: "No outside AI service is connected yet. Only the on-device option below works.",
  }),
  "editor-only": Object.freeze({
    kind: "editor-only",
    labelKo: "편집 전용 · 생성 실행 없음",
    labelEn: "Editing only",
    detailKo: "자료를 편집·조회하는 표면이에요. 여기서 AI 생성이 실행되지는 않아요.",
    detailEn: "You can view and edit here. Nothing is made with AI.",
  }),
});

export function studioAiConnectionKindForConfigured(
  configured: boolean,
): StudioAiConnectionStatusKind {
  return configured ? "provider-ready" : "provider-unconfigured";
}

/** 패널의 정적(기본) 연결 형태 — 런타임 `configured`와 조합하기 전의 분류. */
export type StudioAiPanelConnectionBase =
  | "provider"
  | "local"
  | "local-and-optional-provider"
  | "not-connected-with-local-fallback"
  | "editor-only"
  | "shell";

export interface StudioAiPanelConnectionEntry {
  readonly id: string;
  /** 화면에 보이는 패널/표면 이름. */
  readonly surfaceKo: string;
  readonly component: string;
  readonly base: StudioAiPanelConnectionBase;
  /** 판정 근거 — 어떤 실행 함수·클라이언트·호스트와 연결됐는지. */
  readonly execution: string;
  readonly fallbackKo?: string;
}

const E = (
  id: string,
  surfaceKo: string,
  component: string,
  base: StudioAiPanelConnectionBase,
  execution: string,
  fallbackKo?: string,
): StudioAiPanelConnectionEntry =>
  Object.freeze({ id, surfaceKo, component, base, execution, fallbackKo });

/**
 * 전수 판정표 (2026-10-22 코드 실측).
 * `provider`인 패널은 런타임에 configured 여부에 따라 provider-ready /
 * provider-unconfigured 배지로 갈린다 — 실행 버튼도 같은 조건으로 잠긴다.
 */
export const STUDIO_AI_PANEL_CONNECTION_REGISTRY: readonly StudioAiPanelConnectionEntry[] =
  Object.freeze([
    E("comic-image", "만화 이미지·자동 톤", "StudioComicImageTools", "provider",
      "승인된 이미지 연결에서 generateBackgroundImage 또는 generateImageWithRoleReferences 실행"),
    E("comic-layout", "컷 구성·포즈", "ComicGuideEditor", "local", "기기 내 스케치와 포즈를 PNG로 저장"),
    E("comic-paint", "콜라주·수동 톤·문자", "ComicPaintEditor", "local", "기기 내 Canvas에서 합성"),
    E("comic-media", "영역 수정·레이어 분리·영상", "ComicMedia", "provider", "개인 Fal 연결에서 createCreativeJobManager 실행"),
    E("colorize", "AI 자동 채색", "StudioAiColorizePanel", "provider",
      "호스트 StudioCuttoonEditorHost.executeAiColorize → studio-ai-client.colorizeLineArt (사용자 이미지 API, BYOK). configured=false면 입력·버튼 비활성 + AiRecoveryNotice(not_configured)"),
    E("onnx-colorize", "기기 채색 (Tag2Pix)", "StudioOnnxColorizePanel", "local",
      "studio-onnx-colorize.colorizeLineArtOnDeviceWithLayers: onnxruntime-web 기기 추론. 실행 버튼에서 동적 import. 가중치는 이용 조건 때문에 앱에 없어, 직접 준비한 가중치를 등록했을 때만 화면에 보임"),
    E("auto-color-hints", "자동 채색 힌트", "StudioAutoColorHintsPanel", "local",
      "studio-auto-color-hints.planStudioAutoColorHints + advanced-fill 적용 브리지: 로컬 영역 계획/채우기. '계획 전용' 칩 병행 표기"),
    E("colorize-mask", "힌트 채색 마스크 (Colorize Mask)", "StudioColorizeMaskPanel", "local",
      "순수 컨트롤 패널: 굽기는 상위 호스트가 studio-colorize-mask.applyStudioColorizeMask(로컬 전파)로 실행"),
    E("color-hint-studio", "AI 채색 힌트 스튜디오", "ai-assist/AiColorHintStudio", "local",
      "ai-assist/ai-color-hint-engine 로컬 엔진. AiAssistDock 부제에 '전부 무료·기기 동작' 명시"),
    E("background", "AI 배경 생성", "StudioAiBackgroundPanel", "provider",
      "프레젠테이션 전용: 실행은 부모(StudioPage)가 studio-ai-client 이미지 생성으로 수행. configured=false면 생성 버튼 비활성 + not_configured 고지"),
    E("character-consistency", "AI 캐릭터 일관성 생성", "StudioAiCharacterConsistencyPanel", "provider",
      "프레젠테이션 전용: 부모가 studio-ai-client.generateConsistentCharacterImage(참고 이미지+프롬프트) 호출. 개인 이미지 키가 없으면 서버 무료 참조 생성(useStudioServerFreeImageStatus의 configured·references.configured, 로그인·하루 무료 장수, 기준 이미지가 서버를 거쳐 전송)으로 그림. 둘 다 없거나 hasReference가 없으면 비활성. '웹툰 일관성 프롬프트 가드'는 고른 항목의 요청 문구를 상황 설명 끝에 덧붙일 뿐 얼굴·의상 유지를 보장하지 않고 점수도 매기지 않음. LoRA 패널의 키 없는 안내가 이 자리로 스크롤하고 키보드 포커스를 패널 제목으로 옮겨 연결(REA 12)"),
    E("composition-suggestion", "장면 구성 제안 (콘티→그림 보조)", "StudioAiCompositionPanel", "provider",
      "자기완결 패널이 studio-ai-client.suggestSceneComposition을 직접 호출. configured=false면 실행 버튼 비활성 + not_configured 고지. 그림 생성은 하지 않는 텍스트 제안임을 하단에 명시"),
    E("dialogue-suggest", "대사 제안", "StudioDialogueSuggestPanel", "provider",
      "호스트가 studio-ai-client.suggestDialogueLines 호출. configured=false면 비활성 + not_configured 고지"),
    E("palette-suggest", "색상 팔레트 추천", "StudioPaletteSuggestPanel", "provider",
      "호스트가 studio-ai-client.suggestColorPalette 호출. configured=false면 비활성 + not_configured 고지"),
    E("dialogue-translate", "대사 번역·식자 보조", "StudioDialogueTranslatePanel", "provider",
      "호스트가 studio-ai-client 번역(BYOK) 호출. configured=false면 비활성 + not_configured 고지"),
    E("easy-comic-translation", "쉬운 웹툰 대사 번역", "EasyComicDialogueTranslator", "provider",
      "버튼을 누르면 easy-comic-dialogue-translation이 completeStudioServerText(translation)를 호출. 내 키·무료 서버 AI 순서로 쓰고, 로그인 전·한도 소진·읽을 수 없는 답이면 대사를 바꾸지 않고 이유를 보여 줌"),
    E("conti-translation", "콘티 대사 번역", "StudioContiDialogueTranslator", "provider",
      "버튼을 누르면 use-conti-translation이 easy-comic-dialogue-translation을 40줄씩 불러 completeStudioServerText(translation)를 호출. 번역문은 컷 아래와 콘티 연출표에만 보이고 대본은 바꾸지 않음. 받지 못한 줄은 비워 두고 이유를 보여 줌"),
    E("anime-style", "애니풍 변환", "StudioOnnxAnimeStylePanel", "local-and-optional-provider",
      "기기 경로: studio-onnx-anime-style.convertToAnimeStyleOnDevice(AnimeGANv2 ONNX, 로컬). 클라우드 경로: studio-ai-client.convertImageToAnimeStyle(BYOK), cloudConfigured=false면 그 버튼만 비활성"),
    E("shading-assist", "자동 명암(평면·실루엣·AI 입체)", "shading/StudioShadingAssistWiredPanel", "local",
      "평면·실루엣은 결정적 JS(studio-shading-assist), AI 입체는 기기 안 Depth Anything V2 Small q4f16(onnx-depth, WASM 전용 워커). 결과는 그림자·빛 레이어 또는 원본 백업과 함께 합성. 서버 전송 없음. 선화 참조 레이어가 있으면 선으로 부위를 나눔(결정적 JS, 깊이 입력은 대상 레이어만)"),
    E("layer-free-edit", "그림 레이어 AI 지우기·채우기·넓히기", "StudioFreeImageLayerEditDialog", "local-and-optional-provider",
      "기기 경로: studio-free-image-layer-edit.eraseStudioFreeLayerOnDevice(내용 인식 채우기, 전송 없음, 기본). AI 경로: 같은 모듈이 runStudioFreeImageMaskEdit로 서버 무료 이미지 AI(FLUX.2 klein 참조 편집, 로그인·하루 장수)에 한 번 보냄. 로그인 전이거나 상태 응답의 references가 없거나 장수를 다 쓰면 AI 버튼만 잠김"),
    E("motion-webtoon-transcription", "모션 웹툰 오디오 자막 만들기", "motion-webtoon/on-device-asr/MotionWebtoonOnDeviceTranscription", "local-and-optional-provider",
      "기기 경로: Whisper base q8(onnx-community 변환본, 모델 파일 7개 79,664,191 B, 전용 워커의 ONNX Runtime Web WASM, 오디오 전송 없음, 키 불필요, 기본). Groq BYOK 경로: 통합 AI 설정에 본인 Groq 키가 있으면 접힌 선택 블록에서 브라우저가 api.groq.com/openai/v1/audio/transcriptions를 직접 부름(운영 CSP가 그 주소 하나만 허용, GROQ_TRANSCRIPTION_UI_ALLOWED=true)"),
    E("stroke-proposal", "스마트 획 보정 제안", "StudioStrokeProposalReviewPanel / StudioConnectedStrokeProposalPanel", "local",
      "studio-stroke-proposal 로컬 선 보정 알고리즘. 패널 문구로 '생성형 AI가 아닌 기기 내 알고리즘'을 이미 명시"),
    E("stroke-studio", "AI 획 보조 스튜디오", "ai-assist/AiStrokeStudio", "local",
      "ai-assist/ai-stroke-assist 로컬 보조"),
    E("perspective-studio", "AI 원근 스튜디오", "ai-assist/AiPerspectiveStudio", "local",
      "ai-assist/ai-perspective-grid 로컬 그리드 생성"),
    E("balloon-studio", "AI 말풍선 스튜디오", "ai-assist/AiBalloonStudio", "local",
      "ai-assist/ai-balloon-placement + 로컬 폰트: 로컬 배치"),
    E("light-guide", "빛 가이드", "ai-assist/AiLightGuidePanel", "local",
      "ai-color-hint-engine 기반 로컬 가이드 표시 (채색 힌트 스튜디오 하위)"),
    E("3d-generation", "AI 3D 생성", "StudioAi3dGenerationPanel", "provider",
      "studio-3d-generation-client.Studio3dGenerationHttpClient 잡 제출/조회. StudioAdvancedAiTools가 Hyper3D/Rodin 개인 키+로그인이 없으면 client=null로 패널 대신 not_configured/login_required 고지를 렌더"),
    E("lora-training", "캐릭터·화풍 학습 (LoRA)", "StudioAiLoraTrainingPanel", "provider",
      "studio-lora-fal.submitStudioLoraTraining/generateStudioLoraImage (fal.ai BYOK, 생성은 https 모델 파일 주소만 유료 제출). isStudioFalConfigured=false면 학습·생성 전체 비활성 + StudioAiLoraKeylessRoutes가 키 등록 링크와 학습 없는 참조 도구(캐릭터 일관성, 시나리오 AI 코믹 디렉터의 '화풍' 참조)를 안내하고 서버 무료 참조 경로의 로그인·하루 장수·참조 장수 제한을 밝힘(프리셋은 모델 학습이 아니라는 안내도 같은 상자). 키가 없으면 학습 기록 목록은 그리지 않음. 예전 키 없는 '기본 화풍 엔진'(로컬 SVG) 기록은 로드·렌더 때 고쳐 쓰지 않고 isLegacyLocalStudioLoraJob이 이전 로컬 프리셋으로 분류해 공급자 조회·취소·복구와 학습 모델 선택에서 제외함. fal 키가 있으면 현재 계정 원장의 것만 StudioLoraJobList가 읽기 전용 '이전 프리셋 기록' 카드로 보이고, 계정 범위 이전의 전역 원장 기록은 보이지도 가져오지도 않음. 이전 프리셋 기록을 세거나 지우는 화면은 키가 있든 없든 없음(REA 12 키 없는 안내)",
      "키가 없으면 참조 이미지 방식(캐릭터 일관성 패널·AI 코믹 디렉터 참조 팩)이 폴백"),
    E("photo-character", "사진→캐릭터 마법사", "canon/StudioPhotoCharacterWizard", "provider",
      "studio-ai-client.generateConsistentCharacterImage(BYOK). configured=false면 생성 단계 고지 + 원본 사진을 참조로 보관하는 폴백",
      "키가 없으면 원본 사진을 캐릭터 참조로 그대로 보관"),
    E("creative-director", "AI 크리에이티브 디렉터", "AiCreativeDirectorPanel", "provider",
      "studio-server-ai-client(서버 무료 AI) 또는 개인 무료 키. DirectorStatusBadge로 server/personal/unavailable을 이미 표기하고, 불가 시 예시를 지어내지 않고 도구 안내로 폴백"),
    E("comic-director", "AI 코믹 디렉터", "StudioAiComicDirectorPanel", "provider",
      "studio-ai-comic-director-api 세션/잡 API + studio-ai-client 생성 경로. 세션 서버 연결이 실행 전제. 개인 이미지 키가 없으면 studio-scenario-image-generation이 서버 무료 참조 생성으로 컷을 그리며 참조 팩의 역할 참조(캐릭터 먼저, 그다음 '화풍' 등)를 서버 한도(maxReferences)까지 보냄. LoRA 패널의 키 없는 '내 그림체로 컷 그리기' 안내가 이 경로로 연결(REA 12)"),
    E("personal-runtime", "개인/클라우드 추론 런타임", "PersonalRuntimeWorkspace", "provider",
      "personal-inference-client가 사용자가 등록한 Creator Runtime(baseUrl+토큰)에 fetch. capabilities.engines[mode].configured로 '런타임 연결됨/연결 필요'를 이미 표기"),
    E("super-suite", "AI 슈퍼 스위트 (화풍·연출 레시피)", "StudioAiSuperSuiteModal", "local-and-optional-provider",
      "말풍선 매처·프롬프트 다듬기·명암·콘티는 로컬 규칙(studio-ai-emotion-bubble-matcher, prompt-enhancer, shading-assist, storyboard-director). 마스터 카드의 AI 실행 단추와 콘티 대사 번역만 서버 AI를 부름. 런치패드에 '로컬 초안 작성 가능' 표기. 콘티 디렉터 배지는 '로컬 규칙 콘티 (모델 호출 없음)'이고 화풍은 fal 학습 LoRA 트리거·화풍 프롬프트 프리셋을 프롬프트로만 반영. fal 학습 LoRA를 고르면 트리거 워드만 넣고 LoRA 파일은 불러오지 않는다는 안내와 LoRA 패널 '학습 모델로 생성' 위치를 보임. 마스터 카드의 프로덕션 감수는 AI 결과가 없으면 '기본 템플릿 (AI 결과 아님)'으로 표기하고 모델 이름·연속성 점수를 보이지 않음. 제복/문장·날씨 탭과 연출 코칭 띠(컷 테두리·파지법)도 기본 템플릿이면 '점검 목록 (기본 템플릿 · 점수 없음)'으로 보이고 점수는 AI 감수 결과에만 붙임. 실시간 감수를 눌렀는데 기본 템플릿이 돌아오면 role=status 알림으로 연결 확인과 다시 실행을 안내(REA 12)"),
    E("episode-production", "회차 제작 게이트웨이/모달", "StudioAiEpisodeProductionModal", "local",
      "studio-ai-episode-production-director가 '모델을 호출하지 않는 결정적 preflight 계약'임을 모듈 문서가 명시. 실제 이미지 생성은 별도 제공자 패널 몫"),
    E("toon-automation", "툰 자동화 워크스페이스/제작 보드", "StudioToonAutomationWorkspace / StudioToonProductionBoard", "editor-only",
      "studio-toon-automation 문서 편집 + studio-scenario-candidate-workflow 로컬 후보 흐름. 음성 제공자(gemini/elevenlabs 등)는 문서 설정값일 뿐 이 화면에서 제공자를 호출하지 않음"),
    E("assist-hub", "AI 어시스트 허브 (셸)", "StudioAiAssistHub", "shell",
      "실행 셸: 상단 연결 스트립(connectionLabel/connectionOk)과 studio-ai-execution-preflight가 하위 도구별 configured 상태를 이미 표기. 실제 실행은 각 도구 패널 항목 참조"),
    E("production-launchpad", "제작 흐름 런치패드", "StudioAiProductionLaunchpad", "shell",
      "실행 셸: 카드마다 textConfigured/imageConfigured에서 파생한 상태 문구('텍스트 AI 연결 필요' 등)를 표기"),
    E("advanced-tools", "고급 공동 창작·3D (셸)", "StudioAdvancedAiTools", "shell",
      "획 제안(로컬)과 3D 생성(제공자)을 탭으로 묶은 셸: 상태는 각 하위 항목 참조"),
    E("tool-popover", "AI 도구 팝오버 (셸)", "StudioAiToolPopoverBody", "shell",
      "isStudioAiConfigured로 하위 도구를 디스패치하는 컨테이너: 상태는 각 도구 패널 항목 참조"),
    E("assist-dock", "AI 드로잉 어시스턴트 독 (셸)", "ai-assist/AiAssistDock", "shell",
      "로컬 ai-assist 스튜디오들의 컨테이너: 부제에 '전부 무료로 동작' 명시"),
    E("provenance", "비공개 AI 작업 이력", "StudioAiProvenancePanel", "editor-only",
      "studio-ai-provenance 기록 조회·삭제 전용. 생성 실행 없음"),
    E("image-reference-pack", "AI 이미지 참조 팩 편집기", "StudioAiImageReferencePackEditor", "editor-only",
      "참조 이미지 역할 편집 전용: 모듈 문서가 '제공자 업로드는 통합 레이어 몫'임을 명시. 생성 실행 없음"),
    E("character-canon", "캐릭터 캐논 관리", "canon/StudioCharacterCanonManager 등", "editor-only",
      "useStudioCharacterCanon 로컬 라이브러리(IDB) 편집·선택. 생성은 사진→캐릭터 마법사 항목 참조"),
    E("composition-brief", "구도 → AI 이미지 생성 브리프", "StudioCompositionGenerationBriefPanel", "not-connected-with-local-fallback",
      "studio-composition-generation-brief.buildCompositionGenerationBrief(결정적 로컬 조립)까지만. 생성 잡을 호출하는 제공자 코드가 없음: onRequestGeneration 주입이 없으면 '연결 전' 표기 (E2). 3D 데생 인형 포저가 마운트(scene-3d/StudioMannequinPoserPanel.tsx, 2026-12-01 확인)하지만 onRequestGeneration을 넘기지 않아 생성 연결은 없음. 패널 자체의 상태 표기·폴백은 테스트로 검증됨",
      "브리프 복사(외부 도구·협업 전달) + 캡처 그대로 컷 삽입(onInsertCaptureFallback)"),
    E("story-seed", "스토리 씨앗 빌더", "planning/StudioStorySeedBuilder", "not-connected-with-local-fallback",
      "기본 제공자는 planning/studio-story-seed.localStorySeedProvider(결정적 로컬). StorySeedProvider 계약(kind:'ai')을 구현한 외부 제공자는 레포에 없음, 외부 AI는 연결 전 (E2)",
      "로컬 결정적 제안이 기본값으로 실제 동작: 장르 키트 조합, 같은 입력=같은 초안, 실패 시에도 '기본 제안으로 만들기' 폴백 버튼 제공"),
  ]);

export function studioAiPanelConnectionEntry(
  id: string,
): StudioAiPanelConnectionEntry | undefined {
  return STUDIO_AI_PANEL_CONNECTION_REGISTRY.find((entry) => entry.id === id);
}
