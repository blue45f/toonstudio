# ToonStudio

> 기획부터 연재까지 이어지는 웹툰 제작 환경입니다. 아이디어부터 완성된 원고까지 하나의 작업 흐름으로 이어집니다.
> **기획, 2D, 3D, 협업, 검수, 내보내기**를 브라우저 안에서 연결하고, Spectrum 탐색·리서치 계층에서 다음 작품과 제작 근거를 찾습니다.

외부에 내놓는 주 제품은 **ToonStudio**이고, **Spectrum**은 작품 검색과 랭킹, 비교, 리서치를 맡는 내부 제품 계층입니다. 외부 플랫폼의 유료 본문이나 회차 이미지는 호스팅하지 않습니다. 공개 메타데이터와 사용자가 만든 작품, 리뷰, 창작 리소스만 각 정책이 허용하는 범위에서 다룹니다.

## 한눈에 보기 (2026-12-10 기준 확인 수치)

| 항목 | 수치 | 근거·비고 |
| --- | --- | --- |
| 3D 배경 테마팩 | 49개 | `theme-packs.json` totals (2026-12-10 실측) |
| 3D 배경 에셋 | 1,929개 | `theme-packs.json` totals.placeableAssets (2026-12-10 실측) |
| 작가실 AI 단계 | 7단계 | 작가실 AI 7단계(전제→대사) |
| 3D 무대 렌더 | 4단계 + 8패스 | 3D 무대 4단계(Build·Pose·Shot·Live Ink) + 8패스 렌더 |
| 통합 카탈로그 | 60,234편 | `apps/api/data/catalog.json.gz` (`count`, 2026-06-27 스냅샷) |
| 랭킹 축 | 8축 | `packages/core/src/ranking.ts`의 `RANK_AXES` |
| 수집 소스 | 19개 | `scripts/crawl.mjs`의 `DEFAULT_SOURCE_IDS` |
| DB 마이그레이션 원장 | 160개 (`0001`~`0160`) | `scripts/production-database-migrations.manifest` 160행 |

> 배경 프리셋은 현재 등록된 것이 없다(`theme-packs.json` totals.presets 0개, 2026-12-10 실측). 과거 2026-10-22 스냅샷(42팩·14,928개·226개)은 현재 수치로 쓰지 않는다. 14,928개는 실제 제공·권리 허용 수가 아니었다(원장 기록 2026-10-28).

> **검증 목표(실적이 아님):** 작가 5,000명, MAU 20,000, 작품 1,000개, 구독자 1,000명. 이 수치는 달성 목표이며 현재 실적으로 읽지 않는다.
> ToonStudio는 **1인 창업자**가 운영하는 제품이다. 문서·발표 자료에 실제 팀이 있는 것처럼 적지 않는다.

<br/>

<p align="center">
  <img src="docs/screenshots/home.png" alt="기획부터 연재까지 이어지는 웹툰 제작 흐름을 보여 주는 ToonStudio 홈 화면" width="820" />
</p>
<p align="center">
  <img src="docs/screenshots/home-mobile.png" alt="ToonStudio 모바일 홈" width="240" />
</p>

<br/>

## 현재 저장소와 개발 기준

2026-12-10 기준 ToonStudio 저장소는 하나의 모노레포에서 Web, Admin, API, Mobile, Desktop Sync,
선택형 서비스와 Studio 핵심 패키지를 함께 관리합니다. 도메인은 `packages/domains/*`로 분리하지 않고
각 애플리케이션 안에서 논리적으로 구성합니다.

```text
apps/
  web/                 사용자·창작자용 Vite/React 애플리케이션
  admin-web/           독립 관리자 UI, 기능 이전 중
  api/                 NestJS API (PostgreSQL 마이그레이션 0001~0160)
  mobile/              Capacitor Android/iOS wrapper
  desktop-sync/        로컬·클라우드 양방향 동기화
  brush-lab/           브러시 엔진 실험 앱, 배포 대상 아님 (구 `character-lab`은 2026-11-27 `/studio/character`로 흡수·퇴역)
services/
  creator-inference/   선택형 GPU 추론 서비스
packages/
  contracts/           Web/Admin/API가 실제로 공유하는 runtime-neutral 계약
  studio-*/            Studio 문서·명령·렌더링 focused package
tests/integration/     앱·패키지 사이 교차 경계 테스트
tools/                 제품 번들 밖의 authoring·automation·DCC 도구
openwiki/              코드 기반 탐색 문서
docs/                  현재 정본 문서, ADR, 아카이브(`docs/archive/`)와 역사적 증거
```

- **현재 구조:** [ARCHITECTURE.md](ARCHITECTURE.md)
- **문서 지도:** [docs/README.md](docs/README.md)
- **목표와 마이그레이션:** [docs/architecture/modular-monorepo-target.md](docs/architecture/modular-monorepo-target.md)
- **Studio 현재 경계:** [docs/architecture/studio-current-boundaries.md](docs/architecture/studio-current-boundaries.md)
- **인프라 정본 지도:** [docs/operations/infrastructure-map.md](docs/operations/infrastructure-map.md) (2026-10-23 서울 onpod 컷오버·Render 퇴역 반영)
- **운영·배포 권위:** [DEPLOY.md](DEPLOY.md), [AI·운영자 정본 배포 안내](docs/operations/ai-deployment-quickstart.md), [최소 비용 배포 정책](docs/operations/minimum-cost-deployment-policy.md)
- **실험 앱(labs) 엔진 결정:** [ADR-0026](docs/adr/0026-labs-experimental-apps-engine-selection-and-promotion.md)과 [엔진 대안 비교 보고서](docs/reports/character-lab-engine-alternatives-2026-10-01.md)
- **AI/문서 탐색:** [openwiki/quickstart.md](openwiki/quickstart.md)
- 문서끼리 내용이 다르면 **source/tests, 기계 원장과 ratchet, 현재 아키텍처 문서, ADR, 역사 자료, OpenWiki** 순서로 앞의 것을 따릅니다.

## 왜 만들었나

네이버, 카카오, 리디 같은 플랫폼은 모두 **독자를 자기 플랫폼 안에 묶어 두는** 닫힌 생태계(walled garden)입니다. 독자는 작품을 어디서 얼마에 볼 수 있는지 알려고 여러 앱을 오가야 하고, 믿을 만한 통합 평점과 리뷰도, 웹소설 원작과 웹툰화의 관계도 한곳에서 보기 어렵습니다. ToonStudio는 이 빈자리를 채우려고 만들었습니다.

### 기존 서비스와 다른 점

| 기능 | 네이버/카카오/리디 | ToonStudio |
| --- | :---: | :---: |
| 플랫폼과 관계없이 모은 통합 작품 DB | ✕ | ✓ |
| 무료, 기다무, 유료 조건을 비교하는 **"어디서 봐" 라우터** | ✕ | ✓ |
| 산식을 공개하는 8개 축 랭킹 | △ 단순 조회수 | ✓ |
| 믿을 수 있는 소셜 리뷰와 **가변 별점**(별/10점/100점) | △ | ✓ |
| 스포일러 가리기와 리뷰 태그 | ✕ | ✓ |
| **원작과 웹툰, 영상화를 잇는 어댑테이션 그래프** | ✕ | ✓ |
| 통합 장르 스펙트럼과 태그 탐색 | △ | ✓ |
| **취향 프로필 분석과 추천** | ✕ | ✓ |
| **누구나 볼 수 있는 트렌드·데이터 대시보드** | ✕ | ✓ |

자세한 경쟁 분석은 [`docs/competitor-analysis.md`](docs/competitor-analysis.md)에 있습니다.

<br/>

## 핵심 화면

- **홈** `/`: 에디토리얼 히어로, 실시간 인기 랭킹, 장르 스펙트럼, 어댑테이션 스포트라이트, 큐레이션 레일
- **통합 검색** `/search`: 검색어와 패싯 필터(유형, 장르, 상태, 플랫폼, 평점, 이용가, 무료), 정렬, 그리드/리스트 보기
- **통합 랭킹** `/ranking`: 실시간 인기, 급상승, 관심 폭발, 평점 명작, 숨은 명작, 정주행 몰입, 완결 정주행, 기대 신작의 **8개 축**과 기간(일/주/월/전체)으로 순위를 보고, **순위 산식을 공개**합니다
- **탐색** `/explore`: 18개 장르를 색으로 나눈 스펙트럼과 태그 클라우드로 작품을 찾습니다
- **연재 캘린더** `/calendar`: 연재 요일 메타데이터로 만든 요일별 보드입니다. **표시할 플랫폼을 여러 개 골라** 원하는 플랫폼만 볼 수 있습니다
- **작품 상세** `/title/[slug]`: "어디서 봐" 라우터, 평점 분포와 정주행 지표, 어댑테이션 그래프, 리뷰, 비슷한 작품
- **리뷰 피드** `/reviews`: Letterboxd처럼 한 줄 리뷰를 모아 보는 피드입니다. 스포일러 흐림, 공감, 정렬을 지원합니다
- **인사이트** `/insights`: 장르, 플랫폼, 연도, 평점, 가격, 어댑테이션 추세를 차트로 보여 주는 대시보드
- **내 서재** `/library`: 관심, 평가, 완독 기록 관리와 **취향 분석**, 맞춤 추천, 컬렉션
- **창작 스튜디오** `/studio`: 원고 작업부터 협업까지 한곳에서 하는 제작실입니다. 모바일에서도 쓸 수 있고, 컷툰과 업로드 작품 형식을 그대로 둔 채 팀 작업 목록에서 바로 전환합니다.
  - 원고: 멀티페이지 컷과 말풍선, 벡터·래스터 소재, 기본 G펜과 영속 즐겨찾기를 포함한 226종 브러시 카탈로그
  - 3D: 표준 3D 파일과 VRM, 최대 64개 샷 보드와 컷별 LT Worker 합성 PNG 일괄 렌더, 시간대 무드 리그, 가림 관계를 인지하는 선화, 의미 재질 분석, 로컬 사진 포즈 스캔, 시각적 관절·손목 IK와 분석적 IK, 결정론적 물리 배치, VRM `baseColor` 표면 직접 페인팅, UV 아일랜드 Worker precompute
  - 저장과 복구: 권한을 검증하는 IndexedDB 원자 복구, SHA-256 PNG 무결성 저장과 재편집, 기기 간 portable archive, 공개 manifest v3 Worker ZIP 패키징
  - 렌더링: WebGPU dirty-rect 부분 업로드 준비 계층과 Studio 전용 COOP/COEP 격리
  - 협업: Publish Package, 역할 기반 팀 초대, CRC로 검증하는 바이너리 CRDT 동시 편집, 화면 공유, 공유 원본과 revision 충돌 방지, 기본으로 꺼져 있는 선택형 최대 6인 P2P 음성 작업실(단기 TURN 자격증명과 자동 ICE 재협상)
  - 그 밖에 AI 제작 보조와 검토, 복구 기능이 있습니다.
  - 상세 벤치마크와 구현 현황은 [`docs/studio-competitor-features.md`](docs/studio-competitor-features.md),
    [`docs/studio-3d-webtoon-tool-benchmark-2026-07-19.md`](docs/studio-3d-webtoon-tool-benchmark-2026-07-19.md),
    [2026-07-27 코드 기반 997행 갭 재감사](docs/studio-feature-gap-audit-2026-07-27.md)에 있습니다.
- **웹툰 제작·협업 운영** `/production`: Project Brief와 StoryLock, 스토리에서 작화로 넘기는 인수인계, creative branch/merge, 역할별 검수, 발주, 계약, 마일스톤, 권리, 크레딧, 지급 검증까지 하나의 정본에서 관리합니다. 외부 연동은 무료 우선 정책을 따르며 ICS, mailto, Web Push, 최소 scope의 Google Workspace, 자가호스팅 서명, 테스트 결제를 지원합니다. 자세한 설정은 [`docs/production-external-integrations.md`](docs/production-external-integrations.md)에 있습니다.
- **창작 마켓** `/market`: 스튜디오 커뮤니티 마켓을 누구나 둘러볼 수 있는 공개 화면입니다. 브러시, 필터, 팔레트, 템플릿, 3D 프리셋, 3D 소재, 소재의 7종 카테고리가 있고, 클립 스튜디오 ASSETS처럼 3D 소재와 소품, 모델을 거래하고 공유할 수 있습니다. 검색어, 종류, 라이선스, 태그, 배급자로 거르는 URL 파라미터 필터와 커서 페이지네이션을 지원하고, 리소스 상세에는 라이선스와 출처, AI 사용 여부를 밝힙니다. `/studio?assetMarket=community` 딥링크로 스튜디오 소재 메뉴의 커뮤니티 탭을 바로 열 수 있습니다. 모든 리소스는 무료로 공유합니다.
- **2D에서 3D로 변환** `/studio/lift3d`: 캐릭터나 소품, 배경 원화 한 장으로 3D 모델을 세우는 스튜디오 도구입니다. 캐릭터와 소품은 실루엣 거리장으로, 배경은 명암 부조로 읽습니다. 계산은 브라우저 안에서만 하고 업로드나 외부 추론 호출은 없습니다. 결과는 이 앱의 모델 가져오기 게이트를 통과하는 텍스처 GLB로 나와 배경 3D 씬에 그대로 들어갑니다. 설계는 [`docs/studio-2d-to-3d-lift.md`](docs/studio-2d-to-3d-lift.md)에 있습니다.
- **캐릭터 셰이퍼** `/studio/character`: 프리셋 카드 15슬롯으로 3D 캐릭터를 세우는 작업실입니다. 슬롯은 얼굴형, 눈, 눈동자, 코, 입, 귀, 헤어, 체형, 상의, 하의, 신발, 액세서리, 표정, 포즈, 손 포즈입니다. 카드를 한 번 고를 때마다 되돌리기 한 단계가 쌓이고, 모델이 지원하지 않는 항목은 이유를 보여 줄 뿐 몰래 다른 것으로 바꾸지 않습니다. 참고 이미지 추천, 팔레트 추출, 사진·웹캠 포즈는 모두 기기 안에서 처리합니다. 결과는 투명 배경 PNG나 레이어 PSD로 내보냅니다. PSD는 밑색, 음영, 하이라이트, 선화를 레이어로 나누고, 선화는 다시 외곽선, 내부선, 3D 펜선으로 나눕니다. 사용법은 [`docs/studio/character-shaper.md`](docs/studio/character-shaper.md)에, 소개는 `/shaper`에 있습니다.
- **⌘K 커맨드 팔레트**: 어느 화면에서든 통합 검색을 엽니다

<br/>

## 디자인: 활자와 스펙트럼(Type & Spectrum)

따뜻한 잉크 블랙 바탕에 에디토리얼 분위기를 낸 다크 테마입니다. 디자인 시스템은 `impeccable` 스킬로 정리했습니다.

- **컬러**: OKLCH 토큰을 씁니다. 따뜻한 기운을 섞은 중립색, 감빛 주홍(persimmon) 시그니처 악센트, 18개 장르를 색상환에 배치한 **장르 스펙트럼**으로 이루어집니다.
- **타이포그래피**: 데이터와 인덱스에는 grotesque 계열인 Space Grotesk, 한국어 UI에는 Pretendard, 문학적인 장면에는 serif 계열인 Nanum Myeongjo를 씁니다.
- **시그니처 요소**: 인덱스 숫자, 스펙트럼 바, 이미지 없이 활자로만 만든 포스터형 커버, 어댑테이션 그래프
- 토큰과 컴포넌트 규약은 [`DESIGN.md`](DESIGN.md)에, 제품 정의는 [`PRODUCT.md`](PRODUCT.md)에 있습니다.

<br/>

## 기술 스택

- **Vite 8**, **React 19**, **React Router 7**, **TypeScript**
- **NestJS API**: 카탈로그, 랭킹, 커뮤니티, 내 서재, 인증 엔드포인트
- **Tailwind CSS v4**: CSS-first `@theme` 토큰
- **Zustand**와 `localStorage` 영속화: 평점, 리뷰, 북마크, 취향, 컬렉션
- **Motion**: 마이크로 인터랙션과 스크롤 리빌
- 검색, 랭킹, 추천, 취향 분석 로직은 의존성 없는 순수 TypeScript로 작성했습니다(`lib/`).

## 라이브러리 (용도별)

`package.json` 기준 주요 의존성과 한 줄 용도입니다.

| 라이브러리 | 용도 |
| --- | --- |
| `drizzle-orm` + `pg` (node-postgres) | PostgreSQL 접근용 DB/ORM. 로컬은 docker, 운영은 서울 onpod `toonstudio-db`이며 `DATABASE_URL`로 연결 |
| `react` · `react-dom` | UI 런타임 (React 19, React Compiler 활성) |
| `react-router-dom` | React Router 7 SPA 라우팅 |
| `zustand` | 평점, 리뷰, 북마크, 취향, 컬렉션 상태 관리(localStorage 영속화) |
| `react-hook-form` + `@hookform/resolvers` + `zod` | 필드가 여러 개인 폼의 상태와 검증. 관리자 플랜/캠페인, 로그인/가입, 리뷰 작성 폼에서 `useForm`과 `zodResolver`, 폼 옆에 둔 스키마로 처리 |
| `cmdk` | ⌘K 통합 검색 커맨드 팔레트 UI |
| `motion` | 마이크로 인터랙션과 스크롤 리빌 애니메이션 |
| `lucide-react` | 아이콘 셋 |
| `tailwindcss` + `@tailwindcss/postcss` | Tailwind CSS v4 스타일(CSS-first `@theme`) |
| `clsx` + `tailwind-merge` | 클래스 합성과 중복 제거(`cn` 유틸) |
| `vite` + `@vitejs/plugin-react` | 빌드/개발 서버 (Vite 8) |
| `babel-plugin-react-compiler` + `@rolldown/plugin-babel` | React Compiler 자동 메모이제이션 |
| `drizzle-kit` | DB 마이그레이션·스키마 도구 |
| `typescript` · `eslint` · `typescript-eslint` | 타입 검사·린트 |
| `vitest` | 단위 테스트 |

### Studio 하이브리드 엔진 정책

Studio는 하나의 캔버스 라이브러리에 모든 책임을 몰지 않습니다. 문서, 명령, 히스토리, 협업은
renderer-neutral canonical 모델을 권위로 두고, 아래 엔진을 교체 가능한 provider로 조합합니다.
번들 바이트와 정적 요청 수는 관찰 지표일 뿐 릴리스 차단 조건이 아니며, 픽셀 품질, 입력 지연, 색
정확도, 대형 문서 안정성, 기능 확장성을 우선합니다.

| 엔진 / 라이브러리 | Studio 역할 |
| --- | --- |
| Raw WebGPU / WGSL | RGBA16F 브러시 타일, 레이어 합성, 필터, readback·device-loss replay의 기본 픽셀 권위 |
| `canvaskit-wasm` (Skia) | 정밀 벡터, 패스, 텍스트, PDF/출판 렌더링과 CPU/GPU 품질 기준 |
| `pixi.js` | 별도 투명 surface의 GPU scene graph, z-order, 선택, hover, custom hit-area와 transform overlay |
| `konva` + `react-konva` | 오브젝트, 텍스트, 말풍선의 선택/변형/히트테스트 overlay. 문서나 브러시 픽셀 권위는 맡지 않음 |
| `paper` + `polygon-clipping` | Bézier 교차, 스무딩, 단순화, 부울 같은 경로 기하 계산. 화면 renderer가 아니라 동적으로 격리한 vector geometry provider |
| Vello 0.10 Classic + `vello_hybrid` 0.2 | 같은 StudioGpuFabric `GPUDevice`를 채택하는 명시 선택형 벡터 provider. Classic과 실제 sparse-strip Hybrid는 별도 backend이며, 지원하지 않는 text, mask, filter 조합은 GPU 제출 전에 fail-closed되고 다른 엔진으로 자동 재시도하지 않음 |
| `@thorvg/webcanvas` 1.1.4 | Vello strict SVG subset 밖의 안전한 filter, mask, text와 Lottie를 맡는 lazy 전문 provider. SVG/Lottie 보안·크기 감사를 먼저 통과하고 WebGPU/WebGL/software 중 하나를 작업 전에 고정하며, 문서 권위나 자동 폴백을 갖지 않음 |
| `perfect-freehand` | 필압을 가진 centerline을 연속 잉크 outline으로 변환하는 실시간 geometry provider. 합성, 질감, 히스토리는 맡지 않음 |
| `lazy-brush` | 정밀 모드에서만 켜는 입력 leash/손떨림 보정. 기본 펜 입력에는 지연을 더하지 않고, 예측 포인트가 상태를 오염시키지 않음 |
| `roughjs` | 문서에 저장한 seed로 결정적으로 재생하는 손그림 도형 renderer. 자유곡선 브러시 권위는 맡지 않음 |
| `p5.brush` | 검증된 `2.2.1-adapter.3` 어댑터가 전용 Worker의 private OffscreenCanvas WebGL2에서 flow-field, hatch, mass, 수채 채움, 플랫 워시를 처리하는 격리된 settled-only 예술 브러시 provider. 합성 채움은 별도 메모리 예산을 적용하고, image/custom tip은 실제 어댑터 검증 전까지 fail-closed |
| `rbush` | 대형 2D 문서의 동적 공간 인덱스, point/area hit-test와 topmost 후보 탐색 |
| `harfbuzzjs` | 한글, 복합문자, 세로쓰기, 루비, OpenType/가변 글꼴의 renderer-neutral glyph shaping |
| `@resvg/resvg-wasm` | 제한·정규화된 SVG 가져오기, 미리보기, 결정적 래스터/PNG 출력 |
| `@techstark/opencv-js` | Worker 전용 선택 마스크, morphology, contour/edge, perspective, 영상 처리 provider |
| `onnxruntime-web` | WebGPU/WASM 로컬 AI 추론. 선택, 세그멘테이션, 포즈, 채색·작화 보조를 서버 비용 없이 처리하는 경로 |
| Studio wet-ink binary codec | 물, 이동 안료, 젖음, 고정 얼룩, 종이 상태를 보존해 저장한 뒤에도 같은 물리 시뮬레이션을 이어 감 |
| `three` + R3F/Drei + `three-mesh-bvh` | 3D 배경/캐릭터와 raycast, surface snap, 라쏘, 표면 페인팅 가속 |
| `@gltf-transform/*` | GLB/glTF 읽기, 정규화, 확장, 애니메이션, 재질, 압축, 내보내기 파이프라인 |
| `manifold-3d` | 위상적으로 안정적인 3D 부울, 절단, 단면, CAD형 메시 편집 |
| `xatlasjs` | 단일 전용 Worker 안에서 직접 실행하는 자동 UV 언랩·패킹 WASM, 표면 페인팅/베이크용 atlas와 명시적 해제 |
| `@dimforge/rapier3d-deterministic-compat` | 결정적 3D 물리, 충돌, 배경 이펙트 시뮬레이션 |
| Studio hybrid textured-vector ink | 편집 가능한 centerline/outline과 R8 브러시 팁·종이 질감, 변형 후 결정적 재샘플링 |
| Studio corrective-driver graph | 뼈 회전, 표정, 사용자 scalar를 다중 보정 변형에 연결하고 충돌과 미리보기, 결정적 bake를 관리 |
| Studio weighted-deformation oracle + Worker | point, curve, envelope를 정규화 거리 가중치로 혼합해 2D/3D 위치와 UV를 보존. 큰 작업은 transfer, 취소, timeout, epoch를 갖춘 전용 Worker에서 fail-closed로 실행 |
| Studio live-surface effects | 같은 레이어/별도 height map의 서브픽셀 변위와 단일 방향·점 조명을 비파괴 recipe로 재생 |
| Studio multi-light surface oracle + Worker | signed height, roughness, metalness, normal map에 방향광과 점광원, 스폿 광원을 비추고 감쇠와 Fresnel, 에너지 분할 specular를 결정적으로 합성. 전용 Worker에서 transfer, 취소, timeout, epoch를 fail-closed로 처리 |
| Studio spectral pigment mixing | 400–700nm 반사율을 Kubelka–Munk K/S와 유한 두께 two-flux 층으로 혼합하고 CIE 관찰자 근사를 거쳐 scene-linear 색으로 변환 |
| Studio signed impasto height | add, excavate, erase, flatten 동작과 종이/팁 질감, 압력과 속도, 보존형 plow를 signed height와 색, roughness 채널에 결정적으로 기록 |
| Studio individual-fiber bristle oracle + Worker | seeded 섬유마다 강성, splay, bend, 종이 접촉, 안료 잔량, pickup을 고정 arc-length station으로 계산하고 append/rebuild를 같은 replay로 보존. 전용 Worker 경계에서 입력·출력 소유권과 취소·복구를 강제 |
| Studio out-of-core export | BigInt/decimal 좌표, lazy row/Morton 타일, exact halo crop, resume 무결성 재검증과 메모리 backpressure로 브라우저 캔버스·상주 메모리보다 큰 원고를 renderer/sink 독립적으로 출고 |
| Studio physics-particle brush oracle + Worker | generic orbital, flow, spring-net 입자를 fixed arc/timestep으로 재생하고 flow field, smoothed chaos, pressure/speed/tilt expression과 exact append/rebuild를 보존. 전용 Worker에서 실패하면 언제나 hard terminate 후 cold restart |
| Studio procedural media-surface oracle + Worker | 독점 종이 스캔 없이 seeded relief, fiber, weave, pore를 생성하고 height, absorbency, grain, flow를 전역 좌표로 평가해 full-frame과 tile+halo 결과를 똑같이 유지. 전용 Worker에서 typed-array transfer와 취소, 복구를 처리 |

새 후보는 라이선스와 공급망, lazy/Worker 격리, 취소와 예산, 복구 receipt, 실제 브라우저 품질 게이트를
통과한 뒤 같은 provider 계약 아래 승격합니다. Vello와 ThorVG도 검증된 bounded island만 제품에
연결하며, 지원 범위를 벗어나거나 선택한 backend가 실패하면 다른 엔진으로 자동 전환하지 않습니다.
과거 Vello PoC 실측과 한계는
[`studio-vello-observed-poc.ts`](apps/web/src/domains/creator/render/studio-vello-observed-poc.ts)에 고정합니다.
더 나은 결과가 모든 hard gate에서 확인되면 기존 provider를 교체합니다.
Signature Pad, Atrament, Croquis는 필기 품질 비교용 benchmark oracle일 뿐 런타임 의존성이 아니며,
Fabric.js는 Konva와 장면 모델이 중복되어 제품 런타임 도입 대상에서 제외합니다.
위 표는 provider의 계산·소유권 경계를 설명하며 곧바로 Studio UI 연결 완료를 뜻하지 않습니다.
실제 기능 완료는 선택 UI부터 live/commit, Undo, 저장·재열기, 협업, 내보내기와 실브라우저 검증이
한 수직 경로로 닫힌 경우에만 판정합니다.
상용 기능의 공식 근거, clean-room 독립 구현 경계, 현재 단계와 다음 승격 순서는
[`docs/studio-commercial-clean-room-radar-2026-07-28.md`](docs/studio-commercial-clean-room-radar-2026-07-28.md)에서
지속해서 관리합니다.
이번 provider 파동에서 추가한 제3자 패키지의 정확한 버전과 라이선스, 원본 저장소는
[`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)에 별도로 기록합니다.

> 참고: 클라이언트 검색은 입력마다 `/api/search` 네트워크 요청으로 동작합니다. `useDeferredValue`는 네트워크 호출을 디바운스하지 않으므로(메모리 내 파생 렌더만 지연) 검색/팔레트에는 적용하지 않습니다.

## 실데이터 수집과 수동 스냅샷 갱신

작품 데이터의 운영 소스는 검토 후 커밋된 `apps/api/data/catalog.json.gz`입니다. 빌드 시
`pnpm catalog:gen`이 이 파일을 `apps/web/public/data/*.json`으로 변환하고, 정적 호스팅/CDN이
사용자에게 제공합니다. Nest API도 같은 gz 파일을 **부팅 시 한 번만** 읽습니다.

배포된 서비스에는 크롤러 실행, 주기 스케줄러, 카탈로그 쓰기·폴링, 강제 새로고침 API,
관리자 크롤 버튼, DB 카탈로그 스냅샷·실행 이력이 없습니다. 데이터 갱신은 운영자가 로컬에서
명시적으로 실행하고 변경 내용을 검토한 뒤 커밋·재배포할 때만 반영됩니다.

```bash
# 원시 수집 결과만 확인(파일을 수정하지 않음)
pnpm --silent catalog:crawl:manual > /tmp/toonstudio-catalog.json

# 수집한 결과를 기존 카탈로그와 안전하게 병합하고 정적 산출물을 다시 생성
pnpm catalog:update:manual

# 작품별 관련 정보도 필요할 때만 수동 갱신
pnpm related:update:manual

# 이미 갱신된 catalog.json.gz로 정적 산출물만 다시 생성
pnpm catalog:gen

# 선택: 공식 KMAS 응답을 기존 카탈로그에 병합
KMAS_PRV_KEY=... pnpm kmas:update-catalog
```

수동 갱신 후에는 `git diff --stat`, 작품 수, 플랫폼별 건수와 샘플 상세를 확인하고 예상치 못한
감소·빈 필드·차단 응답이 없는 경우에만 커밋합니다. 실행 전에 대상 플랫폼의 robots.txt,
이용약관, API 정책, 호출량 제한과 저장 가능한 필드를 다시 확인해야 합니다.

- **웹툰·웹소설 수집기**: `scripts/crawl.mjs`와 `scripts/crawlers/*.mjs`에 19개 공개 카탈로그
  소스가 구현되어 있습니다. `WEBDEX_SOURCE_IDS`와 플랫폼별 cap·delay 환경변수는 로컬 수동
  실행에서만 읽으며 배포 런타임에서는 사용하지 않습니다.
- **부분 실패 방어**: `scripts/merge-catalog.mjs`는 새 결과를 기존 스냅샷에 upsert하고 이번 실행에서
  빠진 작품을 유지해, 특정 플랫폼 차단이 전체 카탈로그 급감으로 이어지지 않게 합니다.
- **런타임 외부 수집 없음**: 검색과 탐색, 랭킹은 커밋된 스냅샷만 사용합니다. 랭킹은 같은 카탈로그에
  대한 결정적 산식으로 계산하며 요청 시 외부 플랫폼을 조회하지 않습니다.
- **KMAS 보강**: `KMAS_PRV_KEY`가 설정된 서버는 공식 Open API를 통한 선택적 메타데이터 보강을
  지원합니다. 인증키는 서버 secret store에만 두며, 이미지 바이너리는 저장하지 않습니다.
- **표지 썸네일**: 허용된 원격 이미지 URL만 `/api/cover` 정책 경계를 통과시키며 19+ 표지는 항상
  비노출합니다. 공개되지 않는 보조 지표는 추정값으로 표시합니다.
- **조건부 소스**: 코미코처럼 지역 제한이 있는 소스는 적절한 네트워크 환경에서 수동 실행할 때만
  결과가 채워집니다. 실패한 소스를 자동 재시도하거나 운영 서버에서 대신 수집하지 않습니다.

전체 흐름은 [`docs/data-pipeline.md`](docs/data-pipeline.md)에, 랭킹과 데이터 경계는
[`docs/ranking-architecture.md`](docs/ranking-architecture.md)에, 법적·운영 체크리스트는
[`docs/COMPLIANCE.md`](docs/COMPLIANCE.md)에 정리되어 있습니다.

## 실행

```bash
pnpm install
pnpm dev                    # 사용자 웹: http://localhost:5173
pnpm dev:api                # API: http://127.0.0.1:4001
pnpm dev:all                # 사용자 웹 + API
pnpm dev:admin              # 관리자 UI: http://localhost:4174
pnpm typecheck              # Web 샤드 타입체크(typecheck-shards 체크포인트 캐시) + API 타입체크
pnpm typecheck:admin
pnpm build:admin            # apps/admin-web/dist/
pnpm dev:brush-lab          # 실험 앱: http://localhost:4178
pnpm validate:architecture  # 구조 + 문서 + source-layout + 앱 경계 + 파일 크기·Studio 진입 그래프 ratchet
pnpm harness:verify         # 변경 범위별 빠른 품질 게이트
pnpm build && pnpm start    # 사용자 웹 프로덕션 프리뷰
```

### CI·빌드 캐시 및 수동 배포 진입점 (2026-11-22 기준)

- **CI 대기열과 캐시 개선**: 비필수 보조 워크플로 25개를 `push: main`에서 분리해 야간·주간 분산 `schedule`과 `workflow_dispatch`로 전환했고(기존 PR 게이트 유지, `scripts/ci-queue-and-typecheck-cache.test.mjs`), `scripts/typecheck-shards.mjs` 체크포인트 캐시와 `scripts/lib/static-gen-cache.mjs` 기반 SHA-256 스킵 캐시(`pnpm catalog:gen`, `pnpm run i18n:builtins:gen`; `--force`로 강제 재생성)를 적용했습니다.
- **수동 배포·사전/사후 가드**: 자동 배포는 금지하며, 변경된 단위만 `pnpm run deploy:doctor`, `pnpm run deploy:preflight`, `pnpm run deploy:web`, `pnpm run deploy:cloud -- --smart --watch`(변경 영역 자동 선별·무변경 단위 안전 건너뛰기), `node scripts/verify-production-post-deploy-smoke.mjs`(배포 직후 스모크·안전 롤백 명령 안내)로 수동 검증·반영합니다. 세부 승인 경계는 [DEPLOY.md](DEPLOY.md)와 [AI·운영자 정본 배포 안내](docs/operations/ai-deployment-quickstart.md)를 따릅니다.

### Studio 3D 소재 일괄 업로드

`toonstudio` 쪽 3D 배경/캐릭터/소품을 `manifest`로 묶어 운영 API에 업로드하려면
[`docs/studio-asset-upload-automation.md`](docs/studio-asset-upload-automation.md)를 그대로 따라오면 됩니다.

현재 기본 절차는 **로컬 생성과 검증, dry-run까지만 자동화**합니다. 저장소의 현재 운영 정책은 자동 배포를 금지하므로 `--auto-deploy`를 사용하지 않습니다. 운영 업로드와 Cloudflare/onpod 배포는 각각의 승인 정책에 따라 따로 진행합니다(Render는 2026-10-23 퇴역).

```bash
pnpm run studio:toolchain:setup -- --check
pnpm run studio:manifest:generate -- --source-dir ./batch_source --output batch_generated/manifest.json
pnpm run studio:batch -- --source-dir ./batch_source --output batch_generated/manifest.json -- --dry-run --max-items 20
pnpm run studio:upload-assets:dry-run -- --manifest batch_generated/manifest.json --max-items 20
```

실제 운영 반영 전에는 [Studio 소재 업로드 문서](docs/studio-asset-upload-automation.md)와 [DEPLOY.md](DEPLOY.md)의 수동 승인 정책을 함께 확인합니다. `studio:asset:release`의 과거 `--auto-deploy` 옵션은 호환 목적으로 코드에 남아 있을 수 있으나 현재 승인된 운영 경로가 아닙니다.

### DB 준비 (PostgreSQL)

DB는 **PostgreSQL**입니다.

- **현재 운영 쓰기 권위 (`current`, 2026-10-23 컷오버)**: 서울 onpod PostgreSQL **`toonstudio-db`**(PG 17, 단일 소유자 역할). 접속 경로·비밀 저장 위치(`.env.infrastructure.local`)·허용 목록·스키마 반영 절차는 [`docs/operations/infrastructure-map.md`](docs/operations/infrastructure-map.md)와 [`deploy/onpod/README.md`](deploy/onpod/README.md)가 정본입니다.
- **퇴역·미사용 자원 (`retired` / `legacy exception`)**: Render Core API는 `2026-10-23` 삭제, Neon `toonspectrum-production`은 `2026-10-22` 소유자 삭제 완료, Supabase `toonspectrum-collaboration`은 `legacy exception`(미사용·Core API 미연결) 상태입니다.
- **저장소 마이그레이션 원장 (`2026-12-10` 기준)**: `apps/api/src/platform/database/migrations/`에 `0001`~`0160_comic_world_library.sql` **160개** 번호 SQL이 있으며 `scripts/production-database-migrations.manifest`(160행)와 1:1 일치합니다(`scripts/lib/deploy-preflight-drift.mjs`로 드리프트 검증). `2026-10-29` 운영 DB 조회 시점(`0001`~`0113` 적용)은 오래된 스냅샷이므로 현재 운영 DB 적용 현황은 배포 기록으로 별도 확인합니다.
- **불변·fail-closed 원칙**: 이미 적용한 migration은 재실행하지 않으며, 파일 변조·중단 상태·번호 누락을 fail-closed로 차단합니다. 필요한 capability가 빠진 프로세스는 요청 중 DDL을 실행하지 않고 부팅/readiness 단계에서 실패합니다.

**A. 로컬 docker Postgres**

```bash
docker run -d --name wd-pg \
  -e POSTGRES_USER=webdex -e POSTGRES_PASSWORD=webdex -e POSTGRES_DB=webdex \
  -p 55432:5432 postgres:16-alpine
export DATABASE_URL='postgresql://webdex:webdex@127.0.0.1:55432/webdex'
export STUDIO_LIVE_POSTGRES_URL="$DATABASE_URL"
```

**B. 운영 서울 onpod DB (`toonstudio-db`)**

운영 DB 자격 증명과 접속 문자열은 주 작업트리 루트의 `.env.infrastructure.local`(Git 무시, 권한 `0600`)에서만 관리하며 문서나 코드, 채팅에 실제 값을 적지 않습니다. 공개 `5432` 포트는 평상시 IP 허용 목록으로 닫혀 있고, 스키마 작업·점검 때만 임시 허용 후 해제합니다. 상세 절차와 비밀번호 동기화 스크립트는 [`docs/operations/infrastructure-map.md`](docs/operations/infrastructure-map.md) 5·6.2·6.4절 및 [`deploy/onpod/README.md`](deploy/onpod/README.md)를 따릅니다.

**C. 완전한 빈 로컬 DB 최초 provision (`db:bootstrap:production-empty`)**

`drizzle-kit push`는 public table이 없는 빈 DB에 처음 한 번만 사용하며, 이미 provision된 DB의 upgrade나 운영 rolling migration에는 사용하지 않습니다. 수동 DDL 대신 fail-closed bootstrap 명령으로 `--plan` 읽기 전용 점검 후 `--execute`를 실행하면 `pg_trgm`, 현재 Drizzle base, reviewed `0001`~`0019` 구조, checksum adoption, `0020`~`0160` 전체 forward migration, runtime 최소 권한, idempotent 재실행과 capability 검증까지 순서대로 진행합니다.

```bash
release_sha="$(git rev-parse HEAD)"
MIGRATION_DATABASE_URL="$STUDIO_LIVE_POSTGRES_URL" \
  pnpm db:bootstrap:production-empty -- \
    --plan \
    --allow-loopback \
    --runtime-database-role webdex_runtime \
    --release-sha "$release_sha"
```

계획이 빈 DB임을 확인한 뒤 실행합니다(runtime role이 아직 없을 때만 24자 이상의 비밀번호를 `BOOTSTRAP_RUNTIME_DATABASE_PASSWORD`로 전달).

```bash
MIGRATION_DATABASE_URL="$STUDIO_LIVE_POSTGRES_URL" \
BOOTSTRAP_RUNTIME_DATABASE_PASSWORD='<runtime-role-secret-if-missing>' \
  pnpm db:bootstrap:production-empty -- \
    --execute \
    --allow-loopback \
    --runtime-database-role webdex_runtime \
    --release-sha "$release_sha" \
    --confirmation BOOTSTRAP-EMPTY-TOONSPECTRUM-DATABASE
```

대상에 application object가 하나라도 있으면 거부되며, 폐기 가능한 로컬 DB만 계획 출력에 표시된 DB명 결합 토큰(`--reset-confirmation RESET-AND-BOOTSTRAP-TOONSPECTRUM-DATABASE:<db>`)으로 초기화할 수 있습니다. 실행 중 runtime role을 일시적으로 `NOLOGIN` 전환했다가 `finally`에서 `LOGIN`으로 복원하며, 비정상 종료 시에는 migrator로 `ALTER ROLE webdex_runtime LOGIN;` 복원 후 `--plan`과 capability verifier를 다시 통과시켜야 합니다.

> **참고 (레거시 분리 역할 마이그레이션 워크플로)**: [production-database-migrations.yml](.github/workflows/production-database-migrations.yml)은 분리된 migrator/runtime 역할을 전제로 한 기존 운영 DB(`adopt` / `apply` / `repair`, `NO-STUDIO-WRITERS`, Environment reviewer 승인, `sslmode=verify-full&channel_binding=require`)용 워크플로이며, 현재 단일 소유자 역할인 서울 onpod `toonstudio-db`에는 그대로 실행하지 않습니다([`infrastructure-map.md`](docs/operations/infrastructure-map.md) 7.2·8절, [`docs/STUDIO-LIVE-LOCK-REVISION-MIGRATION.md`](docs/STUDIO-LIVE-LOCK-REVISION-MIGRATION.md)).

> 데이터 갱신: 로컬에서 `pnpm catalog:update:manual`을 실행하고 결과를 검토·커밋한 뒤 재배포합니다. 정적 파일과 API 번들은 같은 검토된 스냅샷을 사용하며, 실행 중인 서버는 카탈로그를 다시 읽지 않습니다. 전체 흐름은 [`docs/data-pipeline.md`](docs/data-pipeline.md) 참고.

## 프로젝트 구조

```text
apps/
  web/                       사용자·창작자용 Vite/React Web
    index.html
    vite.config.ts
    src/{app,domains,platform,shared}/
    public/
  admin-web/                 독립 관리자 Web
    src/{app,domains,platform,shared}/
  api/                       NestJS backend
    drizzle.config.ts
    src/{modules,platform,realtime,runtime,server,config,logging}/
  mobile/                    Capacitor Android/iOS wrapper
  desktop-sync/              로컬·cloud 동기화
  brush-lab/                 브러시 엔진 실험 앱(배포 대상 아님)
services/
  creator-inference/         선택형 GPU inference worker
packages/
  contracts/                 교차 앱 runtime-neutral 계약
  core/                      기존 공용 순수 모델·계약
  studio-*/                  Studio engine·document·command package
tests/
  integration/               Web/Admin/API/package 교차 경계 테스트
  benchmarks/                성능·품질 비교
  corpus/                    검증 코퍼스
tools/                       authoring·automation·DCC utility
data/                        검토된 카탈로그·asset release 자료
deploy/                      Cloudflare·onpod·Coturn 등 배포 단위
config/                      기계 정책과 아키텍처 ratchet
openwiki/                    탐색·설명 보조 문서
docs/                        현재 문서, ADR, 아카이브(`docs/archive/`), 역사 자료
```

`packages/domains/*`는 만들지 않습니다. 기능은 먼저 각 앱의
`domains/<domain>/<capability>`에 두고, 실제 두 번째 소비자가 생긴 좁은 계약만
`packages/contracts` 같은 focused package로 승격합니다.

<br/>

> **데이터 고지**: 작품 메타데이터와 공개 수치는 누구나 접근할 수 있는 소스에서 수집합니다. 평가 수, 평점 분포, 완독률, 몰입 지수처럼 플랫폼이 공개하지 않는 지표는 추정값(≈)으로 표기합니다. 표지 이미지의 저작권은 각 저작권자에게 있으며, 운영할 때는 플랫폼별 약관과 robots, 제휴 조건을 지킵니다.

## 저장소 구조 원칙

배포 가능한 애플리케이션은 `apps/`, 선택형 독립 서비스는 `services/`, 안정된 공용 계약과 엔진은
`packages/`에 둡니다. 교차 앱 테스트는 `tests/integration`, 제품 번들 밖의 제작 도구는 `tools/`가
소유합니다. 정확한 경계와 ratchet은 [ARCHITECTURE.md](ARCHITECTURE.md)를 따릅니다.

### 런타임 소스 지도

Web과 Admin은 `app/domains/platform/shared` 소유권을 사용합니다. API 기능은
`apps/api/src/modules`, HTTP 경계는 `apps/api/src/platform/http`, 외부 adapter는
`apps/api/src/platform/adapters`, schema·migration은 `apps/api/src/platform/database`가 소유합니다.
`apps/api/src/server`는 점진적으로 축소하는 레거시 경계입니다. 운영 HTTP 진입점은
`apps/api/src/main.ts`입니다.
