#!/usr/bin/env sh
# 푸시 검사는 빠른 구조·린트·시크릿 검사를 선행하고, 문서 전용 푸시는 전체 typecheck를 안전하게 생략한다.
set -e
cd "$(dirname "$0")/.."
# git push 훅(특히 linked worktree)이 주입한 GIT_DIR 등이 하위 git 작업·임시 저장소 테스트를 오염시키지 않게 해제한다.
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_COMMON_DIR GIT_OBJECT_DIRECTORY GIT_ALTERNATE_OBJECT_DIRECTORIES GIT_PREFIX

node --test scripts/agent-harness.test.mjs scripts/check-security-regressions.test.mjs scripts/verify-ui-ux-contracts.test.mjs scripts/run-changed-unit-tests.test.mjs
node scripts/verify-pnpm-lockfile.mjs
node scripts/check-security-regressions.mjs --all

BASE="${PRE_PUSH_BASE:-origin/main}"
git rev-parse --verify --quiet "$BASE" >/dev/null || BASE=""

# 동시 Node 피크 RSS 폭증을 막기 위해 구조·린트·시크릿 빠른 검사를 순차 실행한다.
pnpm run validate:architecture

if [ -n "$BASE" ]; then
  node scripts/lint-changed.mjs "--base=$BASE"
  node scripts/secretlint-files.mjs "--base=$BASE"
else
  node scripts/lint-changed.mjs
  pnpm run quality:secrets
fi

skip_typecheck=0
if [ -n "$BASE" ]; then
  CHANGED_FILES="$(git diff --name-only "$BASE...HEAD" || true)"
  if [ -n "$CHANGED_FILES" ]; then
    skip_typecheck=1
    while IFS= read -r changed_path; do
      [ -n "$changed_path" ] || continue
      case "$changed_path" in
        *.mts) skip_typecheck=0; break ;;
        *.md|*.mdc|.gitmessage.ko|docs/*) ;;
        *) skip_typecheck=0; break ;;
      esac
    done <<EOF
$CHANGED_FILES
EOF
  fi
fi

if [ "$skip_typecheck" -eq 1 ]; then
  echo "문서 전용 푸시로 전체 typecheck를 생략합니다."
elif [ -n "$TOONSTUDIO_TYPECHECK_HEAP_MB" ]; then
  # 명시 힙은 typecheck의 기존 연결 확인 → 전체 Web → 전체 API 순서에 그대로 전달한다.
  node scripts/verify-workspace-package-links.mjs
  TOONSTUDIO_TYPECHECK_AUTO_TUNE=0 pnpm run typecheck:web --heap-mb "$TOONSTUDIO_TYPECHECK_HEAP_MB" --worker-concurrency 1
  pnpm --filter @webtoon-nest/api run typecheck
elif [ "${TOONSTUDIO_PRE_PUSH_FULL_TYPECHECK:-0}" = "1" ] || [ -z "$BASE" ]; then
  TOONSTUDIO_TYPECHECK_AUTO_TUNE=1 NODE_OPTIONS='--max-old-space-size=12288' pnpm run typecheck
else
  # 기본 로컬 푸시는 변경 범위(--changed-only, 워커 힙 <=3GB)로 검사하고 전역 설정 변경 시에만 전체 샤드로 폴백한다.
  node scripts/verify-workspace-package-links.mjs
  TOONSTUDIO_TYPECHECK_AUTO_TUNE=1 NODE_OPTIONS='--max-old-space-size=12288' node scripts/typecheck-shards.mjs --changed-only "--base=$BASE"
  need_api_typecheck=1
  if [ -n "$CHANGED_FILES" ]; then
    need_api_typecheck=0
    while IFS= read -r changed_path; do
      [ -n "$changed_path" ] || continue
      case "$changed_path" in
        apps/web/*|apps/admin-web/*|apps/brush-lab/*|apps/desktop/*|e2e/*|docs/*|*.md|*.mdc|.gitmessage.ko|.github/*) ;;
        crates/*.[jJtT][sS]|crates/*.[jJtT][sS][xX]|crates/*.[mMcC][jJtT][sS]|crates/*.[mMcC][jJtT][sS][xX]|crates/*.[jJ][sS][oO][nN]|crates/*.[jJ][sS][oO][nN][cC]) need_api_typecheck=1; break ;;
        crates/*|deploy/core-api/Dockerfile|deploy/core-api/entrypoint.sh) ;;
        *) need_api_typecheck=1; break ;;
      esac
    done <<EOF
$CHANGED_FILES
EOF
  fi
  if [ "$need_api_typecheck" -eq 1 ]; then
    pnpm --filter @webtoon-nest/api run typecheck
  else
    echo "API 영향 경로 변경이 없어 @webtoon-nest/api 타입 검사를 생략합니다."
  fi
fi

if [ -n "$BASE" ]; then
  node scripts/run-changed-unit-tests.mjs "--base=$BASE"
  if git diff --name-only "$BASE...HEAD" -- package.json pnpm-lock.yaml packages/studio-hokusai-wasm \
    | grep -q .; then
    pnpm run audit:security
    pnpm run audit:licenses
  fi
else
  node scripts/run-changed-unit-tests.mjs
fi
