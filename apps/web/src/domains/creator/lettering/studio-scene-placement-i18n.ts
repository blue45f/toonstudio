/**
 * 씬 배치 제안 패널(StudioScenePlacementSuggestionPanel)의 ko/en 문구 사전.
 *
 * 패널은 근거·감정·형상·꼬리 방향·경고를 코드로 받아 이 사전의 문구로 보여 준다. 예전에는 라벨이 한국어로
 * 박혀 있어 영어 화면에도 한국어가 그대로 보였고, 감정·형상은 "rage-shout" 같은 내부 코드가 그대로 보였다.
 * `registerI18nLocaleEntries`로 ko/en 키를 등록하고(ai/studio-free-image-layer-edit-i18n.ts와 같은 지연 등록
 * 패턴), 패널이 이 모듈을 side-effect import 해서 그 청크가 평가될 때 동기로 등록된다. ko 값은 패널 소스의
 * 한국어 기본 문구와 같아야 한다.
 *
 * ko/en 밖의 로케일은 폴백 사슬(en → ko)을 따른다. 스튜디오 JSON 팩(키 수 래칫)에는 넣지 않는다.
 * 키 짝·자리표시·실제 참조·기본 문구 일치는 studio-scene-placement-i18n.test.ts가 고정한다.
 */
import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

registerI18nLocaleEntries("ko", {
  // 패널 틀
  "studio.scenePlacement.sectionAria": "씬 배치 제안",
  "studio.scenePlacement.emptyRequests": "배치할 말풍선이나 효과음을 먼저 선택해 주세요. 컷 안 여백을 읽어 어울리는 자리를 제안해 드려요.",
  "studio.scenePlacement.heading": "컷 안 여백을 읽어 배치 후보를 골랐어요",
  "studio.scenePlacement.kind.balloon": "말풍선",
  "studio.scenePlacement.kind.sfx": "효과음",
  "studio.scenePlacement.emotion": "읽힌 감정: {emotion} (추천 형상 {shape})",
  "studio.scenePlacement.emotionReview": "근거가 약해 확인이 필요해요",
  "studio.scenePlacement.noRoom": "이 컷에는 들어갈 자리가 없어 적용 대상에서 뺐어요. 요소 크기를 줄이거나 컷을 넓혀 보세요.",
  "studio.scenePlacement.candidate": "{rank}순위 · {score}점 · ({x}, {y})",
  "studio.scenePlacement.candidateTail": "꼬리 {direction}",
  "studio.scenePlacement.previewHeading": "미리보기 — 적용될 위치",
  "studio.scenePlacement.previewTail": "꼬리 {direction}/{height}px",
  "studio.scenePlacement.preview": "미리보기",
  "studio.scenePlacement.previewOff": "미리보기 끄기",
  "studio.scenePlacement.apply": "선택한 배치 한 번에 적용",
  "studio.scenePlacement.cancel": "취소",
  // 후보 근거 (ScenePlacementReasonCode)
  "studio.scenePlacement.reason.nearSpeaker": "화자 가까이",
  "studio.scenePlacement.reason.aboveSpeaker": "화자 위쪽",
  "studio.scenePlacement.reason.clearOfFigures": "캐릭터를 가리지 않음",
  "studio.scenePlacement.reason.clearOfElements": "다른 요소와 겹치지 않음",
  "studio.scenePlacement.reason.faceOverlap": "얼굴과 겹침",
  "studio.scenePlacement.reason.figureOverlap": "캐릭터와 겹침",
  "studio.scenePlacement.reason.occupiedOverlap": "다른 요소와 겹침",
  "studio.scenePlacement.reason.obstacleOverlap": "배경 요소와 겹침",
  "studio.scenePlacement.reason.wideClearance": "주변 여유 넉넉",
  "studio.scenePlacement.reason.emotionRoom": "외침 형상에 맞는 여유",
  "studio.scenePlacement.reason.emotionCramped": "외침 형상엔 좁음",
  "studio.scenePlacement.reason.nearAction": "소리 나는 곳 가까이",
  "studio.scenePlacement.reason.panelEdge": "패널 가장자리",
  "studio.scenePlacement.reason.stablePosition": "지금 자리와 가까움",
  "studio.scenePlacement.reason.tailClamped": "꼬리가 최대 길이에 닿음",
  // 꼬리 방향 (BubbleTailDirection)
  "studio.scenePlacement.tail.bottom": "아래",
  "studio.scenePlacement.tail.top": "위",
  "studio.scenePlacement.tail.left": "왼쪽",
  "studio.scenePlacement.tail.right": "오른쪽",
  // 대사 감정 (SpeechEmotionKind)
  "studio.scenePlacement.emotionKind.rageShout": "분노·외침",
  "studio.scenePlacement.emotionKind.shockGasp": "놀람",
  "studio.scenePlacement.emotionKind.whisperSecret": "속삭임",
  "studio.scenePlacement.emotionKind.thoughtMonologue": "속마음",
  "studio.scenePlacement.emotionKind.romanceBlush": "설렘",
  "studio.scenePlacement.emotionKind.neutralCalm": "평온",
  // 말풍선 형상 (BubbleShapePreset)
  "studio.scenePlacement.shape.shoutSpiky": "가시 외침",
  "studio.scenePlacement.shape.wobblyDistress": "떨리는 테두리",
  "studio.scenePlacement.shape.whisperDashed": "점선",
  "studio.scenePlacement.shape.cloudThought": "생각 구름",
  "studio.scenePlacement.shape.softBlush": "부드러운 테두리",
  "studio.scenePlacement.shape.standardOval": "기본 타원",
  // 경고 (ScenePlacementWarning)
  "studio.scenePlacement.warning.speakerNotFound": "화자({id})를 컷에서 찾지 못해 여백만 보고 골랐어요. 화자가 맞는지 확인해 주세요.",
  "studio.scenePlacement.warning.anchorNotFound": "효과음 대상({id})을 컷에서 찾지 못해 여백만 보고 골랐어요. 대상이 맞는지 확인해 주세요.",
  "studio.scenePlacement.warning.emotionMismatch": "지정한 감정({requested})과 대사에서 읽은 감정({detected})이 달라요. 맞는 쪽을 골라 주세요.",
  "studio.scenePlacement.warning.shapeMismatch": "지정한 형상({requested})과 추천 형상({recommended})이 달라요. 맞는 쪽을 골라 주세요.",
});

registerI18nLocaleEntries("en", {
  // 패널 틀
  "studio.scenePlacement.sectionAria": "Scene placement suggestions",
  "studio.scenePlacement.emptyRequests": "Select a speech bubble or sound effect to place first. It reads the free space in the panel and suggests spots that fit.",
  "studio.scenePlacement.heading": "Placement candidates picked from the free space in the panel",
  "studio.scenePlacement.kind.balloon": "Speech bubble",
  "studio.scenePlacement.kind.sfx": "Sound effect",
  "studio.scenePlacement.emotion": "Detected mood: {emotion} (suggested shape: {shape})",
  "studio.scenePlacement.emotionReview": "the evidence is weak, so please check it",
  "studio.scenePlacement.noRoom": "There's no room in this panel, so it was left out. Make the element smaller or the panel larger.",
  "studio.scenePlacement.candidate": "#{rank} · {score} pts · ({x}, {y})",
  "studio.scenePlacement.candidateTail": "tail {direction}",
  "studio.scenePlacement.previewHeading": "Preview — where each will go",
  "studio.scenePlacement.previewTail": "tail {direction}/{height}px",
  "studio.scenePlacement.preview": "Preview",
  "studio.scenePlacement.previewOff": "Hide preview",
  "studio.scenePlacement.apply": "Apply selected placements",
  "studio.scenePlacement.cancel": "Cancel",
  // 후보 근거 (ScenePlacementReasonCode)
  "studio.scenePlacement.reason.nearSpeaker": "Near the speaker",
  "studio.scenePlacement.reason.aboveSpeaker": "Above the speaker",
  "studio.scenePlacement.reason.clearOfFigures": "Doesn't cover characters",
  "studio.scenePlacement.reason.clearOfElements": "Doesn't overlap other elements",
  "studio.scenePlacement.reason.faceOverlap": "Overlaps a face",
  "studio.scenePlacement.reason.figureOverlap": "Overlaps a character",
  "studio.scenePlacement.reason.occupiedOverlap": "Overlaps another element",
  "studio.scenePlacement.reason.obstacleOverlap": "Overlaps a background element",
  "studio.scenePlacement.reason.wideClearance": "Plenty of room around it",
  "studio.scenePlacement.reason.emotionRoom": "Enough room for a shout shape",
  "studio.scenePlacement.reason.emotionCramped": "Tight for a shout shape",
  "studio.scenePlacement.reason.nearAction": "Near where the sound comes from",
  "studio.scenePlacement.reason.panelEdge": "Panel edge",
  "studio.scenePlacement.reason.stablePosition": "Close to where it is now",
  "studio.scenePlacement.reason.tailClamped": "Tail at its maximum length",
  // 꼬리 방향 (BubbleTailDirection)
  "studio.scenePlacement.tail.bottom": "down",
  "studio.scenePlacement.tail.top": "up",
  "studio.scenePlacement.tail.left": "left",
  "studio.scenePlacement.tail.right": "right",
  // 대사 감정 (SpeechEmotionKind)
  "studio.scenePlacement.emotionKind.rageShout": "Anger or shouting",
  "studio.scenePlacement.emotionKind.shockGasp": "Shock",
  "studio.scenePlacement.emotionKind.whisperSecret": "Whisper",
  "studio.scenePlacement.emotionKind.thoughtMonologue": "Inner thought",
  "studio.scenePlacement.emotionKind.romanceBlush": "Flutter",
  "studio.scenePlacement.emotionKind.neutralCalm": "Calm",
  // 말풍선 형상 (BubbleShapePreset)
  "studio.scenePlacement.shape.shoutSpiky": "Spiky shout",
  "studio.scenePlacement.shape.wobblyDistress": "Wobbly outline",
  "studio.scenePlacement.shape.whisperDashed": "Dashed",
  "studio.scenePlacement.shape.cloudThought": "Thought cloud",
  "studio.scenePlacement.shape.softBlush": "Soft outline",
  "studio.scenePlacement.shape.standardOval": "Standard oval",
  // 경고 (ScenePlacementWarning)
  "studio.scenePlacement.warning.speakerNotFound": "Couldn't find the speaker ({id}) in the panel, so these spots only use free space. Check that the speaker is right.",
  "studio.scenePlacement.warning.anchorNotFound": "Couldn't find the sound source ({id}) in the panel, so these spots only use free space. Check that the source is right.",
  "studio.scenePlacement.warning.emotionMismatch": "The mood you set ({requested}) differs from the one read from the line ({detected}). Pick the one that fits.",
  "studio.scenePlacement.warning.shapeMismatch": "The shape you set ({requested}) differs from the suggested shape ({recommended}). Pick the one that fits.",
});
