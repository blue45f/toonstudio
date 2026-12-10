import type { ManuscriptArtId } from '@/shared/components/manuscript/art/manuscript-art-catalog.generated';

export const WORKFLOW_VISUALS = [
  'plan', 'storyboard', 'create', 'spatial', 'pose', 'character', 'motion', 'world', 'brushes',
  'collaborate', 'review', 'publish', 'assets', 'learn', 'ai', 'recovery', 'rights', 'community',
  'comic-preview', 'story-preview', 'character-preview', 'scene-preview', 'motion-preview', 'storyboard-preview',
] as const;
export type WorkflowVisual = (typeof WORKFLOW_VISUALS)[number];
export const WORKFLOW_ART_ROOT = '/brand/manuscript-cards';

/**
 * 각 도구가 무엇을 하는지 보여 주는 별색 인쇄 원고 그림(종이·먹·별색 하나, `scripts/generate-manuscript-cards.mjs`)의 설명이다.
 * 사람 대신 도구·원고·물건을 그린다. `fallback` 은 예전 래스터 대체 그림 이름으로, 아직 그것을 쓰는 화면을 위해 남긴다.
 */
export const WORKFLOW_VISUAL_COPY: Readonly<Record<WorkflowVisual, { ko: string; en: string; fallback: string }>> = {
  plan: { ko: '줄글이 화살표를 따라 세 컷 콘티가 되는 장면', en: 'Prose lines turning into a three-panel storyboard', fallback: 'storyboard' },
  storyboard: { ko: '번호를 단 여섯 칸 콘티와 읽는 차례 표시', en: 'A numbered six-panel storyboard with reading order', fallback: 'storyboard' },
  create: { ko: '붓이 먹을 튀기며 원고 세 칸을 채우는 장면', en: 'A brush splashing ink to fill three panels', fallback: 'hero' },
  spatial: { ko: '소실점이 보이는 거리와 자전거·우산, 카메라 틀', en: 'A street in perspective with a bicycle, an umbrella and a camera frame', fallback: 'background-city' },
  pose: { ko: '옷걸이에 걸린 재킷의 앞·옆·뒤 시트', en: 'A jacket on a hanger shown from front, side and back', fallback: 'hero' },
  character: { ko: '옷걸이에 걸린 재킷의 앞·옆·뒤 시트', en: 'A jacket on a hanger shown from front, side and back', fallback: 'luna' },
  motion: { ko: '매달린 간판이 세 칸에서 흔들리는 연속 컷', en: 'A hanging sign swinging across three panels', fallback: 'project-romance' },
  world: { ko: '접힌 지도 위 장소 핀 셋과 점선 길', en: 'A folded map with three place pins and a dotted route', fallback: 'background-city' },
  brushes: { ko: '굵기가 다른 먹 획 세 줄과 G펜·붓', en: 'Three ink strokes of different weights with a nib pen and a brush', fallback: 'materials' },
  collaborate: { ko: '원고 한 장 위 커서 둘과 넘겨주는 화살표, 교정 핀', en: 'Two cursors on one page with a hand-off arrow and a review pin', fallback: 'materials' },
  review: { ko: '교정 부호가 표시된 원고와 승인 도장', en: 'A proof page with correction marks and an approval stamp', fallback: 'canvas-noir' },
  publish: { ko: '긴 세로 원고가 회차로 잘려 폰 화면에 들어가는 장면', en: 'A long vertical page cut into episodes sliding into a phone', fallback: 'project-romance' },
  assets: { ko: '서랍 속 말풍선 견본·톤 카드·배경 칸이 원고로 옮겨지는 장면', en: 'Balloon samples, tone cards and backgrounds moving from a drawer onto a page', fallback: 'materials' },
  learn: { ko: '파랑 밑그림 컷이 먹 펜 선 컷으로 바뀌는 장면', en: 'A blue pencil sketch turning into an inked panel', fallback: 'background-classroom' },
  ai: { ko: '생각 풍선 속 후보 셋 중 하나에 찍힌 도장', en: 'Three candidate sketches in thought balloons, one stamped', fallback: 'luna' },
  recovery: { ko: '시간순으로 겹친 원고 넷과 되감기 화살표, 고른 판의 핀', en: 'Four stacked versions with a rewind arrow and a pin on the chosen one', fallback: 'canvas-noir' },
  rights: { ko: '원고 옆 사용권 확인서의 체크 칸 셋과 확인 도장', en: 'A license sheet with three checked boxes and a stamp beside a page', fallback: 'materials' },
  community: { ko: '표지 칸이 걸린 벽과 의견 말풍선 셋', en: 'A wall of cover panels with three comment balloons', fallback: 'project-romance' },
  'comic-preview': { ko: '펜이 컷 안에 굵은 먹 획을 긋는 원고 한 장', en: 'A pen laying a bold ink stroke across a panel', fallback: 'hero' },
  'story-preview': { ko: '줄글이 화살표를 따라 세 컷 콘티가 되는 장면', en: 'Prose lines turning into a three-panel storyboard', fallback: 'storyboard' },
  'character-preview': { ko: '옷걸이에 걸린 재킷의 앞·옆·뒤 시트', en: 'A jacket on a hanger shown from front, side and back', fallback: 'luna' },
  'scene-preview': { ko: '소실점이 보이는 거리와 자전거·우산, 카메라 틀', en: 'A street in perspective with a bicycle, an umbrella and a camera frame', fallback: 'background-city' },
  'motion-preview': { ko: '매달린 간판이 세 칸에서 흔들리는 연속 컷', en: 'A hanging sign swinging across three panels', fallback: 'project-romance' },
  'storyboard-preview': { ko: '번호를 단 여섯 칸 콘티와 읽는 차례 표시', en: 'A numbered six-panel storyboard with reading order', fallback: 'storyboard' },
};

export type WorkflowArtOrientation = 'wide' | 'tall';

/**
 * 종류 → 원고 그림 id(`shared/components/manuscript/art` 그림 목록). 뜻이 같은 종류는 같은 그림을 나눠 쓴다.
 * 모든 종류가 원고 그림을 가진다 — 생성형 아틀라스·폭별 래스터는 더 쓰지 않는다(파일은 지우지 않음).
 */
export const WORKFLOW_MANUSCRIPT_ART: Readonly<Record<WorkflowVisual, { readonly file: ManuscriptArtId }>> = {
  'comic-preview': { file: 'draw' },
  create: { file: 'create' },
  'story-preview': { file: 'story-board' },
  plan: { file: 'story-board' },
  'storyboard-preview': { file: 'panel-plan' },
  storyboard: { file: 'panel-plan' },
  'character-preview': { file: 'character-turnaround' },
  character: { file: 'character-turnaround' },
  pose: { file: 'character-turnaround' },
  'scene-preview': { file: 'street-scene' },
  spatial: { file: 'street-scene' },
  'motion-preview': { file: 'motion-frames' },
  motion: { file: 'motion-frames' },
  learn: { file: 'sketch-to-ink' },
  world: { file: 'world-map' },
  brushes: { file: 'brush-swatch' },
  collaborate: { file: 'two-cursors' },
  review: { file: 'proof-marks' },
  publish: { file: 'release-slices' },
  assets: { file: 'asset-drawer' },
  ai: { file: 'three-candidates' },
  recovery: { file: 'version-stack' },
  rights: { file: 'rights-stamp' },
  community: { file: 'gallery-wall' },
};

/** 종류의 원고 그림 SVG 주소(가로형 4:3 · 세로형 3:4). */
export function workflowManuscriptArtSource(kind: WorkflowVisual, orientation: WorkflowArtOrientation = 'wide'): string {
  return `${WORKFLOW_ART_ROOT}/${WORKFLOW_MANUSCRIPT_ART[kind].file}-${orientation}.svg`;
}

/**
 * 예전 폭별 래스터 자리(`<img src srcset>`)에도 원고 그림을 준다. 벡터라 폭 인자는 받기만 하고 같은 가로형 SVG 하나를 돌려준다.
 */
export function workflowIllustrationSource(kind: WorkflowVisual, _width: 320 | 640 | 960 = 640): string {
  return workflowManuscriptArtSource(kind, 'wide');
}

/** SVG 한 장이라 폭별 후보가 없다. */
export function workflowIllustrationSources(_kind: WorkflowVisual): string | undefined {
  return undefined;
}
