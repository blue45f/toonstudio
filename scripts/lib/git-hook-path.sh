# Git이 실행하는 ToonStudio 훅에 공통 도구 경로를 적용한다.
if ! command -v pnpm >/dev/null 2>&1 || ! command -v node >/dev/null 2>&1; then
  REAL_HOME="$HOME"
  case "$REAL_HOME" in
    *"/.gemini/"*)
      REAL_HOME="$(dscl . -read /Users/"$(id -un)" NFSHomeDirectory 2>/dev/null | awk '{print $2}')"
      [ -z "$REAL_HOME" ] && REAL_HOME="/Users/$(id -un)"
      ;;
  esac
  if [ -d "$REAL_HOME/.nvm/versions/node" ]; then
    for _d in $(ls -d "$REAL_HOME/.nvm/versions/node"/*/bin 2>/dev/null | sort -V); do
      PATH="$_d:$PATH"
    done
  fi
  PATH="$REAL_HOME/Library/pnpm:$REAL_HOME/.local/share/pnpm:/opt/homebrew/bin:/usr/local/bin:$PATH"
  export PATH
  if ! command -v pnpm >/dev/null 2>&1 && command -v corepack >/dev/null 2>&1; then
    corepack enable pnpm >/dev/null 2>&1 || true
  fi
fi

if ! command -v pnpm >/dev/null 2>&1; then
  echo "Git 훅: pnpm 을 찾지 못했습니다. corepack(또는 nvm)으로 pnpm 을 설치하거나," >&2
  echo "          GUI 클라이언트라면 ~/.config/husky/init.sh 에 PATH 를 설정하세요." >&2
  exit 127
fi

if ! command -v node >/dev/null 2>&1; then
  echo "Git 훅: Node.js를 찾지 못했습니다. GUI 실행 환경의 PATH를 확인하세요." >&2
  exit 127
fi
