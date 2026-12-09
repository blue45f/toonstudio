# 병렬 개발과 실행 경로 복구

- 문서 상태: `migration`
- 기준일: 2026-12-09
- 대상: ToonStudio 개발 작업의 실행 환경, worktree, 원격 체크포인트
- 정책 정본: [AGENTS.md](../../AGENTS.md), [배포 빠른 시작](ai-deployment-quickstart.md)

## 1. 운영 목표와 적용 범위

코드 조회·수정·검증은 클라우드 실행 환경과 GitHub에서 수행하고, Mac에서만 가능한 작업에 로컬 Codex 또는 Desktop Commander를 사용한다. 작업 결과를 원격 브랜치에 남겨 특정 컴퓨터나 원격 도구가 중단돼도 마지막 확인된 커밋에서 이어간다.

`scripts/agent-workspace.mjs`는 같은 Git 저장소를 공유하는 worktree의 작업 범위와 원격 체크포인트를 관리한다. AI 실행기를 자동으로 기동하거나, 모든 서비스의 한도를 제거하거나, 미커밋 파일을 자동 백업하는 도구는 아니다. 현재 확인 결과는 9절에 기록하며, 원격 반영·Mac 실행·운영 배포는 각각 구분한다.

## 2. 작업별 기본 실행 경로

| 작업 | 기본 경로 | 전환 조건 |
| --- | --- | --- |
| 저장소 조회, PR, 리뷰, CI 결과 확인 | GitHub 커넥터 또는 인증된 Git CLI | 직접 Git 통신이 막히면 6절의 커넥터 경로 사용 |
| 소스 수정, 정적 검증, 단위 테스트 | 클라우드 실행 환경의 독립 worktree | 필요한 런타임·패키지 접근이 없으면 확인된 Mac 로컬 환경으로 인계 |
| Mac에만 있는 변경 복구, 네이티브 빌드, 장치 검증 | Mac 로컬 Codex의 터미널 또는 연결이 검증된 Local MCP | Remote Desktop Commander는 로컬 전용 작업의 보조 경로 |
| 병합, 공통 파일 변경, 배포 | 통합 담당자 1명 | 기존 필수 검증과 배포 정책을 통과한 대상만 처리 |
| 진행 기록과 복구 | GitHub의 원격 브랜치 SHA 및 PR 본문 | 클라우드 임시 파일이나 Mac의 `/private/tmp`만을 복구 근거로 삼지 않음 |

GitHub, AI 클라이언트, 실행 환경, Desktop Commander의 한도와 인증은 각각 별개다. GitHub Actions의 private 저장소 사용량·보관 비용도 별도이므로 무료 잔여량을 확인하지 않고 작업을 무제한 기동하지 않는다. 새 유료 서버나 플랜 전환은 이 절차에 포함하지 않는다.

## 3. Desktop Commander 호출 정책

판단 입력은 사용량 알림의 발생 시각과 **현재 남은 비율**이다. `remote_calls_left_pct=20`은 20% 사용이 아니라 80% 사용을 뜻한다. 현재 조회값이 과거 알림과 다르면 현재 값과 조회 시각을 함께 기록한다.

저장소 루트에서 다음 명령으로 실행 경로 권고를 확인한다. `route`는 원격 계정을 조회하거나 도구 사용을 강제로 차단하지 않으며, 전달받은 비율에 따른 로컬 정책을 출력한다.

```bash
node scripts/agent-workspace.mjs route --remaining-pct 20
node scripts/agent-workspace.mjs route --remaining-pct unknown
```

| 남은 비율 | 상태 | 실행 원칙 |
| --- | --- | --- |
| 20% 초과 | `normal` | 클라우드와 GitHub 우선, Mac 접근이 필요한 작업만 Remote 사용 |
| 5% 초과 ~ 20% | `preserve` | 일반 개발은 대체 경로로 이동, Mac 복구·검증 요청을 모아 처리 |
| 0% 초과 ~ 5% | `reserve` | Mac에만 있는 변경 보존과 필수 복구에 한정 |
| 0% | `exhausted` | Remote 실행 재시도 중지, 원격 체크포인트 또는 Mac 로컬 Codex에서 계속 |
| 확인되지 않음 | `conserve` | 남은 호출량을 추측하지 않고 보존 모드 적용 |

독립적인 파일 읽기와 상태 확인은 가능한 범위에서 한 번에 묶는다. 긴 작업은 한 번 시작하고 반환된 세션 ID를 보존한다. 같은 작업을 다시 시작하거나 매초 결과를 조회하지 않는다. 완료 알림을 우선 사용하고, 조회가 필요하면 일반적으로 30~60초 이상의 간격을 두며 예상 종료 시간을 고려한다. 오류가 계속되면 새 근거 없이 반복 호출하지 않는다. 도구가 `call_id`를 반환한 경우 해당 결과 조회 API를 사용하고 원래 변경 작업을 재전송하지 않는다.

공식 안내상 Remote Free는 월 10,000회, 80% 경고, 한도 도달 시 중단이며 매월 1일 00:00 UTC(한국 시각 09:00)에 초기화된다. Local MCP는 별도 무료 오픈소스 실행 방식으로 월간 호출 제한이 없다. 이는 AI 서비스 자체의 사용량 제한을 없애거나 웹 ChatGPT를 Mac의 로컬 stdio에 연결한다는 의미가 아니다. 근거는 10절을 따른다.

## 4. 작업자 3명과 통합 담당자 1명

독립적인 변경은 최대 작업자 3명이 나눠 맡고, 통합 담당자 1명이 공통 파일·PR·병합 순서를 관리한다. 기능 작업자마다 고유 브랜치와 worktree를 사용한다. 담당 경로는 작업 전에 정하고, 같은 파일이나 상위·하위 경로가 겹치면 범위를 나누거나 순서를 조정한다.

| 역할 | 책임 | 충돌 방지 기준 |
| --- | --- | --- |
| 작업자 | 맡은 경로의 구현·관련 검증·커밋·원격 보존 | 다른 작업자의 파일을 함께 수정하지 않음 |
| 통합 담당자 | 공유 계약, 의존성, 공통 설정, PR 통합과 최종 검증 | `package.json`, lockfile, 공통 라우트 등은 먼저 담당자 지정 |
| 읽기 전용 검토 | 코드·공식 문서·테스트 결과 검토 | 동일 작업본을 수정하지 않음 |

### 작업 등록

실행 위치는 저장소 루트다. Node와 pnpm은 `package.json`의 `engines`와 `packageManager`를 따른다. 먼저 현재 변경과 worktree를 조회한다. 기존 staged 파일, 미커밋 작업, 다른 세션의 worktree를 임의로 정리하지 않는다.

```bash
git status --short --branch
git worktree list --porcelain
node scripts/agent-workspace.mjs status
```

다음은 작업 범위 등록 예시다. `origin/main`을 갱신할 수 있는 환경에서 시작하며, 저장소 밖의 작업 디렉터리를 명시한다. 이 명령은 새 브랜치와 worktree, 로컬 작업 기록을 만든다.

```bash
git fetch origin main
mkdir -p ../toonstudio-worktrees
node scripts/agent-workspace.mjs create \
  --task workspace-checks \
  --scope scripts/agent-workspace.mjs \
  --scope scripts/agent-workspace.test.mjs \
  --base origin/main \
  --root "$(cd ../toonstudio-worktrees && pwd)"
```

통합 담당자를 등록할 때는 `--role integrator`를 추가하고, 그 담당자가 실제 수정할 경로를 `--scope`로 지정한다. 공통 기반을 고정하려면 `--base`에 확인한 40자리 커밋 SHA를 사용한다. `--dry-run`을 추가하면 상태 파일·브랜치·worktree를 만들기 전에 계획을 확인할 수 있다. 생성된 경로와 브랜치는 JSON 출력에서 확인하며, 수정·검증·커밋은 해당 worktree에서 수행한다. `create`는 의존성 설치나 AI 작업 실행까지 수행하지 않는다. 생성 도중 오류가 나면 부분적으로 생성된 작업을 자동 삭제하지 않고 `needs-attention`으로 남기므로 출력과 실제 경로를 확인한다.

상태는 Git 공통 디렉터리의 `agent-workspaces/state.json`에 보관한다. 해당 기록과 잠금은 **같은 clone에서 파생한 worktree끼리만** 공유된다. 별도 clone, 다른 컴퓨터, 다른 클라우드 실행 환경에는 분산 잠금이 적용되지 않는다. 작업 등록은 파일 접근 권한 통제도 아니므로, 외부 세션과는 PR 본문의 담당 경로·원격 브랜치·담당자 기록을 함께 확인해야 한다. 시간 경과만으로 다른 작업자의 등록을 강제 해제하지 않는다.

`status`는 남아 있는 잠금의 `host`, `pid`, `startedAt`도 보여 준다. 비정상 종료로 잠금이 남으면 해당 호스트에서 그 프로세스의 실행 여부를 먼저 확인한다. 실행 중이거나 확인할 수 없으면 잠금을 유지한다. 중단이 확인된 경우에만 잠금의 `owner.json`과 빈 `active.lock` 디렉터리를 정리하고 다시 실행한다. 작업 원장·worktree·브랜치는 삭제하지 않는다.

## 5. 검증과 원격 체크포인트

체크포인트는 검증 가능한 작업 단위가 끝날 때마다, 실행 환경을 바꾸기 전, 세션을 종료하기 전에 만든다. 전체 기능이 완성될 때까지 Mac이나 임시 실행 환경에만 보관하지 않는다. 시크릿과 생성물을 제외한 정확한 파일만 검토해 커밋한다.

검증은 [AGENTS.md](../../AGENTS.md)의 변경 종류별 기준을 따른다. 스크립트 변경은 관련 Node 테스트와 `pnpm harness:verify`, 문서 변경은 `pnpm harness:check`와 변경 파일 Secretlint가 필요하다. 환경 제약으로 실행하지 못한 검증은 실패·미실행 사유와 함께 기록한다. 체크포인트 존재는 CI 통과나 배포 완료를 의미하지 않는다.

아래 명령은 동일 Git 공통 디렉터리를 사용하는 저장소 루트에서 실행한다. `--publish`는 clean 상태의 작업 커밋을 일반 push하고, 원격 브랜치 SHA가 로컬 HEAD와 정확히 같은지 확인한다. 기반 SHA부터 HEAD까지 변경한 경로가 등록한 `--scope` 안인지도 확인한다. 자동 add·commit·force push는 수행하지 않는다.

```bash
node scripts/agent-workspace.mjs checkpoint --task workspace-checks --publish
node scripts/agent-workspace.mjs checkpoint --task workspace-checks
```

두 번째 명령은 원격을 읽어 이미 게시된 커밋을 확인하는 경로다. 브랜치가 없거나 SHA가 다르면 성공으로 기록하지 않는다. push가 실패하면 작업본과 커밋을 보존한 채 인증·네트워크 상태를 확인하고 6절을 사용한다.

CLI는 SHA·기반 SHA·브랜치·원격 ref·확인 시각을 자동 보존한다. 실제 검증 명령·종료 코드·남은 작업은 자동 수집하지 않는다. 각 작업의 PR 본문에는 담당 경로, 기반 SHA, 마지막 원격 SHA, 실제 검증 명령과 결과, 미검증 항목, 다음 작업을 기록한다. 오류 로그는 원인 파악에 필요한 부분만 남기고 환경변수 값이나 인증 정보를 포함하지 않는다.

작업 인계 후 등록을 해제할 때도 clean 상태와 원격의 동일 SHA를 확인한다.

```bash
node scripts/agent-workspace.mjs release --task workspace-checks
```

`release`는 작업 등록만 해제하며 worktree나 브랜치를 삭제하지 않는다. 원격 브랜치가 있어야 SHA를 확인할 수 있으므로 **release 성공 → 통합 여부 확인 → 임시 worktree·브랜치 정리** 순서를 따른다.

## 6. GitHub 커넥터를 통한 원격 보존

직접 `git push`가 네트워크·인증 문제로 막혀도 GitHub 커넥터의 읽기·쓰기 권한이 확인돼 있으면 해당 경로를 사용할 수 있다. Mac 도구를 반복 호출해 같은 네트워크 오류를 재현하지 않는다.

1. 저장소, 대상 브랜치의 현재 HEAD, 기반 tree와 수정할 파일을 정확한 SHA로 읽는다.
2. 검토된 파일만 blob으로 만들고, 기존 tree를 기반으로 한 새 tree를 만든다. 관련 없는 파일이나 비밀 환경파일을 포함하지 않는다.
3. 직전에 읽은 커밋을 부모로 하는 커밋을 만든다. 여러 파일 변경은 하나의 tree·commit에 묶는다.
4. 새 작업은 해당 커밋에서 고유 브랜치를 만든다. 기존 브랜치 갱신은 `expected_sha` 일치 검사와 비강제 갱신을 사용한다. 다른 세션이 브랜치를 옮겼으면 최신 HEAD를 다시 읽고 차이를 검토한다.
5. 원격 브랜치를 다시 조회해 최종 SHA와 변경 파일을 확인하고 PR에 검증·미검증 결과를 기록한다.

GitHub API로 새로 생성한 커밋은 로컬 커밋과 내용이 같아도 SHA가 다를 수 있다. 이를 동일 SHA 체크포인트로 위장하지 않는다. 원격 커밋을 fetch해 새 worktree에서 이어가고, 해당 HEAD와 원격 SHA가 일치한 상태에서 다시 체크포인트를 만든다. 커넥터로 소스 저장에 성공했더라도 전체 앱 빌드나 Mac 검증을 실행한 것으로 보고하지 않는다.

## 7. Mac 로컬 Codex에서 이어가기

Mac에서는 Codex의 기본 터미널 실행 기능 또는 공식 Local MCP를 사용한다. 원격 Desktop Commander와 Local MCP 설정은 구별한다. `desktop-commander`라는 이름이 설정에 있다는 사실만으로 stdio 연결이나 실제 호출 성공을 판정하지 않는다.

1. Mac 로컬 Codex에서 저장소와 현재 변경, 기존 worktree를 확인한다. 다른 세션의 staged 변경은 그대로 보존한다.
2. 원격의 마지막 확인 SHA를 fetch하고, 4절 명령으로 별도 worktree를 만든다. 새 환경의 작업 등록은 다시 수행한다.
3. Local MCP가 필요하면 로컬 설정의 실행 방식과 허용 디렉터리를 확인한다. 설치된 공식 서버가 실제로 읽기 전용 호출에 성공한 뒤 사용한다.
4. 기존 검증 명령으로 작업을 이어가고 5절의 원격 체크포인트를 남긴다. 도구 재연결을 위해 비밀키를 채팅·문서·Git에 복사하지 않는다.

Local MCP가 없는 경우 공식 설치 문서를 따른다. 기존 이름이 있으면 덮어쓰지 말고 현재 설정부터 확인한다. 설치·연결 확인과 로컬 AI 클라이언트 재시작은 별도 단계이며, 웹 ChatGPT의 도구 연결이 자동 변경되지는 않는다.

2026-12-09에 별도 설치한 개발 도구 작업본은 Mac의 `$HOME/Documents/Codex/toonstudio-development`에 있다. 해당 경로에서 `node scripts/agent-workspace.mjs status`와 `route`를 실행할 수 있다. 이 작업본은 스크립트 검증용 sparse checkout이므로 앱 전체 빌드 환경으로 간주하지 않는다. 기능 작업자는 새 worktree의 담당 소스가 checkout돼 있는지 확인하고, 필요한 경로와 의존성을 그 작업본에서 준비한다.

## 8. 부트스트랩과 중단 복구

새 실행 환경에서는 원격 저장소를 정상 인증 경로로 clone하거나 기존 clone에서 최신 ref를 가져온다. 그 환경에서 적용이 확인된 커밋의 `AGENTS.md`와 이 문서를 먼저 읽고, `node scripts/agent-workspace.mjs status`가 실행되는지 확인한다. 스크립트가 아직 main에 없다면 9절의 게시 브랜치·커밋을 사용하며 존재하지 않는 기능을 main에 있다고 가정하지 않는다.

직접 clone도 막힌 경우 GitHub 커넥터로 필요한 소스를 동일한 원격 SHA에서 읽어 제한된 검토·검증을 계속할 수 있다. 이때 부분 소스 사본을 완전한 저장소로 보고하지 않는다. 전체 테스트에 필요한 의존성과 패키지 소스가 없으면 검증 가능한 범위와 남은 게이트를 명시하고, 정상 Git 접근이 가능한 환경에 원격 SHA로 인계한다.

| 중단 상황 | 복구 기준 |
| --- | --- |
| Desktop Commander 한도 도달·장치 오프라인 | 마지막 원격 체크포인트부터 클라우드 또는 Mac 로컬 Codex에서 계속 |
| 클라우드 실행 환경 소멸 | 원격 브랜치 SHA를 fetch하고 새 worktree·작업 등록 생성 |
| push 실패 | clean 로컬 커밋 보존, 인증 확인 또는 6절 커넥터 사용 |
| 담당 경로 겹침 | 기존 담당자·PR 확인 후 범위나 실행 순서 조정 |
| 이전 등록이 남음 | worktree·원격 SHA·미커밋 변경을 확인하고 정상 release 사용 |
| 미커밋 변경이 Mac에만 존재 | 접근 가능한 Mac에서 원본 보존·검토·커밋·게시를 먼저 수행; 원격에서 복구됐다고 주장하지 않음 |

병합과 배포는 계속 단일 통합 담당자가 처리한다. 필수 CI를 우회하거나 자동 배포 트리거를 새로 추가하지 않는다. 운영 배포는 [기존 배포 절차](ai-deployment-quickstart.md)의 승인 범위, 정확한 main SHA, 필수 CI, 직전 정상 버전, 배포 후 스모크를 모두 유지한다.

## 9. 적용·검증 기록

2026-12-09 설정 작업에서 확인한 결과다. 게시·병합 이후의 최종 SHA와 CI 결과는 해당 PR에서 확인한다. 체크포인트 도구의 테스트와 전체 앱 검증은 구분한다.

| 항목 | 상태 및 증거 |
| --- | --- |
| 원격 기반 SHA | `04fb210aa5bf0c2bd908f7251a651cc1592802f1`을 GitHub에서 조회하고 격리 작업본 생성 |
| 게시 브랜치 | `chore/development-continuity`; 최종 게시·병합 결과는 PR에 기록 |
| 클라우드 관련 테스트 | `node --test scripts/agent-workspace.test.mjs` 22개 통과, 기존 `agent-harness.test.mjs` 11개 통과 |
| 재개·충돌 경계 | 임시 Git/bare remote에서 원격 SHA 대조, 정상 push, 미커밋 보존, 동시 claim, rename·되돌린 이력·merge·대소문자 경계 검증 |
| Desktop Commander 현재 잔여율 | 2026-12-09 연결 계정 조회에서 `remote_calls_left_pct=97`; 이전 80% 사용 경고와 다른 값이며 계정 플랜·차이 원인은 단정하지 않음 |
| Mac 런타임·인증 | Node `24.22.1`, pnpm `12.18.0`, Codex CLI `0.172.0`; Codex ChatGPT 로그인·GitHub CLI 인증 성공 |
| Local MCP 실제 호출 | 기존 `desktop-commander` stdio 설정을 재사용. 서버 `0.3.5` 초기화, 25개 도구 목록, 저장소 `AGENTS.md` 메타데이터 읽기 성공. 신규 설치·계정 변경 없음 |
| 기존 Mac 작업 보존 | 메인 작업본의 staged 변경과 기존 worktree를 읽기 전용으로 조회; reset·stash·prune·프로세스 종료 없음 |
| 하네스·이름·lockfile | `node scripts/agent-harness.mjs check`, 네이밍 검사, lockfile importer 무결성(21개) 통과 |
| 전체 하네스·Secretlint·Mac 적용 | Mac 전용 작업본에서 `node scripts/agent-harness.mjs verify --base=04fb210aa5bf0c2bd908f7251a651cc1592802f1` 종료 코드 0. 변경 4개 파일의 lint·Secretlint와 기존 하네스 11개 테스트 통과. 프로젝트 pnpm `11.4.0` 의존성을 별도 작업본에 준비했으며 다른 worktree의 node_modules를 연결하지 않음 |
| 운영 배포 | 개발 도구 설정 범위이며 웹·API 운영 배포를 수행하지 않음 |

## 10. 공식 근거

2026-12-09에 확인한 자료다. 플랜·제한이 바뀌면 현재 공식 문서와 계정 조회 결과를 우선한다.

- [Desktop Commander Remote 호출량과 초기화 기준](https://desktopcommander.app/help/account-billing/plans-and-tool-call-limits)
- [Desktop Commander Local MCP와 Remote의 요금·한도 차이](https://desktopcommander.app/pricing/)
- [실행 위치에 따른 Local·Remote 선택과 지원 클라이언트](https://desktopcommander.app/help/getting-started/what-is-desktop-commander)
- [Desktop Commander 공식 저장소의 로컬 클라이언트 설치 절차](https://github.com/wonderwhy-er/DesktopCommanderMCP)
- [Git worktree의 분리·공유 범위와 안전 제약](https://git-scm.com/docs/git-worktree)
- [GitHub Actions 동시 실행 제어](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency)
- [GitHub Actions 사용량·비용](https://docs.github.com/en/billing/concepts/product-billing/github-actions)
- [GitHub Actions 실행 제한](https://docs.github.com/en/actions/reference/limits)
