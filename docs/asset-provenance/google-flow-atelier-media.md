# Google Flow 아틀리에 미디어 출처·검수 원장

- 문서 상태: **current / 출처·시각 검수·크레딧 원장** (`2026-12-20`)
- 상위 정책: [무료·구독 포함 크레딧 운영 지침](../operations/google-included-credit-workflow.md), [툰스튜디오 Google Flow 제작 명세](../operations/google-flow-production-brief.md)
- 권리 및 성격 고지: 본 원장에 기록된 이미지·영상은 저장소 권리자의 Google AI Ultra 구독 포함 혜택(Google Flow 웹, 워터마크 끔)으로 생성·선별한 **브랜드 개념 아트워크·분위기 영상**이다. CC0 공용 에셋이 아니며, **실제 제품 화면 캡처나 기능 검증 증거로 사용하지 않는다.** 계정 식별 정보(이메일·쿠키·인증 토큰)는 기록하지 않는다.

---

## 1. 관찰된 크레딧 원장 (`2026-12-20`)

| 단계 | 작업 내용 | 사용 모델·규격 | 시작 잔액 | 종료 잔액 | 순소진 | 비고 |
| :--- | :--- | :--- | ---: | ---: | ---: | :--- |
| 0. 품질 보정 | `workflow` 경로 기준 모델 비교 | `Omni 1.2 Flash` 8초 `x2` (`48`) + `Veo 3.1 - Lite` 8초 `x2` (`10`) | 8,557 | 8,499 | 58 | 잉크 선화 보존·절제된 모션 우위로 `Omni 1.2 Flash` 채택 |
| 1. 정지 아트워크 (1·2차) | 빈 상태 6종, 스테이지 3종, 14대 경로 세로 포스터 14종 | `Nano Banana 3` `2K` (`/image`) | 8,499 | 8,499 | 0 | 0 크레딧 표시 확인, 영상 지갑 변동 없음 |
| 2. 14대 경로 데스크톱 영상 | 14개 핵심 경로 `16:9` 포스터 일치 배경 영상 | `Omni 1.2 Flash` `720p` 8초 `x4` (`96`/건) | 8,499 | 7,347 | 1,152 | `workflow`는 보정 통과본 활용, 12건 신규 생성 |
| 3. 14대 경로 모바일 세로 영상 | 14개 핵심 경로 `9:16` 포스터 일치 배경 영상 | `Omni 1.2 Flash` `720p` 8초 `x4` (`96`/건) | 7,347 | 5,907 | 1,440 | 14개 경로 완주(재시도 1건 포함 실관측) |
| 4. 정지 아트워크 (3차) | 아틀리에 팀 6장면 `x2` + 공방 시그니처 6종 `x1` | `Nano Banana 3` `2K` (`/image`) | 5,907 | 5,907 | 0 | 0 크레딧 표시 확인 |
| 5. 아틀리에 팀 6장면 영상 | 6장면 단일 핵심 동작 8초 영상 (`16:9` 6편 + `9:16` 3편) | `Omni 1.2 Flash` `720p` 8초 `x4` (`96` × 6) | 5,907 | 5,331 | 576 | `9:16` 안전영역 검수 통과 3편만 파생 수록 |
| 6. 공방 시그니처 15초 영상 | 한국 웹툰 공방 물성·도구 6편 | `Omni 1.2 Flash` `720p` 15초 `x4` (`240` × 6 - 환불 `60`) | 5,331 | 3,951 | 1,380 | 실패 테이크 1건 자동 환불(`60`) 반영 |
| 7. 잔여 크레딧 마스터 아카이브 | 계절 아틀리에·세로 릴·공방 질감 18개 마스터 팩 | `Omni 1.2 Flash` `720p` 15초 `x4` (16팩) + 9초 `x1` (`27`) + 8초 `x1` (`24`) | 3,951 | 0 | 3,951 | Flow 클라우드 프로젝트 보관(Git 미포함), 잔액 `0` 도달(`2026-12-20T10:38:25Z`) |
| **합계** | **Google Flow 영상 지갑 (구독 포함분)** | **추가 구매·자동 충전 `$0`** | **8,557** | **0** | **8,557** | **갱신 예정 `2027-01-03 19:04` 전 100.00% 활용** |

- **Flow Music 지갑:** `www.flowmusic.app/pricing` 공개 기준(Ultra 월 30,000 음악 크레딧, 영상 지갑과 분리)만 확인했으며 별도 로그인 상태가 아니므로 잔액은 `null (별도 로그인 필요)`로 기록한다.

---

## 2. 저장소 수록 자산 목록 및 배선 경로

### 2.1 빈 상태 아틀리에 일러스트 (`apps/web/public/brand/empty-states/`, 6종)

`800×800` WebP, 따뜻한 자연광·크림 종이·소나무 그린·오크 우드 톤, 무문자 원칙 검수 통과. 정본 매핑은 `apps/web/src/shared/components/actionable-empty-state-art.ts`이며 `<ActionableEmptyState>`를 통해 전 화면에 배선된다.

- `empty-generic.webp` — 일반 빈 상태
- `empty-search.webp` — 검색 결과 없음
- `empty-library.webp` — 서재·라이브러리 비어 있음
- `empty-team-collab.webp` — 협업 공고·이력서 빈 상태(`CollaborationBoardPage.tsx`, `HiringWorkspacePage.tsx`)
- `empty-market.webp` — 소재 마켓 비어 있음
- `empty-notifications.webp` — 알림 비어 있음

### 2.2 제작·마켓·팀 6장면 에디토리얼 정지이미지 (`apps/web/public/brand/atelier-editorial/`)

- 제작 허브·마켓 스테이지 3종: `production-ink-stage.webp`, `production-color-stage.webp`, `market-city-stage.webp` (`ProductionGrandAtelierCollabHub.tsx`, `MarketGrandAtelierShowcase.tsx` 배선)
- 아틀리에 팀 6장면(`1280×720` WebP, `PromoGoogleAiProPackSection.tsx` 배선):
  - `flow-team-01-drawing.webp` (장면 1 · 작화 공간 — 중앙 `9:16` 안전영역 통과)
  - `flow-team-02-review.webp` (장면 2 · 컷 검토 — 중앙 `9:16` 안전영역 통과)
  - `flow-team-03-handoff.webp` (장면 3 · 승인 인계 — `16:9` 전용)
  - `flow-team-04-background.webp` (장면 4 · 배경 제작 — `16:9` 전용)
  - `flow-team-05-audiotoon.webp` (장면 5 · 오디오툰 편집 — `16:9` 전용)
  - `flow-team-06-mobile.webp` (장면 6 · 모바일 확인 — 중앙 `9:16` 안전영역 통과)

### 2.3 14대 핵심 경로 포스터 일치 배경 영상·세로 포스터 (`apps/web/public/brand/route-ambient/`, 42개 파일)

14개 경로(`discover`, `studio`, `studio-hub`, `production`, `collab`, `market`, `ranking`, `guides`, `news`, `pricing`, `promo`, `workflow`, `settings`, `account`) 각각에 대해 3개 파일(`{key}.mp4` `1280×720` H.264 `yuv420p` 8초, `{key}-portrait.mp4` `720×1280` H.264 `yuv420p` 8초, `{key}-portrait.webp` `720×1280` WebP)을 수록했다.

- **배선:** `apps/web/src/shared/lib/site-route-visual.ts`, `RouteAmbientBackdropLayer.tsx`, `RoutePurposeScene.tsx`
- **용량 최적화:** 기존 `3–4.8 MiB` PNG 폴백 14건을 경량 세로 WebP(`43–126 KiB`)로 교체하고, 영상은 편당 `0.47–1.51 MiB`(전체 42개 파일 `31 MiB`)로 웹 인코딩(`-movflags +faststart`, 무음 `-an`)했다.

### 2.4 홍보 영상 자료실 신규 브랜드 클립 (`apps/web/public/brand/brand-clips/`, 15편)

`apps/web/src/domains/marketing/brand-clips.ts` 및 `promo-video-library-brand.ts`에 등록되어 `/promo-library` 총 수록 편수가 `204 → 219편`(브랜드 카테고리 `51 → 66편`, 쇼츠 `49편` 유지)으로 갱신되었다. 모든 파일은 H.264 `yuv420p`, 무음, 최대 `2.12 MiB` 이하다.

| 구분 | 파일명 | 비율·길이 | 검수 결과 |
| :--- | :--- | :---: | :--- |
| 팀 장면 1 (가로) | `atelier-team-01-drawing.mp4` | `16:9` · 8초 | 통과 |
| 팀 장면 1 (세로) | `atelier-team-01-drawing-vertical.mp4` | `9:16` · 8초 | 중앙 `31.64%` 안전영역 통과 |
| 팀 장면 2 (가로) | `atelier-team-02-review.mp4` | `16:9` · 8초 | 통과 |
| 팀 장면 2 (세로) | `atelier-team-02-review-vertical.mp4` | `9:16` · 8초 | 중앙 `31.64%` 안전영역 통과 |
| 팀 장면 3 (가로) | `atelier-team-03-handoff.mp4` | `16:9` · 8초 | 통과 (`9:16`은 양측 인물 절단으로 미제작) |
| 팀 장면 4 (가로) | `atelier-team-04-background.mp4` | `16:9` · 8초 | 통과 (`9:16`은 좌측 작업자 경계로 미제작) |
| 팀 장면 5 (가로) | `atelier-team-05-audiotoon.mp4` | `16:9` · 8초 | 통과 (`9:16`은 측면 인물 경계로 미제작) |
| 팀 장면 6 (가로) | `atelier-team-06-mobile.mp4` | `16:9` · 8초 | 통과 |
| 팀 장면 6 (세로) | `atelier-team-06-mobile-vertical.mp4` | `9:16` · 8초 | 인물·폰 여백 기준 오프셋 크롭(`x=397`) 통과 |
| 공방 시그니처 1 | `atelier-craft-01-ink-nib.mp4` | `16:9` · 15초 | 통과 |
| 공방 시그니처 2 | `atelier-craft-02-story-corkboard.mp4` | `16:9` · 15초 | 통과 |
| 공방 시그니처 3 | `atelier-craft-03-hanok-diorama.mp4` | `16:9` · 15초 | 통과 |
| 공방 시그니처 4 | `atelier-craft-04-character-maquette.mp4` | `16:9` · 15초 | 통과 |
| 공방 시그니처 5 | `atelier-craft-05-color-swatches.mp4` | `16:9` · 15초 | 통과 |
| 공방 시그니처 6 | `atelier-craft-06-manuscript-archive.mp4` | `16:9` · 15초 | 통과 |

---

## 3. 퇴역·경로 정리 및 클라우드 마스터 보관

- **퇴역 폴더 제거:** 구형 `apps/web/public/brand/lobby-hq-20261003/` (27개 파일) 제거 및 참조 0건 확인.
- **날짜 스탬프 폴더 정리:** `apps/web/public/brand/luminous-atelier-20261114/` → `apps/web/public/brand/atelier-scenes/` 이동(기능 중심 네이밍 정책 준수).
- **Flow 클라우드 마스터 아카이브 (Git 비추적):** 잔여 `3,951` 크레딧으로 생성한 계절 아틀리에·세로 릴·공방 질감 18개 마스터 팩은 정적 배포 파일 수·용량 예산 보호를 위해 저장소에 넣지 않고 Google Flow 클라우드 프로젝트 `toonstudio-atelier-refresh`에 보관했다. 추후 계절 캠페인·릴스 제작 시 선별해 경량 인코딩 후 반입할 수 있다.
