import { describe, expect, it } from "vitest";

import {
  advanceSerialEpisodeStage,
  auditManuscriptAndProductionPack,
  buildEnterpriseTrackDeliverablePack,
  exportSharedWorldviewBundle,
  loadSerialProductionBoard,
  parseSharedWorldviewBundle,
  removeSerialProductionEpisode,
  runAutonomousProductionAgent,
  SERIAL_BOARD_MAX_EPISODES,
  SERIAL_PRODUCTION_BOARD_KEY,
  SERIAL_PRODUCTION_BOARD_NAMESPACE,
  SHARED_WORLDVIEW_MAX_BYTES,
  upsertSerialProductionEpisode,
  type SerialProductionBoardDb,
} from "./serial-production-agent-and-qa-engine";
import type { StoryboardCutSpec } from "./cut-script-consistency-workbench-engine";
import type { SerialWorldviewWikiReport } from "./serial-worldview-wiki-engine";

function makeMemoryDb(initialRaw: string | null = null): {
  db: SerialProductionBoardDb;
  setConflictCount: (count: number) => void;
  getRaw: () => string | null;
} {
  let raw: string | null = initialRaw;
  let conflicts = 0;
  return {
    setConflictCount: (count) => {
      conflicts = count;
    },
    getRaw: () => raw,
    db: {
      kvGet: async (ns, key) => {
        if (ns !== SERIAL_PRODUCTION_BOARD_NAMESPACE || key !== SERIAL_PRODUCTION_BOARD_KEY) return null;
        return raw;
      },
      kvCompareAndSet: async (ns, key, expected, next) => {
        if (ns !== SERIAL_PRODUCTION_BOARD_NAMESPACE || key !== SERIAL_PRODUCTION_BOARD_KEY) return false;
        if (conflicts > 0) {
          conflicts -= 1;
          return false;
        }
        if (raw !== expected) return false;
        raw = next;
        return true;
      },
    },
  };
}

function makeCuts(): StoryboardCutSpec[] {
  return [
    {
      id: "cut-1",
      index: 1,
      shotType: "wide",
      actionSummaryKo: "비 내리는 궁궐 앞에 선다.",
      speaker: "서연",
      dialogue: "정말 이 문 너머일까?",
      emotionKo: "긴장",
      locationKo: "궁궐",
      propHints: ["열쇠"],
    },
    {
      id: "cut-2",
      index: 2,
      shotType: "closeup",
      actionSummaryKo: "도현이 그림자 속에서 나타난다.",
      speaker: "도현",
      dialogue: "늦었어. 이미 봉인이 열렸거든.",
      emotionKo: "격앙",
      locationKo: "궁궐",
      propHints: ["봉투"],
    },
    {
      id: "cut-3",
      index: 3,
      shotType: "low-angle",
      actionSummaryKo: "붉은 인장이 빛난다.",
      speaker: "서연",
      dialogue: "물러서지 않겠어!",
      emotionKo: "격앙",
      locationKo: "서재",
      propHints: ["열쇠"],
    },
    {
      id: "cut-4",
      index: 4,
      shotType: "two-shot",
      actionSummaryKo: "두 사람이 시선을 맞춘다.",
      speaker: "도현",
      dialogue: "그럼 끝까지 가 보자.",
      emotionKo: "집중",
      locationKo: "서재",
      propHints: [],
    },
  ];
}

describe("serial-production-agent-and-qa-engine", () => {
  it("5개 기업 공정 트랙별 검수와 납품 시트를 정확히 생성한다", () => {
    const cuts = makeCuts();

    const animaticQa = auditManuscriptAndProductionPack({
      scriptText: "[컷 1]\n서연: \"시작\"",
      cuts,
      trackId: "animation-animatic",
      worldRules: ["보름달에만 봉인 해제"],
      hasLockedDna: true,
      assetDrawerCount: 2,
      rightsStatus: "owned",
    });
    expect(animaticQa.readyForDelivery).toBe(true);
    const animaticPack = buildEnterpriseTrackDeliverablePack({
      trackId: "animation-animatic",
      titleKo: "궁궐의 봉인",
      cuts,
      qaReport: animaticQa,
      linkedAssetCount: 2,
    });
    expect(animaticPack.markdown).toContain("24fps 애니매틱 노출 시트");
    expect(animaticPack.markdown).toContain("00:00.0");

    const shortformPack = buildEnterpriseTrackDeliverablePack({
      trackId: "enterprise-shortform",
      titleKo: "캠페인 숏폼",
      cuts,
      qaReport: animaticQa,
      linkedAssetCount: 1,
    });
    expect(shortformPack.markdown).toContain("훅(0~3초)");
    expect(shortformPack.markdown).toContain("CTA·엔딩");

    const dramaPack = buildEnterpriseTrackDeliverablePack({
      trackId: "drama-storyboard",
      titleKo: "드라마 1부",
      cuts,
      qaReport: animaticQa,
      linkedAssetCount: 1,
    });
    expect(dramaPack.markdown).toContain("출연진 콜시트");
    expect(dramaPack.markdown).toContain("서연");

    // 웹소설 본문 단독 입력은 빈 원고 차단이 아닌 시점 혼용 경고만 발생한다.
    const novelQa = auditManuscriptAndProductionPack({
      scriptText: "",
      novelText: "나는 창밖을 보았다. 그때 그녀는 조용히 웃으며 \"괜찮아.\"라고 말했다.",
      cuts: [],
      trackId: "webnovel-qa",
      worldRules: [],
      hasLockedDna: false,
      assetDrawerCount: 0,
      rightsStatus: "unknown",
    });
    expect(novelQa.blockerCount).toBe(0);
    expect(novelQa.findings.some((f) => f.code === "webnovel-pov-mix")).toBe(true);

    const emptyBlocker = auditManuscriptAndProductionPack({
      scriptText: "   ",
      novelText: "   ",
      cuts: [],
      trackId: "webtoon-serial",
      worldRules: [],
      hasLockedDna: false,
      assetDrawerCount: 0,
      rightsStatus: "unknown",
    });
    expect(emptyBlocker.blockerCount).toBe(1);
    expect(emptyBlocker.readyForDelivery).toBe(false);
    expect(emptyBlocker.score).toBe(0);
  });

  it("자율 제작 에이전트가 기존 단계 보존 플래그와 5단계 실행 로그를 반환한다", async () => {
    const { db } = makeMemoryDb();
    await upsertSerialProductionEpisode({ episodeNumber: 3, titleKo: "3화", trackId: "enterprise-shortform", stage: "coloring", cutCount: 4 }, db);

    const res = runAutonomousProductionAgent({
      trackId: "enterprise-shortform",
      episodeNumber: 3,
      titleKo: "3화 하이라이트",
      dueDateIso: "2027-02-15",
      assignedRoleKo: "연출 PD",
      scriptText: "[컷 1]\n서연: \"시작\"",
      cuts: makeCuts(),
      worldRules: ["궁궐 밤 출입 금지"],
      hasLockedDna: true,
      assetDrawerCount: 1,
      rightsStatus: "owned",
    });
    expect(res.steps).toHaveLength(5);
    expect(res.steps.every((step) => step.status === "done")).toBe(true);
    const updated = await upsertSerialProductionEpisode(res.suggestedEpisode, db);
    expect(updated[0]!.stage).toBe("coloring");
  });

  it("컷 없는 비소설 공정은 자동 검수 차단, 소설 원고 단독은 유효한 검수로 보존한다", () => {
    const base = {
      episodeNumber: 1, titleKo: "회차", scriptText: "", novelText: "서연은 창밖을 보았다.",
      cuts: [], worldRules: ["장소 규칙"], hasLockedDna: true, assetDrawerCount: 0, rightsStatus: "owned" as const,
    };
    for (const trackId of ["webtoon-serial", "enterprise-shortform", "drama-storyboard", "animation-animatic"] as const) {
      const result = runAutonomousProductionAgent({ ...base, trackId });
      expect(result.qaReport).toMatchObject({ readyForDelivery: false, score: 0, blockerCount: 1 });
      expect(result.suggestedEpisode).toMatchObject({ stage: "script", qaStatus: "blocked" });
      expect(result.deliverable.json).toMatchObject({ readyForDelivery: false, rows: [], verificationScope: "automated-manuscript-plan", productionCompletionVerified: false });
    }
    const novel = runAutonomousProductionAgent({ ...base, trackId: "webnovel-qa" });
    expect(novel.qaReport.readyForDelivery).toBe(true);
    expect(novel.suggestedEpisode).toMatchObject({ stage: "script", qaStatus: "ready" });
    const actualCuts = runAutonomousProductionAgent({ ...base, trackId: "enterprise-shortform", cuts: makeCuts(), scriptText: "[컷 1] 시작" });
    expect(actualCuts.qaReport.readyForDelivery).toBe(true);
    expect(actualCuts.suggestedEpisode).toMatchObject({ stage: "storyboard", qaStatus: "ready" });
    expect(actualCuts.deliverable.json).toMatchObject({ readyForDelivery: true, productionCompletionVerified: false });
  });

  it("기존 최종 단계는 이력으로 남고 최신 차단 상태는 별개로 기록한다; 수동 최종 단계는 현재 검수를 요구한다", async () => {
    const { db, getRaw } = makeMemoryDb(JSON.stringify({ schemaMarker: 1, episodes: [{
      id: "legacy", episodeNumber: 1, titleKo: "기존 회차", trackId: "enterprise-shortform",
      stage: "qa-ready", cutCount: 4, qaScore: 90, updatedAtIso: "2027-01-02T00:00:00Z",
    }] }));
    expect((await loadSerialProductionBoard(db))[0]).toMatchObject({ stage: "qa-ready", qaStatus: "unverified" });
    const before = getRaw();
    expect(before).not.toContain("qaStatus");
    const blocked = await upsertSerialProductionEpisode({
      episodeNumber: 1, titleKo: "변경", trackId: "enterprise-shortform", cutCount: 0, qaScore: 0,
      qaStatus: "blocked", stage: "script", preserveExistingStage: true,
    }, db);
    expect(blocked[0]).toMatchObject({ stage: "qa-ready", qaStatus: "blocked", qaScore: 0 });
    expect((await loadSerialProductionBoard(db))[0]).toMatchObject({ qaStatus: "blocked" });
    const manual = await upsertSerialProductionEpisode({
      episodeNumber: 2, titleKo: "수동 회차", trackId: "enterprise-shortform", stage: "lettering", cutCount: 0, qaScore: 0, qaStatus: "blocked",
    }, db);
    const id = manual.find((episode) => episode.episodeNumber === 2)!.id;
    const beforeRejected = getRaw();
    await expect(advanceSerialEpisodeStage(id, db)).rejects.toThrow("자동 검수");
    expect(getRaw()).toBe(beforeRejected);
    await upsertSerialProductionEpisode({
      id, episodeNumber: 2, titleKo: "수동 회차", trackId: "enterprise-shortform", cutCount: 4, qaScore: 90,
      qaStatus: "ready", preserveExistingStage: true,
    }, db);
    expect((await advanceSerialEpisodeStage(id, db)).find((episode) => episode.id === id)).toMatchObject({
      stage: "qa-ready", qaStatus: "ready",
    });
    await expect(upsertSerialProductionEpisode({
      episodeNumber: 3, titleKo: "잘못된 완료", trackId: "enterprise-shortform", stage: "qa-ready", cutCount: 0, qaScore: 90, qaStatus: "ready",
    }, db)).rejects.toThrow("자동 검수");
  });

  it("손상/상위 스키마 데이터를 무음 덮어쓰기하지 않고 48화 한도 및 CAS 재시도를 지킨다", async () => {
    const corrupt = makeMemoryDb("{invalid json");
    await expect(loadSerialProductionBoard(corrupt.db)).rejects.toThrow("손상");
    await expect(
      upsertSerialProductionEpisode({ episodeNumber: 1, titleKo: "1화", trackId: "webtoon-serial", cutCount: 4 }, corrupt.db),
    ).rejects.toThrow("덮어쓰기를 중단");
    expect(corrupt.getRaw()).toBe("{invalid json");

    const futureSchema = makeMemoryDb(JSON.stringify({ schemaMarker: 99, episodes: [] }));
    await expect(loadSerialProductionBoard(futureSchema.db)).rejects.toThrow("지원하지 않는");

    const { db, setConflictCount } = makeMemoryDb();
    setConflictCount(1);
    const afterUpsert = await upsertSerialProductionEpisode(
      {
        episodeNumber: 1,
        titleKo: "1화 궁궐의 문\n주입",
        trackId: "webtoon-serial",
        dueDateIso: "2027-02-30",
        cutCount: 4,
      },
      db,
    );
    expect(afterUpsert).toHaveLength(1);
    expect(afterUpsert[0]!.titleKo).not.toContain("\n");
    expect(afterUpsert[0]!.dueDateIso).toBe("");

    const id = afterUpsert[0]!.id;
    const afterAdvance = await advanceSerialEpisodeStage(id, db);
    expect(afterAdvance[0]!.stage).toBe("storyboard");
    const afterRemove = await removeSerialProductionEpisode(id, db);
    expect(afterRemove).toEqual([]);

    setConflictCount(3);
    await expect(
      upsertSerialProductionEpisode({ episodeNumber: 2, titleKo: "2화", trackId: "webtoon-serial", cutCount: 4 }, db),
    ).rejects.toThrow("동시에 변경");

    // 48화 초과 거부
    for (let ep = 1; ep <= SERIAL_BOARD_MAX_EPISODES; ep += 1) {
      await upsertSerialProductionEpisode({ episodeNumber: ep, titleKo: `${ep}화`, trackId: "webtoon-serial", cutCount: 4 }, db);
    }
    await expect(
      upsertSerialProductionEpisode({ episodeNumber: 49, titleKo: "49화", trackId: "webtoon-serial", cutCount: 4 }, db),
    ).rejects.toThrow("최대 48화");
  });

  it("공유 세계관 바이블 JSON 라운드트립과 한글 UTF-8 2MB 초과·잘못된 스키마 거부를 검증한다", () => {
    const report: SerialWorldviewWikiReport = {
      titleKo: "궁궐의 봉인",
      inferredEraKo: "조선·사극",
      frameCount: 4,
      characters: [
        {
          id: "c-1",
          nameKo: "서연",
          appearanceCount: 3,
          speechStyleKo: "반말",
          dominantToneKo: "긴장·경계",
          traitTags: ["추진력"],
          sampleQuote: "물러서지 않아.",
        },
      ],
      worldRules: [
        { category: "복선", labelKo: "보름달 봉인", noteKo: "보름달 밤에만 열린다", evidenceCount: 2 },
      ],
      readerRetentionTipsKo: [],
      soundtrackCueKo: "저음 드론",
      shortformCrops: [],
      interactiveBranches: [],
      summaryKo: "요약",
      markdown: "# 궁궐의 봉인",
    };
    const exported = exportSharedWorldviewBundle(report, ["#1f4435", "invalid"], "서연: \"이건 비밀이야.\"");
    const roundtripped = parseSharedWorldviewBundle(JSON.stringify(exported));
    expect(roundtripped.titleKo).toBe("궁궐의 봉인");
    expect(roundtripped.stylePaletteHexes).toEqual(["#1F4435"]);
    expect(roundtripped.characters[0]!.nameKo).toBe("서연");

    expect(() => parseSharedWorldviewBundle("{\"bundleKind\":\"other\"}")).toThrow("툰스튜디오 세계관 바이블 형식이 아니에요.");
    // 한글은 UTF-16 length가 70만 자여도 UTF-8로는 2MB를 초과한다.
    const koreanOversize = "가".repeat(Math.ceil(SHARED_WORLDVIEW_MAX_BYTES / 3) + 100);
    expect(koreanOversize.length).toBeLessThan(SHARED_WORLDVIEW_MAX_BYTES);
    expect(() => parseSharedWorldviewBundle(koreanOversize)).toThrow("2MB");
  });

  it("UTF-16 서로게이트 쌍 절단 방지·빈 마감일 삭제·웹소설 대사 비중·1단계 본문 분석을 검증한다", async () => {
    // 1. 서로게이트 쌍(😀 = U+1F600 = \uD83D\uDE00) 경계 절단 시 말단 high surrogate가 남지 않아야 한다.
    const emojiTitle = `${"가".repeat(99)}😀`;
    expect(emojiTitle.length).toBe(101);
    const { db } = makeMemoryDb();
    const emojiRows = await upsertSerialProductionEpisode(
      { episodeNumber: 1, titleKo: emojiTitle, trackId: "webtoon-serial", dueDateIso: "2027-03-10", cutCount: 2 },
      db,
    );
    const savedTitle = emojiRows[0]!.titleKo;
    expect(savedTitle).toBe("가".repeat(99));
    expect(savedTitle.charCodeAt(savedTitle.length - 1)).not.toBeGreaterThanOrEqual(0xd800);

    // 2. dueDateIso에 빈 문자열을 넘기면 기존 마감일이 삭제되고, undefined면 유지된다.
    const kept = await upsertSerialProductionEpisode(
      { episodeNumber: 1, titleKo: "1화", trackId: "webtoon-serial", cutCount: 2 },
      db,
    );
    expect(kept[0]!.dueDateIso).toBe("2027-03-10");
    const cleared = await upsertSerialProductionEpisode(
      { episodeNumber: 1, titleKo: "1화", trackId: "webtoon-serial", dueDateIso: "", cutCount: 2 },
      db,
    );
    expect(cleared[0]!.dueDateIso).toBe("");

    // 3 & 4. webnovel-qa + novelText 단독일 때 대사 비중 계산 및 1단계 done/문구 확인
    const novelText = "그녀는 조용히 창밖을 보며 말했다. \"정말 괜찮아?\" 바람이 스쳤다. “응, 걱정 마.”";
    const expectedDialogueChars = "정말 괜찮아?".length + "응, 걱정 마.".length;
    const expectedRatio = Math.round(Math.min(100, (expectedDialogueChars / novelText.length) * 100));
    const novelAgent = runAutonomousProductionAgent({
      trackId: "webnovel-qa",
      episodeNumber: 1,
      titleKo: "소설 1화",
      scriptText: "",
      novelText,
      cuts: [],
      worldRules: ["시간 규칙"],
      hasLockedDna: true,
      assetDrawerCount: 0,
      rightsStatus: "owned",
    });
    expect(novelAgent.deliverable.json.dialogueRatioPct).toBe(expectedRatio);
    expect(novelAgent.deliverable.json.dialogueRatioPct).toBeGreaterThan(0);
    expect(novelAgent.steps[0]).toMatchObject({
      id: "parse-script",
      status: "done",
      detailKo: `소설 본문 ${novelText.length}자 분석 완료`,
    });
    expect(novelAgent.suggestedEpisode.dueDateIso).toBeUndefined();
  });
});
