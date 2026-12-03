/**
 * 직군 28개·장르·도구의 ko·en 이름. `plaza-copy.ts`가 다시 내보낸다(바깥에서는 그쪽에서 가져온다).
 * 001.001–017의 labelEn은 작업 분야 모델의 영문 이름과 같다(시험으로 고정).
 */

import type { ExtendedWebtoonRoleCode, WebtoonGenreTag, WebtoonProductionTool } from "./plaza-types";

export interface PlazaRoleCopy {
  readonly labelKo: string;
  readonly labelEn: string;
  readonly summaryKo: string;
  readonly summaryEn: string;
  /** 괄호 앞 짧은 이름. 초안·미터 문장에 쓴다. */
  readonly shortKo: string;
  readonly shortEn: string;
}

function role(
  labelKo: string,
  labelEn: string,
  shortKo: string,
  shortEn: string,
  summaryKo: string,
  summaryEn: string,
): PlazaRoleCopy {
  return { labelKo, labelEn, shortKo, shortEn, summaryKo, summaryEn };
}

export const ROLE_COPY: Readonly<Record<ExtendedWebtoonRoleCode, PlazaRoleCopy>> = Object.freeze({
  "001.001": role("글 작가 (스토리·각색)", "Story & Adaptation Writer", "글 작가", "Story writer",
    "원작을 각색하거나 오리지널 줄거리와 회차 대본을 써요", "Adapts source novels or writes original outlines and episode scripts."),
  "001.002": role("콘티 작가 (연출·화면 설계)", "Storyboard Artist", "콘티 작가", "Storyboard artist",
    "글 콘티로 컷 흐름, 카메라 앵글, 말풍선 자리를 잡아요", "Turns the script into panel flow, camera angles and balloon placement."),
  "001.003": role("선화 작가 (펜선·인물·엑스트라)", "Line Art Assistant", "선화 작가", "Line artist",
    "러프 위에 인물 펜선, 옷 주름, 엑스트라 선화를 따요", "Inks characters, clothing folds and extras over the rough."),
  "001.004": role("밑색 담당 (레이어 분리 채색)", "Flats Assistant", "밑색 담당", "Flats artist",
    "정해진 팔레트로 부위별 밑색을 나누고 틈을 메워요", "Lays down flats by part from the set palette and fills the gaps."),
  "001.005": role("채색 작가 (명암·질감 표현)", "Coloring & Shading Artist", "채색 작가", "Colorist",
    "밑색 위에 명암과 금속·피부 같은 질감을 올려요", "Adds shading and textures like metal and skin over the flats."),
  "001.006": role("보정 작가 (색감·조명 연출)", "Color Grading Specialist", "보정 작가", "Color grader",
    "시간대와 감정에 맞게 색감과 빛을 맞추고 컷 사이 톤을 고르게 해요", "Grades color and light to the time and mood and evens tone across panels."),
  "001.007": role("배경 작가 (2D 배경 작화·리터칭)", "2D Background Artist", "배경 작가", "Background artist",
    "자연·이세계 배경을 그리고 3D 배경을 작화풍에 맞게 다듬어요", "Draws natural and fantasy backgrounds and retouches 3D ones to match the style."),
  "001.008": role("3D 배경 담당 (모델링·추출·배치)", "3D Background Specialist", "3D 배경 담당", "3D background artist",
    "스케치업·블렌더로 배경을 만들고 콘티 앵글에 맞춰 선과 질감을 뽑아요", "Builds backgrounds in SketchUp or Blender and exports lines and textures to the storyboard angles."),
  "001.009": role("캐릭터 작화 전담 (주연 데생·작감)", "Lead Character Artist", "캐릭터 작화", "Lead character artist",
    "주요 인물의 얼굴과 체형을 일정하게 지키고 중요한 컷을 맡아요", "Keeps the main cast on model and takes the key panels."),
  "001.010": role("SD/개그 컷 담당", "SD & Chibi Cut Artist", "SD 컷 담당", "Chibi artist",
    "회차 속 SD 개그 컷과 마스코트를 그려요", "Draws chibi gag panels and mascots."),
  "001.011": role("효과 담당 (이펙트·액션 연출)", "VFX & Action Effects Artist", "효과 담당", "Effects artist",
    "마법·검기·폭발·집중선 효과로 타격감을 살려요", "Adds magic, slashes, blasts and speed lines for impact."),
  "001.012": role("말풍선/타이포 담당 (효과음 작화)", "Speech Balloon & SFX Typography", "말풍선 담당", "Balloon & SFX artist",
    "감정에 맞는 말풍선과 손글씨 효과음을 배치해요", "Designs balloons to the mood and places hand-drawn sound effects."),
  "001.013": role("식자 담당 (대사 입력·식자 마감)", "Lettering Assistant", "식자 담당", "Letterer",
    "대본과 대조해 대사를 넣고 글꼴 위계를 정리해요", "Letters dialogue against the script and keeps the type hierarchy consistent."),
  "001.014": role("검수 담당 (작화·식자·출고 규격 검수)", "Quality Control Reviewer", "검수 담당", "QC reviewer",
    "소품·의상 오류, 오탈자, 빠진 레이어, 출고 해상도를 마지막으로 봐요", "Final check for prop and costume slips, typos, missing layers and output size."),
  "001.015": role("웹툰 PD (일정·외주 관리)", "Webtoon Producer (PD)", "웹툰 PD", "Producer",
    "분업 일정을 맞추고 세이브 원고와 소재 사용권을 챙겨요", "Coordinates the team schedule, buffer episodes and asset licenses."),
  "001.016": role("편집자 (기획·연재처 소통)", "Managing Editor", "편집자", "Editor",
    "스토리 피드백을 주고 연재처와 홍보를 협의해요", "Gives story feedback and works with the platform on promotion."),
  "001.017": role("후보정·원고 꾸미기 담당 (식자 전 마감)", "Post-Processing & Manuscript Finishing", "후보정 담당", "Finisher",
    "명암까지 끝난 원고에 효과·배경 블렌딩·광원을 더해 식자 전까지 마감해요", "Finishes shaded pages with effects, background blending and lighting before lettering."),
  "001.018": role("액션 콘티 전문 (합·카메라 워킹)", "Action storyboard specialist", "액션 콘티", "Action storyboarder",
    "전투 장면의 타격감, 동선, 스크롤 속도를 설계해요", "Designs impact, movement and scroll pacing for fight scenes."),
  "001.019": role("로판 드레스·장신구·원고 꾸미기 전문", "Rofan costume & jewelry detailer", "로판 장식 담당", "Costume detailer",
    "레이스·보석·프릴과 화려한 효과로 원고를 꾸며요", "Details lace, jewels, frills and decorative effects."),
  "001.020": role("몬스터·크리처·메카 디자인", "Monster, creature & mecha designer", "크리처 디자인", "Creature designer",
    "보스 몬스터, 이수, 무기와 메카의 설정과 작화를 맡아요", "Designs and draws boss monsters, beasts, weapons and mecha."),
  "001.021": role("3D 건축·인테리어 모델러", "3D architecture & interior modeler", "3D 건축 모델러", "Architecture modeler",
    "성곽·현대 실내·거리를 3D로 만들고 툰 셰이딩에 맞춰요", "Models castles, interiors and streets in 3D, tuned for toon shading."),
  "001.022": role("VRM·3D 캐릭터 포즈·리깅", "VRM & 3D character posing/rigging", "3D 포즈 담당", "Posing artist",
    "3D 인체 포즈와 군중 배치를 콘티 앵글에 맞춰 뽑아요", "Poses 3D figures and crowds to the storyboard angles."),
  "001.023": role("AI 보조 원고 리터칭·정합성 마감", "AI-assisted retouch & consistency finisher", "리터칭 담당", "Retoucher",
    "AI로 만든 배경·소품의 손가락, 선, 화풍을 원고에 맞게 고쳐요", "Fixes hands, lines and style in AI-made backgrounds and props to match the pages."),
  "001.024": role("다국어 번역·현지화 식자", "Multilingual translation & localized lettering", "번역 식자", "Translator-letterer",
    "영어·일본어·동남아 언어로 옮기고 말풍선과 효과음을 다시 짜요", "Translates into English, Japanese and Southeast Asian languages and re-letters balloons and SFX."),
  "001.025": role("웹툰 모션·홍보 영상 편집", "Webtoon motion, PV & shorts editor", "영상 편집", "Video editor",
    "홍보 영상, 컷 모션, 음악에 맞춘 편집을 해요", "Edits promo videos, panel motion and music sync."),
  "001.026": role("IP 확장·2차 사업 매니저", "IP expansion & licensing manager", "IP 매니저", "IP manager",
    "애니·드라마·굿즈·게임 제안서와 권리 목록을 관리해요", "Manages pitches and rights lists for anime, drama, merch and games."),
  "001.027": role("긴급 마감 대타 멀티 어시스턴트", "Deadline fill-in multi-assistant", "마감 대타", "Fill-in assistant",
    "마감 24–48시간 전 선화·밑색·명암에 바로 들어가요", "Jumps in on line art, flats and shading 24–48 hours before deadline."),
  "001.028": role("전용 브러시·소품·텍스처 제작", "Custom brush, prop & texture maker", "브러시 제작", "Brush maker",
    "작품 전용 무기·문양·배경 무늬·효과 브러시를 만들어요", "Makes custom weapon, pattern, background and effect brushes."),
});

export interface PlazaPairCopy {
  readonly ko: string;
  readonly en: string;
}

export const GENRE_COPY: Readonly<Record<WebtoonGenreTag, PlazaPairCopy>> = Object.freeze({
  "romance-fantasy": { ko: "로맨스 판타지", en: "Romance fantasy" },
  "modern-fantasy": { ko: "현대 판타지", en: "Modern fantasy" },
  "martial-arts": { ko: "무협", en: "Martial arts" },
  "action-shonen": { ko: "액션·학원", en: "Action" },
  "modern-romance": { ko: "현대 로맨스", en: "Modern romance" },
  "drama-daily": { ko: "드라마·일상", en: "Drama & slice of life" },
  "bl-gl": { ko: "BL·GL", en: "BL & GL" },
  "adult-19": { ko: "성인", en: "Adult (19+)" },
});

export const GENRE_ORDER: readonly WebtoonGenreTag[] = Object.freeze([
  "romance-fantasy",
  "modern-fantasy",
  "martial-arts",
  "action-shonen",
  "modern-romance",
  "drama-daily",
  "bl-gl",
  "adult-19",
]);

export const TOOL_COPY: Readonly<Record<WebtoonProductionTool, PlazaPairCopy>> = Object.freeze({
  "clip-studio-ex": { ko: "클립 스튜디오 EX", en: "Clip Studio Paint EX" },
  photoshop: { ko: "포토샵", en: "Photoshop" },
  sketchup: { ko: "스케치업", en: "SketchUp" },
  blender: { ko: "블렌더", en: "Blender" },
  snaptoon: { ko: "스냅툰", en: "Snaptoon" },
  illustrator: { ko: "일러스트레이터", en: "Illustrator" },
});

export const TOOL_ORDER: readonly WebtoonProductionTool[] = Object.freeze([
  "clip-studio-ex",
  "photoshop",
  "illustrator",
  "sketchup",
  "blender",
  "snaptoon",
]);
