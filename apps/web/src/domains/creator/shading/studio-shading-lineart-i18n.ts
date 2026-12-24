/**
 * 자동 명암 "선화 참조"(REA 10회차) ko/en 문구 사전.
 *
 * REA 7·8·9와 같은 지연 등록 패턴이다. 화면은 `t(key, 한국어 기본 문구)`로 부르므로 키가 없어도 한국어가 보이고, 기본 문구는
 * 아래 ko 값과 같아야 한다. 이 문구를 그리는 청크(선화 참조 컨트롤·자동 명암 패널·확장 도구 무대)가 이 모듈을 side-effect
 * import 해서 그 청크가 평가될 때 동기로 등록된다(스튜디오 진입 그래프에는 들어가지 않는다). 스튜디오 JSON 팩에는 넣지 않는다.
 * 키 짝·자리표시·실제 참조·기본 문구 일치는 studio-shading-lineart-i18n.test.ts가 고정한다.
 */
import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

registerI18nLocaleEntries("ko", {
  "studio.shadingLineArt.label": "선화 참조",
  "studio.shadingLineArt.none": "선화 없음",
  "studio.shadingLineArt.change": "바꾸기",
  "studio.shadingLineArt.off": "끄기",
  "studio.shadingLineArt.selected": "선화: {name}",
  "studio.shadingLineArt.hint": "선화 레이어를 '참조'로 두면 선으로 나뉜 부위를 따로 둥글게 읽어요.",
  "studio.shadingLineArt.pick": "겹치는 레이어에서 고르기",
  "studio.shadingLineArt.flatNote": "평면에서는 선화를 쓰지 않아요.",
  "studio.shadingLineArt.loading": "선화를 읽는 중…",
  "studio.shadingLineArt.ready": "선화로 부위 {count}곳을 나눴어요.",
  "studio.shadingLineArt.strength": "부위 나누기 세기",
  "studio.shadingLineArt.strengthValue": "부위 나누기 {percent}%",
  "studio.shadingLineArt.showWalls": "선 벽 보기",
  "studio.shadingLineArt.used": "선화 '{name}'도 참고했어요.",
  "studio.shadingLineArt.error.notLineArt": "고른 레이어가 선화가 아닌 것 같아요(칠한 곳의 {percent}%가 선으로 읽혀요). 선화 레이어를 골라 주세요.",
  "studio.shadingLineArt.error.noOverlap": "고른 레이어가 이 그림과 겹치지 않아요. 겹치는 선화를 골라 주세요.",
  "studio.shadingLineArt.error.read": "선화를 읽지 못했어요. 다시 골라 주세요.",
  "studio.shadingLineArt.error.gone": "참조한 선화가 사라져 선화 없이 계산해요.",
  "studio.shadingLineArt.error.changed": "선화가 바뀌었어요. 잠시 뒤 다시 눌러 주세요.",
  "studio.shadingLineArt.error.stillLoading": "선화를 아직 읽는 중이에요. 다 읽은 뒤 다시 눌러 주세요.",
  "studio.shadingLineArt.unavailableTarget": "그림 픽셀을 읽지 못해 선화 없이 계산해요. 그림 레이어를 다시 선택해 보세요.",
  "studio.shadingLineArt.targetSkewed": "기울인 그림에는 선화를 맞춰 읽을 수 없어요. 기울임을 풀면 쓸 수 있어요.",
  "studio.shadingLineArt.rawNote": "선화 레이어의 필터·효과는 빼고 원래 선으로 읽어요.",
  "studio.shadingLineArt.unavailable.skewed": "기울임 — 쓸 수 없음",
  "studio.shadingLineArt.unavailable.masked": "레이어 마스크 켜짐 — 쓸 수 없음",
  "studio.shadingLineArt.unavailable.clipped": "아래로 클리핑 — 쓸 수 없음",
  "studio.shadingLineArt.unavailable.unreadable": "팀 소재·3D 원본 — 읽을 수 없음",
  "studio.shadingLineArt.role.above": "위",
  "studio.shadingLineArt.role.below": "아래",
  "studio.shadingLineArt.role.reference": "참조",
  "studio.shadingLineArt.role.lineart": "선화 역할",
  "studio.expandedUnderpainting.opened": "자동 명암을 열었어요. 선화 레이어를 '참조'로 두면 선으로 부위를 나눠 읽어요.",
});

registerI18nLocaleEntries("en", {
  "studio.shadingLineArt.label": "Line art reference",
  "studio.shadingLineArt.none": "No line art",
  "studio.shadingLineArt.change": "Change",
  "studio.shadingLineArt.off": "Turn off",
  "studio.shadingLineArt.selected": "Line art: {name}",
  "studio.shadingLineArt.hint": "Mark your line art layer as \"Reference\" to shape each part separated by lines.",
  "studio.shadingLineArt.pick": "Pick from overlapping layers",
  "studio.shadingLineArt.flatNote": "Flat mode doesn't use line art.",
  "studio.shadingLineArt.loading": "Reading line art…",
  "studio.shadingLineArt.ready": "Split into {count} parts by the line art.",
  "studio.shadingLineArt.strength": "Part separation",
  "studio.shadingLineArt.strengthValue": "Part separation {percent}%",
  "studio.shadingLineArt.showWalls": "Show line walls",
  "studio.shadingLineArt.used": "Also used the line art \"{name}\".",
  "studio.shadingLineArt.error.notLineArt": "This layer doesn't look like line art ({percent}% of the painted area reads as lines). Pick a line art layer.",
  "studio.shadingLineArt.error.noOverlap": "This layer doesn't overlap the image. Pick overlapping line art.",
  "studio.shadingLineArt.error.read": "Couldn't read the line art. Pick it again.",
  "studio.shadingLineArt.error.gone": "The referenced line art is gone, so shading runs without it.",
  "studio.shadingLineArt.error.changed": "The line art changed. Try again in a moment.",
  "studio.shadingLineArt.error.stillLoading": "Still reading the line art. Try again once it's done.",
  "studio.shadingLineArt.unavailableTarget": "Couldn't read the image pixels, so shading runs without line art. Try selecting the image layer again.",
  "studio.shadingLineArt.targetSkewed": "Line art can't be aligned to a slanted image. Remove the slant to use it.",
  "studio.shadingLineArt.rawNote": "Filters and effects on the line art layer are ignored; the original lines are read.",
  "studio.shadingLineArt.unavailable.skewed": "skewed — can't use",
  "studio.shadingLineArt.unavailable.masked": "layer mask on — can't use",
  "studio.shadingLineArt.unavailable.clipped": "clipped to below — can't use",
  "studio.shadingLineArt.unavailable.unreadable": "team asset or 3D source — can't read",
  "studio.shadingLineArt.role.above": "above",
  "studio.shadingLineArt.role.below": "below",
  "studio.shadingLineArt.role.reference": "reference",
  "studio.shadingLineArt.role.lineart": "line art role",
  "studio.expandedUnderpainting.opened": "Opened auto shading. Mark the line art layer as \"Reference\" to shape each part separated by lines.",
});
