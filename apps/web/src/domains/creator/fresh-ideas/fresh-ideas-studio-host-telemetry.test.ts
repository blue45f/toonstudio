import { describe, expect, it } from "vitest";

import { extractEpisodeTelemetryForFreshIdeas } from "./fresh-ideas-episode-telemetry-adapter";
import {
  buildGrowthIpEpisodeTelemetrySource,
  buildStoryPlanningEpisodeTelemetrySource,
} from "./fresh-ideas-studio-host-telemetry";

describe("Fresh Ideas Studio Host Telemetry Adapters", () => {
  it("maps Growth IP adaptation beats and voice dialogues to measured episode telemetry and falls back cleanly when empty", () => {
    expect(
      buildGrowthIpEpisodeTelemetrySource({
        remixTitleKo: "빈 프로젝트",
        hasWorldLore: false,
      }),
    ).toBeUndefined();

    const source = buildGrowthIpEpisodeTelemetrySource({
      remixTitleKo: "침수 서고 런칭 노트",
      hasWorldLore: true,
      firstAdaptationEpisode: {
        title: "1화 · 심층 서고의 열쇠",
        beats: ["열쇠가 수면 아래에서 빛난다.", "무언가 책장 사이로 스쳐 지나간다."],
      },
      voiceDialogues: [
        { episode: 1, panel: 1, text: "저 열쇠만 건지면 기록실을 열 수 있어." },
        { episode: 1, panel: 3, text: "" },
      ],
    });
    expect(source).toBeDefined();
    const snapshot = extractEpisodeTelemetryForFreshIdeas(source);
    expect(snapshot.mode).toBe("measured-episode");
    expect(snapshot.cutCount).toBe(3);
    expect(snapshot.bg3dCutCount).toBe(1);
    expect(snapshot.silentActionCutCount).toBe(1);
  });

  it("maps Story Planning active episode turning points and world lore count into measured telemetry", () => {
    expect(
      buildStoryPlanningEpisodeTelemetrySource({
        plan: { episodeNumber: 1, title: "", logline: "", synopsis: "", turningPoints: [] },
        worldLoreCount: 0,
      }),
    ).toBeUndefined();

    const source = buildStoryPlanningEpisodeTelemetrySource({
      plan: {
        episodeNumber: 4,
        title: "잠긴 수문",
        logline: "수문 개방 직전 마지막 봉인이 흔들린다.",
        turningPoints: ["봉인 균열 발견", "수문 레버 가동", "역류 경고음 발생"],
      },
      worldLoreCount: 2,
    });
    const snapshot = extractEpisodeTelemetryForFreshIdeas(source);
    expect(snapshot.mode).toBe("measured-episode");
    expect(snapshot.episodeNumber).toBe(4);
    expect(snapshot.cutCount).toBe(3);
    expect(snapshot.bg3dCutCount).toBe(1);
  });
});
