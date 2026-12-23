// @vitest-environment jsdom
import { StudioWriterRoomDocumentSchema } from "@toonstudio/contracts/studio-writer-room";
import { describe, expect, it } from "vitest";

import {
  peekPendingMotionTimelineSeed,
  STUDIO_PENDING_MOTION_TIMELINE_SEED_KEY,
} from "../editorial-remix/storyboard/motion-timeline-bridge";
import { STUDIO_PENDING_SCRIPT_SEED_KEY } from "../lettering/studio-pending-script-seed";
import {
  compileStoryToProductionFormats,
  compileWebtoonToWebNovelProse,
  parseStoryOrMarkupToBidirectionalPanels,
  stageStoryToCanvasScriptSeed,
  stageStoryToMotionSeed,
  writerRoomToBidirectionalPanels,
  type BidirectionalStoryPanel,
} from "./studio-bidirectional-story-bridge";

const SAMPLE_PANELS: readonly BidirectionalStoryPanel[] = [
  {
    cutNumber: 1,
    sceneTag: "빗속 옥상 · 밤",
    caption: "젖은 콘크리트 바닥 위로 붉은 네온 빛이 길게 번진다.",
    speaker: "서연",
    dialogue: "3년 전에 잃어버린 시계가 왜 여기 있지?",
    sfx: "쏴아아",
    shot: "WS",
  },
  {
    cutNumber: 2,
    sceneTag: "빗속 옥상 · 밤",
    caption: "철문 손잡이가 묵직하게 돌아가며 그림자가 한 걸음 다가선다.",
    speaker: "도윤",
    dialogue: "그날 밤 강물에 떨어진 건 시계만이 아니었어.",
    sfx: "덜컥",
    shot: "MCU",
  },
  {
    cutNumber: 3,
    sceneTag: "비상 계단실 · 심야",
    caption: "계단 아래에서 울리는 발소리에 서연이 시계를 꽉 쥔다.",
    speaker: "서연",
    dialogue: "거기 누구야! 당장 정체를 밝혀.",
    shot: "CU",
  },
];

describe("studio-bidirectional-story-bridge", () => {
  it("웹툰 패널을 자연스러운 한국어 연재 웹소설(.txt/.md)과 유효한 WriterRoom JSON으로 역변환한다", () => {
    const compiled = compileWebtoonToWebNovelProse({
      title: "네온 옥상의 시계",
      genre: "미스터리 스릴러",
      episodeNumber: 4,
      panels: SAMPLE_PANELS,
    });

    expect(compiled.chapterHeading).toBe("4화. 네온 옥상의 시계");
    expect(compiled.proseTxt).toContain("[제4화] 네온 옥상의 시계");
    expect(compiled.proseTxt).toContain('서연이(가) 입을 열었다.\n"3년 전에 잃어버린 시계가 왜 여기 있지?"');
    expect(compiled.proseTxt).toContain("쏴아아 소리가 공기를 갈랐다.");
    expect(compiled.proseTxt).toContain("***");
    expect(compiled.markdownText).toContain("## 장면 · 비상 계단실 · 심야");
    expect(compiled.stats.cutCount).toBe(3);
    expect(compiled.stats.sceneCount).toBe(2);
    expect(compiled.stats.dialogueCount).toBe(3);
    expect(compiled.stats.beatPacingSummaryKo).toContain("3컷 · 2개 장면");

    const parsedDoc = StudioWriterRoomDocumentSchema.safeParse(JSON.parse(compiled.writerRoomJson));
    expect(parsedDoc.success).toBe(true);
    if (parsedDoc.success) {
      const roundTripPanels = writerRoomToBidirectionalPanels(parsedDoc.data);
      expect(roundTripPanels).toHaveLength(3);
      expect(roundTripPanels[0]?.dialogue).toBe("3년 전에 잃어버린 시계가 왜 여기 있지?");
      expect(roundTripPanels[1]?.sfx).toBe("덜컥");
    }
  });

  it("웹소설/웹툰 원고에서 드라마 .fountain 대본, 샷리스트 CSV/JSON, 모션 웹툰 애니메틱 시드를 생성한다", () => {
    const output = compileStoryToProductionFormats({
      title: "네온 옥상의 시계",
      author: "김작가",
      panels: SAMPLE_PANELS,
      stagedAtIso: "2026-12-07T06:00:00.000Z",
    });

    expect(output.fountainScript).toContain("Title: 네온 옥상의 시계");
    expect(output.fountainScript).toContain("EXT. 빗속 옥상 - NIGHT");
    expect(output.fountainScript).toContain("INT. 비상 계단실 - NIGHT");
    expect(output.fountainScript).toContain("[[CAMERA: CUT #1 | WS");
    expect(output.fountainScript).toContain("서연\n3년 전에 잃어버린 시계가 왜 여기 있지?");
    expect(output.fountainScript).toContain("CUT TO:");

    expect(output.shotlist).toHaveLength(3);
    expect(output.shotlistCsv).toContain("Cut,Scene,Shot,CameraAngle");
    expect(output.shotlistCsv).toContain(",3년 전에 잃어버린 시계가 왜 여기 있지?,");
    expect(JSON.parse(output.shotlistJson)).toHaveLength(3);

    expect(output.motionSeed.cutCountOption).toBe(3);
    expect(output.motionSeed.episode.cuts).toHaveLength(3);
    expect(output.motionSeed.episode.cuts[0]?.imageUrl).toBe("/assets/studio/samples/rain-letter-colour.webp");
    expect(output.motionSeed.srtCaptionsKo).toContain("3년 전에 잃어버린 시계가 왜 여기 있지?");
  });

  it("자유 텍스트와 [컷 N] 마크업을 양방향 패널로 파싱하고 캔버스/모션 시드 스토리지로 스테이징한다", () => {
    window.sessionStorage.clear();
    const panels = parseStoryOrMarkupToBidirectionalPanels(
      "[장면] 종로 서점 · 오후\n서연: 오래된 원고가 도착했어요.\n도윤: 지금 바로 열어보죠.",
    );
    expect(panels).toHaveLength(2);
    expect(panels[0]?.speaker).toBe("서연");

    const scriptSeed = stageStoryToCanvasScriptSeed({ title: "종로 서점", panels });
    expect(scriptSeed.cutCount).toBe(2);
    expect(window.sessionStorage.getItem(STUDIO_PENDING_SCRIPT_SEED_KEY)).toContain("[컷 1");

    const { motionSeed } = compileStoryToProductionFormats({ title: "종로 서점", panels });
    stageStoryToMotionSeed(motionSeed);
    const storedRaw = window.sessionStorage.getItem(STUDIO_PENDING_MOTION_TIMELINE_SEED_KEY);
    expect(storedRaw).toBeTruthy();
    expect(peekPendingMotionTimelineSeed()?.seedId).toBe(motionSeed.seedId);
  });
});
