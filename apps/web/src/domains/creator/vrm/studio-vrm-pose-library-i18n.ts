/**
 * 포즈 목록 구역의 ko/en 사전. 구역이 평가될 때 동기 등록한다.
 *
 * 포즈 이름과 분위기의 한국어 정본은 프리셋의 `label`·`tone`, 분류의 정본은 `STUDIO_VRM_POSE_BUCKETS`다. 영어는 기계 번역의
 * 원문으로도 올려 나머지 언어가 영어에서 번역되게 하고, 번역이 없으면 영어, 영어도 없으면 한국어가 보인다.
 */
import { EXTRA_POSE_PRESETS, NATURAL_IDLE_POSES } from "../studio-pose-presets";

import { STUDIO_POSE_PRESET_ENGLISH } from "./studio-pose-preset-english";
import { POSE_PRESETS } from "./studio-vrm-poser-utils";
import { STUDIO_VRM_POSE_BUCKETS, type StudioVrmPoseBucketId } from "./studio-vrm-poser-ux";

import {
  registerI18nEnglishSourceEntries,
  registerI18nLocaleEntries,
} from "@/shared/lib/i18n";

export function studioVrmPoseTextKey(poseId: string, field: "name" | "mood"): string {
  return `studio.vrmPoseLibrary.poses.${poseId}.${field}`;
}

export function studioVrmPoseBucketTextKey(bucketId: StudioVrmPoseBucketId, field: "name" | "hint"): string {
  return `studio.vrmPoseLibrary.buckets.${bucketId}.${field}`;
}

const BUCKETS_EN: Readonly<Record<StudioVrmPoseBucketId, readonly [name: string, hint: string]>> = {
  all: ["All", "All poses"],
  recent: ["Recent", "Recently used poses"],
  standing: ["Standing", "Idle · Standing poses"],
  action: ["Action", "Running · Jumping · Combat"],
  sit: ["Sitting", "Chair · Knees · Floor"],
  emotion: ["Emotion", "Joy · Surprise · Sadness"],
  hand: ["Hands", "Greeting · Pointing · Gestures"],
};

registerI18nLocaleEntries("ko", {
  "studio.vrmPoseLibrary.count": "{count}개",
  "studio.vrmPoseLibrary.recentNone": "최근 없음",
  "studio.vrmPoseLibrary.search": "포즈 검색",
  "studio.vrmPoseLibrary.searchPlaceholder": "포즈 검색 (이름 · 분위기)",
  "studio.vrmPoseLibrary.emptySearch": "“{query}” 검색 결과가 없어요.",
  "studio.vrmPoseLibrary.emptyRecent": "최근에 쓴 포즈가 없어요. 포즈를 선택하면 여기에 쌓여요.",
  "studio.vrmPoseLibrary.emptyCategory": "이 분류에 맞는 포즈가 없어요.",
  "studio.vrmPoseLibrary.idleTitle": "자연 대기 · 스폰 포즈 ({count})",
  "studio.vrmPoseLibrary.extraTitle": "확장 포즈 팩 ({count})",
  "studio.vrmPoseLibrary.savedTitle": "내가 만든 포즈 ({count})",
  "studio.vrmPoseLibrary.emptySaved": "저장된 커스텀 포즈가 없어요.",
  "studio.vrmPoseLibrary.export": "내보내기",
  "studio.vrmPoseLibrary.exportHint": "JSON 파일로 백업 내보내기",
  "studio.vrmPoseLibrary.import": "가져오기",
  "studio.vrmPoseLibrary.importHint": "JSON 포즈 파일 가져오기",
  "studio.vrmPoseLibrary.delete": "포즈 삭제",
  "studio.vrmPoseLibrary.deleteHint": "삭제",
  ...Object.fromEntries(STUDIO_VRM_POSE_BUCKETS.flatMap(({ id, label, hint }) => [
    [studioVrmPoseBucketTextKey(id, "name"), label],
    [studioVrmPoseBucketTextKey(id, "hint"), hint],
  ])),
  ...Object.fromEntries([...POSE_PRESETS, ...NATURAL_IDLE_POSES, ...EXTRA_POSE_PRESETS].flatMap(({ id, label, tone }) => [
    [studioVrmPoseTextKey(id, "name"), label],
    [studioVrmPoseTextKey(id, "mood"), tone],
  ])),
});

registerI18nEnglishSourceEntries({
  "studio.vrmPoseLibrary.count": "{count} total",
  "studio.vrmPoseLibrary.recentNone": "Nothing recent",
  "studio.vrmPoseLibrary.search": "Search poses",
  "studio.vrmPoseLibrary.searchPlaceholder": "Search poses (name · mood)",
  "studio.vrmPoseLibrary.emptySearch": "No search results for “{query}”.",
  "studio.vrmPoseLibrary.emptyRecent": "No recently used poses. Selected poses collect here.",
  "studio.vrmPoseLibrary.emptyCategory": "No poses match this category.",
  "studio.vrmPoseLibrary.idleTitle": "Natural idle · Starting poses ({count})",
  "studio.vrmPoseLibrary.extraTitle": "Extra pose pack ({count})",
  "studio.vrmPoseLibrary.savedTitle": "My poses ({count})",
  "studio.vrmPoseLibrary.emptySaved": "No saved custom poses.",
  "studio.vrmPoseLibrary.export": "Export",
  "studio.vrmPoseLibrary.exportHint": "Export a backup as a JSON file",
  "studio.vrmPoseLibrary.import": "Import",
  "studio.vrmPoseLibrary.importHint": "Import a JSON pose file",
  "studio.vrmPoseLibrary.delete": "Delete pose",
  "studio.vrmPoseLibrary.deleteHint": "Delete",
  ...Object.fromEntries(Object.entries(BUCKETS_EN).flatMap(([id, [name, hint]]) => [
    [studioVrmPoseBucketTextKey(id as StudioVrmPoseBucketId, "name"), name],
    [studioVrmPoseBucketTextKey(id as StudioVrmPoseBucketId, "hint"), hint],
  ])),
  ...Object.fromEntries(Object.entries(STUDIO_POSE_PRESET_ENGLISH).flatMap(([id, [name, mood]]) => [
    [studioVrmPoseTextKey(id, "name"), name],
    [studioVrmPoseTextKey(id, "mood"), mood],
  ])),
});
