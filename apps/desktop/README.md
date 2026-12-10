# 툰스튜디오 데스크톱 앱

운영 웹 앱(https://www.toonstudio.cloud)을 감싼 Electron 데스크톱 셸이다.
Windows·macOS 설치 프로그램을 만들고, Steam 배포를 준비하고, 설치된 앱이
스스로 업데이트를 확인하게 한다. 모바일 Capacitor 셸(`apps/mobile`)과 같은
"웹을 네이티브 셸에 담는" 방식이다.

## 구성

- `src/main.ts` — 메인 프로세스: 창, 딥링크(`toonstudio://`), 자동 업데이트,
  오프라인 안내 페이지.
- `src/preload.cts` — sandbox 창에서 `preload.cjs`로 실행되며 렌더러에 최소 API(`window.toonstudioDesktop`)를 노출한다.
- `src/config.ts` — 앱 식별자·URL·창 크기 등 순수 설정.
- `src/update/check-update.ts` — 업데이트 피드 검증·버전 비교 순수 로직.
- `assets/offline.html` — 오프라인일 때 보여주는 안내 페이지.
- `assets/icon.ico`·`assets/icon.icns` — 설치 프로그램 아이콘.
  `scripts/generate-desktop-icons.py`로 다시 만들 수 있다.
- `electron-builder.yml` — 설치 프로그램 설정(NSIS·휴대용·DMG·zip).
- `steam/` — Steam 스토어 페이지 자료와 배포 템플릿.

## 명령

```sh
pnpm --filter @toonstudio/desktop run typecheck  # 타입검사
pnpm --filter @toonstudio/desktop run test       # 단위 테스트
pnpm --filter @toonstudio/desktop run build      # dist 빌드
pnpm --filter @toonstudio/desktop run installer:win  # Windows 설치 프로그램 (Windows에서만)
pnpm --filter @toonstudio/desktop run installer:mac  # macOS 설치 프로그램 (macOS에서만)
pnpm run verify:desktop-release                  # 데스크톱 출시 준비 파일 검사
```

## 서명·공증 (비밀값은 코드에 두지 않는다)

- Windows 코드 서명: `CSC_LINK`(인증서 파일 경로)·`CSC_KEY_PASSWORD` 환경 변수.
- macOS 서명: 키체인에 있는 Developer ID Application 인증서를 자동 탐색한다.
- macOS 공증: 빌드 뒤 `xcrun notarytool submit`으로 별도 수행한다.
  자세한 단계는 `docs/operations/toonstudio-desktop-installer-steam.md`를 본다.

## 자동 업데이트

설치된 앱은 시작 10초 뒤 `https://www.toonstudio.cloud/desktop/updates/`에서
피드를 확인한다(electron-updater generic provider). 새 버전이 있으면 받고,
"지금 설치"를 고르면 다시 시작해 설치한다. 피드는
`scripts/generate-desktop-update-manifest.mjs`로 만든다.

## Steam

스토어 페이지 문안·시스템 요구사항·캡슐 이미지는 `steam/`에 있다.
실제 Steam 제출(앱 생성, App ID, 가격, 심사 제출)은 사람이 직접 해야 한다.
자세한 단계는 `docs/operations/toonstudio-desktop-installer-steam.md`를 본다.

## 버전

데스크톱 버전은 루트·모바일과 같은 0.1.0을 쓴다. 버전을 올릴 때는
루트 `package.json`·`apps/mobile/package.json`·`apps/desktop/package.json`·
`apps/mobile/release-notes.json`을 함께 올리고, 데스크톱 릴리스 노트는
`steam/steam-store-page.json`의 릴리스 항목과 맞춘다.
