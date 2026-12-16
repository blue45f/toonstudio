---
name: toonstudio-ui-ux-clarity
description: DESIGN.md 정본을 기준으로 ToonStudio 전 화면의 UI/UX를 설계·감사·개선한다. OKLCH 의미 토큰, 중첩 카드 금지, 3초 첫 행동, 캔버스 82%/88% 우선, 44x44px 터치 영역, 한국어 word-break:keep-all, WCAG 4.5:1 대비, Switch 단일 계약, 탈-AI 슬롭, 데스크톱(1440x900)·모바일(375x812) 실브라우저 검증을 강제한다.
---

# ToonStudio UI/UX 초극단적 직관성 설계·감사 (`toonstudio-ui-ux-clarity`)

이 스킬은 공개 정문(`/`), 탐색 허브(`/discover`, `/title/:slug`), 스튜디오 2D/3D 에디터(`/studio/*`), 마켓(`/market`), 커뮤니티(`/community`), 프로젝트·프로덕션(`/production`), 운영자 콘솔(`/admin/*`), 모바일 셸을 새로 만들거나 개선·감사할 때 적용한다.

- 시각·레이아웃·토큰 정본: `DESIGN.md`
- 제품 체계·정보 구조 정본: `PRODUCT.md`
- 테마·토큰 구현 정본: `apps/web/src/shared/lib/theme-presets.ts`, `apps/web/src/app/styles/design-themes.css`, `apps/web/src/app/styles/unified-theme-contract.css`, `apps/web/src/app/styles/sitewide-visual-ux.css`, `apps/web/src/shared/components/layout/layout-tokens.ts`

## 1. 핵심 UX 5대 원칙과 레이아웃 불변식

1. **원고·캔버스 우선 (Canvas-First, Chrome-Minimal)**
   - 데스크톱 에디터 목표: **44px 단일 상단바 + 왼쪽 48px 도구 레일**로 캔버스 면적 **82% 이상** 확보.
   - 모바일 에디터 목표(`<768px`): 상단 고정 배너 제거, **하단 한손 엄지 독(Thumb-Arc Dock)**과 최소 부유 컨트롤로 작화 영역 **88% 이상** 확보(왼손/오른손 전환 지원).
   - 주의: 현행 간단한 그리기의 실측 상단(모바일 56px, PC 64px, 문맥 바 48px, PC 레일 72px)과 목표 수치(44px/48px)를 혼동해 완료값으로 보고하지 않는다.
2. **페이지를 옮기지 않는 공정 전환 (Stage-Lens over Page-Hop)**
   - 기획·콘티 → 3D·소재·리서치 → 작화·채색·식자 → 검수·연재 협업 → 출고·독자 발견를 한 문서 위의 **5단계 공정 스위처**와 슬라이드오버 서랍(핀보드·Luna AI·로컬 브리지)으로 연결한다.
3. **3초 안에 첫 행동 (3-Second First Action)**
   - 공개 정문(`/`)과 크리에이터 홈(`/studio`)은 첫 화면 스크롤 없이 **방금 작업 1클릭 이어하기** 또는 **포맷 선택 즉시 캔버스 열기**에 닿아야 한다.
   - 초기 세션 확인이 늦어도 3초 안(`INITIAL_SESSION_READY_DEADLINE_MS <= 3500`)에 게스트·로컬 화면을 비차단으로 연다.
   - 임시 저장 복구·로그인 권유는 캔버스를 가리는 여러 줄 배너 대신 상단 상태 칩 팝오버로 처리한다.
4. **3단계 점진적 공개 (Progressive Disclosure)**
   - `focus`(몰입, `` ` `` 단축키), `simple`(신규·일반 기본값, 기본 도구 9그룹 + 통합 인스펙터), `full`(프로 DCC·다중 타일링·전체 필터·칸반) 계층을 지킨다.
5. **단일 어휘·아이콘 소유권 및 내부 용어 금지**
   - `site-navigation.ts`의 아이콘 단일 소유 규칙을 유지한다.
   - 기본 사용자 UI 라벨에 `STUDIO_FORBIDDEN_DEFAULT_UI_TERMS`(`revision`, `lease`, `crdt`, `opfs`, `sqlite`, `leader tab`, `server lock`)를 노출하지 않는다.

## 2. OKLCH 색상 토큰 · 타이포그래피 · 컴포넌트 계약

### 색상 및 테마 규칙
- 기본 첫 방문 테마는 **페이퍼(Paper)**, 빠른 밝기 전환은 **잉크(Ink)**다. 9개 테마와 사이트↔스튜디오 테마 상속을 깨지 않는다.
- 컴포넌트에 `#000`, `#fff`, `bg-white`, `bg-red-500`, raw `rgb()/rgba()/hex`를 직접 적지 않는다.
- 반드시 의미 토큰(`--color-canvas`, `--color-panel`, `--color-card`, `--color-raised`, `--color-line`, `--color-line-strong`, `--color-fg`, `--color-fg-2`, `--color-fg-3`, `--color-accent`, `--color-accent-soft`, `--color-on-accent`, `--color-cool`, `--color-good`, `--color-warn`, `--color-bad`, `--unified-*`)만 소비한다.
- 잉크 테마 중립 표면은 따뜻한 hue `64–70` 축을 유지하며 중립 장식에 쿨블루(hue `230–270`)를 쓰지 않는다.
- 18종 장르 스펙트럼은 `apps/web/src/shared/lib/genre-color.ts` 단일 출처를 사용한다.
- 상태 신호는 색만으로 전달하지 않고 아이콘·문구를 함께 표기한다.
- `forced-colors: active`에서는 장식 글로우·그라디언트·그림자를 자동 해제하고, `prefers-reduced-motion: reduce`에서는 이동·확대 전환을 즉시 상태 변경으로 전환한다.

### 표면 깊이 및 중첩 카드 금지
- 계층은 `canvas → panel → card → raised` 명도 단계와 `1px line` 보더로 구분한다.
- **카드 안에 테두리가 있는 카드를 중첩하지 않는다(Nested Cards 금지).** 내부 구획은 여백, 헤어라인 구분선(`border-t border-line/60`), 평면 칩으로 나눈다.

### 타이포그래피 · 가독성 · 접근성
- 서체 역할 분리: `--font-sans`(Pretendard, 한국어 UI·본문), `--font-display`(Space Grotesk + `tabular-nums`, 순번·KPI·수치·영문 아이브로우), `--font-serif`(Nanum Myeongjo, `data-type-variant="editorial"` 한정).
- 한국어 제목·버튼·핵심 라벨에는 어절 단위 줄바꿈(`word-break: keep-all`)을 적용한다.
- 본문 텍스트 대비는 **WCAG AA `>= 4.5:1`**(대형 텍스트·UI 경계 `>= 3:1`), 읽기 폭은 `65–75ch`(`--site-reading-max: 48rem`)를 유지한다.
- 모바일·터치 및 주요 조작 컨트롤의 터치 영역은 최소 **`44 × 44 CSS px`**(`min-h-11` / `min-w-11` 이상)을 보장한다.
- 모든 아이콘 전용 버튼에 `aria-label`을 붙이고, 대화상자·드로어는 포커스 트랩 + `Escape` 닫기 + 원래 트리거로 포커스 복원을 구현한다.

### 필수 컴포넌트 단일 계약
- **Switch / 토글**: 독립 토글은 반드시 `@/shared/components/ui/switch`의 `Switch`(`role="switch"`, `aria-checked`), 행 내부 이진 표시는 `SwitchIndicator`만 사용한다. 규격은 `44×24px` 트랙, `20px` thumb, 명시적 `left/top 2px`, ON 이동 `20px`, 클릭 영역 최소 `44×44px`이며 화면별 임의 트랙/thumb 재구현을 금지한다.
- **로딩·빈 상태**: 회전 스피너(`.spinner`) 사용을 금지한다. 실제 레이아웃과 맞는 스켈레톤(`RouteSilhouetteSkeleton`, `LoadingState`)을 쓰고, 빈 상태(Empty State)는 다음 첫 행동 버튼이 있는 런처로 구성한다.
- **비활성 사유**: 비활성(`disabled`) 버튼·메뉴·3D 제어 항목에는 반드시 한 줄 사유(`unavailableReason`)를 툴팁 또는 보조 텍스트로 제공한다.
- **통합 커맨드 팔레트**: 전역 탐색은 `⌘K`, 에디터 고급 명령·타 도구 용어 검색은 `F1`으로 연결한다.

## 3. 탈-AI 슬롭(Anti-AI-Slop) 정화 기준

`scripts/check-anti-ai-slop.mjs`가 `apps/web/src/**/*.{ts,tsx,css}`(비테스트)에서 다음 7종을 래칫 감시한다. 신규 코드에는 단 1건도 넣지 않으며, 수정 파일의 기존 슬롭도 함께 걷어낸다.

1. `sparklesIconOrEmoji`: 장식용 `Sparkles` 아이콘·`✨` 이모지
2. `bgClipTextGradient`: 그라디언트 텍스트 클립(`bg-clip-text`)
3. `transitionAll`: 무분별한 `transition-all` (구체적 속성 지정 필수)
4. `aiHypeKorean`: 번역투·과장 카피(`극대화`, `압도적`, `혁신적`, `원활한 워크플로우`, `가능하게 합니다`, `경험을 제공합니다`, `워크플로우를 보장`, `차세대`, `초격차`, `독보적`, `패러다임`)
5. `decorativePulsePing`: 장식용 `animate-pulse` / `animate-ping` / `animate-bounce`
6. `trackingWidestKicker`: 과도한 자간 키커(`tracking-widest` 등)
7. `backdropBlurGlass`: 남발된 글래스모피즘(`backdrop-blur`)

## 4. 실무 즉시 실행 검증 명령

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

## 5. 완료 전 시각·가독성 강제 체크리스트

- [ ] 데스크톱(`1440×900`)과 모바일(`375×812`) 모두 가로 오버플로(`scrollWidth > innerWidth`) `0px`
- [ ] 깨진 이미지(`naturalWidth === 0`), 요소 겹침, 텍스트 잘림 `0건`
- [ ] 본문 대비 `>= 4.5:1`, 한국어 `word-break: keep-all`, 터치 영역 `>= 44×44px`
- [ ] `light` / `dark` / `contrast` 테마 전환 및 `forced-colors`·`prefers-reduced-motion` 이상 없음
- [ ] 원시 색상·중첩 카드·스피너·임의 Switch 재구현·내부 구현 용어 노출 `0건`
- [ ] 콘솔 `pageerror`·동일 출처 네트워크 오류 `0건`
- [ ] 신규 패널/페이지를 실제 라우트·메뉴에 연결했고 `check:orphan-surfaces:gate` 통과

## 6. 절대 금지 가드레일

- 코드 리뷰나 단위 테스트만 통과한 상태에서 시각 QA 완료로 보고하지 않는다.
- 래칫 기준선(`config/anti-ai-slop-ratchet.json`, `scripts/orphan-surfaces-baseline.json`)을 수동으로 높이지 않는다.
- 2D/3D 에디터 내부의 입력 좌표, 렌더러, 히스토리, 저장 권위를 UI 스타일 정리 과정에서 임의로 변경하지 않는다.
