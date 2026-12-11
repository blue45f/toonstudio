import assert from "node:assert/strict";
import { test } from "vitest";
import {
  MOTION_DISABLED_OPERATIONS, MOTION_OPERATION_CONTRACTS, MotionValidationError,
  motionResourceId, validateMotionRequest,
} from "./motion-provider-contract";

const text = { model: "v6", prompt: "A paper bird takes flight.", duration: 5, quality: "720p", aspect_ratio: "16:9" };
const propertyInput = {
  prompt: "A sunny loft with an open kitchen.", lip_sync_tts_speaker_id: "api-user-tts-12",
  img_references: [1, 2, 3, 4, 5].map((img_id) => ({ img_id })),
};
const propertyTour = {
  ...propertyInput, agent_id: 419629433597950, model: "pro", mode: "property_tour", language_code: "en-US",
  avatar_presence_level: "high", avatar: "Auto", lip_sync_switch: true, aspect_ratio: "9:16",
  quality: "720p", bgm_switch: true, caption_switch: true,
};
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

test("비디오 템플릿은 빈 프롬프트와 템플릿별 길이·해상도 조합을 보존한다", () => {
  const payload = { model: "v5", prompt: "", duration: 13, quality: "1080p", img_id: 1, template_id: 9 };
  assert.deepEqual(validateMotionRequest("video-template", payload).payload, payload);
  assert.equal(validateMotionRequest("video-template", { ...payload, model: "v5.6", duration: 10 }).payload.duration, 10);
  invalid("video-template", { ...payload, prompt: undefined }, "prompt");
  invalid("video-template", { ...payload, model: "v6-max" }, "model");
  invalid("video-template", { ...payload, duration: 16 }, "duration");
  invalid("text-to-video", { ...text, prompt: "" }, "prompt");
  invalid("image-to-video", { model: "v6", prompt: "", duration: 5, quality: "720p", img_id: 1 }, "prompt");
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

test("음악 영상은 권장 버전과 참조 이미지 조합을 검증하고 장르·스타일 표기를 정규화한다", () => {
  const base = { audio_media_id: 17, mv_agent_type: "vibe_mv_v3_custom" };
  const character = [{ img_id: 12, ref_name: "노래하는 주인공" }];
  const style = [{ img_id: 13 }];
  assert.deepEqual(validateMotionRequest("vibe-mv", { audio_media_id: "17", music_style: " ", mv_style: "" }).payload, base);
  for (const refs of [{ image_references: character }, { style_img_references: style },
    { image_references: character, style_img_references: style }]) {
    const p = { ...base, ...refs, mv_style: "Custom", music_style: "Hip Hop" };
    assert.deepEqual(validateMotionRequest("vibe-mv", { ...p, music_style: "hip hop", mv_style: "CUSTOM" }).payload, p);
  }
  invalid("vibe-mv", {}, "audio_media_id");
  invalid("vibe-mv", { audio_media_id: "9007199254740992" }, "audio_media_id");
  invalid("vibe-mv", { ...base, mv_agent_type: "vibe_mv_v3" }, "mv_agent_type");
  invalid("vibe-mv", { ...base, mv_style: "Custom" }, "image_references");
  invalid("vibe-mv", { ...base, mv_style: "Candy", style_img_references: style }, "style_img_references");
  invalid("vibe-mv", { ...base, image_references: [...character, ...style] }, "image_references");
  invalid("vibe-mv", { ...base, mv_style: "Custom", style_img_references: [] }, "style_img_references");
  invalid("vibe-mv", { ...base, image_references: [{ img_id: 1, ref_name: "가".repeat(65) }] }, "ref_name");
  invalid("vibe-mv", { ...base, image_references: [{ img_id: 1, type: "subject" }] }, "payload");
  invalid("vibe-mv", { ...base, mv_prompt: "undocumented" }, "payload");
  for (const [field, value] of Object.entries({ quality: "540p", aspect_ratio: "21:9", music_style: "auto",
    mv_style: "Film", caption_switch: 1, lip_sync_switch: "false", lyric_text: "가".repeat(5001) })) {
    invalid("vibe-mv", { ...base, [field]: value }, field);
  }
});

test("음악 영상의 가사 타임코드가 겹치거나 시간·문자 한계를 넘으면 거절한다", () => {
  const timed = (words: unknown) => ({ audio_media_id: 1, lyric_timestamp: { words } });
  const first = { start: 0, end: 0.45, word: "첫" };
  const last = { start: 0.45, end: 360, word: "🎶".repeat(4998) };
  const payload = { ...timed([first, last]), lyric_text: "첫\n구절" };
  assert.deepEqual(validateMotionRequest("vibe-mv", payload).payload, { ...payload, mv_agent_type: "vibe_mv_v3_custom" });
  for (const change of [{ start: 0.44 }, { start: -1 }, { end: 0.45 }, { end: 360.1 }, { end: Infinity },
    { start: NaN }, { end: "12" }, { word: "가".repeat(4999) }]) {
    invalid("vibe-mv", timed([first, { ...last, ...change }]), "lyric_timestamp");
  }
  invalid("vibe-mv", timed([]), "words");
  invalid("vibe-mv", timed([null]), "payload");
  invalid("vibe-mv", timed([{ ...first, word: " " }]), "word");
  invalid("vibe-mv", timed([{ ...first, url: "https://example.org" }]), "payload");
  invalid("vibe-mv", { audio_media_id: 1, lyric_timestamp: "{}" }, "payload");
});

test("매물 수동 투어는 직접 입력한 소개, 사진 다섯 장과 음성 ID만 받고 예시 설정을 고정한다", () => {
  const op = "real-estate-agent";
  assert.deepEqual(validateMotionRequest(op, propertyInput).payload, propertyTour);
  for (const extra of [{ agent_id: 99 }, { model: "fast" }, { language_code: "zh-CN" }, { url: "https://example.org" },
    { audio_media_id: 2 }, { avatar: "custom" }, { quality: "1080p" }]) {
    invalid(op, { ...propertyInput, ...extra }, "payload");
  }
  for (const prompt of ["   ", "가".repeat(2049), "매물 HTTPS://example.org", "www.example.org"]) {
    invalid(op, { ...propertyInput, prompt }, "prompt");
  }
  const photos = propertyInput.img_references;
  invalid(op, { ...propertyInput, img_references: photos.slice(1) }, "img_references");
  invalid(op, { ...propertyInput, img_references: [...photos, { img_id: 6 }] }, "img_references");
  invalid(op, { ...propertyInput, img_references: [...photos.slice(1), { img_id: 0 }] }, "img_id");
  invalid(op, { ...propertyInput, img_references: [...photos.slice(1), { img_id: 1, url: "https://example.org" }] }, "payload");
  invalid(op, { ...propertyInput, lip_sync_tts_speaker_id: "invalid/id" }, "lip_sync_tts_speaker_id");
});

test("활성 작업 모두가 공식 경로·요청 필드·결과 종류를 보존한다", () => {
  const generated = { model: "v6", prompt: "Move.", duration: 5, quality: "720p" };
  const cases = [
    ["text-to-video", text, "/video/text/generate", "video"],
    ["image-to-video", { ...generated, img_id: 1 }, "/video/img/generate", "video"],
    ["video-template", { ...generated, template_id: 2, img_id: 1 }, "/video/img/generate", "video"],
    ["transition", { ...generated, first_frame_img: 1, last_frame_img: 2 }, "/video/transition/generate", "video"],
    ["reference-to-video", { ...text, image_references: [{ img_id: 1, type: "subject" }] }, "/video/fusion/generate", "video"],
    ["multi-transition", { model: "v5", quality: "720p", multi_transition: [{ img_id: 1, duration: 3 }, { img_id: 2, duration: 0 }] }, "/video/multi_transition/generate", "video"],
    ["extend", { ...generated, source_video_id: 1 }, "/video/extend/generate", "video"],
    ["expand", { video_media_id: 1, aspect_ratio: "21:9", quality: "1080p" }, "/video/expand/generate", "video"],
    ["image-template", { template_id: 2, img_ids: ["1", "2"] }, "/image/template/generate", "image"],
    ["upscale", { source_video_id: 1 }, "/video/upscale/generate", "video"],
    ["restyle", { source_video_id: 1, restyle_id: 2 }, "/video/restyle/generate", "video"],
    ["lip-sync", { source_video_id: 1, audio_media_id: 2 }, "/video/lip_sync/generate", "video"],
    ["avatar", { img_id: 1, quality: "720p", audio_media_id: 2 }, "/video/avatar/generate", "video"],
    ["sound-effect", { source_video_id: 1, original_sound_switch: true }, "/video/sound_effect/generate", "video"],
    ["swap", { video_media_id: 1, img_id: 2, keyframe_id: 0, mask_id: "mask_1", quality: "720p" }, "/video/swap/generate", "video"],
    ["motion-control", { video_media_id: 1, img_id: 2, quality: "540p" }, "/video/mimic/generate", "video"],
    ["select-mask", { video_media_id: 1, keyframe_id: 0 }, "/video/mask/selection", "mask"],
    ["verify-audio", { audio_media_id: 1 }, "/audio/verification", "verification"],
    ["vibe-mv", { audio_media_id: 1, mv_agent_type: "vibe_mv_v3_custom", quality: "1080p", aspect_ratio: "9:16",
      mv_style: "Lo-fi", music_style: "R&B", caption_switch: true, lip_sync_switch: false }, "/video/music_mv_agent/generate", "video"],
    ["real-estate-agent", propertyInput, "/video/agent/generate", "video"],
  ] as const;
  assert.deepEqual(cases.map(([operation]) => operation).sort(), Object.keys(MOTION_OPERATION_CONTRACTS).sort());
  for (const [operation, payload, path, kind] of cases) {
    const request = validateMotionRequest(operation, payload);
    assert.equal(request.path, "/openapi/v2" + path);
    assert.equal(request.resultKind, kind);
    assert.deepEqual(request.payload, operation === "real-estate-agent" ? propertyTour : payload);
  }
  for (const operation of Object.keys(MOTION_DISABLED_OPERATIONS)) invalid(operation, {}, "operation");
});

test("배타적 스타일과 참조·해상도·오디오 제한을 전송 전에 검증한다", () => {
  invalid("restyle", { source_video_id: 1, restyle_id: 2, restyle_prompt: "Watercolor." }, "restyle_id");
  invalid("restyle", { source_video_id: 1 }, "restyle_id");
  invalid("motion-control", { source_video_id: 1, img_id: 2, quality: "1080p" }, "quality");
  invalid("expand", { video_media_id: 1, aspect_ratio: "2:3", quality: "720p" }, "aspect_ratio");
  invalid("expand", { video_media_id: 1, aspect_ratio: "16:9", quality: "540p" }, "quality");
  invalid("reference-to-video", { ...text, duration: 0, image_references: [{ img_id: 1 }] }, "duration");
  invalid("reference-to-video", { ...text, image_references: Array.from({ length: 11 }, (_, i) => ({ img_id: i + 1 })) }, "image_references");
  invalid("text-to-video", { ...text, model: "v5", generate_audio_switch: true }, "generate_audio_switch");
  assert.deepEqual(validateMotionRequest("sound-effect", { source_video_id: 1, sound_effect_content: "" }).payload,
    { source_video_id: 1, sound_effect_content: "" });
});

test("oversized and cyclic requests fail before transmission", () => {
  invalid("text-to-video", { ...text, prompt: "x".repeat(70000) }, "payload");
  const cyclic: Record<string, unknown> = { ...text };
  cyclic.loop = cyclic;
  invalid("text-to-video", cyclic, "payload");
});
