/**
 * 캐릭터 플랫폼 포즈 v3 패널(끝 관절·이동 축·좌우 반전·롤 보정)과 헤어 패널(가닥 모양과 위치)의
 * ko/en 문구 사전.
 *
 * 두 패널은 `t(key, 한국어 기본 문구)`로 문구를 부르지만 키가 어느 사전에도 없어서, 영어를 비롯한 한국어 밖의 화면에도
 * 한국어 기본 문구가 그대로 보였다. `registerI18nLocaleEntries`로 ko/en 키를 등록하고(ai/studio-free-image-layer-edit-i18n.ts와
 * 같은 지연 등록 패턴), 두 패널이 이 모듈을 side-effect import 해서 그 청크가 평가될 때 동기로 등록된다. ko 값은 소스의
 * 한국어 기본 문구와 같아야 하고, 동적 키는 끝 관절(CHARACTER_POSE_EFFECTOR_BONES·LABELS)과 이동 축(offset0~2)마다 등록한다.
 * 같은 네임스페이스의 나머지 키(studio.character.poseV3.title 등)는 스튜디오 JSON 팩(character)이 맡는다.
 *
 * ko/en 밖의 로케일은 폴백 사슬(en → ko)을 따른다. 스튜디오 JSON 팩(키 수 래칫)에는 넣지 않는다.
 * 키 짝·자리표시·실제 참조·기본 문구 일치는 character-platform-i18n.test.ts가 고정한다.
 */
import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

registerI18nLocaleEntries("ko", {
  // 포즈 v3 (pose-v3/CharacterPoseV3Panel) · 끝 관절은 LABELS, 이동 축은 0~2 항목마다
  "studio.character.poseV3.leftHand": "왼손",
  "studio.character.poseV3.rightHand": "오른손",
  "studio.character.poseV3.leftFoot": "왼발",
  "studio.character.poseV3.rightFoot": "오른발",
  "studio.character.poseV3.offset0": "좌우 이동",
  "studio.character.poseV3.offset1": "높이 이동",
  "studio.character.poseV3.offset2": "앞뒤 이동",
  "studio.character.poseV3.mirrorPose": "Alt+클릭 좌우 반전",
  "studio.character.poseV3.shaperFixVector": "자연스러운 관절 비틀림 자동 보정",
  "studio.character.poseV3.cycleFixVector": "AI 관절 롤 보정 축 순환 (+90°)",
  // 헤어 (ui/CharacterGroomPanel)
  "studio.character.groom.lockGroup": "가닥 모양",
  "studio.character.groom.lockHint": "정면에서 보이는 방향이에요. 모양을 누르면 고른 가닥만 바꿔서 미리 봐요.",
  "studio.character.groom.lockLeft": "왼쪽",
  "studio.character.groom.lockRight": "오른쪽",
  "studio.character.groom.lockFringe": "앞머리",
  "studio.character.groom.lockCrown": "정수리",
  "studio.character.groom.lockBack": "뒷머리",
  "studio.character.groom.lockAdjust": "가닥 빠른 조절",
  "studio.character.groom.lockLength": "길이 +0.2",
  "studio.character.groom.lockShorten": "길이 -0.2",
  "studio.character.groom.lockCurl": "말림 +5%",
  "studio.character.groom.lockUncurl": "말림 -5%",
  "studio.character.groom.lockWidth": "폭 +1cm",
  "studio.character.groom.lockNarrow": "폭 -1cm",
  "studio.character.groom.lockWidthCm": "가닥 폭 (cm)",
  "studio.character.groom.lockRootDegrees": "뿌리 회전 (°)",
  "studio.character.groom.lockRotateBack": "뿌리 회전 -5°",
  "studio.character.groom.lockRotateForward": "뿌리 회전 +5°",
  "studio.character.groom.lockRearHint": "캐릭터를 옆이나 뒤로 돌려 뒷머리를 확인해 보세요.",
  "studio.character.groom.lockFocus": "제어점 좌표",
  "studio.character.groom.lockRedo": "다시 실행",
  "studio.character.groom.previewControl": "미리보기에서 조절할 값",
});

registerI18nLocaleEntries("en", {
  // 포즈 v3 (pose-v3/CharacterPoseV3Panel) · 끝 관절은 LABELS, 이동 축은 0~2 항목마다
  "studio.character.poseV3.leftHand": "Left hand",
  "studio.character.poseV3.rightHand": "Right hand",
  "studio.character.poseV3.leftFoot": "Left foot",
  "studio.character.poseV3.rightFoot": "Right foot",
  "studio.character.poseV3.offset0": "Move left/right",
  "studio.character.poseV3.offset1": "Move up/down",
  "studio.character.poseV3.offset2": "Move forward/back",
  "studio.character.poseV3.mirrorPose": "Mirror left and right (Alt+click)",
  "studio.character.poseV3.shaperFixVector": "Natural joint twist auto-correction",
  "studio.character.poseV3.cycleFixVector": "Cycle the AI joint roll correction axis (+90°)",
  // 헤어 (ui/CharacterGroomPanel)
  "studio.character.groom.lockGroup": "Strand shape",
  "studio.character.groom.lockHint": "Choose a shape to preview it on this strand. Left and right follow the front view.",
  "studio.character.groom.lockLeft": "Left",
  "studio.character.groom.lockRight": "Right",
  "studio.character.groom.lockFringe": "Bangs",
  "studio.character.groom.lockCrown": "Crown",
  "studio.character.groom.lockBack": "Back",
  "studio.character.groom.lockAdjust": "Quick strand adjustments",
  "studio.character.groom.lockLength": "Length +0.2",
  "studio.character.groom.lockShorten": "Length -0.2",
  "studio.character.groom.lockCurl": "Curl +5%",
  "studio.character.groom.lockUncurl": "Curl -5%",
  "studio.character.groom.lockWidth": "Width +1 cm",
  "studio.character.groom.lockNarrow": "Width -1 cm",
  "studio.character.groom.lockWidthCm": "Strand width (cm)",
  "studio.character.groom.lockRootDegrees": "Root rotation (°)",
  "studio.character.groom.lockRotateBack": "Root rotation -5°",
  "studio.character.groom.lockRotateForward": "Root rotation +5°",
  "studio.character.groom.lockRearHint": "Turn the character to the side or back to check the strand.",
  "studio.character.groom.lockFocus": "Control point coordinates",
  "studio.character.groom.lockRedo": "Redo",
  "studio.character.groom.previewControl": "Adjust in preview",
});
