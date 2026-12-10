# 데스크톱 창 투명도

- 상태: current — 기능 브랜치 구현, 운영 배포·네이티브 OS 실측 전
- 확인일: 2026-12-09

Windows/macOS 데스크톱 셸에서 `보기 → 창 투명도` 메뉴 또는 배경 편집 패널의 슬라이더로 실제 앱 창을 20–100% 불투명도로 바꾼다. 웹 브라우저에서는 이 패널이 나타나지 않는다. 배경 편집을 닫거나 새 페이지로 이동하거나 렌더러가 종료되면 창을 100%로 복원한다.

`Ctrl/⌘ + Alt/⌥ + 0`은 앱에 초점이 없어도 100%로 복원하는 전역 단축키다. OS에서 이 단축키 등록을 거부하면 보기 메뉴의 복원 항목을 사용할 수 있다. 20% 하한을 두며 완전히 보이지 않는 창 상태를 만들지 않는다. 작업 파일이나 렌더링한 이미지의 알파는 이 설정에 영향을 받지 않는다.

## 호출 경계

preload의 `contextBridge`는 조회·변경·변경 알림만 제공한다. main은 호출자의 WebContents와 mainFrame이 현재 앱 주 창과 같은 객체인지, 프레임 URL origin이 설정된 앱 URL과 일치하는지 확인한다. iframe, 다른 창, 외부 사이트, 숫자가 아닌 값, 유한하지 않은 값, 범위를 벗어난 값은 네이티브 호출 전에 거부한다.

플랫폼 분기는 main에서 판단한다. Linux에서는 지원 불가를 반환하고 opacity 네이티브 메서드를 호출하지 않는다. macOS/Windows 분기와 거부 경계는 포트 단위 테스트로 검사한다. 실제 OS 합성 결과, 전역 단축키 충돌, 창 재생성, 서명된 설치 프로그램은 각 OS에서 별도 실측해야 한다.

공식 API 근거: [Electron BrowserWindow](https://www.electronjs.org/docs/latest/api/browser-window), [Electron globalShortcut](https://www.electronjs.org/docs/latest/api/global-shortcut).

## 검증 명령

저장소 루트에서 `pnpm --filter @toonstudio/desktop run typecheck`와 `pnpm --filter @toonstudio/desktop run test`를 실행한다. 웹 패널은 `StudioBg3dDesktopWindowOpacity.test.tsx`에서 지원 여부, 네이티브 호출, 복원 알림, 실패 안내와 닫기 복원을 확인한다. 코드 테스트 통과는 OS 창 합성 검증을 대체하지 않는다.
