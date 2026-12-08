#!/usr/bin/env sh
# 푸시 검사는 빠른 구조·린트·시크릿 검사를 선행하고, 문서 전용 푸시는 전체 typecheck를 안전하게 생략한다.
set -e
cd "$(dirname "$0")/.."

node --test scripts/agent-harness.test.mjs scripts/verify-ui-ux-v2-contracts.test.mjs scripts/run-changed-unit-tests.test.mjs
node scripts/verify-pnpm-lockfile.mjs

BASE="${PRE_PUSH_BASE:-origin/main}"
git rev-parse --verify --quiet "$BASE" >/dev/null || BASE=""

# 빠른 검사 결과가 모두 도착한 뒤에만 전체 타입 검사를 시작한다.
pnpm run validate:architecture &
PID_ARCH=$!

if [ -n "$BASE" ]; then
  node scripts/lint-changed.mjs "--base=$BASE" &
  PID_LINT=$!
  node scripts/secretlint-files.mjs "--base=$BASE" &
  PID_SECRET=$!
else
  node scripts/lint-changed.mjs &
  PID_LINT=$!
  pnpm run quality:secrets &
  PID_SECRET=$!
fi

quick_status=0
for check_pid in "$PID_ARCH" "$PID_LINT" "$PID_SECRET"; do
  wait "$check_pid" || quick_status=$?
done
[ "$quick_status" -eq 0 ] || exit "$quick_status"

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
else
  TOONSTUDIO_TYPECHECK_AUTO_TUNE=1 NODE_OPTIONS='--max-old-space-size=16384' pnpm run typecheck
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
