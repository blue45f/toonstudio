import { describe, expect, it } from "vitest";

import { buildMotionEpisodeCueSheetCsv } from "./motion-webtoon-cuesheet-csv";
import {
  applyCueSheetCsvToEpisode,
  parseCutSfxCueSummary,
  parseFocusCsvPoint,
  parseMotionCsvRows,
} from "./motion-webtoon-cuesheet-import";
import {
  defaultCutBgmCue,
  defaultCutDirection,
  type MotionEpisode,
} from "./motion-webtoon-model";

const BASE_EPISODE: MotionEpisode = {
  id: "ep-rt-1",
  titleKo: "+원본 회차",
  titleEn: "Original Episode",
  characters: [{ id: "c1", nameKo: "서고지기", nameEn: "Archivist", presetId: "narrator" }],
  cuts: [
    {
      id: "cut-a",
      imageUrl: "https://example.test/cut-a.png",
      altKo: "컷 A",
      altEn: "Cut A",
      direction: defaultCutDirection(),
      transitionIn: "cut",
      bgm: defaultCutBgmCue(),
      dialogues: [{ id: "d1", text: "보존되어야 할 원본 대사!", characterId: "c1", startOffsetSeconds: 0.5 }],
    },
    {
      id: "cut-b",
      imageUrl: "https://example.test/cut-b.png",
      altKo: "컷 B",
      altEn: "Cut B",
      direction: defaultCutDirection(),
      transitionIn: "cut",
      bgm: defaultCutBgmCue(),
      dialogues: [],
    },
  ],
};

describe("motion-webtoon-cuesheet-import", () => {
  it("UTF-8 BOM·수식 방어 접두사(')·포커스·효과음 문자열을 정확히 파싱한다", () => {
    const rows = parseMotionCsvRows('\uFEFFa,b,c\r\n"\'+제목","쉼표,포함","\'@태그"\r\n');
    expect(rows).toEqual([
      ["a", "b", "c"],
      ["+제목", "쉼표,포함", "@태그"],
    ]);
    expect(parseFocusCsvPoint("36%/28%")).toEqual({ x: 0.36, y: 0.28 });
    expect(parseFocusCsvPoint("0.72:0.68")).toEqual({ x: 0.72, y: 0.68 });
    expect(parseCutSfxCueSummary("impact@0.05s|dark@1.20s")).toEqual([
      { kind: "impact", atSeconds: 0.05 },
      { kind: "dark", atSeconds: 1.2 },
    ]);
    expect(parseCutSfxCueSummary("none")).toEqual([]);
  });

  it("내보낸 큐시트 CSV를 수정해 다시 임포트하면 이미지·대사는 보존한 채 연출·포커스·오디오·화면비를 일괄 갱신한다", () => {
    const exported = buildMotionEpisodeCueSheetCsv(
      BASE_EPISODE,
      "zdepth-5layer-parallax",
      "scroll-velocity-1to1",
      { aspectRatio: "3:4" },
    );

    const editedCsv = exported
      .replace("zdepth-5layer-parallax", "camera-shake-haptic")
      .replace("scroll-velocity-1to1", "viewport-dwell-trigger")
      .replace(
        "1,cut-a,zoom-in,6,cut,daily,1,0,none,ease-in-out,50%/50%,50%/50%,3:4,720x960",
        "1,cut-a,pan-right,8.5,flash,tension,1,'-9,impact@0.10s|heartbeat@1.40s,ease-out-back,28%/24%,74%/70%,9:16,720x1280",
      );

    const res = applyCueSheetCsvToEpisode(BASE_EPISODE, editedCsv);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.updatedCutCount).toBe(2);
    expect(res.importedAspectRatio).toBe("9:16");
    expect(res.importedScrollRig).toBe("camera-shake-haptic");
    expect(res.importedSyncPacing).toBe("viewport-dwell-trigger");
    expect(res.episode.titleKo).toBe("+원본 회차");

    const cutA = res.episode.cuts[0]!;
    // 원본 이미지와 대사는 100% 보존된다.
    expect(cutA.imageUrl).toBe("https://example.test/cut-a.png");
    expect(cutA.dialogues).toEqual(BASE_EPISODE.cuts[0]!.dialogues);

    // 수정된 큐시트 필드들이 정확히 반영된다.
    expect(cutA.direction.cameraMove).toBe("pan-right");
    expect(cutA.direction.durationSeconds).toBe(8.5);
    expect(cutA.direction.easing).toBe("ease-out-back");
    expect(cutA.direction.focusStart).toEqual({ x: 0.28, y: 0.24 });
    expect(cutA.direction.focusEnd).toEqual({ x: 0.74, y: 0.7 });
    expect(cutA.transitionIn).toBe("flash");
    expect(cutA.bgm.sceneMood).toBe("tension");
    expect(cutA.bgm.duckingDb).toBe(-9);
    expect(cutA.sfxCues).toEqual([
      { kind: "impact", atSeconds: 0.1 },
      { kind: "heartbeat", atSeconds: 1.4 },
    ]);
  });

  it("잘못된 헤더나 매칭되지 않는 컷 CSV는 원인을 명시하고 원본을 건드리지 않는다", () => {
    expect(applyCueSheetCsvToEpisode(BASE_EPISODE, "only-header")).toMatchObject({
      ok: false,
      code: "empty_csv",
    });
    expect(applyCueSheetCsvToEpisode(BASE_EPISODE, "foo,bar\n1,2")).toMatchObject({
      ok: false,
      code: "missing_cut_columns",
    });
    expect(
      applyCueSheetCsvToEpisode(BASE_EPISODE, "cutId,cutOrder,cameraMove\nunknown-id,99,shake"),
    ).toMatchObject({
      ok: false,
      code: "no_matching_cuts",
    });
  });
});
