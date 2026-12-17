/**
 * 화풍 학습(LoRA)·화풍 프롬프트 표면의 ko/en 문구 사전.
 *
 * 키 없는 '기본 화풍 엔진'(로컬 SVG를 학습 모델처럼 보여 주던 경로)을 걷어 낸 뒤, LoRA 패널의 키 없는 안내는
 * 실제로 동작하는 무료 도구(바로 위 캐릭터 일관성, 시나리오 AI 코믹 디렉터의 '화풍' 참조)로 잇고, 콘티 디렉터·
 * 마스터 카드는 화풍을 "프롬프트 프리셋·트리거 워드"로만 다룬다는 사실대로 표시한다. `registerI18nLocaleEntries`로
 * ko/en 키를 등록한다(ai/studio-ai-queue-route-i18n.ts와 같은 지연 등록 패턴). 화면은 `t(key, 한국어 기본 문구)`나
 * `["키", "기본 문구"]` 문구 표로 부르므로 기본 문구는 아래 ko 값과 같아야 한다. 이 문구를 그리는 청크(키 없는
 * 안내·콘티 디렉터·마스터 카드)가 이 모듈을 side-effect import 해서 그 청크가 평가될 때 동기로 등록된다(스튜디오
 * 진입 그래프에는 들어가지 않는다). 화풍 프리셋 모듈(studio-artist-style-dna)과 마스터 파이프라인
 * (studio-webtoon-storyboard-pipeline)은 키 표만 내보내고, 그 표를 그리는 콘티 디렉터·마스터 카드가 이 모듈을 싣는다.
 *
 * 스튜디오 JSON 팩(키 수 래칫)에는 넣지 않는다(REA 7~11과 같은 이유). 자리표시는 `{이름}`이다. 키 짝·자리표시·실제
 * 참조·기본 문구 일치는 studio-lora-style-i18n.test.ts가 고정한다.
 */
import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

registerI18nLocaleEntries("ko", {
  "studio.loraStyle.keyless.status": "fal.ai 키가 없어 학습 기능이 꺼져 있어요. 키를 등록하거나, 학습 대신 참조 이미지를 쓰는 아래 도구로 가세요.",
  "studio.loraStyle.keyless.registerKey": "통합 API 키 설정에서 fal.ai 키 등록하기",
  "studio.loraStyle.keyless.routesTitle": "학습 없이 쓰는 도구",
  "studio.loraStyle.keyless.character.label": "같은 캐릭터를 다시 그리기",
  "studio.loraStyle.keyless.character.hint": "바로 위 'AI 캐릭터 일관성 생성'에서 기준 캐릭터 이미지를 고르면 그 모습을 참고해 새 장면을 그려요.",
  "studio.loraStyle.keyless.character.open": "캐릭터 일관성으로 가기",
  "studio.loraStyle.keyless.scenario.label": "내 그림체로 컷 그리기",
  "studio.loraStyle.keyless.scenario.hint": "시나리오의 AI 코믹 디렉터에서 'AI 이미지 참조 팩'에 내 그림을 '화풍' 역할로 넣으면 선·색·질감을 참고해 컷을 그려요.",
  "studio.loraStyle.keyless.scenario.open": "AI 코믹 디렉터 열기",
  "studio.loraStyle.keyless.free.available": "개인 이미지 키가 없으면 위 도구는 학습 없이 참조 이미지를 그때그때 보내는 무료 AI로 그려요. 로그인이 필요하고, 참조 이미지는 ToonStudio 서버를 거쳐 무료 이미지 AI 제공자로 전송돼요. 한국어 장면 설명은 먼저 AI 설정의 텍스트 경로(ToonStudio AI 또는 내 텍스트 키)로 영어로 옮기며, 그 번역에는 해당 텍스트 AI의 데이터 약관이 적용돼요. 하루 {count}장까지 무료이고, 한 번에 참조는 최대 {max}장(캐릭터 참조 먼저)까지 보내요.",
  "studio.loraStyle.keyless.free.unavailable": "지금은 무료 참조 이미지 경로를 쓸 수 없어요. 위 도구는 통합 AI 설정에서 개인 이미지 키를 연결하면 그 키로 그려요.",
  "studio.loraStyle.director.title": "작가 화풍 프롬프트 & 창작 지원 모드",
  "studio.loraStyle.director.engineBadge": "로컬 규칙 콘티 (모델 호출 없음)",
  "studio.loraStyle.director.trainedHint": "fal 학습 LoRA를 골라도 이 콘티는 컷 프롬프트에 그 트리거 워드만 넣어요. 프롬프트를 배경·캐릭터 생성기로 보내도 LoRA 파일은 불러오지 않으니, 학습한 LoRA로 그리려면 AI 도구 '캐릭터'의 '캐릭터·화풍 학습 (LoRA)'에서 '학습 모델로 생성'을 쓰세요.",
  "studio.loraStyle.director.primaryLabel": "주 화풍 (fal 학습 LoRA · 화풍 프롬프트 프리셋)",
  "studio.loraStyle.director.primarySelect": "주 화풍 선택",
  "studio.loraStyle.director.trainedGroup": "fal 학습 LoRA",
  "studio.loraStyle.director.presetGroup": "화풍 프롬프트 프리셋",
  "studio.loraStyle.director.secondaryLabel": "보조 화풍 (선택 · 프롬프트 가중치 7:3)",
  "studio.loraStyle.director.secondarySelect": "보조 화풍 선택",
  "studio.loraStyle.director.noSecondary": "섞지 않음 (주 화풍만)",
  "studio.loraStyle.director.summaryTitle": "화풍 프롬프트 요약:",
  "studio.loraStyle.director.summaryWeights": "프롬프트 가중치 7:3 ({label})",
  "studio.loraStyle.director.strokeTemplates": "내장 스트로크 템플릿:",
  "studio.loraStyle.director.strokeNote": "내장 스트로크 템플릿 분석: {note}",
  "studio.loraStyle.director.stylePrompt": "화풍 프롬프트 ({label}): {prompt}",
  "studio.loraStyle.preset.romanceFine": "K-로맨스 섬세 세필 프리셋",
  "studio.loraStyle.preset.actionInk": "K-액션 강렬 먹선 프리셋",
  "studio.loraStyle.preset.fantasyCel": "K-판타지 하이엔드 셀 프리셋",
  "studio.loraStyle.preset.noirHatching": "K-스릴러 느와르 해칭 프리셋",
  "studio.loraStyle.master.rightsNote": "학습·참조에 쓰는 원고의 권리는 작가가 직접 확인해 주세요. ToonStudio가 권리를 인증하지는 않아요.",
  "studio.loraStyle.master.characterToken": "캐릭터 토큰: {token}",
  "studio.loraStyle.master.datasetSummary": "학습 데이터셋 점검 예시 ({score}점 · 샷 다양성 {diversity}%) & 글로벌 플랫폼 규격",
  "studio.loraStyle.master.datasetExample": "이 점검의 점수와 캡션은 고른 샷 구성으로 만든 예시예요. 실제 원고를 분석한 결과가 아니며, 실제 학습은 fal.ai 키를 등록한 뒤 LoRA 학습 패널에서 내 원고로 해요.",
  "studio.loraStyle.master.proGuide": "[{label}] 화풍 프롬프트와 캐릭터 토큰({token})을 전 컷({cuts}컷) 프롬프트에 넣어 콘티·선화·밑색·명암 4레이어 분업과 다국어 식자 준비를 도와요. 수작업 대비 약 {minutes}분을 아끼는 것으로 어림해요.",
  "studio.loraStyle.master.poseSummary": "젠버스 포즈·캐릭터 토큰 ({pose}) & 리얼드로우 4레이어 PD 분해",
  "studio.loraStyle.datasetDefaultLabel": "작가 커스텀 화풍",
  "studio.loraStyle.datasetTip.fewSamples": "현재 학습 샘플이 {count}장이에요. 표정 클로즈업·반신·전신 원고를 4~8장 이상 모으면 작가 고유의 필압과 눈매를 학습할 자료가 넉넉해져요.",
  "studio.loraStyle.datasetTip.addFullBody": "전신(full-body) 샘플을 1장 이상 넣으면 롱샷·액션 컷에 쓸 캐릭터 등신대와 체형을 학습할 자료가 생겨요.",
  "studio.loraStyle.datasetTip.addCloseUp": "얼굴 클로즈업(close-up) 샘플을 넣으면 감정 연기 컷에 쓸 눈동자 하이라이트와 속눈썹 선화를 학습할 자료가 생겨요.",
  "studio.loraStyle.datasetTip.raiseResolution": "일부 샘플의 짧은 변이 768px보다 작아요. 고해상도 원고에서 잘라 낸 이미지를 쓰면 가는 선화 디테일이 덜 뭉개져요.",
  "studio.loraStyle.datasetTip.checklistDone": "해상도와 샷 구성 점검 항목을 모두 채웠어요. 이 점검은 이미지 크기와 샷 정보만 보며, 실제 화풍 재현은 fal 학습을 마친 뒤 생성 결과로 확인해요.",
});

registerI18nLocaleEntries("en", {
  "studio.loraStyle.keyless.status": "Training is off because there is no fal.ai key. Register a key, or use the tools below that work from reference images instead of training.",
  "studio.loraStyle.keyless.registerKey": "Register a fal.ai key in the unified API key settings",
  "studio.loraStyle.keyless.routesTitle": "Tools that work without training",
  "studio.loraStyle.keyless.character.label": "Draw the same character again",
  "studio.loraStyle.keyless.character.hint": "In 'AI character consistency' just above, pick a reference character image and it draws a new scene based on that look.",
  "studio.loraStyle.keyless.character.open": "Go to character consistency",
  "studio.loraStyle.keyless.scenario.label": "Draw cuts in my art style",
  "studio.loraStyle.keyless.scenario.hint": "In the scenario's AI comic director, add your drawings to the 'AI image reference pack' with the 'Style' role, and it draws cuts that reference their line, color and texture.",
  "studio.loraStyle.keyless.scenario.open": "Open the AI comic director",
  "studio.loraStyle.keyless.free.available": "Without a personal image key, these tools draw with a free AI that sends reference images each time instead of training. Login is required, and reference images are sent through the ToonStudio server to the free image AI provider. Korean scene descriptions are first translated into English through the text route in AI settings (ToonStudio AI or your own text key), and that text AI's data terms apply to the translation. Up to {count} images a day are free, and each request sends at most {max} references (character references first).",
  "studio.loraStyle.keyless.free.unavailable": "The free reference-image route isn't available right now. These tools draw with your personal image key once you connect one in the unified AI settings.",
  "studio.loraStyle.director.title": "Artist style prompts & creator mode",
  "studio.loraStyle.director.engineBadge": "Local rule-based storyboard (no model calls)",
  "studio.loraStyle.director.trainedHint": "Even if you pick a fal-trained LoRA, this storyboard only adds its trigger word to the cut prompts. Sending a prompt to the background or character generator does not load the LoRA file either; to draw with your trained LoRA, use the trained-model generation section of the character and style training (LoRA) panel under the AI tool's Character tool.",
  "studio.loraStyle.director.primaryLabel": "Primary style (fal-trained LoRA · style prompt presets)",
  "studio.loraStyle.director.primarySelect": "Choose the primary style",
  "studio.loraStyle.director.trainedGroup": "fal-trained LoRA",
  "studio.loraStyle.director.presetGroup": "Style prompt presets",
  "studio.loraStyle.director.secondaryLabel": "Secondary style (optional · prompt weights 7:3)",
  "studio.loraStyle.director.secondarySelect": "Choose a secondary style",
  "studio.loraStyle.director.noSecondary": "Don't mix (primary style only)",
  "studio.loraStyle.director.summaryTitle": "Style prompt summary:",
  "studio.loraStyle.director.summaryWeights": "prompt weights 7:3 ({label})",
  "studio.loraStyle.director.strokeTemplates": "Built-in stroke templates:",
  "studio.loraStyle.director.strokeNote": "Built-in stroke template analysis: {note}",
  "studio.loraStyle.director.stylePrompt": "Style prompt ({label}): {prompt}",
  "studio.loraStyle.preset.romanceFine": "K-romance fine-line preset",
  "studio.loraStyle.preset.actionInk": "K-action bold ink preset",
  "studio.loraStyle.preset.fantasyCel": "K-fantasy high-end cel preset",
  "studio.loraStyle.preset.noirHatching": "K-thriller noir hatching preset",
  "studio.loraStyle.master.rightsNote": "Please confirm the rights to any artwork you train on or reference yourself. ToonStudio does not certify those rights.",
  "studio.loraStyle.master.characterToken": "Character token: {token}",
  "studio.loraStyle.master.datasetSummary": "Training dataset check example ({score} pts · shot variety {diversity}%) & global platform specs",
  "studio.loraStyle.master.datasetExample": "The score and caption in this check are an example built from the shot mix you picked. They are not an analysis of real artwork; real training runs on your own artwork in the LoRA training panel after you register a fal.ai key.",
  "studio.loraStyle.master.proGuide": "[{label}] Adds the style prompt and the character token ({token}) to every cut prompt ({cuts} cuts) to help split storyboard, line art, flats and shading into 4 layers and to prepare multilingual lettering. This is a rough estimate of about {minutes} minutes saved compared with doing it by hand.",
  "studio.loraStyle.master.poseSummary": "Genvas pose & character token ({pose}) & RealDraw 4-layer PD breakdown",
  "studio.loraStyle.datasetDefaultLabel": "Custom artist style",
  "studio.loraStyle.datasetTip.fewSamples": "You have {count} training samples. Collecting 4 to 8 or more close-up, bust and full-body drawings gives the training enough material for your own line pressure and eye shapes.",
  "studio.loraStyle.datasetTip.addFullBody": "Adding at least one full-body sample gives the training material for the character's proportions and build in long shots and action cuts.",
  "studio.loraStyle.datasetTip.addCloseUp": "Adding a face close-up sample gives the training material for pupil highlights and eyelash line art in emotional cuts.",
  "studio.loraStyle.datasetTip.raiseResolution": "Some samples have a short side under 768px. Crops from high-resolution artwork keep fine line detail from blurring.",
  "studio.loraStyle.datasetTip.checklistDone": "All resolution and shot-mix checks are filled in. This check only looks at image size and shot info; check whether the style is actually reproduced from generated results after fal training.",
});
