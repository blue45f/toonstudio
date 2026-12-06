---
name: toonstudio-full-screen-qa
description: ToonStudio 전화면 Playwright 실브라우저 QA 및 버그 제로 수렴 스킬. audit-sitewide-visual-ux.mjs로 데스크톱·모바일·3대 핵심 테마에서 가로 오버플로 0px, 깨진 이미지 0건, 콘솔/네트워크 오류 0건, axe-core a11y와 인터랙티브 기능 스모크를 끝까지 검증한다.
---

# ToonStudio 전화면 실브라우저 QA 및 버그 제로 수렴 (`toonstudio-full-screen-qa`)

이 스킬은 UI 개편, 라우트 추가, 테마/반응형 수정, 대규모 릴리스 전 전수 품질 검수 시 사용한다. 단위 테스트·타입체크만으로 완료를 선언하지 않고 **실제 Chromium 렌더링과 인터랙티브 동작 증거**로 버그 제로를 달성하는 것이 목적이다.

- 시각 감사 정본 스크립트: `scripts/audit-sitewide-visual-ux.mjs`
- 접근성 Playwright 스위트: `e2e/a11y-smoke.spec.ts`, `config/playwright/playwright.studio-editor-a11y.config.ts`
- 로컬 풀스택 스모크: `scripts/verify-local-full-stack.mjs`
- 품질 정책 정본: `AGENTS.md` §3(시각적 완성도 강제 게이트), `docs/operations/quality-gates-policy.md`

## 1. 시각적 완성도 · 무결함 강제 게이트 기준

모든 대상 화면은 **데스크톱(`1440×900` / `1440×1000`)**과 **모바일(`375×812` / `390×844`)**, 그리고 **3대 핵심 테마(`light`, `dark`, `contrast`)**에서 아래 5개 조건을 모두 0건 위반으로 통과해야 한다.

1. **레이아웃 오버플로 `0px`**: 문서·고정 위치 요소 포함 가로 오버플로(`scrollWidth > innerWidth`) `0px`.
2. **시각 결함 `0건`**: 깨진 이미지(`naturalWidth === 0`), 요소 겹침, 의도치 않은 텍스트 잘림(`clippedText`), 비가시/투명 텍스트(`invisibleText`) `0건`.
3. **가독성 · 터치 · 한국어**: 본문 대비 `>= 4.5:1`, 한국어 어절 줄바꿈(`word-break: keep-all`), 터치/조작 영역 `>= 44×44px`(모바일·고대비 필수), 이름 없는 버튼(`unnamedButtons`) `0건`, 중복 DOM `id` `0건`.
4. **런타임 오류 `0건`**: 브라우저 `pageerror` `0건`, 동일 출처 `requestfailed` `0건`, 예기치 않은 콘솔 `error` `0건`.
5. **안전 폴백**: 3D 뷰포트(WebGPU/WebGL 미지원)·웹캠 권한 거부·백엔드 지연/503 상황에서도 빈 화면이나 크래시 없이 명확한 안내와 폴백이 표시된다.

## 2. `audit-sitewide-visual-ux.mjs` 정밀 운용법

감사 대상 앱 서버(예: `pnpm run dev` 또는 `pnpm run preview` on `http://127.0.0.1:5173` / `5276`)를 먼저 띄운 뒤 실행한다. 허용 호스트는 `127.0.0.1`, `localhost`, `toonstudio.cloud`, `www.toonstudio.cloud`다.

```sh
# 0) 감사 대상 전체 라우트 인벤토리 조회
AUDIT_LIST_ROUTES=1 node scripts/audit-sitewide-visual-ux.mjs

# 1) 대표 17개 경로 × 3대 핵심 테마(light/dark/contrast) × 데스크톱/모바일 기본 감사
AUDIT_BASE_URL=http://127.0.0.1:5173 pnpm run audit:sitewide-visual-ux

# 2) 수정 화면 집중 감사 (AGENTS.md 기준 1440·375 뷰포트 + 스크롤 스윕 + 엄격 실패 + 스크린샷 보존)
AUDIT_BASE_URL=http://127.0.0.1:5173 \
AUDIT_ROUTES="/,/studio,/create,/discover,/studio/canvas,/studio/bg3d,/market,/admin/overview" \
AUDIT_THEMES="light,dark,contrast" \
AUDIT_VIEWPORT_WIDTHS="1440,375" \
AUDIT_SCROLL_SWEEP=1 \
AUDIT_STRICT=1 \
AUDIT_CAPTURE=issues \
node scripts/audit-sitewide-visual-ux.mjs

# 3) 전수 라우트 × 9개 전체 테마 감사
AUDIT_BASE_URL=http://127.0.0.1:5173 pnpm run audit:sitewide-visual-ux:all

# 4) 강제 색상(forced-colors) 및 고대비(prefers-contrast: more) 전수 감사
AUDIT_BASE_URL=http://127.0.0.1:5173 pnpm run audit:sitewide-visual-ux:forced-colors
AUDIT_BASE_URL=http://127.0.0.1:5173 pnpm run audit:sitewide-visual-ux:preferred-contrast
```

결과 산출물은 `.qa/visual-ux/sitewide/`(또는 `AUDIT_OUTPUT`)에 JSON 보고서와 실패 스크린샷으로 기록된다.

## 3. 인터랙티브 기능 스모크 및 axe-core 접근성 검증

> **중요한 한계 인식:** `audit-sitewide-visual-ux.mjs`는 API를 503 픽스처·게스트 세션·`--disable-gpu`로 고정해 시각·DOM 결함만 감사한다(`functionalVerification: "not-performed"`). 따라서 시각 감사 통과만으로 기능 정상 동작을 주장하지 않고 반드시 아래 기능·접근성 스모크를 병행한다.

```sh
# 1) axe-core 접근성 스모크 (일반 화면 + 스튜디오 에디터)
pnpm run test:a11y
pnpm run test:a11y:editor

# 2) 핵심 도메인별 Playwright E2E 스모크 (영향 범위에 따라 선택)
pnpm run test:market:e2e
pnpm run test:admin:e2e
pnpm run verify:studio-3d-visual
pnpm run verify:studio-3d-web-authoring:browser

# 3) 로컬 풀스택(Web + API + DB) 통합 스모크
pnpm run local:test:smoke

# 4) 시각 회귀 픽셀 비교 (기준 스크린샷 존재 시)
pnpm run visual:diff
```

### 필수 수동·스크립트 인터랙티브 점검 항목
- **전역 셸**: 헤더 내비·모바일 하단 4독(`홈`/`만들기`/`내 작업`/`더보기`)·전체 메뉴 열기/닫기(`Escape` + 포커스 복원)·`⌘K` 커맨드 팔레트 검색 및 이동.
- **스튜디오 2D**: 새 문서 생성 → 브러시 획 긋기 → Undo/Redo → 말풍선 추가 → 저장 상태 점 반영 → 새로고침 후 OPFS 복구 확인.
- **3D·마켓·탐색·계정**: 3D 4단계 모드 바 전환, 탐색 패싯 탭·필터·상세 `"어디서 봐"` 카드, 마켓 필터·Rights BOM 배지, Admin fail-closed 접근 차단.

## 4. 버그 제로 수렴 루프 (Audit → Triage → Fix → Re-verify)

1. **1차 전수 감사**: `audit-sitewide-visual-ux.mjs` + `test:a11y` + 기능 스모크를 실행해 결함 목록을 수집한다.
2. **심각도 분류**:
   - **P0 (즉시 수정)**: 런타임 크래시(`pageerror`), 데드 링크/버튼, 가로 오버플로, 깨진 이미지, 인증/권한 우회, 데이터 손실.
   - **P1 (릴리스 전 수정)**: 터치 타깃 `< 44px`, 대비 `< 4.5:1`, axe-core critical/serious, 텍스트 잘림·겹침, `keep-all` 누락, 빈/오류 상태 미흡.
   - **P2 (개선)**: 인지 부하 축소, 첫 행동 단축, 스켈레톤·단축키 안내 보강.
3. **근본 원인 수정**: 증상 숨기기(`overflow: hidden` 덮어쓰기, 테스트 `skip`) 대신 레이아웃·토큰·상태 원인을 고친다.
4. **재검증 및 회귀 확인**: 수정 라우트 집중 재감사 후 전체 대표 경로 + `light`/`dark`/`contrast` + `1440`/`375`에서 이슈 **0건**을 확인한다.
5. **증거 기록**: 실행 명령, 검증 URL, 뷰포트, 테마, 결과 요약(이슈 수, 실패 0건), 미실행 항목을 완료 보고에 분리 기재한다.

## 5. 절대 금지 가드레일

- 로컬 임시 감사 산출물(`.qa/` 등)이나 일회성 스크린샷을 저장소에 커밋하지 않는다.
- `audit-sitewide-visual-ux.mjs` 결과를 근거로 백엔드 연동·결제·3D WebGPU 렌더 기능까지 검증됐다고 보고하지 않는다.
- axe-core 규칙을 광범위하게 비활성화하거나 테스트를 `skip`해 녹색으로 만들지 않는다.
- 로컬 프리뷰 통과만으로 운영 라이브 반영 완료로 보고하지 않는다.
