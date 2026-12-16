# 구조 지도: 작품·회차·장면 노드 편집

- 상태: **current**(편집 모듈과 테스트) + **target**(아래 "남은 연결"). 화면 라우트에는 아직 연결하지 않았다.
- 확인일: 2026-12-16 (`apps/web/src/domains/creator/planning/`)
- 범위: 기획·콘티 단계에서 작품 구조를 노드로 펼치는 편집 모듈. 작품 → 회차 → 장면 트리가 뼈대이고, 인물·장소·메모는 어느 노드 아래에도 붙는다. 트리로 못 잇는 관계는 이름 있는 연결선으로 둔다.
- 범위 밖: 라우트·메뉴 연결, 서버 저장, 실제 회차 컷 생성.

기존 설정 관계도는 보기 전용이고 이야기 기획은 문서형이라, 편집 가능한 작품→회차→장면 트리 지도는 이 모듈이 처음이다.

## 파일

- `story-structure-map-model.ts` — 노드·연결 모델과 순수 편집 연산(추가·수정·삭제·접기·순서·부모 바꾸기), 외부 입력 다듬기.
- `story-structure-map-layout.ts` — 트리 자동 배치와 간선 곡선 계산.
- `story-structure-map-io.ts` — JSON·들여쓰기 개요 내보내기/가져오기, 장면 노드를 회차 컷 목록으로 바꾸는 변환.
- `story-structure-map-storage.ts` — 이 기기(localStorage) 저장.
- `StudioStoryStructureMap.tsx` — SVG 간선 + 노드 카드 편집 화면. 드래그 이동, 자식/형제 추가, 접기/펼치기, 연결 추가, 컷 목록, 개요·JSON 입출력. 터치 영역 44px 이상.

## 쓰는 법

```tsx
<StudioStoryStructureMap
  initialTitle={project.title}
  storageKey={storyStructureMapStorageKey(project.id)}
/>
```

서버 저장이 붙으면 `value`/`onChange`로 제어하고 `storageKey`를 빼면 된다. 저장 데이터는 `StoryStructureMap` JSON 그대로다(버전 1).

## 남은 연결 (target)

- 라우트·메뉴 연결: 기획·콘티 단계 화면(작가실/이야기 기획) 안에 탭으로 얹기. 이 브랜치는 라우터를 건드리지 않았다.
- 서버 저장: 프로젝트 문서에 `storyStructureMap` 필드를 추가형으로 얹고 `value`/`onChange`로 연결. 마이그레이션은 그때 additive로.
- 컷 목록 → 실제 회차 컷 생성: `storyMapToEpisodeCuts` 결과를 기존 컷 생성 흐름에 넘기는 어댑터.
- 인물·장소 노드를 이야기 바이블 항목과 id로 잇기(지금은 제목 문자열만).
