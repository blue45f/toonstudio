import { describe, expect, it } from "vitest";

import { validateMotionRequest } from "../../apps/api/src/modules/studio-ai/motion-provider-contract";
import {
  buildMotionPayload, initialMotionFields, motionOperationIds, type MotionOperation,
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
const rejected: readonly RejectedInput[] = [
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
      const validated = validateMotionRequest(operation, payload);
      expect(validated.operation).toBe(operation);
      if (operation === "video-template") {
        expect(payload).toHaveProperty("prompt", "");
        expect(validated.payload).toHaveProperty("prompt", "");
      }
    });
  }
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
