// 그림 목록 — 이름 · 종류 · 판 · 장면 · 씨앗 · 대체 글. 이름은 기능 이름이다(날짜·차수 없음).
// 대체 글은 "보이는 것" 한 문장. 이름표가 있는 그림은 이름표와 같은 말을 되풀이하지 않는다.
import { PLATE_ORDER } from "./palette.mjs";
import { createScene, drawScene } from "./scenes-draw.mjs";
import { characterScene, streetScene } from "./scenes-figure.mjs";
import { learnScene, motionScene } from "./scenes-motion.mjs";
import { storyScene, storyboardScene } from "./scenes-story.mjs";
import { assetDrawerScene, brushSwatchScene, proofMarksScene, releaseSlicesScene, twoCursorsScene, worldMapScene } from "./scenes-workflow.mjs";
import { galleryWallScene, rightsStampScene, threeCandidatesScene, versionStackScene } from "./scenes-workflow-share.mjs";
import { noticeBoardScene, productionBoardScene } from "./scenes-board.mjs";
import { EMPTY_CAUSES, emptyScene, uploadEmptyScene } from "./scenes-empty.mjs";
import { helpHeadScene } from "./scenes-head.mjs";
import { GENRES } from "./scenes-genre.mjs";

const entry = (name, plate, scene, seed, ko, en, extra = {}) => ({ name, kind: "entry", plate, scene, seed, alt: { ko, en }, ...extra });

export const MANUSCRIPT_ART_ENTRIES = [
  entry("draw", "vermilion", drawScene, 11, "펜이 컷 안에 굵은 먹 획을 긋는 원고 한 장", "A pen laying a bold ink stroke across a panel", { legacy: true, inline: true }),
  entry("create", "vermilion", createScene, 23, "붓이 먹을 튀기며 원고 세 칸을 채우는 장면", "A brush splashing ink to fill three panels", { legacy: true }),
  entry("story-board", "amber", storyScene, 31, "줄글이 화살표를 따라 세 컷 콘티가 되는 장면", "Prose lines turning into a three-panel storyboard", { legacy: true, inline: true }),
  entry("panel-plan", "vermilion", storyboardScene, 37, "번호를 단 여섯 칸 콘티와 읽는 차례 표시", "A numbered six-panel storyboard with reading order", { legacy: true }),
  entry("character-turnaround", "amber", characterScene, 41, "옷걸이에 걸린 재킷의 앞·옆·뒤 시트", "A jacket on a hanger shown from front, side and back", { legacy: true }),
  entry("street-scene", "blue", streetScene, 53, "소실점이 보이는 거리와 자전거·우산, 카메라 틀", "A street in perspective with a bicycle, an umbrella and a camera frame", { legacy: true }),
  entry("motion-frames", "green", motionScene, 61, "매달린 간판이 세 칸에서 흔들리는 연속 컷", "A hanging sign swinging across three panels", { legacy: true }),
  entry("sketch-to-ink", "blue", learnScene, 71, "파랑 밑그림 컷이 먹 펜 선 컷으로 바뀌는 장면", "A blue pencil sketch turning into an inked panel", { legacy: true }),
  entry("world-map", "teal", worldMapScene, 101, "접힌 지도 위 장소 핀 셋과 점선 길", "A folded map with three place pins and a dotted route"),
  entry("brush-swatch", "vermilion", brushSwatchScene, 103, "굵기가 다른 먹 획 세 줄과 G펜·붓", "Three ink strokes of different weights with a nib pen and a brush"),
  entry("two-cursors", "teal", twoCursorsScene, 107, "원고 한 장 위 커서 둘과 넘겨주는 화살표, 교정 핀", "Two cursors on one page with a hand-off arrow and a review pin"),
  entry("proof-marks", "vermilion", proofMarksScene, 109, "교정 부호가 표시된 원고와 승인 도장", "A proof page with correction marks and an approval stamp"),
  entry("release-slices", "amber", releaseSlicesScene, 113, "긴 세로 원고가 회차로 잘려 폰 화면에 들어가는 장면", "A long vertical page cut into episodes sliding into a phone"),
  entry("asset-drawer", "green", assetDrawerScene, 127, "서랍 속 말풍선 견본·톤 카드·배경 칸이 원고로 옮겨지는 장면", "Balloon samples, tone cards and backgrounds moving from a drawer onto a page"),
  entry("three-candidates", "blue", threeCandidatesScene, 131, "생각 풍선 속 후보 셋 중 하나에 찍힌 도장", "Three candidate sketches in thought balloons, one stamped"),
  entry("version-stack", "blue", versionStackScene, 137, "시간순으로 겹친 원고 넷과 되감기 화살표, 고른 판의 핀", "Four stacked versions with a rewind arrow and a pin on the chosen one"),
  entry("rights-stamp", "green", rightsStampScene, 139, "원고 옆 사용권 확인서의 체크 칸 셋과 확인 도장", "A license sheet with three checked boxes and a stamp beside a page"),
  entry("gallery-wall", "teal", galleryWallScene, 149, "표지 칸이 걸린 벽과 의견 말풍선 셋", "A wall of cover panels with three comment balloons"),
  entry("notice-board", "teal", noticeBoardScene, 151, "압정으로 꽂은 공고 쪽지 셋과 직무 도장", "Three pinned notices and a role stamp on a board"),
  entry("production-board", "teal", productionBoardScene, 157, "공정판에서 교정 핀을 거쳐 승인 도장으로 가는 세 칸", "Three panels from a process board to a review pin to an approval stamp"),
  ...EMPTY_CAUSES.flatMap((cause, causeIndex) => PLATE_ORDER.map((plate, plateIndex) => ({
    name: `empty-${cause.id}-${plate}`,
    kind: "empty",
    plate,
    scene: (card) => emptyScene(card, cause.id),
    seed: 201 + causeIndex * 10 + plateIndex,
    alt: cause.alt,
  }))),
  { name: "head-help", kind: "head", plate: "green", scene: helpHeadScene, seed: 301, alt: { ko: "찢긴 칸과 물음표, 검색 말풍선", en: "A torn panel, a question mark and a search balloon" } },
  { name: "upload-empty", kind: "empty", plate: "amber", scene: uploadEmptyScene, seed: 311, alt: { ko: "원고 몇 장이 폰 화면으로 미끄러져 들어가는 장면", en: "Pages sliding into a phone screen" } },
  ...GENRES.map((genre, index) => ({ name: `genre-${genre.id}`, kind: "genre", plate: genre.plate, scene: genre.scene, seed: 401 + index * 3, alt: genre.alt })),
];
