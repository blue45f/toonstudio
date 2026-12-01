# 데스크톱 앱 작업 규칙

이 디렉터리에서는 루트 `AGENTS.md`와 이 규칙을 함께 적용한다.

- Web 전용 API와 브라우저 전용 전역을 데스크톱 런타임에 직접 가정하지 않는다.
- 렌더러에는 Node API를 직접 주지 않고 contextBridge + ipcRenderer로만 연결한다.
- 플랫폼별 분기는 공통 계약과 분리하고 Windows/macOS의 실패 동작을 각각 검증한다.
- 서명·공증·Steam 키 같은 비밀값은 번들, 로그, 로컬 저장소, 커밋에 절대 남기지 않는다.
  서명은 환경 변수와 별도 단계로만 다룬다.
- 설치 프로그램 실제 빌드·서명·공증은 macOS/Windows에서만 되며, VM에서는
  설정·스크립트·패키징 메타까지만 검증한다. Mac에서 해야 할 일은
  `docs/operations/toonstudio-desktop-installer-steam.md`에 적는다.
- 최소 검증은 `pnpm harness:verify`와 `pnpm --filter @toonstudio/desktop run typecheck`,
  `pnpm --filter @toonstudio/desktop run test`다.
- 데스크톱 출시 준비 변경은 `pnpm run verify:desktop-release`를 실행한다.
