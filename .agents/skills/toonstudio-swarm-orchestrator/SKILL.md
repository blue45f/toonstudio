---
name: toonstudio-swarm-orchestrator
description: ToonStudio 스웜(Swarm)과 다이내믹 워크플로우 병렬 오케스트레이션 플레이북. 비충돌 파일 소유권 분할, 전화면 병렬 감사 → 병렬 수정 → 실브라우저 통합 검증 파이프라인, 고아 서피스 금지, 증거 기반 완료 보고 규율을 정의한다.
---

# ToonStudio 스웜 · 다이내믹 워크플로우 오케스트레이터 (`toonstudio-swarm-orchestrator`)

이 스킬은 사용자가 `/swarm` 또는 `/teamwork`를 명시 호출했거나, 이미 활성 스웜에서 다중 워커와 협업하거나, 3개 이상의 독립 모듈·파일군에 걸친 대규모 감사·리팩터링·고도화 작업을 병렬로 오케스트레이션할 때 사용한다.

- 정책 정본: `AGENTS.md` §3(완료 증거와 화면 확인), §10(완료 보고 형식)
- 주의: 사용자가 `/swarm`을 호출하지 않았거나 활성 스웜이 없는 일반 대화에서는 `swarm` 도구를 임의로 기동하지 않는다.

## 1. 비충돌 파일 소유권 분할 원칙 (Disjoint File Ownership)

병렬 작업의 최대 실패 원인은 **두 에이전트가 같은 파일을 동시에 수정하는 충돌**이다. 워커를 투입하기 전에 소유 파일 범위를 배타적으로 확정한다.

1. **소유권 명시 브리프**: 모든 워커 브리프에 `[소유 파일 범위]`와 `[절대 수정 금지 범위]`, `[완료 조건]`을 첫머리에 적는다.
   - 예: 워커 A는 `.agents/skills/<신규>/*`만, 워커 B는 `apps/web/src/domains/discover/*`만, 워커 C는 `apps/web/src/domains/market/*`만 소유한다.
2. **공용 파일 단일 소유자**: `package.json`, `pnpm-lock.yaml`, `AppRouter.tsx`, `site-navigation.ts`, 래칫 기준선 JSON(`config/*-ratchet.json`) 같은 공용 파일은 코디네이터 또는 전담 통합자 1명만 수정한다.
3. **읽기 전용 감사 vs 쓰기 수정 분리**: 감사 워커는 `[읽기 전용 — 소스 파일 절대 수정 금지]`로 못 박아 탐색 중 작업 트리가 오염되지 않게 한다.
4. **격리 워크스페이스 활용**: 동일 저장소에서 동시 빌드·수정이 필요한 다중 작성 워커는 격리 작업 사본(`workspace: "share"` 또는 별도 git worktree)을 사용하고, 완료 후 단일 통합 브랜치로 충돌 없이 합친다.

## 2. 로스터 용량 · 웨이브 설계 · 워커 수명주기

- **동시 활성 워커 상한**: 코디네이터 제외 **최대 10명**(유휴 `waiting` 워커도 슬롯 점유).
- **웨이브 기반 슬롯 회수**: 한 웨이브의 임무가 끝나고 산출물을 통합·검증한 워커는 `kill`로 종료해 다음 웨이브 슬롯을 확보한다(단, `share`/`branch` 워크스페이스는 `kill` 시 영구 삭제되므로 반드시 변경분을 먼저 통합한 뒤 종료한다).
- **역할 중심 명명**: `agent-1` 같은 번호 대신 `audit-public-hub`, `fix-studio-a11y`, `verifier-browser`처럼 역할이 드러나는 소문자 이름을 붙인다.

## 3. 3단계 표준 병렬 파이프라인 (전화면 감사 → 병렬 수정 → 실브라우저 통합 검증)

### 1단계 — 병렬 읽기 전용 감사 (팀 리서치 트랙)
독립 화면군·계층별로 읽기 전용 감사 워커를 병렬 투입해 실제 파일 경로·라인 번호·심각도(`P0` 버그 / `P1` UX·접근성 / `P2` 개선) 근거를 수집한다.
- 트랙 예시:
  1. 공개 정문 · 전역 셸 · 탐색/스펙트럼 · 학습/리서치
  2. 스튜디오 코어 · 2D 에디터 · 브러시 랩 · 출고 센터 · 고아 서피스 진단
  3. 3D 스테이지(`bg3d`/VRM/포저) · 프로젝트/프로덕션 · 마켓 · 커뮤니티
  4. 개인 공간/계정/설정 · Admin 콘솔 · Core API · 래칫 실패 원인(`anti-ai-slop`, `typecheck:admin` 등)

### 2단계 — 비충돌 병렬 수정 (실행 트랙)
1단계 감사 리포트를 종합해 P0 → P1 순으로 작업 슬라이스를 배분한다.
- 각 수정 워커는 자신에게 할당된 파일만 수정하고, 변경 직후 범위 단위 테스트와 타입체크를 스스로 통과시킨 뒤 변경 파일 목록과 검증 결과를 보드에 올린다.
- 새 패널·페이지·가드·서비스를 만들었다면 고아 서피스가 남지 않도록 실제 라우트·메뉴·컨트롤러 연결까지 완결한다.

### 3단계 — 독립 교차 검증 및 실브라우저 통합 게이트 (검증 트랙)
작성자와 분리된 독립 검증자(Verifier)가 통합 작업 트리에서 아래 전수 게이트를 실행하고, 결함 발견 시 해당 작성자에게 핸드오프해 수정 후 재검증한다.

```sh
# 1) 구조 · 네이밍 · 탈-AI · 고아 서피스 · 문서 · 하네스 게이트
pnpm harness:check
node scripts/check-naming-hygiene.mjs --all
node scripts/check-anti-ai-slop.mjs
pnpm run check:orphan-surfaces:gate
pnpm run validate:documentation
pnpm run validate:architecture
pnpm harness:verify

# 2) 영역별 빌드 · 번들 · 타입 게이트 (변경 범위에 따라 실행)
pnpm run typecheck:admin
pnpm --filter @webtoon-nest/api run typecheck
pnpm run build && pnpm run check:studio-bundle

# 3) 데스크톱(1440x900) · 모바일(375x812) 실브라우저 및 접근성 검증
AUDIT_BASE_URL=http://127.0.0.1:5173 \
AUDIT_THEMES="light,dark,contrast" \
AUDIT_VIEWPORT_WIDTHS="1440,375" \
AUDIT_SCROLL_SWEEP=1 \
AUDIT_STRICT=1 \
node scripts/audit-sitewide-visual-ux.mjs
pnpm run test:a11y
```

## 4. 보드 통신 · 핸드오프 규율

- **인사·확인 메시지 금지**: "안녕하세요", "알겠습니다", "시작합니다" 같은 빈 포스트는 모든 대기 에이전트의 컨텍스트를 낭비한다. 첫 포스트는 질문·작업 클레임·결과여야 한다.
- **짧고 행동 가능한 결과 보고**: "완료"만 적지 말고 변경 파일, 핵심 변경, 실제 실행한 검증 명령과 종료 코드/수치를 간결히 적는다. 이전 글은 `#번호`로 참조한다.
- **호출 벨 원칙 (`@name`)**: `@name`은 다음 행동을 수행할 에이전트 1~2명만 깨우는 용도다. 중간 핸드오프(`author → @verifier`, `verifier → @author`)에 `@coordinator`를 CC하지 않는다.
- **최종 완료 형식**: 최종 산출물이 준비되면 `@coordinator [done] <요약>`으로 보고하고, 유휴 대기 시 폴링 루프 대신 `post_message`와 같은 턴에 `swarm_wait(since=<마지막으로 읽은 seq>)`를 호출한다.
- **헬퍼 정리**: 워커가 직접 추가한 하위 헬퍼는 자신의 최종 완료 보고 전에 반드시 산출물을 통합하고 `kill`한다.

## 5. 완료 보고

완료 보고는 `AGENTS.md` §10, 고아 화면 검사는 `pnpm run check:orphan-surfaces:gate`를 따른다.
