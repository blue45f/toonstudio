import {
  runAssistBangpaeyeonSsireumSatbaTaekkyeonMaedeupDirector,
  runAssistDavyLampRickshawDivingDressSwitchboardSundialDirector,
  runAssistEnigmaMorseDarkroomLetterpressPhonographDirector,
  runAssistF1KerbWrcRollcageSkydivingSurfingYachtDirector,
  runAssistGlassblowingLuthierDiamondLoupeShoemakerDirector,
  runAssistHahoeMaskLianpuKabukiTogaThuribleDirector,
  runAssistJangdokdaeKimjangHanjiOnggiNajeonchilgiDirector,
  runAssistJongmyoGayageumGeomungoDaegeumJangguDirector,
  runAssistMarshallerLighthouseAntarcticObservatoryClockDirector,
  runAssistOceanLiner4FunnelStreetcarBiplaneSemaphoreDirector,
  runAssistPipeOrganPedalHarpAccordionBagpipeDirector,
  runAssistWineBarriqueCheeseJamonChocolatePotStillDirector,
  type RunWave30LocalizeAssistOptions,
  type Wave30LocalizeAssistInput,
  type Wave30LocalizeAssistResult,
} from "./assist/assist-localize";
import {
  runAssistCollarTieLapelNecklineLockDirector,
  runAssistCompanionFamiliarScaleLockDirector,
  runAssistInteriorRoomGeographyLockDirector,
  runAssistScrollPaceSilentBeatRhythmDirector,
  runAssistSubsurfaceScatteringTearSpecularLockDirector,
  runAssistTattooStigmaUvTopologyLockDirector,
  type Phase6EcosystemEnvelope,
} from "./assist/assist-ecosystem-suite";
import type {
  RunWebtoonProductionAssistOptions,
  WebtoonProductionAssistInput,
} from "./assist/assist-webtoon-production-schemas";

export interface OneClickDirection {
  readonly id: string;
  readonly ko: string;
  readonly en: string;
  /** AI가 쓴 한 줄을 돌려준다. AI 결과를 받지 못하면 던진다. */
  readonly write: (input: WebtoonProductionAssistInput) => Promise<string>;
}

/** 버튼 막대 하나의 문구와 버튼. */
export interface OneClickDirectionGroup {
  readonly testId: string;
  readonly titleKo: string;
  readonly titleEn: string;
  readonly descriptionKo: string;
  readonly descriptionEn: string;
  readonly directions: readonly OneClickDirection[];
}

const PERIOD_DESCRIPTION = {
  descriptionKo:
    "누르면 AI가 대본을 읽고, 그릴 때 틀리기 쉬운 부분을 한 줄로 적어 대본 끝에 넣어요. 그리기 전에 실제 자료로 한 번 더 확인해 주세요.",
  descriptionEn:
    "AI reads your script and adds one line at the end about a detail that is easy to draw wrong. Check it against real references before drawing.",
} as const;

// 실패했을 때 기본 템플릿을 받으면 예시 문장이 작가의 대본에 들어가므로, 템플릿 대신 오류를 받는다.
const LIVE_ONLY = { fallbackOnError: false } as const;

function sceneDirection<TReport>(
  id: string,
  ko: string,
  en: string,
  run: (
    input: WebtoonProductionAssistInput,
    options: RunWebtoonProductionAssistOptions,
  ) => Promise<Phase6EcosystemEnvelope<TReport>>,
  pick: (report: TReport) => string,
): OneClickDirection {
  return {
    id,
    ko,
    en,
    write: async (input) => {
      const envelope = await run(input, LIVE_ONLY);
      if (envelope.source !== "claude-live") throw new Error(envelope.fallbackReason ?? "");
      return pick(envelope.report);
    },
  };
}

function periodDirection<TData>(
  id: string,
  ko: string,
  en: string,
  linePrefix: string,
  run: (
    input: Wave30LocalizeAssistInput,
    options: RunWave30LocalizeAssistOptions,
  ) => Promise<Wave30LocalizeAssistResult<TData>>,
  pick: (data: TData) => string,
): OneClickDirection {
  return {
    id,
    ko,
    en,
    write: async (input) => {
      const result = await run(
        { episodeTitle: "1화", genre: input.genre ?? "", scriptSummary: input.scriptText?.trim() || ko },
        LIVE_ONLY,
      );
      return `[${linePrefix}] ${pick(result.data)}`;
    },
  };
}

export const SCENE_DIRECTION_GROUP: OneClickDirectionGroup = {
  testId: "wave15-17-consistency-quick-bar",
  titleKo: "연출 지시 한 줄 쓰기",
  titleEn: "Write one direction line",
  descriptionKo: "누르면 AI가 대본을 읽고, 컷마다 달라지기 쉬운 부분을 한 줄로 적어 대본 끝에 넣어요.",
  descriptionEn: "AI reads your script and adds one line at the end about a detail that tends to drift between panels.",
  directions: [
    sceneDirection("wave15-collar-tie-lock-btn", "옷깃·단추·넥타이", "Collar, buttons, tie", runAssistCollarTieLapelNecklineLockDirector, (report) => report.readyNecklineGuardLine),
    sceneDirection("wave15-tattoo-stigma-uv-btn", "문신·표식 위치", "Tattoos and marks", runAssistTattooStigmaUvTopologyLockDirector, (report) => report.readyStigmaUvGuardLine),
    sceneDirection("wave15-companion-scale-btn", "동물·소환수 크기", "Pet and creature size", runAssistCompanionFamiliarScaleLockDirector, (report) => report.readyCompanionGuardLine),
    sceneDirection("wave15-interior-geography-btn", "실내 배치·문 방향", "Room layout and doors", runAssistInteriorRoomGeographyLockDirector, (report) => report.readyRoomGeographyGuardLine),
    sceneDirection("wave15-silent-beat-rhythm-btn", "대사 없는 여운", "Silent beat", runAssistScrollPaceSilentBeatRhythmDirector, (report) => report.readySilentBeatGuardLine),
    sceneDirection("wave15-sss-tear-specular-btn", "역광·눈물 빛", "Backlight and tears", runAssistSubsurfaceScatteringTearSpecularLockDirector, (report) => report.readySssTearGuardLine),
  ],
};

export const HERITAGE_DIRECTION_GROUP: OneClickDirectionGroup = {
  testId: "wave57-59-domain-consistency-bar",
  titleKo: "전통·공예·스포츠·특수 시설 고증",
  titleEn: "Heritage, craft, sports, and special sites",
  ...PERIOD_DESCRIPTION,
  directions: [
    periodDirection("period-court-music-btn", "국악·종묘제례악", "Korean court music", "국악고증", runAssistJongmyoGayageumGeomungoDaegeumJangguDirector, (data) => data.gayageum12AnjokAndGeomungoSuldaeKo),
    periodDirection("period-mask-toga-btn", "하회탈, 경극, 토가", "Hahoe masks, Peking opera, togas", "가면/토가", runAssistHahoeMaskLianpuKabukiTogaThuribleDirector, (data) => data.hahoeSplitChinAndPekingLianpuColorKo),
    periodDirection("period-organ-harp-btn", "오르간, 하프, 백파이프", "Organ, harp, bagpipes", "클래식악기", runAssistPipeOrganPedalHarpAccordionBagpipeDirector, (data) => data.pedalHarp47StringRedCBlueFRightShoulderKo),
    periodDirection("period-motorsport-btn", "F1, WRC, 서핑, 요트", "F1, WRC, surfing, yachts", "익스트림스포츠", runAssistF1KerbWrcRollcageSkydivingSurfingYachtDirector, (data) => data.f1ApexKerbTireCompoundAndWrcRollcageKo),
    periodDirection("period-special-site-btn", "마샬러, 등대, 시계탑", "Marshallers, lighthouses, clock towers", "특수시설", runAssistMarshallerLighthouseAntarcticObservatoryClockDirector, (data) => data.observatoryDomeSlitAndClockTowerEscapementKo),
    periodDirection("period-craft-btn", "유리, 루시어, 보석루페", "Glassblowing, luthiers, gem loupes", "명장공예", runAssistGlassblowingLuthierDiamondLoupeShoemakerDirector, (data) => data.gemologist10xLoupeAtEyeAndLockingTweezersKo),
  ],
};

export const PERIOD_PROP_DIRECTION_GROUP: OneClickDirectionGroup = {
  testId: "wave60-62-domain-consistency-bar",
  titleKo: "근대 소품·전통 문화 고증",
  titleEn: "Period props and folk culture",
  ...PERIOD_DESCRIPTION,
  directions: [
    periodDirection("period-telegraph-print-btn", "에니그마, 암실, 활판", "Enigma, darkroom, letterpress", "근대통신/인쇄", runAssistEnigmaMorseDarkroomLetterpressPhonographDirector, (data) => data.trenchPeriscopeAndEnigma3RotorPlugboardKo),
    periodDirection("period-liner-biplane-btn", "4굴뚝여객선·복엽기", "Four-funnel liners, biplanes", "근대교통", runAssistOceanLiner4FunnelStreetcarBiplaneSemaphoreDirector, (data) => data.airshipMooringMastAndOceanLiner4thDummyFunnelKo),
    periodDirection("period-lamp-rickshaw-btn", "안전등, 인력거, 잠수모", "Safety lamps, rickshaws, diving helmets", "근대소품", runAssistDavyLampRickshawDivingDressSwitchboardSundialDirector, (data) => data.divingDress12BoltSwitchboardPatchAndSundialGnomonKo),
    periodDirection("period-onggi-hanji-btn", "장독대, 한지, 나전칠기", "Onggi, hanji, mother-of-pearl", "전통발효/공예", runAssistJangdokdaeKimjangHanjiOnggiNajeonchilgiDirector, (data) => data.jangdokdaeMejuStrawRopeAndKimjangBuriedOnggiKo),
    periodDirection("period-barrel-still-btn", "와인배럴, 하몽, 증류기", "Wine barrels, jamón, stills", "미식/양조", runAssistWineBarriqueCheeseJamonChocolatePotStillDirector, (data) => data.oakWineBarrique225LAndParmigianoSoundingHammerKo),
    periodDirection("period-kite-wrestling-btn", "방패연, 씨름샅바, 택견", "Shield kites, ssireum, taekkyeon", "민속/무예", runAssistBangpaeyeonSsireumSatbaTaekkyeonMaedeupDirector, (data) => data.danoSwingStandingWaitAndSsireumSatbaRightLoopKo),
  ],
};
