export const WORKFLOW_VISUALS = [
  'plan', 'storyboard', 'create', 'spatial', 'pose', 'character', 'motion', 'world', 'brushes',
  'collaborate', 'review', 'publish', 'assets', 'learn', 'ai', 'recovery', 'rights', 'community',
  'comic-preview', 'story-preview', 'character-preview', 'scene-preview', 'motion-preview', 'storyboard-preview',
] as const;
export type WorkflowVisual = (typeof WORKFLOW_VISUALS)[number];
export const WORKFLOW_ART_ROOT = '/brand/workflow-20260928';

/** 실제 작업 결과가 아니라 각 도구가 무엇을 하는지 설명하는 브랜드 이미지다. */
export const WORKFLOW_VISUAL_COPY: Readonly<Record<WorkflowVisual, { ko: string; en: string; fallback: string }>> = {
  plan: { ko: '인물과 장면 카드로 이야기를 구성하는 모습', en: 'Character and scene cards form a story', fallback: 'storyboard' },
  storyboard: { ko: '대본을 순서가 있는 장면과 컷으로 나누는 모습', en: 'A script becomes ordered scenes and storyboard panels', fallback: 'storyboard' },
  create: { ko: '펜으로 세로 웹툰 원고를 그리는 모습', en: 'A pen draws a vertical webtoon manuscript', fallback: 'hero' },
  spatial: { ko: '입체 거리와 카메라로 원고의 배경 구도를 잡는 모습', en: 'A miniature street and camera frame a scene', fallback: 'background-city' },
  pose: { ko: '관절이 있는 인체 모형으로 동작과 자세를 조정하는 모습', en: 'An articulated mannequin helps adjust a character pose', fallback: 'hero' },
  character: { ko: '같은 인물의 앞·옆·뒷모습을 나란히 비교하는 캐릭터 시트', en: 'A character sheet compares front, side and back views of the same person', fallback: 'luna' },
  motion: { ko: '연속된 세 장면에서 인물의 움직임이 이어지는 모습', en: 'A character moves across three consecutive animation frames', fallback: 'project-romance' },
  world: { ko: '지도 위의 마을과 장소를 연결해 이야기의 세계를 구성하는 모습', en: 'Places on an illustrated map form the world of a story', fallback: 'background-city' },
  brushes: { ko: '서로 다른 붓과 펜으로 다양한 선과 질감을 그리는 모습', en: 'Different brushes and pens create varied lines and textures', fallback: 'materials' },
  collaborate: { ko: '두 창작자가 함께 원고의 컷을 구성하는 모습', en: 'Two creators arrange comic panels together', fallback: 'materials' },
  review: { ko: '원고의 수정 위치에 의견을 남기고 수정본을 검토하는 모습', en: 'Annotations identify changes before a revised panel is reviewed', fallback: 'canvas-noir' },
  publish: { ko: '완성 원고를 휴대전화에서 미리 보고 내보내는 모습', en: 'Finished panels are previewed on a phone before export', fallback: 'project-romance' },
  assets: { ko: '브러시·캐릭터·배경 소재를 골라 원고에 추가하는 모습', en: 'Brushes, characters and backgrounds are selected for a manuscript', fallback: 'materials' },
  learn: { ko: '단계별 예제와 완성 원고를 비교하며 제작 방법을 익히는 모습', en: 'Step-by-step examples are compared with finished artwork', fallback: 'background-classroom' },
  ai: { ko: '창작 도우미가 제안한 여러 후보 중 사용자가 하나를 선택하는 모습', en: 'The creator chooses one of several assistant suggestions', fallback: 'luna' },
  recovery: { ko: '시간순으로 남은 이전 원고 버전에서 작업을 복구하는 모습', en: 'A previous manuscript version is selected for recovery', fallback: 'canvas-noir' },
  rights: { ko: '원고와 사용 권리 확인서를 함께 점검하는 모습', en: 'A manuscript and its usage-rights checklist are inspected together', fallback: 'materials' },
  community: { ko: '여러 창작자의 작품을 모아 보고 의견을 나누는 모습', en: 'Creators browse a gallery and exchange feedback', fallback: 'project-romance' },
  'comic-preview': { ko: '그리기로 만들 수 있는 웹툰 한 컷 예시', en: 'Example of a finished webtoon panel you can draw', fallback: 'hero' },
  'story-preview': { ko: '인물·배경·사건을 그림 카드로 정리한 이야기 노트 예시', en: 'Example story notebook with character, setting and plot cards', fallback: 'storyboard' },
  'character-preview': { ko: '같은 인물의 모습과 표정을 정리한 캐릭터 시트 예시', en: 'Example character sheet with poses and expressions', fallback: 'luna' },
  'scene-preview': { ko: '웹툰 배경으로 구성할 수 있는 작은 동네 예시', en: 'Example miniature neighborhood for a webtoon background', fallback: 'background-city' },
  'motion-preview': { ko: '연속된 그림으로 손을 흔드는 동작을 표현한 모션 예시', en: 'Example motion sequence of a character waving', fallback: 'project-romance' },
  'storyboard-preview': { ko: '이야기의 흐름을 여섯 컷으로 나눈 콘티 예시', en: 'Example storyboard showing a story across six panels', fallback: 'storyboard' },
};

export function workflowIllustrationSource(kind: WorkflowVisual, width: 320 | 640 | 960 = 640): string {
  const legacyKind: Partial<Record<WorkflowVisual, WorkflowVisual>> = {
    spatial: 'create', pose: 'create', character: 'create', motion: 'publish', world: 'plan', brushes: 'assets',
    'comic-preview': 'create', 'story-preview': 'plan', 'character-preview': 'create',
    'scene-preview': 'create', 'motion-preview': 'publish', 'storyboard-preview': 'storyboard',
  };
  const sourceKind = legacyKind[kind] ?? kind;
  return `${WORKFLOW_ART_ROOT}/${sourceKind}-${width}.webp`;
}

export function workflowIllustrationSources(kind: WorkflowVisual): string {
  return ([320, 640, 960] as const).map((width) => `${workflowIllustrationSource(kind, width)} ${width}w`).join(', ');
}

/** 한 번 받은 그림판을 여러 기능에서 공유한다. 크롭은 표시 계층에서만 처리한다. */
export const WORKFLOW_ATLAS_ART: Readonly<Record<WorkflowVisual, {
  readonly src: string;
  readonly column: 0 | 1 | 2;
  readonly row: 0 | 1;
}>> = {
  plan: { src: '/brand/workflow/atelier-workflow.webp', column: 0, row: 0 },
  storyboard: { src: '/brand/workflow/atelier-creation-tools.webp', column: 1, row: 1 },
  create: { src: '/brand/workflow/atelier-workflow.webp', column: 1, row: 0 },
  spatial: { src: '/brand/workflow/atelier-workflow.webp', column: 2, row: 0 },
  pose: { src: '/brand/workflow/atelier-creation-tools.webp', column: 0, row: 0 },
  character: { src: '/brand/workflow/atelier-creation-tools.webp', column: 1, row: 0 },
  motion: { src: '/brand/workflow/atelier-creation-tools.webp', column: 2, row: 0 },
  world: { src: '/brand/workflow/atelier-creation-tools.webp', column: 0, row: 1 },
  brushes: { src: '/brand/workflow/atelier-creation-tools.webp', column: 2, row: 1 },
  assets: { src: '/brand/workflow/atelier-workflow.webp', column: 0, row: 1 },
  collaborate: { src: '/brand/workflow/atelier-workflow.webp', column: 1, row: 1 },
  publish: { src: '/brand/workflow/atelier-workflow.webp', column: 2, row: 1 },
  learn: { src: '/brand/workflow/atelier-guidance.webp', column: 0, row: 0 },
  community: { src: '/brand/workflow/atelier-guidance.webp', column: 1, row: 0 },
  recovery: { src: '/brand/workflow/atelier-guidance.webp', column: 2, row: 0 },
  rights: { src: '/brand/workflow/atelier-guidance.webp', column: 0, row: 1 },
  ai: { src: '/brand/workflow/atelier-guidance.webp', column: 1, row: 1 },
  review: { src: '/brand/workflow/atelier-guidance.webp', column: 2, row: 1 },
  'comic-preview': { src: '/brand/workflow/atelier-outcomes.webp', column: 0, row: 0 },
  'story-preview': { src: '/brand/workflow/atelier-outcomes.webp', column: 1, row: 0 },
  'character-preview': { src: '/brand/workflow/atelier-outcomes.webp', column: 2, row: 0 },
  'scene-preview': { src: '/brand/workflow/atelier-outcomes.webp', column: 0, row: 1 },
  'motion-preview': { src: '/brand/workflow/atelier-outcomes.webp', column: 1, row: 1 },
  'storyboard-preview': { src: '/brand/workflow/atelier-outcomes.webp', column: 2, row: 1 },
};
