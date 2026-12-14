# ToonStudio 디자인 시스템과 UI/UX 정본 가이드

- 문서 상태: **current** (최종 개편 기준일: `2026-12-13`; main 반영·운영 배포 상태는 별도 검증 기록 기준)
- 권위 범위: ToonStudio의 공개 페이지 전체, 탐색(Spectrum), 스튜디오 에디터(2D·3D), 프로젝트·프로덕션 허브, 마켓, 커뮤니티, 모바일 셸, 운영자 콘솔(`Admin`)의 시각, 인터랙션, 레이아웃을 정하는 **유일한 정본**이다. 화면별 상세 개편 명세는 [UI/UX v2 전수 개편 설계서](./docs/architecture/ui-ux-v2-overhaul-blueprint-2026-11-11.md)를, 제품 경계는 [PRODUCT.md](./PRODUCT.md)를 따른다.
- 규격과 실제로 끝냈다는 증거는 따로 본다. 화면군별 구현, 목표, 남은 일은 [현행 대조표](./docs/design/sitewide-clarity-20261111/verification-matrix.md)를, 실제 검증과 원격 반영, 배포 상태는 [검증 및 반영 기록](./docs/design/sitewide-clarity-20261111/validation-and-release.md)을 따른다. 원본 시안의 완료 문구나 정적 경로 수만 보고 사용성이나 배포가 끝났다고 판정하지 않는다.

시그니처 디자인 언어: **이야기가 살아나는 창작자의 아틀리에(The Living Webtoon Atelier)**. 따뜻한 종이와 먹색 표면, 목적에 따라 구분한 5대 도메인 안료, 섬세한 1px 경계선으로 원고 아트워크에 시선을 모은다. 전역 헤더와 푸터, 사이드 레일, 모바일 독, 에디터 패널은 모두 같은 제품 규격을 따른다.

## 한눈에 보기 (2026-12-13 기준)

| 항목 | 규격 | 근거·비고 |
| --- | --- | --- |
| 기본 테마 | 페이퍼(밝음) / 잉크(어두움) | 첫 방문 기본값은 페이퍼 · Zero-Violet(`hue 270~320°` 금지) |
| 5대 도메인 안료 | `draw(28°)` · `market(158°)` · `character(72°)` · `collab(198°)` · `3d(245°)` | `spectrum-editorial-theme.css` · `AppShell.tsx` 단일 매핑 |
| 전역 IA | 데스크톱 5축 상시 헤더 + 6대 균형 그룹 전체메뉴 + 내 공간 유틸리티 바 + 모바일 4독 | `site-navigation.ts` · `site-header.tsx` |
| 장르 스펙트럼 | 18개 장르, `L 0.72 / C 0.15` 고정·hue만 변경 | `apps/web/src/shared/lib/genre-color.ts` |
| 단일 제작 공정 | 5단계 (`01 기획·콘티 → 02 3D·소재·리서치 → 03 작화·채색·식자 → 04 검수·연재 협업 → 05 출고·독자 발견`) | 전 화면·에디터·⌘K 공통 공정 축 |
| 에디터 상단바 | 44px 단일 바, 왼쪽 48px 도구 레일 | 캔버스 면적 82% 이상 (모바일 88% 이상) |
| 서체 3종 | Space Grotesk(데이터·인덱스), Pretendard(한국어 UI), Nanum Myeongjo(문학·인용) | 역할별 분리 사용 |
| 대비·터치 | 본문 대비 4.5:1 이상, 터치 대상 44×44px 이상 | 접근성 계약 |
| 모션 | 150–250ms, `ease-out-expo` | `prefers-reduced-motion` · 고대비 · 강제색상 3중 해제 |

## 1. UX 설계의 다섯 가지 원칙 (UI/UX v2 Core Mandate)

1. **원고가 가장 먼저 보인다 (Canvas-First, Chrome-Minimal)**: 창작 화면에서 UI 크롬이 원고를 덮어서는 안 된다. 데스크톱 에디터는 **44px 상단바 하나와 왼쪽 48px 도구 레일**만 두어 캔버스 면적 82% 이상을 보장한다. 모바일 에디터는 상단 고정 배너 없이 **화면 아래의 한손 엄지 독(Thumb-Arc Dock)**만 두어 작화 영역 88% 이상을 확보한다.
2. **페이지를 옮기지 않고 공정을 바꾼다 (Stage-Lens over Page-Hop)**: 콘티, 3D 세트와 포즈, 선화와 채색, 식자와 오디오, 검수와 출고가 서로 다른 사이트처럼 갈라지지 않는다. **한 문서 위의 5단계 공정 스위처**와 슬라이드오버 서랍(레퍼런스 핀보드, Luna AI, 로컬 브리지)으로 이어진다.
3. **3초 안에 첫 행동 (3-Second First Action)**: 로그인 홈(`/studio`)과 공개 정문(`/`) 모두 첫 화면에서 스크롤하지 않고 **방금 작업 1클릭 이어하기**나 **포맷을 고르면 바로 캔버스 열기**에 닿아야 한다. 임시 저장 복구와 로그인 권유는 캔버스를 가리는 여러 줄 배너 대신 상단 상태 칩의 팝오버로 안내한다.
4. **필요한 만큼만 드러낸다 (3-Tier Progressive Disclosure)**:
   - `집중(focus)`: 캔버스와 핵심 그리기·말풍선 레일, 작은 상태 점만 남기는 몰입 모드다. `` ` `` 단축키로 바로 켜고 끈다.
   - `심플(simple, 신규·일반 기본값)`: 5단계 공정 스위처, 기본 도구 그룹 9개, 오른쪽의 선택 속성·레이어 통합 도킹 패널을 보여 준다. 자주 쓰지 않는 전문 제어는 접어 둔다.
   - `프로(full)`: 3D 고급 DCC(Model/Sculpt/CAD), 다중 창 타일링(`⌘/Ctrl+Shift+M`), 브러시 커브와 필터 전체 팩, 팀 공정 칸반까지 늘 보여 준다.
5. **한 개념에는 이름 하나, 아이콘 하나 (Single Vocabulary & Icon Ownership)**: 아이콘과 용어는 제품 전체에서 목적지 하나만 가리킨다(`site-navigation.ts`의 아이콘 단일 소유 규칙). `revision`, `lease`, `crdt`, `opfs`, `sqlite`, `leader tab`, `server lock` 같은 내부 구현 용어(`STUDIO_FORBIDDEN_DEFAULT_UI_TERMS`)는 기본 사용자 UI 라벨에 절대 쓰지 않는다.

## 2. 테마와 OKLCH 색상 체계

첫 방문의 기본 테마는 **페이퍼(Paper)**다. 빠른 밝기 전환은 밝은 페이퍼와 어두운 **잉크(Ink)**를 사용한다. 스튜디오는 사이트를 기본으로 상속하며 사용자가 두 테마를 독립적으로 선택할 수 있다. 예전에 저장한 스타라이트, 고대비, 시스템 설정 같은 테마 선택은 그대로 복원한다. 색상 토큰은 UI에만 적용하고, 원고 픽셀과 브러시 색상, 3D 렌더 출력, 내보내기는 각 작업 데이터의 색을 따른다. 관련 파일은 [테마 설정](apps/web/src/shared/lib/theme-presets.ts)과 [팔레트 정의](apps/web/src/app/styles/design-themes.css)다.

> **기본 화면의 색 역할**
> - **페이퍼**는 밝은 한지 표면과 주홍 행동색을 사용한다. 공개 홈과 영역별 탐색 요소는 시안에 맞춰 코발트, 청록, 앰버, 초록을 사용한다.
> - **잉크**는 따뜻한 먹색 표면과 주홍 행동색을 사용한다. UI는 활성 팔레트의 의미 토큰(`--unified-*`, `--color-*`)에서 색을 가져온다.

### 원시 색상 금지 및 OKLCH 의미 토큰 규약

컴포넌트에 `#000`, `#fff`, `bg-white`, `bg-red-500`, raw `rgb()/rgba()/hex`를 직접 적지 않는다(`ux-audit`와 ESLint 색상 게이트가 막는다). 반드시 의미 토큰(`canvas`, `panel`, `card`, `raised`, `line`, `line-strong`, `fg`, `fg-2`, `fg-3`, `accent`, `accent-soft`, `on-accent`, `cool`, `good`, `warn`, `bad`)을 사용한다.

```text
[잉크(Warm-Ink) 테마의 OKLCH 기준값]
중립 표면 (따뜻한 잉크, hue 64–70 축 고정 · 중립 장식에 쿨블루 hue 230–270 금지)
--color-canvas      oklch(0.155 0.008 70)   페이지·작업대 바탕
--color-panel       oklch(0.185 0.009 68)   상단바·사이드 레일·바텀시트
--color-card        oklch(0.205 0.010 66)   단일 카드 표면
--color-raised      oklch(0.245 0.011 64)   호버·선택·칩 강조 표면
--color-line        oklch(0.305 0.012 64)   기본 1px 헤어라인 보더
--color-line-strong oklch(0.42  0.013 64)   포커스·활성 강조 보더
--color-fg          oklch(0.95  0.010 85)   주 본문 텍스트
--color-fg-2        oklch(0.74  0.012 78)   보조 설명·메타 텍스트
--color-fg-3        oklch(0.57  0.012 76)   비활성·캡션·힌트 텍스트

행동 악센트 (잉크 테마의 감·주홍 계열)
--color-accent      oklch(0.72 0.185 42)
--color-accent-2    oklch(0.66 0.200 38)
--color-accent-soft oklch(0.72 0.185 42 / 0.14)
--color-on-accent   oklch(0.20 0.02  60)

시맨틱 상태 신호 (의미 전달 전용, 색각 이상 대응을 위해 반드시 아이콘·문구 병기)
--color-cool        oklch(0.80 0.11 232)    정보·참조·3D 스냅 보조 신호
--color-good        oklch(0.80 0.15 150)    저장 완료·검수 통과·무료·상승
--color-warn        oklch(0.82 0.15 80)     임시본 확인·라이선스 주의·지연
--color-bad         oklch(0.66 0.20 25)     저장 오류·상업 충돌·하락·성인등급
```

- **18종 장르 스펙트럼**: `L 0.72 / C 0.15`는 고정하고 `hue`만 바꿔 18개 장르를 색상환에 배치한다(정의는 `apps/web/src/shared/lib/genre-color.ts` 한 곳). 데이터 칩과 스펙트럼 바, 차트에서만 같은 방식으로 쓴다.
- **표현·히어로 토큰**: 표지와 히어로의 그라디언트, 글로우, 스크림은 `apps/web/src/app/styles/unified-theme-contract.css`의 `--spectacle-*`, `--domain-tint`, `--elevation-*`, `--surface-glass`, `--art-scrim`, `--art-on`만 정본으로 쓴다. `forced-colors: active` 환경에서는 장식용 글로우와 그라디언트, 그림자를 모두 자동으로 없앤다(`spectacle-tokens.contract.test.ts`).

## 3. 타이포그래피 (활자와 스펙트럼)

역할에 따라 서체 세 가지를 분명히 나눠 쓴다.

- **데이터·인덱스 보이스 (`--font-display`: Space Grotesk)**: `ToonStudio` 워드마크, 랭킹의 큰 순번, KPI와 정산, 프레임 수치, 섹션 위의 대문자 영문 아이브로우 라벨에만 쓴다. 항상 `font-variant-numeric: tabular-nums`를 적용하고 디스플레이 자간은 `-0.02em`, 대문자 영문 라벨은 `+0.12em`을 유지한다.
- **한국어 UI·본문 보이스 (`--font-sans`: Pretendard)**: 모든 한국어 내비게이션과 에디터 도구·속성 라벨, 안내 문구, 본문의 기본 글꼴이다. 줄이 바뀔 때 단어가 쪼개지지 않도록 주요 제목과 버튼에 `word-break: keep-all`을 기본으로 적용한다.
- **문학·인용 보이스 (`--font-serif`: Nanum Myeongjo)**: 웹소설 발췌, 에디토리얼 히어로 인용문, 깊은 리뷰 풀쿼트에서 `data-type-variant="editorial"`로 명시한 순간에만 절제해 사용한다.

**고정 디스플레이 스케일 계약 (`LAYOUT_TYPE_SCALE`)**:
- 페이지·히어로 제목(`--site-heading-size`): 기본 `2rem`, 640px 이상 `2.25rem`, 1024px 이상 `3.75rem`
- 섹션 제목(`--site-section-title-size`): 기본 `1.5rem`, 640px 이상 `1.875rem`, 1024px 이상 `2.25rem`
- 작업형 공통 제목(`LAYOUT_TYPE_SCALE.display.taskHeading` / `--site-task-heading-size`): `clamp(1.5rem, 4vw, 2rem)`. `SitePageHeader` 기본 크기에 적용하고, 소개용 `hero`와 읽기·편집기의 문서 제목은 각 역할의 규격을 유지한다. 테마 변경이 크기나 배치를 바꾸지 않는다.
- 본문 가독 폭은 `65–75ch`(`--site-reading-max: 48rem`)를 유지하며, 테마 전환이 글자 크기를 바꾸지 않는다(`typography-display-scale.contract.test.ts`).

## 4. 표면 깊이, 시그니처 자산, 컴포넌트 규격

### 깊이와 경계 (중첩 카드 금지)

그림자를 남발하지 않고 **표면 명도 단계, 1px `line` 보더, 아주 옅은 상단 inner highlight**로 계층을 나눈다. 명도 단계는 `canvas`, `panel`, `card`, `raised` 순서로 밝아진다. **카드 안에 테두리 있는 카드를 또 넣지 않는다(Nested Cards 금지).** 카드 안은 여백이나 헤어라인 구분선(`border-t border-line/60`), 평면 칩 영역으로만 나눈다. 배경에는 아주 옅은 장부(臺帳) 헤어라인 격자 무늬를 골라 쓸 수 있다.

### 브랜드 시그니처 요소 여섯 가지

1. **인덱스 숫자**: 랭킹과 단계 표시에 쓰는 큰 tabular Space Grotesk 숫자와 그 아래 베이스라인 헤어라인.
2. **스펙트럼 바**: 평점 분포, 장르 구성, A/B 실험 퍼널을 보여 주는 여러 구간짜리 가로 막대.
3. **장르 스펙트럼 칩**: 밋밋한 회색 대신 장르마다 고유한 hue로 물들인, 켜고 끌 수 있는 칩.
4. **"어디서 봐" 라우터**: 플랫폼 브랜드 점, 가격과 이용 방식(무료/기다무/단행본), 스냅샷 기준일을 함께 보여 주는 비교 신호판.
5. **어댑테이션·세계관 그래프**: 원작 웹소설에서 웹툰으로, 다시 영상화와 OST, 캐릭터챗으로 이어지는 관계를 보여 주는 노드 다이어그램.
6. **활자 커버**: 썸네일이 없을 때 깨진 아이콘 대신 장르 그라디언트와 디스플레이 글꼴로 짜는 에디토리얼 포스터형 커버.

### 필수 컴포넌트 및 상태 계약 (`기본 / 호버 / 포커스 / 활성 / 비활성+사유 / 스켈레톤 로딩 / 오류`)

- **버튼**: `solid`(현재 상태의 주 행동) / `outline`(`ghost`, 보조 행동) / `quiet`(아이콘·텍스트 도구). 진행 중인 작업이 있으면 이어하기를, 없으면 새 작업을 앞에 둔다. 공통 반경은 `--layout-control-radius`의 `0.625rem`을 `--site-control-radius`로 참조하고, 포커스 링은 `2px accent` 오프셋이다. 색·호버는 의미 토큰을 사용하며 테마와 무관한 색상 글로우를 넣지 않는다. 축소 모션 설정에서는 버튼 이동·크기 애니메이션을 끈다. 비활성(`disabled`) 항목은 특히 에디터 메뉴·3D 패널에서 **왜 비활성인지 한 줄 사유(`unavailableReason`)**를 툴팁·보조 문구로 함께 제공한다.
- **스위치/토글 단일 기하 규칙**: 독립 토글은 반드시 `@/shared/components/ui/switch`의 `Switch`(`role="switch"` + `aria-checked`), 행 내부 이진 표시는 `SwitchIndicator`를 재사용하며 개별 화면에서 임의 thumb/track을 다시 그리지 않는다. 기준 규격은 `44×24px` 트랙, `20px` thumb, 명시적 `left/top 2px` 기준점, ON 이동 `20px`, 독립 클릭 영역 최소 `44×44px`이다.
- **로딩과 빈 상태 (스피너 금지)**: 회전 스피너 대신 실제 콘텐츠와 같은 모양의 **스켈레톤(`RouteSilhouetteSkeleton`, `LoadingState`)**만 쓴다. 빈 상태(Empty State)는 "데이터 없음"만 알리지 말고, **다음에 할 첫 행동 버튼(예: `새 웹툰 시작`, `내 파일 불러오기`)을 알려 주는 런처**로 만든다.
- **통합 커맨드 팔레트 (`⌘K` / 에디터 `F1`)**: 작품, 작가, 소재, 페이지로 이동할 때는 `⌘K`를 쓴다. 에디터 안에 숨은 고급 명령, 브러시, 필터, 단축키, 다른 프로그램 용어(클립 스튜디오, 포토샵, 스케치업 용어 검색)는 `F1` 명령 검색으로 언제든 1초 만에 불러온다.

## 5. 레이아웃 치수 계약과 화면 구조

폭과 거터, 레일, 크롬 높이는 `apps/web/src/app/styles/sitewide-visual-ux.css`의 `--layout-*`와 `apps/web/src/shared/components/layout/layout-tokens.ts`의 `LAYOUT_DIMENSIONS`가 단일 출처다(`layout-token-contract.contract.test.ts`).

### 공통 치수 및 반응형 브레이크포인트

- **컨테이너 폭 4단계**: `reading` `48rem`, `standard` `82.5rem (1320px)`, `app` `100rem (1600px, 데이터·칸반 밀집 화면)`, `full` `100% (2D/3D 에디터와 가상 스튜디오)`.
- **정렬 거터 (`--layout-gutter`)**: 기본 `16px`, 640px 이상 `24px`, 1280px 이상 `32px`. 전역 헤더와 본문, 푸터의 좌우 정렬선을 정확히 맞춘다.
- **표준 브레이크포인트**: `640px`, `768px`, `1024px`, `1280px`, `1536px`과 각각의 `표준-1` max-width 짝만 쓴다. 좁은 화면에서 다열 데이터 표는 글자 단위 줄바꿈으로 무너지지 않도록 구조적 카드 리스트로 전환한다.
- **표지·소재 그리드 (`LAYOUT_COVER_GRID`)**: 기본 `2열`, 640px 이상 `3열`, 1024px 이상 `4열`, 1280px 이상 `5열`. 간격은 `12px`(640px 이상 `16px`), 기본 표지 비율은 `3:4`.
- **크롬 높이 계약**: 공개·일반 전역 헤더 `60px`, 작업 공간 상단바 `64px`, 데스크톱 행 내비 레일 `216px`(1024px 이상), 축소 아이콘 레일 `96px`, **스튜디오 에디터 전용 단일 상단바 `44px`와 왼쪽 도구 레일 `48px`**(`[data-studio-editor="true"]`).

### 화면군별 표준 레이아웃 패턴 (모든 화면에 적용)

1. **통합 크리에이터 홈 (`/studio`)**: 위쪽은 2열 Bento다. 왼쪽에 최근 원고 1클릭 이어하기와 저장 안전 배지를, 오른쪽에 4대 포맷 1초 스타터를 둔다. 아래쪽에는 프로젝트 상태 필터 그리드(`전체`, `연재 중`, `검수 완료`, `임시 작업`)와 레퍼런스 핀보드 줄을 둔다.
2. **2D 웹툰 에디터 (`/studio/p/:id/d/:docId`)**: 위에는 `44px` 단일 바를 두고, 가운데에 5단계 공정 스위처, 오른쪽에 저장 상태 점과 `출고·게시` CTA를 놓는다. 왼쪽에는 `48px` 너비의 9그룹 도구 레일을 두고, 필요하면 참 바 칩 레일을 옆에 붙인다. 가운데는 `82%+` 세로 원고 캔버스이며 모바일 가독 안전선을 겹쳐 볼 수 있다. 오른쪽에는 `280–320px` 너비의 통합 도킹 패널에 선택 속성, 레이어, 페이지 스트립을 모은다.
3. **3D 세트·캐릭터 스튜디오 (`?workspace=3d`, `/studio/bg3d`)**: 위에는 4단계 모드 바(`공간 조립 Build`, `캐릭터 포즈 Pose`, `카메라 컷 Shot`, `선화 브리지 Live Ink`)를 둔다. 왼쪽 `220px`에는 장면 계층(Outliner)과 컷 카메라 목록, 가운데에는 실시간 2D 선화 추출 Split-Wipe가 들어간 WebGPU 뷰포트를 둔다. 아래에는 접을 수 있는 **소재 쉘프(Asset Shelf)**를, 오른쪽 `280px`에는 렌즈와 가림 벽 자동 투명화, 선 두께 인스펙터, `원고 컷에 바로 굽기` CTA를 둔다.
4. **모바일 한손 에디터 (`<768px`)**: 상단 고정 배너는 두지 않는다. 왼쪽 위의 작은 알약(`안전 저장됨`)과 오른쪽 위의 `출고` 버튼만 떠 있게 한다. 아래쪽에는 엄지가 닿는 범위에 맞춘 **Thumb-Arc 플로팅 독**을 둔다. 독에는 주 도구 6개와 레이어 바텀시트 손잡이가 있고, 터치 대상은 모두 `44px` 이상이며, 왼손잡이와 오른손잡이 배치를 바꿀 수 있다.
5. **탐색 허브 (`/discover`, `/title/:slug`)**: 위쪽 패싯 탭(`맞춤 추천`, `장르/태그`, `통합 랭킹`, `요일 캘린더`, `숏컷`) 하나로 전환한다. 작품 상세의 오른쪽 위에는 `"어디서 봐"` 플랫폼·가격 비교 카드를, 아래에는 창작으로 이어지는 `이 연출 템플릿으로 3컷 시작` CTA를 둔다.
6. **통합 리서치 핀보드 (`/research`)와 실습형 배우기 (`/learn`, `/studio/manual`)**: 공공·박물관 아카이브 28곳을 검색창 하나와 용도 필터 칩으로 찾고, `원고 참고창에 꽂기`로 바로 원고 옆에 붙인다. 학습과 매뉴얼 화면은 왼쪽에 단계 안내, 오른쪽에 실습 미리보기와 단축키 HUD를 두는 분할 구성을 따른다.
7. **소재 마켓 (`/market`)과 작가 성장·수익 허브 (`/studio/growth`, `/creator/revenue`)**: 마켓 목록과 상세 드로어 안에 내 원고 규격과 Rights BOM 상업 라이선스가 맞는지 알려 주는 **인라인 Fit 배지**를 바로 보여 준다. 수익, 정산, 멤버십, 썸네일 A/B 실험 퍼널은 KPI 하나와 스펙트럼 차트로 된 대시보드 하나에 모은다.
8. **프로젝트·팀 프로덕션 (`/studio/p/:id/*`)과 운영자 콘솔 (`/admin/*`)**: 둘 다 왼쪽 `216px` 행 레일 내비게이션을 쓴다. 프로젝트는 기본 탭 6개로 시작하고, 팀원이 합류하면 공정 칸반과 인계(`Handoff`) 화면이 더해진다. Admin 콘솔은 운영 기능 16개를 아코디언 그룹 4개로 묶어 보여 준다.

## 6. 모션과 마이크로 인터랙션

- **속도와 곡선**: UI 상태 전환은 모두 `150–250ms`와 `ease-out-expo`(`cubic-bezier(0.16, 1, 0.3, 1)`)를 기본으로 한다. 첫 페이지 진입을 늦추는 장식용 로딩 연출(Page-load choreography)은 쓰지 않는다.
- **허용하는 마이크로 모션**: 활성 탭 밑줄 이동, 랭킹과 지표 숫자가 올라가는 카운트업, 스펙트럼 바 채우기, 표지 카드에 마우스를 올릴 때 살짝 뜨는 효과, 같은 문서 안의 뷰 전환(`View Transition`).
- **모션 감소 설정 존중**: `prefers-reduced-motion: reduce`가 켜져 있으면 이동하거나 커지는 전환을 모두 즉시 상태 변경(`transition: none`)으로 바꾸고, 반복 재생하는 미디어는 멈춘 상태로 시작한다.


## 2026-11-13 기존 시안 정합 (역사적 구현 기록 · `superseded`)

> **위계 안내 (`retired / superseded`):** 이 절은 2026-11-13 참조 시안 정합 당시의 구현 이력이다. `starlight` 라벤더 주 행동, 7그룹 메뉴, 3단계 홈 도식 등은 아래 **2026-12-13 정본(Zero-Violet 5대 도메인 안료 · 페이퍼 기본 테마 · 5축 상시 헤더 · 6대 균형 그룹 전체메뉴 · 단일 5단계 제작 공정)**으로 대체됐다. 충돌 시 2026-12-13 절과 1~6절을 따른다.

첨부한 참조 시안 16개에 맞춰 **기존 ToonStudio 정체성을 다듬은 작업**이다. 사용자의 “복잡하지 않되 화려함 유지”와 “긴 텍스트보다 이미지·도식 우선”을 함께 따른다. 작품과 원고, 표지, 창작 아트, 큰 의미 그림은 풍부하게 유지하고, 조작 크롬에서 반복되는 장식과 설명, 동작만 정리했다. 이미지나 아이콘의 개수를 임의로 제한하는 새 규칙은 만들지 않는다.

- **팔레트·서체 보존**: 당시 시안은 `starlight`의 짙은 바탕과 라벤더 주 행동, 청록 보조 신호를 사용했다. 현재 첫 방문과 빠른 전환에는 2절과 2026-12-13 절의 페이퍼 기본 테마·Zero-Violet 규칙을 적용한다. 아홉 팔레트와 사이트·스튜디오 선택 및 상속, Pretendard·Space Grotesk·Nanum Myeongjo의 역할을 유지한다. 원시 팔레트는 `design-themes.css`의 `--ui-palette-*`, 소비는 기존 의미 토큰이 정본이다.
- **그림과 이름의 동일한 목적**: 실제 목적지·접근성 이름·기존 URL 동선은 보존한다.
- **작업 크롬의 계층**: 현재 목적을 얇은 표시와 선택 면으로 구분한다. 간단한 그리기의 실제 상단은 모바일·태블릿 56px, PC 64px(고대비 경계 포함 65px), 문맥 바 48px, PC 레일 72px이다. 저장을 주 행동으로, 현재 도구를 soft 선택으로 표현한다. 위 2026-11-11의 44px 상단·48px 레일·Thumb-Arc 등 목표 수치를 이 간단한 그리기 구현에 완료값으로 대입하지 않는다. 기존 통합 배치와 밀도 설정, 실제 문서 비율, 입력 좌표, renderer, history, 권한, 저장 책임은 그대로 유지한다.
- **내용과 조작의 분리**: 일반 workspace의 장식 격자는 제거했으나 실제 씬과 캔버스, 브랜드 아트는 그대로 두었다. 동일 검색 응답의 실패는 안내·재시도 한 곳이 맡고, 인기 검색 실패는 별도 짧은 note로 표시한다. 오류를 0건으로 바꾸거나 남은 결과·더보기 재시도를 숨기지 않는다.

현행 소스와 검증의 상세 범위는 [시안 정합 기록](./docs/design/concept-visual-refinement-20261113.md)을 따른다. 시각 변경은 `d35630063`, 콜드 회귀 보완은 `eb51a1585`, 외부 계약 수정의 통합은 `86401f372`로 구분한다. 독립 검토의 `ship`은 검토한 시각 수정과 그래픽 delta만 두고 내린 판정이다. 독립 시각 검토는 최종 전체 type/harness·hosted CI·main 병합·배포 성공을 보증하지 않으며 각 통합 SHA의 별도 기록을 따른다. `503ad48ee` 기준의 이전 전체 하네스와 후속 26개 focused semantic 진단 0을 최종 통합 SHA의 전체 성공으로 합치지 않는다.

## 2026-11-27 모바일 중심 재구성 (역사적 구현 기록 · `superseded`)

> **위계 안내 (`superseded`):** 이 절의 7개 목적 그룹 전체메뉴와 홈 시작 경로(`/studio/new?lane=blank`)는 아래 **2026-12-13 정본**(6대 균형 그룹 + 내 공간 유틸리티 바, 시작 정문 `/create`, 5축 상시 헤더)으로 승격·정렬됐다. 모바일 4독(`/`·`/create`·`/studio`·`/sitemap`)과 `useAtelierMotion` 조건, 편집기 경계 계약은 2026-12-13 정본에서도 그대로 유지한다.

사용자가 승인한 “복잡도를 줄이고 컬러풀하고 생동감 있게 새로 구성”하는 요청을 공개 홈(`/`), 전역 기본 모바일 독·전체 메뉴, 프로젝트 라이브러리(`/studio`), 만들기 입구(`/create`)에 적용한다. 이 절은 해당 작업 브랜치의 구현 범위와 행동 계약을 기록한다. 시각 QA·main 병합·운영 배포 상태는 각 단계의 실제 증거로 별도 판정한다.

- **범위에 한정한 시각 규칙**: 홈·모바일 메뉴·라이브러리는 `spectrum-editorial-theme.css`의 기존 `--spectrum-pigment-*`·`--spectrum-domain-pigment-*`와 의미 색상 토큰으로 주홍, 앰버, 초록, 청록, 파랑을 목적에 따라 나눠 쓴다. 원시 색상 금지, 테마 상속, 대비·강제 색상·모션 감소 대응은 계속 적용한다.
- **공개 홈의 시작 선택 세 가지**: 2026-12-13 정본에서는 `바로 그리기`(`/create`, `draw`) · `이야기부터 만들기`(`/create?intent=my-story`, `character`) · `연재 관리`(`/production`, `collab`)로 정렬한다. 실제 이어하기·마감 정보는 기존 `HomeNowCard` 데이터 계약을 따른다.
- **기본 모바일 독 네 가지**: `홈`(`/`), `작품 시작`(`/create`), `내 작업`(`/studio`), `더보기`(전체 메뉴 `/sitemap`) 4독을 고정한다. 목적지·인증/역할 구분, 현재 위치 표시, Escape·초점 복귀, 44px 터치 영역과 안전 여백을 유지한다.
- **프로젝트 라이브러리**: 실제 최근 작업이 있으면 이어하기를 우선하고, 없으면 빈 이어하기 카드를 만들지 않고 새 작업 선택에 집중한다. 저장 상태와 복구, 선택, 관리 기능이 맡던 책임은 그대로 둔다.
- **만들기 입구**: 이야기 시작·바로 그리기와 실제 최근 작업을 먼저 제공하고, 추가 규격·도구와 AI 구성 도우미는 처음 펼칠 때 불러온다.
- **움직임의 조건**: 홈 히어로는 `useAtelierMotion`을 사용해 화면 안에 있고 탭이 보이며 사용자가 허용할 때만 움직인다. `calm`, `prefers-reduced-motion: reduce`, 화면 밖, 숨겨진 탭, 수동 일시정지는 재생을 멈춘다. 장식용 자동 진입 오버레이 없이 첫 행동을 바로 제공한다.
- **편집기 경계**: 이 변경은 2D·3D 편집기 내부와 문맥별 전용 모바일 탐색을 재설계하지 않는다. 원고, 입력 좌표, renderer, history, 권한, 저장, runtime authority에 관한 기존 계약은 그대로 지킨다.

## 2026-12-13 시각화·입체 모션·컬러풀 아이콘·전역 IA 정본 고도화

문서 상태: **current** (`2026-12-13` 단일 정본, 최종 운영 배포·실브라우저 판정은 각 통합 검증 기록에서 별도 확인). 전역 공개 페이지, 탐색 허브, 크리에이터 런처, 2D·3D 외곽 크롬의 시각 완성도와 입체감, 컬러풀 아이콘, 5축 헤더·6그룹 전체메뉴 IA 체계를 한 기준으로 통합한다.

### 5대 기둥 × 5대 도메인 안료 단일 정본표

| 기둥 (Pillar) | 상시 헤더 축 | `data-spectrum-domain` | 정본 안료 (OKLCH Hue) | 포괄 라우트 범위 |
| --- | --- | :---: | --- | --- |
| **① 창작·작화** | `내 작업` (`/studio`) | `draw` | **버밀리온 인주** (`28°`) | `/`, `/create`, `/studio`, `/studio/new`, `/studio/comic`, `/studio/easy-comic`, `/studio/publish`, `/home` |
| **② 소재·리서치** | `소재 마켓` (`/market`) | `market` | **비리디안 에메랄드** (`158°`) | `/market/*`, `/studio/assets`, `/research/*`, `/references`, `/pricing`, `/membership*` |
| **③ 작품 발견·캐릭터·스토리** | `작품 찾기` (`/discover`) | `character` *(+ 18장르 스펙트럼)* | **마리골드 앰버** (`72°`) | `/discover`, `/explore`, `/search`, `/ranking`, `/calendar`, `/recommend`, `/title/*`, `/library`, `/studio/character`, `/studio/poser`, `/story-lab`, `/studio/storyworld` |
| **④ 연재·협업·커뮤니티** | `커뮤니티` (`/community`) | `collab` | **세룰리안 티얼** (`198°`) | `/community/*`, `/production/*`, `/publish`, `/team/*`, `/collaborate/*`, `/showcase/*`, `/my`, `/me`, `/settings/*`, `/about` |
| **⑤ 3D 무대·배움·기술** | `배우기` (`/learn`) | `3d` | **코발트 울트라마린** (`245°`) | `/learn/*`, `/studio/bg3d`, `/studio/3d/*`, `/studio/lift3d`, `/studio/space`, `/tech`, `/about/technology/*`, `/compare/studio`, `/developers` |

### 5축 상시 헤더 · 6대 균형 그룹 전체메뉴 IA 기준

- **데스크톱 5축 상시 헤더**: 모든 공개·허브 화면에서 `[내 작업(/studio, draw), 소재 마켓(/market, market), 작품 찾기(/discover, character), 커뮤니티(/community, collab), 배우기(/learn, 3d)]` 5축을 고정하고, 우측 시작 정문 CTA(`/create`)는 `SquarePen` 아이콘을 소유해 `/studio`(`Palette`)와 단일 아이콘 소유권을 지킨다.
- **6대 균형 그룹 전체메뉴 + 내 공간 유틸리티 바**: `원고 제작(create)` · `3D 무대 · 캐릭터(stage3d)` · `연재 · 출고 · 팀(publish)` · `소재 · 리서치 · 배움(grow)` · `작품 찾기(discover)` · `커뮤니티 · 쉬어가기(connect)` 3×2 대칭 그룹과 고정 `내 공간 유틸리티 바`(`/home`, `/library`, `/my`, `/notifications`, `/settings`, `/help`)로 구성한다.
- **1화면 1서브내비 & 단일 5단계 공정**: 탐색 5대 허브(`/discover`·`/explore`·`/ranking`·`/calendar`·`/search`)는 단일 밑줄 탭(`발견 홈`, `장르·조건`, `인기`, `요일별`, `검색`) 한 줄만 마운트하며, 전역 제작 흐름은 `01 기획·콘티 → 02 3D·소재·리서치 → 03 작화·채색·식자 → 04 검수·연재 협업 → 05 출고·독자 발견` 5단계로 통일한다.
- **Zero-Violet 5대 도메인 안료 · Display-P3 광색역**: 보라·퍼플 계열(`OKLCH hue 270~320°`, `chroma > 0`)과 원시 색상(`#hex`, `rgb()`, `hsl()`, raw Tailwind 팔레트)을 전면 금지한다. 비에디터 셸(`AppShell.tsx`)은 라우트별로 `data-spectrum-domain="draw|3d|character|market|collab"`을 자동 부여해 `spectrum-editorial-theme.css`의 5대 안료와 Display-P3 광색역 Chroma 확장(`@media (color-gamut: p3) and (forced-colors: none)`)을 전역 활성화한다. 9개 테마 전수 본문 대비 `>= 4.5:1`과 고대비·강제 색상 폴백을 유지한다.
- **2-Tier 하이브리드 컬러 아이콘 체계**:
  - **Tier 1 (소형·중형 UI·내비·도구 14~32px)**: 단색 선형 아이콘 편중을 해소해 워시(바닥 틴트)·보조 안료 색면·주 선화(`stroke-width: 1.75` 등 도구 기하 계약 준수) 3계층 다색 듀오톤 SVG와 OKLCH 안료 칩(`.spectrum-duotone-icon`, `SpectrumNavIcon`, `StudioToolArtwork`)을 사용한다. 내비 단일 아이콘 소유권과 스튜디오 도구 `<img>` 0건 계약을 지킨다.
  - **Tier 2 (대형 허브·도메인·런처 엠블럼 44~128px)**: 따뜻한 채광 아틀리에 화풍의 투명 RGBA 3D 입체 WebP 엠블럼 팩(`public/brand/toonstudio-premium-icons/`, `public/brand/luminous-atelier-20261114/`, `public/assets/studio/vibrant-sprites/emblem-*.webp`)과 글자 없는 16:9 레티나 WebP 카드를 허브·배너·빈 상태에 전면 배치한다.
- **첫 프레임 `opacity: 1` 입체 모션 · 광학 깊이 (`atelier-chromatic-depth.css`)**: 본문과 리빌 프리미티브(`.ma-reveal`, `.ma-sequence-item`, `.vp-cascade-item`)의 첫 프레임 `opacity: 0` 숨김을 금지하고, GPU 합성 속성(`transform`, `translate`, `scale`, `rotate`)과 OKLCH 스페큘러 인셋·`--elevation-2`/`--elevation-3` 부상만으로 입체 깊이를 표현한다(`transition: all`, `backdrop-filter: blur`, `bg-clip-text`, 장식용 `animate-pulse/ping/bounce` 금지). `.atelier-chromatic-card`, `.atelier-emblem-stage`(`--tilt-x`/`--tilt-y` 단일 원근 틸트 + 하단 1.5px 멀티 안료 스펙트럼 리본), `.atelier-visual-strip`, `.atelier-kinetic-pill`(44×44px 터치 타깃)을 공용 정본으로 사용한다. 비에디터 공개·허브 셸 최상단에는 CSS Scroll-Driven `.atelier-scroll-progress`(JS 0바이트)를 마운트하며, `@media (prefers-reduced-motion: reduce)` · `:root[data-design-theme="contrast"]` · `@media (forced-colors: active)` 3중 경로에서 회전·이동·그림자·그라디언트를 즉시 해제한다.
- **텍스트 축소 · 시각 도식 우선**: 장문 설명과 단색 텍스트 목록을 줄이고, 짧은 1줄 헤드라인 + 3단계 컬러 도식 칩(`.atelier-visual-strip`, `VibrantPageIdentityBanner density="compact"`) + 3D 엠블럼·실제 포맷/공정 프리뷰를 전면에 배치한다. 한국어 제목·칩·버튼은 `word-break: keep-all`, 수치·인덱스는 `font-variant-numeric: tabular-nums`, 모든 인터랙티브 요소는 `>= 44×44px` 터치 영역과 가로 오버플로 `0px`을 준수한다.
- **2D·3D 에디터 82% / 88% 불변식 및 런타임 경계**: 데스크톱 에디터(`[data-studio-editor="true"]`)의 `44px` 단일 상단바 + `48px` 왼쪽 도구 레일(캔버스 면적 `>= 82%`)과 모바일 한손 Thumb-Arc 독(작화 영역 `>= 88%`)은 침범하지 않는다. `.atelier-scroll-progress`와 공개 라우트용 `data-spectrum-domain` 셸 래핑은 에디터 워크스페이스 라우트(`isStudioWorkspaceRoutePathname`)에서 비활성화되며, Konva·Canvas2D·SQLite WASM+OPFS·3D 뷰포트 권위와 `check:studio-eager-graph`·`check:studio-bundle` 예산을 그대로 지킨다.

