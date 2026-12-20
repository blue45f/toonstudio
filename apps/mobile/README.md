# ToonStudio Mobile

`apps/mobile`은 ToonStudio의 Capacitor Android/iOS wrapper를 소유한다. 검토된 Web origin을 로드하며
native project, launch/offline shell, icon·splash source, Capacitor 설정과 권한 검사를 한 workspace에 둔다.

## 명령

```sh
pnpm --filter @toonstudio/mobile typecheck
pnpm --filter @toonstudio/mobile verify:native-media
pnpm --filter @toonstudio/mobile verify:store-release
pnpm --filter @toonstudio/mobile test:shell
pnpm --filter @toonstudio/mobile sync
pnpm --filter @toonstudio/mobile doctor
pnpm --filter @toonstudio/mobile android:build
pnpm --filter @toonstudio/mobile android:build:release
pnpm --filter @toonstudio/mobile ios:prepare
```

## Capacitor 9 빌드 환경

- Node.js 24 이상, iOS 16 이상 및 Xcode 27 이상을 사용한다. iOS Swift 패키지는
  `cap sync ios`가 설치된 Capacitor npm 패키지로 연결하므로 Xcode 빌드 전에 실행한다.
- Android 8 이상(API 26), Android SDK 37, JDK 21 이상이 필요하다. Gradle은 체크인된
  검증 체크섬이 있는 래퍼를 사용한다. 이전 버전이 지원하던 iOS 15 및 Android API 24–25는
  이 버전부터 대상에서 제외한다.
- [Capacitor 9 변경 안내](https://capacitorjs.com/docs/updating/9-0)

빌드·sync는 운영 배포가 아니다. Store signing, release upload, 운영 origin과 native permission 변경은
별도 검토가 필요하다.

## 스테이징 연결

기본 패키징은 운영 스튜디오 주소를 씁니다. 스테이징 또는 로컬 검증용 패키지를 만들 때
`TOONSTUDIO_MOBILE_SERVER_URL`에 신뢰할 수 있는 HTTPS 주소를 지정하고 `cap sync`를 다시 실행합니다.
로컬에서는 기기나 에뮬레이터에서 해석되는 호스트와 신뢰할 수 있는 인증서가 필요합니다.
앱의 예약 주소인 `https://localhost`를 그대로 사용할 수 없습니다. 인증 정보, 쿼리, URL 조각은 넣지 않습니다.

시작 및 오프라인 페이지는 Capacitor와 같은 번들 주소로 연결합니다. 스테이징 설정은 스토어
제출 환경에 전달하지 않습니다. 연결 주소가 잘못됐거나 누락된 경우에는 운영 주소로 자동 이동하지 않습니다.

## 스토어 출시

출시 준비 검사는 `pnpm --filter @toonstudio/mobile run verify:store-release`
(루트: `pnpm run verify:mobile-store-release`)로 실행한다. 매니페스트·아이콘·
스플래시, 딥링크 선언, 출시 서명 설정, 버전 일치, 릴리스 노트, 개인정보·약관
연결을 검사하고, 스토어 콘솔에서만 할 수 있는 일은 수동 확인 목록으로 출력한다.

- **버전 기준:** `package.json` 버전이 기준이다. Android `versionName`,
  iOS `MARKETING_VERSION`을 같게 맞추고, 새 빌드마다 Android `versionCode`와
  iOS 빌드 번호를 1씩 올린다. 릴리스 노트는 `release-notes.json`에 적는다.
- **Android 출시 서명:** `android/app/keystore.properties.example`을 복사해
  `android/app/keystore.properties`를 만들고 출시 키스토어를 둔다.
  키스토어 파일과 `keystore.properties`는 절대 커밋하지 않는다.
  `pnpm --filter @toonstudio/mobile run android:build:release`로 서명된
  출시 빌드를 만든다. 키스토어가 없으면 디버그 서명으로 빌드되며 스토어에
  제출할 수 없다는 경고가 나온다.
- **스플래시 원본:** `resources/splash.png`·`splash-dark.png`(2732x2732)는
  `python3 scripts/generate-splash-source.py`로 `resources/icon.png`에서
  다시 만들 수 있다. `pnpm mobile:assets`는 원본 생성부터 실행한다.
- **실제 스토어 제출**(개발자 계정 등록, 심사 제출, 스크린샷 업로드)은
  사람이 직접 해야 한다. 제출 전에 전체 웹 타입검사와 실제 기기 확인이
  필요하다.

## 소유권

```text
android/             Android native project
ios/                 iOS native project
shell/               최소 launch·offline Web shell
resources/           icon·splash 원본
capacitor.config.ts  mobile runtime과 origin 정책
scripts/             mobile 전용 검증
```
