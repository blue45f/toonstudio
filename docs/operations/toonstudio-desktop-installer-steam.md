# 데스크톱 설치 프로그램·Steam 배포 운영 문서

2026-12-01 작성. **상태: current(현재 운영 절차).** 데스크톱 설치 프로그램
빌드·서명·공증, 자동 업데이트 피드 게시, Steam 제출까지의 운영 절차를 적는다.
코드 위치는 `apps/desktop/`이다.

## 현재 상태

- **있는 것:** Electron 데스크톱 셸(`apps/desktop/src/`), 설치 프로그램 설정
  (`electron-builder.yml`: Windows NSIS·휴대용, macOS DMG·zip), 자동 업데이트
  판정 로직과 피드 생성기, Steam 스토어 페이지 초안·캡슐 9종·SteamPipe 템플릿,
  출시 준비 검사(`pnpm run verify:desktop-release`).
- **없는 것:** 실제 설치 프로그램 빌드 결과물, 서명·공증, 자동 업데이트 피드
  게시, Steamworks SDK 연동, 스토어 스크린샷, Steam 앱·가격.

## 설치 프로그램 빌드

```sh
# Windows (Windows에서만)
pnpm --filter @toonstudio/desktop run installer:win
# macOS (Mac에서만)
pnpm --filter @toonstudio/desktop run installer:mac
# 현재 OS용 디렉터리 빌드(서명 없이 묶기만 한다)
pnpm --filter @toonstudio/desktop run installer:dir
```

결과물은 `apps/desktop/dist-installer/`에 생긴다. VM(Linux)에서는 설치
프로그램을 만들 수 없으니 설정·스크립트·패키징 메타까지만 검증한다.
CI(`.github/workflows/desktop-installer.yml`)는 PR에서 검증만 하고,
`desktop-v*` 태그나 수동 실행 때 macOS·Windows 러너에서 설치 프로그램을 만든다.

## 서명·공증 (비밀값은 코드에 두지 않는다)

| 항목 | 방법 |
| --- | --- |
| Windows 코드 서명 | `CSC_LINK`(인증서 파일 경로 또는 base64)·`CSC_KEY_PASSWORD` 환경 변수 |
| macOS 서명 | 키체인에 있는 Developer ID Application 인증서를 자동 탐색 |
| macOS 공증 | 빌드 뒤 아래 명령으로 별도 수행 |

```sh
# DMG 공증·스테이플 (Apple ID·앱 전용 비밀번호·팀 ID 필요)
xcrun notarytool submit "apps/desktop/dist-installer/툰스튜디오-0.1.0.dmg" \
  --apple-id "$APPLE_ID" --password "$APPLE_APP_SPECIFIC_PASSWORD" \
  --team-id "$APPLE_TEAM_ID" --wait
xcrun stapler staple "apps/desktop/dist-installer/툰스튜디오-0.1.0.dmg"
```

CI에서 쓰는 시크릿 이름: `TOONSTUDIO_APPLE_CERTIFICATE_BASE64`,
`TOONSTUDIO_APPLE_CERTIFICATE_PASSWORD`, `TOONSTUDIO_APPLE_SIGNING_IDENTITY`,
`TOONSTUDIO_APPLE_ID`, `TOONSTUDIO_APPLE_APP_SPECIFIC_PASSWORD`,
`TOONSTUDIO_APPLE_TEAM_ID`, `TOONSTUDIO_WINDOWS_CERTIFICATE_BASE64`,
`TOONSTUDIO_WINDOWS_CERTIFICATE_PASSWORD`. 시크릿이 없으면 서명 없는
빌드만 되고, 태그 빌드(`require_signed=true`)는 서명 단계에서 실패한다.

## 자동 업데이트 피드 게시

설치된 앱은 시작 10초 뒤 `https://www.toonstudio.cloud/desktop/updates/`에서
피드를 확인한다. 피드 게시 순서:

```sh
# 1. 설치 프로그램이 있는 디렉터리에서 피드 생성
node scripts/generate-desktop-update-manifest.mjs \
  --release-dir apps/desktop/dist-installer \
  --version 0.1.0 \
  --output-dir qa-results/desktop-updates

# 2. 생성된 latest.yml·latest-mac.yml·latest.json을 웹 공개 경로로 복사
cp qa-results/desktop-updates/* apps/web/public/desktop/updates/

# 3. 웹 배포 (피드는 정적 웹 배포와 함께 게시된다)
pnpm run deploy:web
```

피드에는 Windows `.exe`(NSIS)와 macOS `.zip`만 들어간다. `.dmg`는
업데이터가 쓰지 않으므로 피드에 넣지 않는다. 새 버전이 있으면 앱이 받고,
사용자가 "지금 설치"를 고르면 다시 시작해 설치한다.

## Steam 제출 절차

1. **Steamworks 앱 생성:** Steamworks 파트너 페이지에서 앱을 만들고 App ID를
   받는다. `apps/desktop/steam/app-build.template.vdf`의 `__STEAM_APP_ID__`와
   `__STEAM_DEPOT_ID__`를 받은 값으로 바꾼다(템플릿 파일 자체는 자리 표시자
   상태로 둔다).
2. **스토어 페이지 채우기:** `apps/desktop/steam/steam-store-page.json`의 초안을
   Steamworks 스토어 페이지에 옮긴다. 캡슐 이미지 9종은
   `apps/desktop/steam/assets/`에 있다(로고만 담은 초안 — 정식 아트로 교체).
3. **스크린샷:** 실행 중인 데스크톱 앱에서 1920x1080 이상 스크린샷을 5장 이상
   캡처한다. 제품 투어·스튜디오 화면이 잘 보이는 장면을 고른다.
4. **가격 결정:** 사업자등록과 요금제 확정 뒤에 정한다. 웹 요금제(개인
   9,900원/월, 팀 5석 29,000원/월, 팀 15석 79,000원/월, 제작사 990,000원/월,
   부가세 별도, 과금 2027년 6월부터)와 Steam 판매 방식을 함께 정한다.
5. **Steamworks SDK 연동:** SDK를 파트너 페이지에서 받아 greenworks 동적 로딩으로
   연결한다. 개발 중에는 `steam_appid.txt`로 App ID를 주입한다(커밋 금지).
   연동 뒤 `apps/desktop/src/steam/steamworks.ts`의 `SteamworksClient`를
   greenworks 구현으로 바꾸고, 스토어 페이지 JSON의 Steamworks 상태를 바꾼다.
6. **빌드 업로드:** SteamPipe(`steamcmd`)로 VDF 템플릿을 채워 빌드를 올린다.
   Windows·macOS 디포를 각각 올린다.
7. **검토 요청:** 스토어 페이지 검토 요청은 출시 희망일 7영업일 전에 낸다.
   심사는 사람이 직접 해야 한다.

## Mac 병합 전 체크리스트

1. 전체 웹 타입검사 실행 (VM OOM으로 미실행).
2. Mac에서 `pnpm --filter @toonstudio/desktop run installer:mac` 실행 —
   DMG·zip이 만들어지는지, 서명 없이 열리는지 확인.
3. Windows에서 `installer:win` 실행 — NSIS 설치·휴대용 실행 확인.
4. 설치한 앱에서 자동 업데이트 피드 확인(피드 게시 뒤).
5. `pnpm run verify:desktop-release` 통과 확인.
6. Steam 스크린샷 5장 캡처(데스크톱 앱 실행 화면).
