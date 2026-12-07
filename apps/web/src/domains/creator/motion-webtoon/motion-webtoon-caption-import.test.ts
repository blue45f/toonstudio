import { describe, expect, it } from "vitest";

import {
  buildCaptionTrack,
  serializeCaptionsSrt,
  serializeCaptionsVtt,
} from "./motion-webtoon-captions";
import {
  applyCaptionSidecarToEpisode,
  parseCaptionSidecar,
  parseCaptionTimestampSeconds,
  unescapeCaptionEntities,
} from "./motion-webtoon-caption-import";
import {
  validateMotionEpisode,
  type MotionEpisode,
} from "./motion-webtoon-model";

function sampleEpisode(): MotionEpisode {
  return {
    id: "ep-cap-1",
    titleKo: "새벽의 여정",
    titleEn: "Dawn Journey",
    characters: [
      { id: "char-1", nameKo: "아린", nameEn: "Arin", presetId: "narrator" },
      { id: "char-2", nameKo: "도윤", nameEn: "Doyun", presetId: "narrator" },
    ],
    cuts: [
      {
        id: "cut-1",
        imageUrl: "data:image/png;base64,AAA1",
        altKo: "컷 1",
        altEn: "Cut 1",
        direction: { cameraMove: "zoom-in", durationSeconds: 6, intensity: 0.6 },
        transitionIn: "fade",
        bgm: { sceneMood: "romance", crossfadeSeconds: 2 },
        dialogues: [
          { id: "dlg-1", text: "드디어 성문이 열렸어.", characterId: "char-1", startOffsetSeconds: 1 },
          { id: "dlg-out", text: "보존될 범위 밖 메모", characterId: "char-1", startOffsetSeconds: 8 },
        ],
      },
      {
        id: "cut-2",
        imageUrl: "data:image/png;base64,AAA2",
        altKo: "컷 2",
        altEn: "Cut 2",
        direction: { cameraMove: "pan-right", durationSeconds: 5, intensity: 0.7 },
        transitionIn: "cut",
        bgm: { sceneMood: "daily", crossfadeSeconds: 1 },
        dialogues: [
          { id: "dlg-2", text: "함께 출발하자!", characterId: "char-2", startOffsetSeconds: 0.5 },
        ],
      },
      {
        id: "cut-3",
        imageUrl: "data:image/png;base64,AAA3",
        altKo: "컷 3",
        altEn: "Cut 3",
        direction: { cameraMove: "pan-up", durationSeconds: 4, intensity: 0.4 },
        transitionIn: "cut",
        bgm: { sceneMood: "mystery", crossfadeSeconds: 2 },
        dialogues: [
          { id: "dlg-3", text: "유지되어야 할 3컷 대사", characterId: "char-1", startOffsetSeconds: 1.2 },
        ],
      },
    ],
  };
}

describe("motion-webtoon-caption-import", () => {
  it("SRT·VTT 타임스탬프와 단일 패스 엔티티 언이스케이프를 정확히 처리한다", () => {
    expect(parseCaptionTimestampSeconds("00:01:02,345")).toBe(62.345);
    expect(parseCaptionTimestampSeconds("01:02:03.5")).toBe(3723.5);
    expect(parseCaptionTimestampSeconds("02:10.05")).toBe(130.05);
    expect(parseCaptionTimestampSeconds("00:75:00,000")).toBeNull();
    const doubleEscaped = ["&amp;lt;보존&amp;gt;", "&amp;", "&lt;실제&gt;"].join(" ");
    expect(unescapeCaptionEntities(doubleEscaped)).toBe("&lt;보존&gt; & <실제>");
  });

  it("내보낸 WebVTT(특수문자·화면비 line:14%·신규 화자 포함)를 무손실 라운드트립한다", () => {
    const episode = sampleEpisode();
    const track = buildCaptionTrack(episode);
    const exportedVtt = serializeCaptionsVtt(
      track,
      "ko",
      { position: "top", size: "medium" },
      "9:16",
    );

    const editedVtt = [
      exportedVtt,
      "NOTE 번역 검수 메모 블록은 무시되어야 한다",
      "",
      "00:00:07.800 --> 00:00:10.500 line:14%",
      "<v 안내원>선발대가 &lt;도착&gt; &amp; 합류했어요!</v>",
      "",
      "00:00:25.000 --> 00:00:28.000 line:14%",
      "<v 아린>회차 길이 밖 큐</v>",
    ].join("\n");

    const result = applyCaptionSidecarToEpisode(episode, editedVtt);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.detectedFormat).toBe("vtt");
    expect(result.importedPosition).toBe("top");
    expect(result.appliedCueCount).toBe(4);
    expect(result.skippedCueCount).toBe(1);
    expect(result.addedCharacterCount).toBe(1);

    const guide = result.episode.characters.find((c) => c.nameKo === "안내원");
    expect(guide).toBeDefined();
    expect(result.episode.cuts[0]!.dialogues).toEqual([
      { id: "dlg-1", text: "드디어 성문이 열렸어.", characterId: "char-1", startOffsetSeconds: 1 },
      { id: "dlg-out", text: "보존될 범위 밖 메모", characterId: "char-1", startOffsetSeconds: 8 },
    ]);
    expect(result.episode.cuts[1]!.dialogues[1]).toMatchObject({
      text: "선발대가 <도착> & 합류했어요!",
      characterId: guide?.id,
      startOffsetSeconds: 1.8,
    });
    expect(validateMotionEpisode(result.episode)).toEqual([]);
  });

  it("영문 화자명으로 번역된 SRT를 불러오면 기존 캐릭터에 매핑하고 미매칭 컷은 보존한다", () => {
    const episode = sampleEpisode();
    const bom = String.fromCharCode(0xfeff);
    const srt = [
      `${bom}1`,
      "00:00:01,250 --> 00:00:05,000",
      "Arin: The gate is finally open!",
      "",
      "2",
      "00:00:06,500 --> 00:00:10,000",
      "doyun: Let us set off together!",
    ].join("\n");

    const result = applyCaptionSidecarToEpisode(episode, srt);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.detectedFormat).toBe("srt");
    expect(result.updatedCutCount).toBe(2);
    expect(result.addedCharacterCount).toBe(0);
    expect(result.episode.cuts[0]!.dialogues[0]).toEqual({
      id: "dlg-1",
      text: "The gate is finally open!",
      characterId: "char-1",
      startOffsetSeconds: 1.25,
    });
    expect(result.episode.cuts[1]!.dialogues[0]).toEqual({
      id: "dlg-2",
      text: "Let us set off together!",
      characterId: "char-2",
      startOffsetSeconds: 0.5,
    });
    expect(result.episode.cuts[2]!.dialogues[0]?.text).toBe("유지되어야 할 3컷 대사");
  });

  it("캐릭터가 없는 빈 회차에 화자 없는 SRT를 넣으면 기본 내레이터를 자동 생성한다", () => {
    const emptyCharEp: MotionEpisode = {
      id: "ep-no-char",
      titleKo: "독백 회차",
      titleEn: "Monologue",
      characters: [],
      cuts: [
        {
          id: "cut-1",
          imageUrl: "data:image/png;base64,AAA1",
          altKo: "컷 1",
          altEn: "Cut 1",
          direction: { cameraMove: "static", durationSeconds: 5, intensity: 0.3 },
          transitionIn: "cut",
          bgm: { sceneMood: "sad", crossfadeSeconds: 2 },
          dialogues: [],
        },
      ],
    };

    const srt = serializeCaptionsSrt(
      {
        cues: [
          {
            id: "cut-1:d1",
            cutIndex: 0,
            cutId: "cut-1",
            dialogueId: "d1",
            speakerNameKo: "",
            speakerNameEn: "",
            text: "조용한 새벽이었다.",
            startSeconds: 0.8,
            endSeconds: 4.0,
          },
        ],
        totalDurationSeconds: 5,
        skippedDialogueCount: 0,
      },
      "ko",
    );

    const result = applyCaptionSidecarToEpisode(emptyCharEp, srt);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.addedCharacterCount).toBe(1);
    expect(result.episode.characters[0]?.nameEn).toBe("Narrator");
    expect(result.episode.cuts[0]?.dialogues[0]?.text).toBe("조용한 새벽이었다.");
    expect(validateMotionEpisode(result.episode)).toEqual([]);
  });

  it("append 모드·인라인 WEBVTT 헤더·오류 코드(no_cuts, empty_captions, no_cues_in_range)를 처리한다", () => {
    const inlineParsed = parseCaptionSidecar(
      "WEBVTT\n00:00:00.500 --> 00:00:02.000 line:85%\n<b>강조된</b> 첫 줄",
    );
    expect(inlineParsed.format).toBe("vtt");
    expect(inlineParsed.importedPosition).toBe("bottom");
    expect(inlineParsed.cues[0]?.text).toBe("강조된 첫 줄");

    const ep = sampleEpisode();
    const appended = applyCaptionSidecarToEpisode(
      ep,
      "1\n00:00:03,000 --> 00:00:05,000\n아린: 추가된 대사",
      { mode: "append" },
    );
    expect(appended.ok).toBe(true);
    if (appended.ok) {
      expect(appended.episode.cuts[0]!.dialogues.map((d) => d.text)).toEqual([
        "드디어 성문이 열렸어.",
        "추가된 대사",
        "보존될 범위 밖 메모",
      ]);
    }

    expect(
      applyCaptionSidecarToEpisode({ ...ep, cuts: [] }, "1\n00:00:01,000 --> 00:00:02,000\n안녕"),
    ).toMatchObject({
      ok: false,
      code: "no_cuts",
    });
    expect(applyCaptionSidecarToEpisode(ep, "WEBVTT\n\nNOTE empty")).toMatchObject({
      ok: false,
      code: "empty_captions",
    });
    expect(
      applyCaptionSidecarToEpisode(ep, "1\n00:01:00,000 --> 00:01:03,000\n너무 늦은 큐"),
    ).toMatchObject({
      ok: false,
      code: "no_cues_in_range",
    });
  });

  it("다중 클래스 WebVTT 보이스 태그를 파싱하고 미종결 반복 입력에서도 선형 시간에 종료한다", () => {
    const styled = parseCaptionSidecar(
      "WEBVTT\n\n00:00:01.000 --> 00:00:03.000\n<v.loud.whisper Arin>성문이 열렸다!</v>",
    );
    expect(styled.cues).toHaveLength(1);
    expect(styled.cues[0]?.speaker).toBe("Arin");
    expect(styled.cues[0]?.text).toBe("성문이 열렸다!");

    const adversarialPayload = `<v.${"!.".repeat(20_000)}`;
    const startedAt = performance.now();
    const parsed = parseCaptionSidecar(
      `WEBVTT\n\n00:00:01.000 --> 00:00:02.000\n${adversarialPayload}`,
    );
    const elapsedMs = performance.now() - startedAt;

    expect(elapsedMs).toBeLessThan(50);
    expect(parsed.cues).toHaveLength(1);
    expect(parsed.cues[0]?.speaker).toBe("");
  });
});
