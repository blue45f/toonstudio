import { describe, expect, it } from "vitest";

import { CUT_CAMERA_ANGLE_ORDER, CUT_SHOT_SCALE_ORDER } from "../../assistant/webtoon-cut-vocabulary";
import { StudioAiStoryboardDirector } from "../studio-ai-storyboard-director";
import { cutSceneId, findSceneCut, hasCutDirection, readShotDirection, writeCutDirection, type CutDirection } from "./script-cut-directions";
import { readScriptCuts } from "./script-cut-lines";

const SCRIPT = ["비 오는 복도.", "※ 우산은 빨간색", "민지: 약속은 꼭 지켜.", "준호가 계단을 내려간다."].join("\n");
const CLOSE_LOW: CutDirection = { kind: "shot", shotScale: "close-up", cameraAngle: "low-angle" };
const THUD: CutDirection = { kind: "sound", text: "쿵" };

const cutOf = (script: string, cutNumber: number) => new StudioAiStoryboardDirector().direct(script).cuts[cutNumber - 1]!;

describe("고른 컷에 연출을 적기", () => {
  it.each(CUT_SHOT_SCALE_ORDER.flatMap((shotScale) => CUT_CAMERA_ANGLE_ORDER.map((cameraAngle) => [shotScale, cameraAngle] as const)))(
    "%s, %s: 한국어로 적어도 영어로 적어도 콘티가 그대로 읽는다",
    (shotScale, cameraAngle) => {
      for (const lang of ["ko", "en"] as const) {
        const direction: CutDirection = { kind: "shot", shotScale, cameraAngle };
        const script = writeCutDirection(SCRIPT, 2, direction, lang);
        expect(cutOf(script, 2)).toMatchObject({ shotScale, cameraAngle });
        expect(hasCutDirection(script, 2, direction)).toBe(true);
      }
    },
  );

  it("메모는 건너뛰고 그 컷 줄 끝에만 적으며, 컷 수와 대사는 그대로다", () => {
    const script = writeCutDirection(SCRIPT, 2, CLOSE_LOW, "ko");
    expect(script.split("\n")).toEqual(["비 오는 복도.", "※ 우산은 빨간색", "민지: 약속은 꼭 지켜. [클로즈업, 로우 앵글]", "준호가 계단을 내려간다."]);
    expect(cutOf(script, 2)).toMatchObject({ speaker: "민지", dialogue: "약속은 꼭 지켜." });
    expect(readScriptCuts(script)).toHaveLength(3);
  });

  it("효과음은 그림에 넣을 글로 읽히고 장면이나 대사에는 섞이지 않는다", () => {
    for (const [lang, written] of [["ko", "[효과음: 쿵]"], ["en", "[SFX: 쿵]"]] as const) {
      const script = writeCutDirection(SCRIPT, 3, THUD, lang);
      expect(readScriptCuts(script)[2]).toBe(`준호가 계단을 내려간다. ${written}`);
      expect(cutOf(script, 3)).toMatchObject({ suggestedSfx: "쿵", stageDirection: "준호가 계단을 내려간다." });
      expect(hasCutDirection(script, 3, THUD)).toBe(true);
    }
  });

  it("이미 적힌 샷이나 효과음은 새것으로 바꾸고, 다른 지시는 남긴다", () => {
    const shot = writeCutDirection("민지: 가자. [롱 샷, 손에 편지] [배경: 노을]", 1, CLOSE_LOW, "ko");
    expect(shot).toBe("민지: 가자. [손에 편지] [배경: 노을] [클로즈업, 로우 앵글]");
    expect(writeCutDirection("문이 닫힌다. (효과음: 쾅) [롱 샷]", 1, THUD, "ko")).toBe("문이 닫힌다. [롱 샷] [효과음: 쿵]");
    expect(writeCutDirection("효과음: 쾅", 1, THUD, "ko")).toBe("[효과음: 쿵]");
  });

  it("같은 연출을 다시 적어도 늘어나지 않고, 없는 컷이면 대본을 바꾸지 않는다", () => {
    for (const direction of [CLOSE_LOW, THUD]) {
      const once = writeCutDirection(SCRIPT, 1, direction, "ko");
      expect(hasCutDirection(SCRIPT, 1, direction)).toBe(false);
      expect(writeCutDirection(once, 1, direction, "ko")).toBe(once);
      expect(writeCutDirection(SCRIPT, 9, direction, "ko")).toBe(SCRIPT);
      expect(hasCutDirection(SCRIPT, 9, direction)).toBe(false);
    }
  });
});

describe("영어로 적은 샷 지시", () => {
  it("영어 낱말도 읽고, 다른 낱말 속 글자는 샷으로 보지 않는다", () => {
    expect(readShotDirection("Mia waits. [Extreme close-up, eye level]")).toEqual({ shotScale: "extreme-close-up", cameraAngle: "eye-level" });
    expect(readShotDirection("[medium close up]").shotScale).toBe("close-up");
    expect(readShotDirection("[wide shot] [Dutch angle]")).toEqual({ shotScale: "long-shot", cameraAngle: "dutch-tilt" });
    expect(readShotDirection("[bird’s eye view]").shotScale).toBe("birds-eye");
    expect(readShotDirection("[focus on the letter]")).toEqual({ shotScale: undefined, cameraAngle: undefined });
    expect(readShotDirection("A close-up of the letter.")).toEqual({ shotScale: undefined, cameraAngle: undefined });
  });
});

describe("AI가 답한 뒤에 컷이 밀렸을 때", () => {
  const sceneId = cutSceneId(readScriptCuts(SCRIPT)[1]!);

  it("앞에 컷이 늘거나 연출을 더해도 같은 컷을 찾는다", () => {
    expect(findSceneCut(SCRIPT, sceneId, 2)).toBe(2);
    expect(findSceneCut(`새 첫 컷.\n${SCRIPT}`, sceneId, 2)).toBe(3);
    const directed = writeCutDirection(writeCutDirection(SCRIPT, 2, CLOSE_LOW, "ko"), 2, THUD, "ko");
    expect(findSceneCut(directed, sceneId, 2)).toBe(2);
  });

  it("그 컷이 없어졌거나 같은 글이 여럿이라 알 수 없으면 짐작하지 않는다", () => {
    expect(findSceneCut("비 오는 복도.\n민지: 아니야.", sceneId, 2)).toBeNull();
    expect(findSceneCut("새 컷.\n빈 컷.\n민지: 약속은 꼭 지켜.\n민지: 약속은 꼭 지켜.", sceneId, 2)).toBeNull();
  });
});
