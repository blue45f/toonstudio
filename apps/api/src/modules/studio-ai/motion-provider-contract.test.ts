import assert from "node:assert/strict";
import test from "node:test";
import { MotionValidationError, motionResourceId, validateMotionRequest } from "./motion-provider-contract";

const text = { model: "v6", prompt: "A paper bird takes flight.", duration: 5, quality: "720p", aspect_ratio: "16:9" };
function invalid(operation: unknown, payload: unknown, field?: string): void {
  assert.throws(() => validateMotionRequest(operation, payload), (error: unknown) => {
    assert.ok(error instanceof MotionValidationError);
    if (field) assert.equal(error.field, field);
    return true;
  });
}

test("native text generation keeps documented fields and rejects proxy or credential injection", () => {
  const request = validateMotionRequest("text-to-video", { ...text, seed: 0, generate_audio_switch: true });
  assert.equal(request.path, "/openapi/v2/video/text/generate");
  assert.equal(request.resultKind, "video");
  assert.deepEqual(request.payload, { ...text, seed: 0, generate_audio_switch: true });
  invalid("text-to-video", { ...text, baseUrl: "https://attacker.example" });
  invalid("text-to-video", { ...text, apiKey: "another-key" });
  invalid("__proto__", text, "operation");
  invalid("modify", {}, "operation");
});

test("model restrictions prevent unsupported v6-max editing and legacy duration combinations", () => {
  invalid("transition", { model: "v6-max", prompt: "Transform.", duration: 5, quality: "720p", first_frame_img: 1, last_frame_img: 2 }, "model");
  invalid("extend", { model: "v6-max", prompt: "Continue.", duration: 5, quality: "720p", source_video_id: 1 }, "model");
  invalid("text-to-video", { ...text, model: "v5", duration: 7 }, "duration");
  invalid("text-to-video", { ...text, model: "v5.6", duration: 10, quality: "1080p" }, "quality");
  invalid("image-to-video", { model: "c1", prompt: "Move.", duration: 5, quality: "720p", img_id: 1, generate_multi_clip_switch: true }, "generate_multi_clip_switch");
});

test("video source IDs are exclusive and numeric request IDs are never rounded", () => {
  assert.deepEqual(validateMotionRequest("upscale", { video_media_id: "12345" }).payload, { video_media_id: 12345 });
  invalid("upscale", { video_media_id: 1, source_video_id: 2 }, "source_video_id");
  invalid("upscale", {}, "source_video_id");
  invalid("upscale", { video_media_id: "9007199254740993" }, "video_media_id");
  invalid("upscale", { video_media_id: 1, quality: "1080p" });
  assert.equal(motionResourceId("9007199254740993"), "9007199254740993");
  assert.throws(() => motionResourceId("../../account/balance"), MotionValidationError);
  assert.throws(() => motionResourceId(Number.MAX_SAFE_INTEGER + 1), MotionValidationError);
});

test("image and video templates use their own ordered ID contracts", () => {
  assert.deepEqual(validateMotionRequest("image-template", { template_id: 9, img_ids: [1, "2"] }).payload,
    { template_id: 9, img_ids: ["1", "2"] });
  const request = validateMotionRequest("video-template", {
    model: "v6", prompt: "Apply the selected template.", duration: 5, quality: "720p", template_id: 9, img_ids: ["1", "2"],
  });
  assert.deepEqual(request.payload.img_ids, [1, 2]);
  invalid("video-template", { ...request.payload, img_id: 3 }, "img_id");
  invalid("image-to-video", { model: "v6", prompt: "x".repeat(2049), duration: 5, quality: "720p", img_id: 1 }, "prompt");
});

test("video references require Omni zero-duration and unique reference names", () => {
  const payload = { ...text, duration: 0, reference_mode: "omni", video_references: [{ video_media_id: 123, ref_name: "motion" }] };
  const request = validateMotionRequest("reference-to-video", payload);
  assert.equal(request.payload.duration, 0);
  assert.deepEqual(request.payload.video_references, payload.video_references);
  invalid("reference-to-video", { ...payload, duration: 5 }, "video_references");
  invalid("reference-to-video", { ...payload, model: "c1" }, "video_references");
  invalid("reference-to-video", { ...text }, "image_references");
  invalid("reference-to-video", { ...text, image_references: [{ img_id: 1, ref_name: "same" }, { img_id: 2, ref_name: "same" }] }, "ref_name");
});

test("multi-transition preserves segment order and rejects a nonzero final duration", () => {
  const frames = [{ img_id: 3, duration: 3, prompt: "Turn." }, { img_id: 1, duration: 4, prompt: "Move closer." }, { img_id: 2 }];
  assert.deepEqual(validateMotionRequest("multi-transition", { model: "v5", quality: "720p", multi_transition: frames }).payload.multi_transition,
    [frames[0], frames[1], { img_id: 2, duration: 0 }]);
  invalid("multi-transition", { model: "v5", quality: "720p", multi_transition: [{ img_id: 1, duration: 3 }, { img_id: 2, duration: 3 }] }, "duration");
});

test("speech modes cannot be mixed and avatar limits count Unicode code points", () => {
  invalid("lip-sync", { video_media_id: 1, audio_media_id: 2, lip_sync_tts_speaker_id: "14", lip_sync_tts_content: "Hello." }, "audio_media_id");
  invalid("avatar", { img_id: 1, quality: "720p", lip_sync_tts_speaker_id: "14", lip_sync_tts_content: " ".repeat(20) + "a".repeat(29) }, "lip_sync_tts_content");
  const payload = { img_id: 1, quality: "720p", lip_sync_tts_speaker_id: "14", lip_sync_tts_content: "😀".repeat(200) };
  assert.equal(validateMotionRequest("avatar", payload).payload.lip_sync_tts_content, payload.lip_sync_tts_content);
  invalid("avatar", { ...payload, lip_sync_tts_content: "😀".repeat(201) }, "lip_sync_tts_content");
  assert.deepEqual(validateMotionRequest("avatar", { img_id: 1, quality: "720p", audio_media_id: 2 }).payload,
    { img_id: 1, quality: "720p", audio_media_id: 2 });
});

test("mask and audio verification are immediate utility responses, not fake video tasks", () => {
  assert.equal(validateMotionRequest("select-mask", { video_media_id: 1, keyframe_id: 0 }).resultKind, "mask");
  assert.equal(validateMotionRequest("verify-audio", { audio_media_id: 2 }).resultKind, "verification");
  invalid("swap", { video_media_id: 1, keyframe_id: 0, mask_id: "mask_1", img_id: 2, quality: "1080p" }, "quality");
});

test("oversized and cyclic requests fail before transmission", () => {
  invalid("text-to-video", { ...text, prompt: "x".repeat(70000) }, "payload");
  const cyclic: Record<string, unknown> = { ...text };
  cyclic.loop = cyclic;
  invalid("text-to-video", cyclic, "payload");
});
