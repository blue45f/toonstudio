/**
 * 캐릭터 플랫폼 포즈 v3 패널(끝 관절·이동 축·좌우 반전·롤 보정)과 헤어 패널(SHAPER 하이브리드 스플라인·두피 UV 구역)의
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
  "studio.character.poseV3.shaperFixVector": "SHAPER BoneAI 롤 보정 · 50% Slerp 트위스트",
  "studio.character.poseV3.cycleFixVector": "AI 관절 롤 보정 축 순환 (+90°)",
  // 헤어 (ui/CharacterGroomPanel)
  "studio.character.groom.shaperHybridTitle": "SHAPER 50:50 하이브리드 스플라인 · 다이아몬드 단면",
  "studio.character.groom.shaperZoneLabel": "두피 4구역 UV 보정 (HairBaseData::SetTexture)",
  "studio.character.groom.shaperZoneSelect": "두피 UV 구역",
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
  "studio.character.poseV3.shaperFixVector": "SHAPER BoneAI roll correction · 50% Slerp twist",
  "studio.character.poseV3.cycleFixVector": "Cycle the AI joint roll correction axis (+90°)",
  // 헤어 (ui/CharacterGroomPanel)
  "studio.character.groom.shaperHybridTitle": "SHAPER 50:50 hybrid spline · diamond cross-section",
  "studio.character.groom.shaperZoneLabel": "Scalp 4-zone UV correction (HairBaseData::SetTexture)",
  "studio.character.groom.shaperZoneSelect": "Scalp UV zone",
});
