---
name: toonstudio-ui-ux-clarity
description: DESIGN.md 정본을 기준으로 ToonStudio 전 화면의 UI/UX를 설계·감사·개선한다. OKLCH 의미 토큰, 중첩 카드 금지, 3초 첫 행동, 캔버스 82%/88% 우선, 44x44px 터치 영역, 한국어 word-break:keep-all, WCAG 4.5:1 대비, Switch 단일 계약, 탈-AI 슬롭, 데스크톱(1440x900)·모바일(375x812) 실브라우저 검증을 강제한다.
---

# ToonStudio UI/UX 초극단적 직관성 설계·감사 (`toonstudio-ui-ux-clarity`)

이 스킬은 공개 정문(`/`), 탐색 허브(`/discover`, `/title/:slug`), 스튜디오 2D/3D 에디터(`/studio/*`), 마켓(`/market`), 커뮤니티(`/community`), 프로젝트·프로덕션(`/production`), 운영자 콘솔(`/admin/*`), 모바일 셸을 새로 만들거나 개선·감사할 때 적용한다.

- 시각·레이아웃·토큰 정본: `DESIGN.md`
- 제품 체계·정보 구조 정본: `PRODUCT.md`
- 테마·토큰 구현 정본: `apps/web/src/shared/lib/theme-presets.ts`, `apps/web/src/app/styles/design-themes.css`, `apps/web/src/app/styles/unified-theme-contract.css`, `apps/web/src/app/styles/sitewide-visual-ux.css`, `apps/web/src/shared/components/layout/layout-tokens.ts`

## 1. 디자인 규격

디자인 규격은 [DESIGN.md](../../../DESIGN.md)를 읽고 따른다. 이 스킬에는 DESIGN.md에 없는 검사 절차만 둔다.

- 초기 세션 확인이 늦어도 3초 안(`INITIAL_SESSION_READY_DEADLINE_MS <= 3500`)에 게스트·로컬 화면을 비차단으로 연다.
- 현행 간단한 그리기의 실측 상단(모바일 56px, PC 64px, 문맥 바 48px, PC 레일 72px)과 목표 수치(44px/48px)를 혼동해 완료값으로 보고하지 않는다.
- 상태 신호는 색만으로 전달하지 않고 아이콘·문구를 함께 표기한다.
- 아이콘 전용 버튼에는 `aria-label`을 붙이고, 대화상자·드로어는 포커스 트랩 + `Escape` 닫기 + 원래 트리거로 포커스 복원을 구현한다.

## 2. 탈-AI 슬롭(Anti-AI-Slop) 정화 기준

`scripts/check-anti-ai-slop.mjs`가 `apps/web/src/**/*.{ts,tsx,css}`(비테스트)에서 다음 7종을 래칫 감시한다. 신규 코드에는 단 1건도 넣지 않으며, 수정 파일의 기존 슬롭도 함께 걷어낸다.

1. `sparklesIconOrEmoji`: 장식용 `Sparkles` 아이콘·`✨` 이모지
2. `bgClipTextGradient`: 그라디언트 텍스트 클립(`bg-clip-text`)
3. `transitionAll`: 무분별한 `transition-all` (구체적 속성 지정 필수)
4. `aiHypeKorean`: 번역투·과장 카피(`극대화`, `압도적`, `혁신적`, `원활한 워크플로우`, `가능하게 합니다`, `경험을 제공합니다`, `워크플로우를 보장`, `차세대`, `초격차`, `독보적`, `패러다임`)
5. `decorativePulsePing`: 장식용 `animate-pulse` / `animate-ping` / `animate-bounce`
6. `trackingWidestKicker`: 과도한 자간 키커(`tracking-widest` 등)
7. `backdropBlurGlass`: 남발된 글래스모피즘(`backdrop-blur`)

## 3. 실무 즉시 실행 검증 명령

```sh
# 1) 탈-AI 슬롭 래칫 점검 (개선 후 잠금은 --tighten)
node scripts/check-anti-ai-slop.mjs

# 2) UI/UX 디자인·경로·44px 타깃·무스피너 계약 검사
node scripts/verify-ui-ux-contracts.mjs

# 3) 신규 고아 UI 서피스 차단 검사
pnpm run check:orphan-surfaces:gate

# 4) 데스크톱(1440x900) · 모바일(375x812) 실브라우저 시각·접근성 감사 (로컬 서버 기동 후)
AUDIT_BASE_URL=http://127.0.0.1:5173 \
AUDIT_ROUTES="/,/studio,/create,/discover" \
AUDIT_THEMES="light,dark,contrast" \
AUDIT_VIEWPORT_WIDTHS="1440,375" \
AUDIT_SCROLL_SWEEP=1 \
AUDIT_STRICT=1 \
node scripts/audit-sitewide-visual-ux.mjs

# 5) axe-core 접근성 스모크
pnpm run test:a11y
pnpm run test:a11y:editor
```

## 4. 완료 전 시각·가독성 강제 체크리스트

- [ ] AGENTS.md §3 시각 게이트를 먼저 통과한다.
- [ ] `light` / `dark` / `contrast` 테마 전환 및 `forced-colors`·`prefers-reduced-motion` 이상 없음
- [ ] 원시 색상·중첩 카드·스피너·임의 Switch 재구현·내부 구현 용어 노출 `0건`
- [ ] 신규 패널/페이지를 실제 라우트·메뉴에 연결했고 `check:orphan-surfaces:gate` 통과

## 5. 절대 금지 가드레일

- 코드 리뷰나 단위 테스트만 통과한 상태에서 시각 QA 완료로 보고하지 않는다.
- 래칫 기준선(`config/anti-ai-slop-ratchet.json`, `scripts/orphan-surfaces-baseline.json`)을 수동으로 높이지 않는다.
- 2D/3D 에디터 내부의 입력 좌표, 렌더러, 히스토리, 저장 권위를 UI 스타일 정리 과정에서 임의로 변경하지 않는다.
