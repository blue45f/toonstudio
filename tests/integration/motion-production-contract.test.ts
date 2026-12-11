import { describe, expect, it } from "vitest";

import { validateMotionRequest } from "../../apps/api/src/modules/studio-ai/motion-provider-contract";
import {
  buildMotionPayload, initialMotionFields, motionOperation, motionOperationIds, validatedMotionPayload, type MotionOperation,
} from "../../apps/web/src/domains/creator/generative/motion-production-contract";

// 두 앱의 계약은 루트 통합 테스트에서만 함께 읽는다. 실제 공급자 요청은 보내지 않는다.
const inputs: Record<MotionOperation, Record<string, string>> = {
  "text-to-video": { prompt: "인물이 천천히 걷는다" },
  "image-to-video": { img_id: "12", prompt: "인물이 천천히 걷는다" },
  "video-template": { img_id: "12", template_id: "34", prompt: "" },
  transition: { first_frame_img: "12", last_frame_img: "34", prompt: "밤에서 아침으로" },
  "reference-to-video": { image_references: '[{"img_id":12}]', prompt: "참조 인물이 천천히 걷는다" },
  "multi-transition": { multi_transition: '[{"img_id":12,"duration":5,"prompt":"전진"},{"img_id":34,"duration":0}]' },
  extend: { video_media_id: "123", prompt: "천천히 더 걷는다" },
  expand: { video_media_id: "123" },
  "image-template": { template_id: "34", img_ids: '["12"]' },
  upscale: { video_media_id: "123" },
  restyle: { video_media_id: "123", restyle_prompt: "수채화" },
  "lip-sync": { video_media_id: "123", audio_media_id: "34" },
  avatar: { img_id: "12", audio_media_id: "34" },
  "sound-effect": { video_media_id: "123", sound_effect_content: "빗소리" },
  "vibe-mv": { audio_media_id: "34" },
  "real-estate-agent": { prompt: "침실 두 개와 강이 보이는 발코니", img_references: '[{"img_id":1},{"img_id":2},{"img_id":3},{"img_id":4},{"img_id":5}]', lip_sync_tts_speaker_id: "speaker_en" },
  swap: { video_media_id: "123", img_id: "12", keyframe_id: "0", mask_id: "mask-1" },
  "motion-control": { video_media_id: "123", img_id: "12" },
  "select-mask": { video_media_id: "123", keyframe_id: "0" },
  "verify-audio": { audio_media_id: "34" },
};
const fieldsFor = (operation: MotionOperation) => ({ ...initialMotionFields(operation), ...inputs[operation] });
interface RejectedInput {
  readonly label: string; readonly operation: MotionOperation;
  readonly fields: Record<string, string>; readonly payload: Record<string, unknown>;
}
const tooManyReferences = Array.from({ length: 11 }, (_, index) => ({ img_id: index + 1 }));
const fractionalFrames = [{ img_id: 12, duration: 0.5 }, { img_id: 34, duration: 0 }];
const overlapping = { words: [{ word: "첫", start: 0, end: 2 }, { word: "눈", start: 1, end: 3 }] };
const videoRefs = [{ source_video_id: 41 }, { video_media_id: 42 }];
const rejected: readonly RejectedInput[] = [
  { label: "V6 Omni 외의 영상 참조", operation: "reference-to-video", fields: { video_references: JSON.stringify(videoRefs), duration: "0" }, payload: { video_references: videoRefs, duration: 0 } },
  { label: "영상 참조의 양수 길이", operation: "reference-to-video", fields: { video_references: JSON.stringify(videoRefs), reference_mode: "omni" }, payload: { video_references: videoRefs, reference_mode: "omni" } },
  { label: "이미지 참조만 있을 때 길이 0", operation: "reference-to-video", fields: { duration: "0" }, payload: { duration: 0 } },
  { label: "여러 컷을 지원하지 않는 이미지 모델", operation: "image-to-video", fields: { model: "v6-max", generate_multi_clip_switch: "true" }, payload: { model: "v6-max", generate_multi_clip_switch: true } },
  { label: "영상 효과의 단일·다중 입력 동시 지정", operation: "video-template", fields: { img_ids: "[1,2]" }, payload: { img_ids: [1, 2] } },
  { label: "참조 없는 맞춤 뮤직비디오", operation: "vibe-mv", fields: { mv_style: "Custom" }, payload: { mv_style: "Custom" } },
  { label: "일반 스타일의 참조 화풍", operation: "vibe-mv", fields: { mv_style: "Cinematic", style_img_references: '[{"img_id":12}]' }, payload: { mv_style: "Cinematic", style_img_references: [{ img_id: 12 }] } },
  { label: "겹치는 가사 시간", operation: "vibe-mv", fields: { lyric_timestamp: JSON.stringify(overlapping) }, payload: { lyric_timestamp: overlapping } },
  { label: "매물 링크 입력", operation: "real-estate-agent", fields: { prompt: "https://example.org/1" }, payload: { prompt: "https://example.org/1" } },
  { label: "매물 사진 부족", operation: "real-estate-agent", fields: { img_references: '[{"img_id":12}]' }, payload: { img_references: [{ img_id: 12 }] } },
  { label: "0초 생성", operation: "text-to-video", fields: { duration: "0" }, payload: { duration: 0 } },
  { label: "정밀도가 손실된 숫자 ID", operation: "image-to-video", fields: { img_id: "9007199254740992" }, payload: { img_id: 9007199254740992 } },
  { label: "동작 전이의 미지원 해상도", operation: "motion-control", fields: { quality: "1080p" }, payload: { quality: "1080p" } },
  { label: "화면 확장의 미지원 비율", operation: "expand", fields: { aspect_ratio: "2:3" }, payload: { aspect_ratio: "2:3" } },
  { label: "참조 이미지 수 초과", operation: "reference-to-video", fields: { image_references: JSON.stringify(tooManyReferences) }, payload: { image_references: tooManyReferences } },
  { label: "소수 길이의 전환 구간", operation: "multi-transition", fields: { multi_transition: JSON.stringify(fractionalFrames) }, payload: { multi_transition: fractionalFrames } },
  { label: "두 영상 원본의 동시 지정", operation: "upscale", fields: { source_video_id: "456" }, payload: { source_video_id: 456 } },
  { label: "화풍 ID와 설명의 동시 지정", operation: "restyle", fields: { restyle_id: "456" }, payload: { restyle_id: 456 } },
  { label: "음성과 TTS의 동시 지정", operation: "lip-sync", fields: { lip_sync_tts_speaker_id: "speaker", lip_sync_tts_content: "안녕하세요" }, payload: { lip_sync_tts_speaker_id: "speaker", lip_sync_tts_content: "안녕하세요" } },
];

describe("미디어 제작 웹 입력과 서버 계약의 일치", () => {
  for (const operation of motionOperationIds) {
    it(operation + "의 실제 웹 입력을 서버가 받아들인다", () => {
      const payload = buildMotionPayload(operation, fieldsFor(operation));
      expect(validatedMotionPayload(operation, payload)).toEqual(payload);
      const validated = validateMotionRequest(operation, payload);
      expect(validated.operation).toBe(operation);
      if (operation === "video-template") {
        expect(payload).toHaveProperty("prompt", "");
        expect(validated.payload).toHaveProperty("prompt", "");
      }
    });
  }
  it.each(["extend", "expand", "upscale", "restyle", "lip-sync", "sound-effect", "swap", "motion-control", "select-mask"] as const)("%s에서 업로드와 생성 결과 원본 중 하나만 보낸다", (operation) => {
    const fields = { ...fieldsFor(operation), video_media_id: "", source_video_id: "456" };
    const payload = buildMotionPayload(operation, fields);
    expect(validateMotionRequest(operation, payload).payload).toMatchObject({ source_video_id: 456 });
    for (const change of [{ video_media_id: "23" }, { source_video_id: "" }]) {
      expect(() => buildMotionPayload(operation, { ...fields, ...change })).toThrow();
    }
  });
  it("V6 Omni는 두 종류의 영상과 참조 이미지를 함께 사용하며 모든 이름을 구분한다", () => {
    const fields = { ...fieldsFor("reference-to-video"), duration: "0", reference_mode: "omni", aspect_ratio: "auto", video_references: JSON.stringify(videoRefs) };
    const payload = buildMotionPayload("reference-to-video", fields);
    expect(validateMotionRequest("reference-to-video", payload).payload).toMatchObject({ duration: 0, reference_mode: "omni", video_references: videoRefs });
    for (const videos of [[...videoRefs, { source_video_id: 43 }], [{ source_video_id: 1, video_media_id: 2 }], [{ video_media_id: 2, ref_name: "주인공" }]]) {
      const images = [{ img_id: 12, ref_name: "주인공" }];
      expect(() => buildMotionPayload("reference-to-video", { ...fields, video_references: JSON.stringify(videos), image_references: JSON.stringify(images) })).toThrow();
      expect(() => validateMotionRequest("reference-to-video", { ...payload, video_references: videos, image_references: images })).toThrow();
    }
  });
  it("영상 효과의 다중 이미지, 설명 없는 효과음, 저해상도 인물, 빠른 장면 전환을 지원한다", () => {
    const template = buildMotionPayload("video-template", { ...fieldsFor("video-template"), img_id: "", img_ids: "[12,34]" });
    expect(validateMotionRequest("video-template", template).payload).toMatchObject({ img_ids: [12, 34], prompt: "" });
    const sound = buildMotionPayload("sound-effect", { ...fieldsFor("sound-effect"), sound_effect_content: "" });
    expect(validateMotionRequest("sound-effect", sound).payload).toEqual({ video_media_id: 123, original_sound_switch: true });
    const avatar = buildMotionPayload("avatar", { ...fieldsFor("avatar"), quality: "360p" });
    expect(validateMotionRequest("avatar", avatar).payload.quality).toBe("360p");
    const frames = [...Array.from({ length: 8 }, (_, i) => ({ img_id: i + 1, duration: 15 })), { img_id: 9, duration: 0 }];
    const transitions = buildMotionPayload("multi-transition", { ...fieldsFor("multi-transition"), motion_mode: "fast", multi_transition: JSON.stringify(frames) });
    expect(validateMotionRequest("multi-transition", transitions).payload).toMatchObject({ multi_transition: frames, motion_mode: "fast" });
  });
  it("장르와 화풍 선택지 전체 및 자막·가사·인물·스타일 이미지를 공개 뮤직비디오 계약에 맞춘다", () => {
    const fields = { ...fieldsFor("vibe-mv"), image_references: '[{"img_id":12,"ref_name":"주연 가수"}]' };
    for (const field of motionOperation("vibe-mv").fields) for (const choice of field.choices ?? []) {
      const payload = buildMotionPayload("vibe-mv", { ...fields, [field.name]: choice });
      expect(validateMotionRequest("vibe-mv", payload).payload[field.name]).toBe(choice);
    }
    const timed = { words: [{ word: "첫", start: 0, end: 0.3 }, { word: "눈", start: 0.3, end: 1.1 }] };
    const video = buildMotionPayload("vibe-mv", { ...fields, mv_style: "Custom", caption_switch: "true", lip_sync_switch: "true", lyric_text: "첫\n눈",
      style_img_references: '[{"img_id":34}]', lyric_timestamp: JSON.stringify(timed) });
    expect(validatedMotionPayload("vibe-mv", video)).toEqual(video);
    expect(validateMotionRequest("vibe-mv", video).payload).toEqual({ ...video, mv_agent_type: "vibe_mv_v3_custom" });
    expect(video).toMatchObject({ caption_switch: true, lip_sync_switch: true, lyric_text: "첫\n눈", lyric_timestamp: timed });
  });
  it("매물 투어의 고정 설정은 서버가 정하고 웹은 실입력 세 가지만 전달한다", () => {
    const payload = buildMotionPayload("real-estate-agent", fieldsFor("real-estate-agent"));
    expect(Object.keys(payload).sort()).toEqual(["img_references", "lip_sync_tts_speaker_id", "prompt"]);
    expect(validateMotionRequest("real-estate-agent", payload).payload).toMatchObject({ ...payload, model: "pro", mode: "property_tour", language_code: "en-US", quality: "720p", aspect_ratio: "9:16" });
  });
  for (const entry of rejected) {
    it(entry.label + "은 웹과 서버에서 모두 거절한다", () => {
      const validFields = fieldsFor(entry.operation);
      const payload = { ...buildMotionPayload(entry.operation, validFields), ...entry.payload };
      expect(() => buildMotionPayload(entry.operation, { ...validFields, ...entry.fields })).toThrow();
      expect(() => validateMotionRequest(entry.operation, payload)).toThrow();
    });
  }
  it("문자열 ID 목록은 uint64 최댓값도 반올림 없이 보존한다", () => {
    const id = "18446744073709551615";
    const payload = buildMotionPayload("image-template", { ...fieldsFor("image-template"), img_ids: JSON.stringify([id]) });
    expect(payload.img_ids).toEqual([id]);
    expect(validateMotionRequest("image-template", payload).payload.img_ids).toEqual([id]);
  });
});
