# ToonStudio 제품 체계

<!-- impeccable:product-schema 1 -->

- 문서 상태: **current** (최종 개편 기준일: `2026-12-13`)
- 수치 확인일: `2026-12-17` (아래 한눈에 보기 표 기준)
- 정본 연계: 시각, 레이아웃, 토큰 규격은 [DESIGN.md](./DESIGN.md)를, 전체 화면 개편 설계와 마이그레이션 로드맵은 [UI/UX v2 전수 개편 설계서](./docs/architecture/ui-ux-v2-overhaul-blueprint-2026-11-11.md)를, 운영 배포 경계는 [DEPLOY.md](./DEPLOY.md)를 따른다.

## 한눈에 보기 (2026-12-13 기준 확인 수치)

| 항목 | 수치 | 근거·비고 |
| --- | --- | --- |
| 3D 배경 테마팩 | 49개 | `theme-packs.json` totals (2026-12-10 실측) |
| 3D 배경 에셋 | 1,929개 | `theme-packs.json` totals.placeableAssets (2026-12-10 실측) |
| 단일 제작 공정 | 5단계 | `01 기획·콘티 → 02 3D·소재·리서치 → 03 작화·채색·식자 → 04 검수·연재 협업 → 05 출고·독자 발견` (작가실 AI 7단계는 `01 기획·콘티` 내부 세부 단계) |
| 3D 무대 렌더 | 4단계 + 8패스 | 3D 무대 4단계(Build·Pose·Shot·Live Ink) + 8패스 렌더 |
| 에디터 상단 메뉴 그룹 | 16종 | `apps/web/src/domains/creator/studio-main-menu-group-spec.ts` 실측 |
| 통합 카탈로그 | 60,234편 | `apps/api/data/catalog.json.gz` (2026-06-27 스냅샷) |
| 랭킹 축 | 8축 | `packages/contracts/src/ranking.ts`의 `RANK_AXES` |
| DB 마이그레이션 원장 | 169개 (`0001`~`0169`) | `scripts/production-database-migrations.manifest` 169행 (2026-12-17 실측). 운영 DB 적용 여부는 배포 기록으로 따로 확인한다 |
| 요금제 (`/pricing`) | 정식 요금은 개인 9,900원 · 팀 5석 29,000원 · 팀 15석 79,000원 · 제작사 990,000원(부가세 별도) | 제출 사업계획서안이 유일한 정본이다. 지금은 정식 서비스·상업화 이전의 베타·시범 기간이라 실결제가 없고, 과금은 2027년 6월부터 시작할 예정이다. 화면의 `Free / Creator / Pro / Team`은 요금제가 아니라 베타 혜택 등급이다 |
| 운영 주체 | 1인 창업자 | 실제 팀이 있는 것처럼 적지 않는다 |

> 배경 프리셋은 현재 등록된 것이 없다(`theme-packs.json` totals.presets 0개, 2026-12-10 실측). 과거 2026-10-22 스냅샷(42팩·14,928개·226개)은 현재 수치로 쓰지 않는다. 14,928개는 실제 제공·권리 허용 수가 아니었다(원장 기록 2026-10-28).

> **검증 목표(실적이 아님):** 작가 5,000명, MAU 20,000, 작품 1,000개, 구독자 1,000명. 이 수치는 달성 목표이며 현재 실적으로 읽지 않는다. 지표 위계는 지금 파일럿 지표(첫 작품 시작, 첫 검수 요청, 승인 완료 회차, 인계 대기 시간, 2주 재방문)가 선행 지표이고, 작가·MAU·작품·구독자 수는 중기 목표다. 파일럿 지표 정의는 `docs/marketing/team-pilot-demand-distribution.md`를 따른다.

## 플랫폼

- 주 실행 표면: 데스크톱, 태블릿, 모바일에 맞춰 반응하는 **웹(`apps/web`)**
- 보조 실행 표면: 하이브리드 모바일 셸(`apps/mobile`), 로컬 파일과 외부 실행기를 동기화하는 에이전트(`apps/desktop-sync`, `tools/toonbridge`), 운영자 콘솔(`apps/admin-web`), 전문 브러시 독립 작업대(`apps/brush-lab`). 과거 `apps/character-lab`은 2026-11-27 스튜디오 3D 캐릭터 작업실(`/studio/character`)에 흡수되어 퇴역했다.

## 제품 체계와 브랜드 약속

- **정체성**: *"웹툰 제작팀의 협업·승인 흐름까지 품은, 브라우저에서 바로 쓰는 제작 스튜디오"*
- **ToonStudio(툰스튜디오)**는 사용자에게 보이는 유일한 주 브랜드이자 주 제품이다. 작품의 기획, 2D·3D 제작, 저장·복구, 협업, 검수와 배포, 독자 발견을 **하나의 작업 흐름**으로 연결한다. ToonStudio는 **1인 창업자**가 운영한다. 제품 안의 "팀" 기능(연재 관리·협업)은 사용자가 만드는 자기 팀을 위한 기능이며, ToonStudio 운영 주체에 실제 팀이 있다는 뜻이 아니다.
- **Spectrum(스펙트럼)**은 별개 브랜드가 아니라 ToonStudio 안에서 작품을 발견하고 비교하며 데이터와 리서치를 다루는 내부 계층이다. 독자가 작품을 발견하는 경험이 곧바로 창작자의 기획과 레퍼런스, 3컷 시작 브리지로 이어지도록 설계한다.
- **Market, Learn, Research, Community**는 지금 만드는 작품에 상업 검증 소재와 지식, 사람, 독자 피드백을 대 주는 생태계 표면이다.
- **Labs**(`anchor-lab`, `branching-cuttoon`, `immersive` 등)와 로컬 제작 실행기(`ToonBridge`)는 필요할 때만 쓰는 실험용·고급 도구다. 핵심 제작 여정과 같은 최상위에 두지 않고, 실험·고급 도구라는 경계를 분명히 그어 제공한다.
- **보이스 & 톤**: 사용자 노출 UI·소개·배너·안내 문구는 담백하고 구체적인 **해요체**로 쓴다. 과장 수식어(혁신적인·획기적인·압도적인 등), 근거 없는 단정(검증된·완벽한·경쟁 도구에 없는 등), 번역투(~를 통해, ~에 있어)를 피하고, 수치는 실측만 쓰며 목표는 목표로 표기한다. 세부 규칙과 용어 정본은 [텍스트 스타일·용어집](./docs/brand/text-style-and-glossary.md)을 따른다. 내부 개발 용어(`revision`, `lease`, `crdt`, `opfs`, `sqlite` 등)는 기본 UI 라벨에 노출하지 않는다(법률 약관·기술 논문형 문서만 문어체 허용).

## 5대 핵심 기둥 × 5대 도메인 안료 (단일 정본)

보라·퍼플 계열(`OKLCH hue 270~320°`)과 원시 색상을 배제하고, 제품 전역의 5대 기둥을 5대 도메인 안료 토큰(`data-spectrum-domain`)과 1:1로 맞춘다.

| 기둥 (Pillar) | 상시 헤더 축 | 도메인 키 (`data-spectrum-domain`) | 정본 안료 (OKLCH Hue) | 핵심 라우트 범위 |
| --- | --- | :---: | --- | --- |
| **① 창작·작화** | `내 작업` (`/studio`) | `draw` | **버밀리온 인주** (`28°`) | `/`, `/create`, `/studio`, `/studio/new`, `/studio/comic`, `/studio/easy-comic`, `/studio/publish`, `/home` |
| **② 소재·리서치** | `소재 마켓` (`/market`) | `market` | **비리디안 에메랄드** (`158°`) | `/market/*`, `/studio/assets`, `/research/*`, `/references`, `/pricing`, `/membership*` |
| **③ 작품 발견·캐릭터·스토리** | `작품 찾기` (`/discover`) | `character` *(+ 18장르 스펙트럼)* | **마리골드 앰버** (`72°`) | `/discover`, `/explore`, `/search`, `/ranking`, `/calendar`, `/recommend`, `/title/*`, `/library`, `/studio/character`, `/studio/poser`, `/story-lab`, `/studio/storyworld` |
| **④ 연재·협업·커뮤니티** | `커뮤니티` (`/community`) | `collab` | **세룰리안 티얼** (`198°`) | `/community/*`, `/production/*`, `/publish`, `/team/*`, `/collaborate/*`, `/showcase/*`, `/my`, `/me`, `/settings/*`, `/about` |
| **⑤ 3D 무대·배움·기술** | `배우기` (`/learn`) | `3d` | **코발트 울트라마린** (`245°`) | `/learn/*`, `/studio/bg3d`, `/studio/3d/*`, `/studio/lift3d`, `/studio/space`, `/tech`, `/about/technology/*`, `/compare/studio`, `/developers` |

## 단일 정본 어휘 사전 (1개념 1이름)

| 개념 (정본 경로) | 정본 한글명 (KO) | 정본 영문명 (EN) | 정리 대상 혼용어 |
| --- | --- | --- | --- |
| 공개 첫 화면 (`/`) | **홈** *(디렉터리 병기: `사이트 홈`)* | **Home** *(Site home)* | — |
| 작품 시작 관문 (`/create`) | **작품 시작하기** | **Start a work** | `만들기`/`새 작품 만들기` 혼용 해소 |
| 내 스튜디오 허브 (`/studio`) | **내 작업** | **My work** | `제작`, `창작 스튜디오 홈`, `작품 목록` |
| 작업 대시보드 (`/home`) | **작업 홈** | **Work home** | `내 홈` |
| 3D 배경 스테이지 (`/studio/bg3d`) | **3D 배경** | **3D Stage** | `배경 · 3D`, `3D 배경 스튜디오` |
| 3D 캐릭터 (`/studio/character` · `/studio/assets/characters/new`) | **3D 캐릭터** | **3D Character** | `캐릭터 셰이퍼`, `캐릭터 만들기` |
| 소재 마켓 (`/market`) | **소재 마켓** | **Asset Market** | `소재 찾기`, `창작 마켓`, EN `Assets` 금지 |
| 내 프로젝트 재료 (`/studio/assets`) | **작품 재료** | **Project Assets** | EN `Assets` 단독 표기 금지 |
| 마켓 보유 소재함 (`/market/library`) | **내 소재함** | **My Assets** | `내 서재` 오표기 금지 |
| 독자 개인 서재 (`/library`) | **내 서재** | **My Library** | `서재` |
| 연재·팀 프로덕션 (`/production`) | **연재 관리** | **Production** | `제작 관리`, `프로덕션`, `팀 제작` |
| 검수·출고 정본 (`/studio/publish`) | **검수·출고** | **Review & Export** | `연재·출판 준비실` |
| 게시 정보 파일 (`/publish`) | **게시 정보 파일** | **Publication details** | `연재 센터` 혼동 해소 |
| 작품 발견 허브 (`/discover`) | **작품 발견** *(탭: `발견 홈`, 헤더: `작품 찾기`)* | **Discover** | 탭 `추천` 표기 금지 (`/recommend`와 분리) |
| 장르·조건 필터 (`/explore`) | **장르·조건 탐색** | **Explore** | `스펙트럼 탐색` 단독 표기 축소 |
| 통합 개인 허브 (`/my`) | **내 공간** | **My Space** | `내 정보` |
| 공개 프로필 (`/me`) | **공개 프로필** | **Public profile** | `내 정보` |
| 창작 쇼케이스 (`/showcase`) | **창작 쇼케이스** | **Showcase** | `창작 게시판`, `창작 갤러리` |

## 사용자

- **창작자(주 여정 사용자)**: 데스크톱, 태블릿, 모바일 브라우저에서 웹툰과 컷툰, 일러스트, 모션 웹툰을 기획하는 1인 작가와 분업 스튜디오 팀원. 2D 드로잉과 3D 세트·캐릭터 도구를 오가며 원고를 완성하고 복구하고 검수한 뒤 내보내고 연재한다.
- **독자(작품을 찾아 감상하고 반응을 남기는 사용자)**: 여러 웹툰·웹소설 플랫폼을 가로질러 작품을 찾는 사람. 제공처와 가격, 8축 랭킹, 리뷰, 숏컷(`/cuts`), 캐릭터 토크를 즐기고 마음에 든 연출로 바로 3컷 창작을 시작할 수 있다.
- **운영자(신뢰·지원 사용자)**: 카탈로그 스냅샷, 커뮤니티 안전, 정산과 후원, 보안·감사 로그, 인프라 상태를 관리하는 지원 역할.

연령, 사용 앱 수, 이용 시간대 같은 인구통계·행동 수치는 검증된 사용자 조사 없이 확정하지 않는다.

## 제품 목적과 포지셔닝

ToonStudio는 실제 웹툰 1화 제작 순서에 맞춘 **단일 5단계 제작 공정(`01 기획·콘티 → 02 3D·소재·리서치 → 03 작화·채색·식자 → 04 검수·연재 협업 → 05 출고·독자 발견`)**을 중심축으로 삼고, Spectrum의 **발견·비교·리서치**를 현재 작업 중인 작품과 양방향으로 잇는다.

- **독자 가치**: 플랫폼 경계를 넘는 통합 검색, 장르·태그 패싯 탐색, 제공처와 가격을 보여 주는 `"어디서 봐"` 신호판, 산식과 출처가 드러나는 랭킹과 리뷰로 무엇을 어디서 볼지 바로 정한다.
- **창작자 가치**: 무거운 데스크톱 프로그램을 설치하지 않고 브라우저에서 3초 안에 첫 획을 긋는다. 2D·3D 제작, 로컬 내구성 복구, Rights BOM 저작권 검증, 플랫폼 규격 내보내기를 거쳐 연재와 독자 발견까지 이어 간다.
- **업무 연속성(Zero-Loss Continuity)**: 화면을 옮겨도 현재 작업 중인 작품(`?project=`), 방금 연 원고, 스토리 초안, 리서치·소재 선택 맥락이 끊기지 않고 다음 공정과 1클릭 복귀로 이어진다.
- **콘텐츠 경계**: 외부 플랫폼의 유료 본문과 회차 이미지 바이너리는 호스팅하지 않는다. ToonStudio 안에서 사용자가 만든 작품, 리뷰, 시리즈, 타임랩스, 창작 리소스만 제품 정책과 권한 모델에 따라 저장하고 공유한다.
- **정직한 상태 고지**: 작품, 가격, 랭킹, 저장 상태, 렌더링 지원 범위, AI 개입 여부에는 출처와 한계를 함께 표시한다. 확인되지 않은 기능을 마케팅 문구만으로 완성된 기능처럼 쓰지 않는다.

## 정보 구조(IA)와 전체 표면 관리 (`current`와 `target`)

이 문서는 지금 코드의 사실(`current`, `2026-12-13`)과 추가 단순화 목표(`target`)를 나눠 적는다. 기존 URL과 북마크, 딥링크 계약은 지우지 않고 정본 표면으로 손실 없이 연결하거나 리다이렉트한다.

### 1. 전역 진입과 내비게이션

- **현재 구현(`current`, `2026-12-13`)**:
  - **데스크톱 5축 상시 헤더**: 모든 공개·허브 화면에서 `내 작업(/studio)`, `소재 마켓(/market)`, `작품 찾기(/discover)`, `커뮤니티(/community)`, `배우기(/learn)` 5축이 일관되게 표시되며, 우측에 통합 런처(`⌘K`)와 유일 시작 정문 `작품 시작하기(/create)` 버튼(`SquarePen` 아이콘)이 배치된다. `가상 스튜디오(/studio/space)`는 로그인·작업 맥락에 맞춰 `내 작업` 드롭다운 우열과 작업공간 사이드바에 둔다.
  - **6대 균형 그룹 전체메뉴 + 내 공간 유틸리티 바**: 전체 메뉴(`/sitemap`·드로어·푸터)는 `원고 제작`, `3D 무대 · 캐릭터`, `연재 · 출고 · 팀`, `소재 · 리서치 · 배움`, `작품 찾기`, `커뮤니티 · 쉬어가기` 6개 균형 그룹과 상단/하단 고정 `내 공간 유틸리티 바`(`/home`, `/library`, `/my`, `/notifications`, `/settings`, `/help`)로 구성한다.
  - **모바일 하단 4독**: `홈(/)`, `작품 시작(/create)`, `내 작업(/studio)`, `더보기(/sitemap)` 4독을 유지하며, 하단 더보기 시트는 엄지 도달권으로 열린다.
  - **게스트 우선 비차단 진입**: 백엔드가 응답하지 않거나 늦어도 초기 세션과 헬스 체크가 공개 탐색과 로컬 스튜디오 진입을 막지 않는다([UX 플로우 백로그 아카이브](./docs/archive/root-backlogs/ux-flow-backlog-2026-11-21.md) P1 해소 원칙).
- **목표(`target`)**:
  - 로그인한 `/studio`가 `/home`의 작업 대시보드 역할을 점진 흡수해 "방금 작업 1클릭 이어하기 + 1초 포맷 스타터 4종" 단일 Bento 허브로 수렴한다.

### 2. 스튜디오 에디터와 제작 공정

- **현재 구현(`current`, `2026-12-13`)**: 문서 작업공간 13종(`draw`, `comic`, `image`, `design`, `slides`, `storyboard`, `whiteboard`, `3d`, `animation`, `motion`, `audio`, `localization`, `review`), 상단 메뉴 그룹 **16종**(`studio-main-menu-group-spec.ts`), UI 밀도 3단계(`focus`, `simple`, `full`)가 동작한다. 로컬 내구성 권위는 SQLite WASM + OPFS이며, 2D 문서 입력 권위는 Konva 기반 경로에 있다.
- **목표(`target`)**:
  - **단일 44px 컨텍스트 상단바**: 에디터에서는 44px 상단바 하나(뒤로가기, 작품·회차 제목, 5단계 공정 스위처, 저장 상태 점, 출고 CTA)와 왼쪽 48px 코어 도구 레일만 유지해 캔버스 면적을 82% 이상 확보한다.
  - **메뉴 16종을 7대 표준 메뉴로 압축**: 파일, 편집, 캔버스/레이어, 웹툰/식자, 3D/모션, 협업/AI, 보기/도움말의 7개 그룹으로 합친다.
  - **통합 3D 스테이지**: `/studio/bg3d`, `/studio/poser`, `/studio/character`, `/studio/lift3d`를 Build·Pose·Shot·Live Ink 4단계 헤더와 접이식 소재 쉘프로 잇는다.

### 3. 프로젝트, 생태계, 운영 표면을 합치는 원칙

- **프로젝트와 프로덕션 단일화(`target`)**: 개인용 `/studio/p/:projectId/*`(8탭)와 팀용 `/production/projects/:projectId/*`(14탭)를 하나의 프로젝트 워크스페이스로 모은다.
- **리서치 경로 28개를 핀보드 하나로(`target`)**: 기관 어댑터별 `/research/*` 하위 페이지 28개를 통합 검색·용도 필터·에디터 핀보드 서랍으로 합친다. 기존 기관 URL은 필터 쿼리로 유지한다.
- **탐색 허브와 창작 브리지(`current` + `target`)**: `/discover`(발견 홈), `/explore`(장르·조건), `/ranking`(인기), `/calendar`(요일별), `/search`(검색)를 단일 밑줄 탭 1줄로 전환하고, `/discover` 상·하단과 `/title/:slug`에서 곧바로 3컷 창작(`/create?intent=my-story`)으로 이어진다.
- **검수·출고 센터 하나로(`target`)**: `/studio/publish`, `/studio/p/:id/export`, `/publish`, 승인 검수본 ZIP(`StudioReviewExport`)을 단일 프리플라이트(모바일 가독성·컷 여백·Rights BOM)와 플랫폼 규격별 분할 출고 화면으로 합친다.
- **내 공간·프로필과 Admin 정리(`current` + `target`)**: `/my`(내 공간)와 `/me`(공개 프로필)의 명칭·역할을 분리하고, 운영자 콘솔(`/admin/*` 16탭)은 4개 운영 영역 아코디언 내비로 정리한다.

## 기능과 운영 제약 (`current` 기술 경계)

### 창작자 작업 보존, 렌더링, AI의 경계

- Studio는 처음 한 번 온라인으로 불러온 뒤 캐시된 앱 자산으로 제한적인 오프라인 편집을 할 수 있다. 로컬 문서의 권위는 SQLite WASM과 OPFS 저장소에 있으며, 기기 손상이나 사이트 데이터 초기화에 대비해 원본 백업과 체크포인트 복구 경로를 함께 안내한다.
- Lift3D는 브라우저 안에서 처리하고 검증된 모델 가져오기 경로를 거쳐 텍스처를 포함한 GLB로 내보낸다. `.skp` 가져오기는 브라우저 안의 Worker(OpenSKP)에서 GLB로 변환하고 단위 검증 보고서를 보여 준다.
- AI 크리에이티브 디렉터(Luna)와 생성 실험실은 **비파괴 검토용 초안 원칙**을 지킨다. 사용자 동의 없이 원고를 자동으로 덮어쓰지 않고, 유료 API 키는 사용자가 직접 연결하고 허용한 경우에만 호출한다.
- GPL이나 외부 바이너리를 쓰는 후처리(Tesseract OCR, 벡터화, 외부 3D 렌더 등)는 웹 번들에 섞지 않고 로컬 제작 실행기(`ToonBridge`)에서 따로 실행하며 라이선스 영수증을 남긴다. 반면 Apache-2.0 ONNX 모델 기반 말풍선 글자 인식은 버전과 SHA-256을 고정한 자산으로 브라우저 안에서 돌고, 그림을 서버로 보내지 않는다.

### 카탈로그, 랭킹, 마켓 데이터 관리

- 운영 카탈로그의 기본 권위는 검증·커밋된 정적 스냅샷이다. `apps/api/data/catalog.json.gz`에서 `apps/web/public/data/*.json`을 생성해 웹과 Nest Core API가 동일한 사실을 공유한다.
- 수집 대상은 레지스트리에서 관리하며 기본 ingest 모드는 비활성이다. 플랫폼별 약관과 `robots.txt`, 공식 API와 제휴 조건을 확인한 범위에서만 수동으로 갱신(`pnpm catalog:update:manual`)한다.
- 랭킹 응답은 산식, 출처, 신뢰도, 스냅샷 버전을 함께 노출해 공개 수치와 추정 지표를 명확히 구분한다([랭킹 아키텍처](./docs/ranking-architecture.md)).
- Market 리소스와 가져온 3D·오디오 소재는 복제하거나 가져온 뒤에도 **Rights BOM(출처, 라이선스, 재배포 조건)**을 그대로 유지하고, 출고 전에 상업 이용 충돌(NC, GPL 등)이 없는지 점검한다.

### 언어 지원과 브랜드 약속

- 제품 정식 명칭은 **ToonStudio / 툰스튜디오**, 정식 웹 도메인은 `https://www.toonstudio.cloud`다([도메인 정책](./docs/production-domain-toonstudio-cloud.md)).
- 한국어가 소스 언어이자 최종 폴백이며 영어 번들을 함께 제공한다. 그 외 언어는 실제 검증된 로케일 자산 범위 안에서만 지원을 표기한다.

## 제품 원칙 다섯 가지

1. **플랫폼 경계와 작업 경계를 하나로 잇는다.** 독자에게는 작품 발견에서 창작 입문까지, 창작자에게는 첫 아이디어부터 3D·소재·출고·독자 발견까지 끊김 없는 **하나의 작업 흐름**을 제공한다.
2. **창작자의 원고와 시간을 가장 먼저 지킨다.** 3초 안의 캔버스 진입, 82% 이상의 캔버스 시야, 입력과 저장, 복구, 실행 취소, 내보내기가 늘 같은 결과를 내는 것을 화려한 장식보다 앞세운다.
3. **주장보다 검증된 증거를 보여 준다.** 라우트나 메뉴가 있다는 것만으로 완성됐다고 말하지 않는다. 데이터 출처, 호환 등급, 폴백 상태, 라이선스 조건을 화면에서 바로 확인할 수 있게 한다.
4. **겉은 단순하게, 깊이는 차근차근 드러낸다.** 입문자가 설명서 없이 바로 그릴 수 있는 기본 동선 하나를 두고, 전문적인 2D와 3D, 협업 제어는 고른 공정과 맥락에 따라 차례로 펼친다(Progressive Disclosure).
5. **따로 노는 실험실보다 한 화를 끝까지 내보내는 것을 기준으로 삼는다.** 개별 기술 데모가 아니라, 실제 한 화를 시작해 모바일 가독성 검수, 권리 확인, 연재 게시, 독자 반응 환류까지 끝낼 수 있는지를 성공 기준으로 본다.

## 접근성과 포용성 계약

- 모든 대화상자와 드로어는 키보드 포커스를 가두고 `Escape`로 닫힌 뒤 원래 실행 요소로 포커스를 복원하며, 에디터 영역 간 이동은 `F6 / Shift+F6` 워크스페이스 랜드마크 순환을 지원한다.
- 모바일과 터치 환경의 주요 조작 대상은 최소 `44 × 44 CSS px`을 기준으로 하며 안전 영역(`safe-area-inset`), 가상 키보드 인셋, 가로 스크롤 넘침 없음을 함께 검증한다.
- 아이콘만 있는 컨트롤에는 접근 가능한 이름(`aria-label`)을 반드시 붙인다. 저장, 오류, 추론 스냅, 라이선스 경고 같은 상태를 색만으로 알리지 않고 모양과 아이콘, 문구를 함께 쓴다.
- 사용자의 모션 감소 설정(`prefers-reduced-motion`)과 강제 색상 모드(`forced-colors`)를 존중한다.

## 정본 근거 문서

- 제품, 아키텍처, 라우트 정본: [README.md](./README.md), [ARCHITECTURE.md](./ARCHITECTURE.md), `apps/web/src/app/routes/AppRouter.tsx`, `apps/web/src/shared/lib/site-route-authority.ts`, `apps/web/src/domains/creator/studio-router/studio-route-manifest.ts`, `apps/web/src/domains/creator/workspace/product-ia.ts`
- 전수 UI/UX 개편 설계 정본: [docs/architecture/ui-ux-v2-overhaul-blueprint-2026-11-11.md](./docs/architecture/ui-ux-v2-overhaul-blueprint-2026-11-11.md)
- Studio 사용, 저장, 3D, 렌더러 경계: [STUDIO_MANUAL.md](./STUDIO_MANUAL.md), [STUDIO_3D_DCC_MANUAL.md](./STUDIO_3D_DCC_MANUAL.md), [docs/architecture/studio-current-boundaries.md](./docs/architecture/studio-current-boundaries.md), [docs/engines/renderer-roles.md](./docs/engines/renderer-roles.md)
- 법무, 컴플라이언스, 운영 배포: [docs/COMPLIANCE.md](./docs/COMPLIANCE.md), [DEPLOY.md](./DEPLOY.md)
