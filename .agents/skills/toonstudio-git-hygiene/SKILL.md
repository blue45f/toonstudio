---
name: toonstudio-git-hygiene
description: ToonStudio 저장소의 main 단일 브랜치 유지, PR 통합, 워크트리·스태시 정리, 한글 Conventional Commits, 4대 래칫 게이트(check-naming-hygiene, check-anti-ai-slop, check-orphan-surfaces, harness:verify) 운영 스킬.
---

# ToonStudio Git 위생 · 커밋 규약 · 래칫 게이트 운영 (`toonstudio-git-hygiene`)

이 스킬은 모든 코드·문서 변경의 시작(환경 점검)부터 브랜치·워크트리 관리, 커밋 작성, PR 통합, 래칫 하향 잠금(`--tighten`), 푸시 전 검증까지 일관된 저장소 위생을 유지할 때 적용한다.

- 정책 정본: `AGENTS.md` §2·§4·§5·§6, `commitlint.config.cjs`, `.husky/pre-commit`, `.husky/pre-push`, `scripts/agent-harness.mjs`

## 1. 작업 시작 전 상태 점검 및 단일 `main` 위생

작업 전 항상 현재 브랜치·변경 트리·워크트리·스태시·하네스 상태를 확인한다.

```sh
git status --short --branch
git worktree list
git stash list
pnpm harness:doctor
pnpm harness:check
```

### 브랜치 · PR · 워크트리 · 스태시 정리 원칙
- **단일 정본 브랜치(`main`) 유지**: 작업 브랜치나 격리 worktree에서 변경·검증을 마친 뒤 PR 또는 깔끔한 통합으로 `main`에 합치고, 병합이 끝난 임시 브랜치·워크트리는 즉시 정리한다.
- **워크트리·스태시 잔재 제거**: 방치된 임시 worktree와 오래된 stash는 충돌과 오배포의 원인이 된다. 통합 완료 후 내용을 확인한 뒤 정리한다.
  ```sh
  git worktree remove <경로>
  git worktree prune
  git branch --merged main
  ```
- **공유 브랜치 이력 보호**: 공유 브랜치(`main` 및 원격 추적 브랜치)에서 임의 `git commit --amend`, `git rebase`, `git reset --hard`, `git push --force`를 절대 실행하지 않는다.

## 2. 한글 Conventional Commits 규약 (`commitlint.config.cjs`)

- **형식**: `<type>(<scope>): <한글 요약>` (헤더 전체 **100자 이하**, 본문/푸터 줄 길이 100자 권장)
- **허용 `type` 11종**: `build`, `chore`, `ci`, `docs`, `feat`, `fix`, `perf`, `refactor`, `revert`, `style`, `test`
- **언어 규칙**:
  - `subject`는 자연스러운 한글로 작성한다(`subject-korean` 훅 강제; `revert` 및 `automation`/`deps`/`generated`/`openwiki`/`release` 스코프만 예외).
  - `type`/`scope`, 코드 식별자, 파일명, API, 명령어, 오류 원문, 외부 표준 용어는 영문 원문을 유지한다.
- **논리적 단위**: 하나의 커밋에는 하나의 논리적 변경만 담는다. 리팩터링(이동)과 동작 변경을 한 커밋에 섞지 않는다.
- 좋은 예:
  - `fix(studio): 레이어 선택 복원 시 포커스 유실 수정`
  - `refactor(bg3d): 카메라 히스토리 어댑터 분리 및 파일 크기 축소`
  - `docs(skills): 핵심 고도화 로컬 스킬 팩 추가`

## 3. 4대 핵심 래칫 게이트 및 하네스 검증

ToonStudio는 레거시 부채가 늘어나지 않고 줄어들기만 하도록 단방향 래칫(Ratchet)을 운영한다. 레거시를 정리해 수치가 낮아졌다면 반드시 `--tighten`(또는 `--write-baseline`)으로 새 기준선을 잠근다.

### ① 기능 중심 네이밍 위생 래칫 (`scripts/check-naming-hygiene.mjs`)
- 기준선: `config/naming-hygiene-ratchet.json`
- 차단 대상: 신규 파일·폴더·식별자·브러시 표시 이름의 작업 이력(`waveN`, `trackN`, `phaseN`, `sprintN`, `nextgen`, `YYYYMMDD`), 버전 표기(`v2~v9`, 새 경로는 `v0`·`v1`·`v10` 이상도 포함, 브러시 표시 이름 `V1~V9`), 경쟁사 상표명.
- 대신 역할·동작·질감이 드러나는 기능 중심 이름을 쓴다(예: `tile-streaming-budget.ts`, `거친 4B 연필`).
```sh
node scripts/check-naming-hygiene.mjs --staged   # pre-commit 자동 실행
node scripts/check-naming-hygiene.mjs --all      # 전체 저장소 검사
node scripts/check-naming-hygiene.mjs --tighten  # 레거시 정리 후 기준선 하향
```

### ② 탈-AI 슬롭 래칫 (`scripts/check-anti-ai-slop.mjs`)
- 기준선: `config/anti-ai-slop-ratchet.json`
- 차단 대상: `apps/web/src` 비테스트 코드의 7종 슬롭(`sparklesIconOrEmoji`, `bgClipTextGradient`, `transitionAll`, `aiHypeKorean`, `decorativePulsePing`, `trackingWidestKicker`, `backdropBlurGlass`).
```sh
node scripts/check-anti-ai-slop.mjs          # 기본 상한 검사
node scripts/check-anti-ai-slop.mjs --strict # 미잠금 개선분까지 검사
node scripts/check-anti-ai-slop.mjs --tighten # 줄어든 상한 원자적 잠금
```

### ③ 고아 서피스 래칫 (`scripts/check-orphan-surfaces.mjs`)
- 기준선: `scripts/orphan-surfaces-baseline.json`
- 차단 대상: `apps/web/src/domains` 하위 `*(Panel|Page|Workspace|Hub|Deck|Dialog).tsx` 중 비테스트 프로덕션 import가 0건인 신규 파일.
```sh
pnpm run check:orphan-surfaces        # 현황 리포트
pnpm run check:orphan-surfaces:gate   # 신규 고아 1건 이상 시 실패
node scripts/check-orphan-surfaces.mjs --write-baseline  # 고아 정리 후 기준선 하향
```

### ④ 하네스 · 문서 · 구조 · 저장소 위생 통합 검증
```sh
# 변경 범위 기반 고속 하네스 검증 (lint + secretlint + naming + 아키텍처 + 범위 typecheck + 관련 단위 테스트)
pnpm harness:verify

# 스테이징 전용 / 푸시 전 전체 게이트 / 전체 검증
pnpm harness:verify --staged
pnpm harness:verify --pre-push
pnpm harness:verify --full

# 문서 정본·깨진 내부 링크·금지 표현 검증
pnpm run validate:documentation

# 저장소 위생·파일 크기·진입 그래프 점검
pnpm run audit:repo-hygiene:check
pnpm run check:source-file-size
pnpm run check:studio-eager-graph
```

## 4. 커밋·푸시 전 체크리스트

- [ ] `git diff`에 관련 없는 변경, 임시 파일(`.qa/`, 스크래치), 생성물, 비밀값·토큰이 없는가
- [ ] `pnpm harness:verify`와 변경 영역 필수 검증(`validate:documentation`, `check-naming-hygiene`, `check-anti-ai-slop`, `check:orphan-surfaces:gate`)이 모두 종료 코드 `0`인가
- [ ] lockfile(`pnpm-lock.yaml`)을 수동 편집하지 않았으며 의존성 변경 시 `pnpm run audit:security && pnpm run audit:licenses`를 통과했는가
- [ ] 커밋 메시지가 `<type>(<scope>): <한글 요약>` 형식과 100자 제한을 만족하는가
- [ ] PR 병합과 운영 배포를 혼동하지 않고, 완료 보고에 커밋 SHA·브랜치·검증 결과를 사실대로 구분해 기록했는가

## 5. 절대 금지 가드레일

- `--no-verify`로 `.husky/pre-commit`이나 `.husky/pre-push`를 건너뛰지 않는다.
- 실패하는 테스트를 삭제하거나 `skip` 처리해 통과시키지 않는다.
- `config/naming-hygiene-ratchet.json`, `config/anti-ai-slop-ratchet.json`, `scripts/orphan-surfaces-baseline.json`, `scripts/source-file-size-baseline.json`의 상한을 수동으로 높이지 않는다.
- 비밀값(`.env.infrastructure.local` 내용, API 키, 토큰)을 커밋·diff·PR 본문·로그에 절대 포함하지 않는다.
