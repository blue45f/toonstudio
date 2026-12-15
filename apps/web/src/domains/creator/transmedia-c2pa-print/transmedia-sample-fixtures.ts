/**
 * Track-21 통합 데모·미리보기·테스트용 결정론적 샘플 픽스처 모음.
 */

import type { AccessibleEpisodeInput, VerticalWebtoonCutForPrint } from "./a11y-narration-and-tankobon-reflow";
import type { RgbaImageBuffer } from "./c2pa-and-ai-cloak-shield";
import type { RtlPageInput } from "./global-rtl-and-tategaki-typesetter";
import type { EpisodeStructuredScript } from "./transmedia-ip-compiler";

export const SAMPLE_TRANSMEDIA_EPISODE: EpisodeStructuredScript = Object.freeze<EpisodeStructuredScript>({
  episodeId: "ep07-clocktower",
  title: "7화 · 시계탑의 약속",
  locale: "ko-KR",
  bpm: 120,
  defaultVoiceLang: "ko-KR",
  cuts: [
    {
      cutId: "cut-01",
      sceneId: "roof_rain",
      sceneTitle: "비 내리는 시계탑 옥상",
      stageDirection: "굵은 빗줄기 사이로 시계탑 종소리가 울린다.",
      gutterAfterPx: 180,
      cameraMove: "dolly-parallax",
      dominantEmotion: "whisper",
      layers: [
        { id: "fg-rain", label: "전경 빗방울", depthBand: "foreground", parallaxFactor: 1.4 },
        { id: "mg-seoyeon", label: "중경 서연 실루엣", depthBand: "midground", parallaxFactor: 1.0 },
        { id: "bg-clocktower", label: "배경 야경 시계탑", depthBand: "background", parallaxFactor: 0.5 },
      ],
      sfxCues: [{ id: "sfx-bell", label: "시계탑 종소리", category: "ambient", assetSlug: "clock_bell" }],
      dialogues: [
        {
          id: "dlg-01",
          speakerId: "seoyeon",
          speakerName: "서연",
          text: "열두 시가 되기 전에 열쇠를 건네야 해.",
          emotion: "whisper",
          pauseAfterMs: 280,
        },
      ],
    },
    {
      cutId: "cut-02",
      sceneId: "roof_rain",
      sceneTitle: "대치하는 두 사람",
      stageDirection: "민준이 우산을 접고 한 걸음 다가선다.",
      gutterAfterPx: 260,
      cameraMove: "zoom-in",
      dominantEmotion: "anger",
      layers: [
        { id: "fg-umbrella", label: "전경 우산 끝", depthBand: "foreground" },
        { id: "mg-minjun", label: "중경 민준 클로즈업", depthBand: "midground" },
        { id: "bg-sky", label: "배경 먹구름", depthBand: "background" },
      ],
      sfxCues: [{ id: "sfx-thunder", label: "먼 천둥소리", category: "impact", assetSlug: "distant_thunder" }],
      dialogues: [
        {
          id: "dlg-02",
          speakerId: "minjun",
          speakerName: "민준",
          text: "그 열쇠를 넘기면 공방 기록이 전부 지워진다고!",
          emotion: "shout",
        },
      ],
      choices: [
        { id: "ch-handover", label: "열쇠를 믿고 건넨다", targetCutId: "cut-03" },
        { id: "ch-keep", label: "기록실을 먼저 지킨다", targetCutId: "cut-03" },
      ],
    },
    {
      cutId: "cut-03",
      sceneId: "archive_hall",
      sceneTitle: "아카이브 복도",
      stageDirection: "비상등이 켜지며 원고 보관함이 열린다.",
      gutterAfterPx: 140,
      cameraMove: "pan-down",
      dominantEmotion: "neutral",
      layers: [
        { id: "mg-vault", label: "중경 원고 보관함", depthBand: "midground" },
        { id: "bg-corridor", label: "배경 복도 원근", depthBand: "background" },
      ],
      dialogues: [
        {
          id: "dlg-03",
          speakerId: "seoyeon",
          speakerName: "서연",
          text: "원본 서명 해시는 이미 오프라인에 백업해 뒀어.",
          emotion: "joy",
        },
      ],
    },
  ],
});

/** 테스트 및 UI 미리보기용 결정론적 웹툰 컷 샘플 RGBA 버퍼를 생성한다. */
export function createSampleWebtoonCanvasBuffer(width = 32, height = 32): RgbaImageBuffer {
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const o = (y * width + x) * 4;
      const inPanelBorder = x < 2 || x >= width - 2 || y < 2 || y >= height - 2;
      const onInkLine = Math.abs(x - y) <= 1 || Math.abs(x - Math.floor(width * 0.65)) <= 1;
      if (inPanelBorder || onInkLine) {
        pixels[o] = 28;
        pixels[o + 1] = 32;
        pixels[o + 2] = 38;
      } else {
        pixels[o] = Math.min(255, 210 + Math.floor((x / width) * 35));
        pixels[o + 1] = Math.min(255, 204 + Math.floor((y / height) * 30));
        pixels[o + 2] = Math.min(255, 195 + Math.floor(((x + y) / (width + height)) * 35));
      }
      pixels[o + 3] = 255;
    }
  }
  return { pixels, width, height };
}

export const SAMPLE_ARABIC_RTL_PAGE: RtlPageInput = Object.freeze<RtlPageInput>({
  pageId: "ar-ep07-p01",
  pageWidth: 800,
  pageHeight: 1200,
  panels: [
    {
      panelId: "panel-left-watch",
      readingOrder: 1,
      x: 40,
      y: 40,
      width: 340,
      height: 460,
      elements: [
        { elementId: "el-hero-body", label: "주인공 상반신 포즈", kind: "general", flipPolicy: "mirror-artwork", x: 60, y: 120, width: 180, height: 300 },
        { elementId: "el-wristwatch", label: "왼손 손목시계(12:00 표시)", kind: "wristwatch", flipPolicy: "preserve-orientation", x: 220, y: 260, width: 48, height: 48 },
        { elementId: "el-signboard", label: "시계탑 간판(CLOCK 24)", kind: "signage-text", flipPolicy: "preserve-orientation", x: 20, y: 30, width: 140, height: 44 },
        { elementId: "el-balloon-1", label: "아랍어 대사 말풍선", kind: "general", x: 210, y: 40, width: 110, height: 90, isDialogueBalloon: true, tailSide: "left", text: "الساعة الآن 24 في برج ToonStudio!" },
      ],
    },
    {
      panelId: "panel-right-sword",
      readingOrder: 2,
      x: 420,
      y: 40,
      width: 340,
      height: 460,
      elements: [
        { elementId: "el-right-blade", label: "오른손 검 파지", kind: "handed-weapon", flipPolicy: "preserve-orientation", x: 40, y: 180, width: 120, height: 160 },
        { elementId: "el-heart-badge", label: "좌측 심장 문장 위치", kind: "heart-anatomy", flipPolicy: "preserve-orientation", x: 180, y: 190, width: 40, height: 40 },
      ],
    },
  ],
});

export const SAMPLE_JAPANESE_TATEGAKI_MARKUP =
  "「時計塔《とけいとう》の鍵《かぎ》は24時!?」って、約束《やくそく》したよね。";

export const SAMPLE_ACCESSIBLE_EPISODE: AccessibleEpisodeInput = Object.freeze<AccessibleEpisodeInput>({
  episodeId: "ep07-clocktower-a11y",
  title: "7화 · 시계탑의 약속 (접근성 오디오북)",
  language: "ko",
  chapterFileName: "ep07_clocktower",
  audioFileName: "ep07_narration",
  cuts: [
    {
      cutId: "a11y-cut-1",
      declaredReadingOrder: 1,
      sceneDescription: "빗줄기가 쏟아지는 밤, 서연이 시계탑 난간 옆에서 황동 열쇠를 움켜쥐고 있다.",
      characterExpressions: [{ characterName: "서연", expression: "긴장하며 결심한 눈빛" }],
      dialogues: [{ id: "ad-1", speakerName: "서연", text: "열두 시가 되기 전에 열쇠를 건네야 해." }],
      sfxItems: [{ label: "댕—", semanticMeaning: "시계탑 자정 예고 종소리" }],
    },
    {
      cutId: "a11y-cut-2",
      declaredReadingOrder: 2,
      sceneDescription: "민준이 우산을 접으며 젖은 석조 바닥을 가로질러 다가온다.",
      characterExpressions: [{ characterName: "민준", expression: "눈썹을 찌푸린 다급한 표정" }],
      dialogues: [{ id: "ad-2", speakerName: "민준", text: "그 열쇠를 넘기면 공방 기록이 전부 지워진다고!" }],
      sfxItems: [{ label: "우르릉", semanticMeaning: "구름 뒤에서 울리는 먼 천둥소리" }],
    },
  ],
});

export const SAMPLE_TANKOBON_CUTS: readonly VerticalWebtoonCutForPrint[] = Object.freeze<VerticalWebtoonCutForPrint[]>([
  {
    cutId: "tk-cut-01",
    title: "시계탑 옥상 도입 컷",
    heightRatio: 1.0,
    balloons: [{ balloonId: "b-01", textPreview: "열두 시가 다가오고 있어.", normX: 0.14, normY: 0.12, normWidth: 0.42, normHeight: 0.18 }],
  },
  {
    cutId: "tk-cut-02",
    title: "민준 클로즈업 컷",
    heightRatio: 1.1,
    balloons: [{ balloonId: "b-02", textPreview: "멈춰, 열쇠는 안 돼!", normX: 0.22, normY: 0.16, normWidth: 0.45, normHeight: 0.2 }],
  },
  { cutId: "tk-cut-03", title: "열쇠를 내미는 손 컷", heightRatio: 0.9 },
  {
    cutId: "tk-cut-04",
    title: "시계탑 종탑 개방 클라이맥스",
    heightRatio: 1.8,
    isClimaxSpread: true,
    dramaticWeight: 0.98,
    balloons: [{ balloonId: "b-spine-risk", textPreview: "지금이야, 기록을 열어!", normX: 0.45, normY: 0.25, normWidth: 0.14, normHeight: 0.16 }],
  },
  { cutId: "tk-cut-05", title: "아카이브 복도 엔딩 컷", heightRatio: 1.2 },
]);
