/** 웹캠 트래킹을 시작하지 못했을 때의 안내(원인과 해결 방법)의 ko/en 사전. `{url}`은 바로 열 수 있는 이 화면의 주소다. */
import { defineStudioVrmTexts } from "./studio-vrm-i18n";

export const { textNow: webcamNotice } = defineStudioVrmTexts("studio.vrmWebcamNotice.", {
  accessFailed: "카메라 권한 접근에 실패했어요.",
  insecure: "보안 접속(HTTPS 또는 localhost) 환경이 아니기 때문에 브라우저가 카메라 권한 팝업을 띄우지 않고 요청을 원천 차단했어요.\n\n"
    + "[해결 방법]\n"
    + "1. 현재 비보안 주소로 접속 중이에요. 브라우저 보안 규정상 웹캠은 HTTPS 또는 localhost에서만 허용돼요.\n"
    + "2. 로컬 개발 시: 주소창에 'http://localhost:5173' (또는 현재 Vite 포트)을 직접 입력해 접속하세요.\n"
    + "3. 운영/배포 환경에서는 반드시 HTTPS 주소({url})로 접속하세요. 운영 도메인은 HTTPS로 제공되어야 해요.\n"
    + "4. 외부 IP(예: http://192.168.x.x:xxxx)로 직접 접속 중이라면, 도메인 또는 localhost를 사용하거나 ngrok/cloudflare tunnel 같은 HTTPS 터널을 이용하세요.",
  denied: "카메라 사용 권한이 거부되었거나 즉시 차단됐어요. (브라우저가 동의 팝업을 띄우지 않는 상태)\n\n"
    + "[원인 및 해결 방법]\n"
    + "1. 브라우저 주소창 왼쪽 '자물쇠' 아이콘 클릭 → '카메라'가 '허용'인지 확인 (이 사이트 origin에서 별도로 설정해야 함: localhost vs https://www.toonstudio.cloud 별개).\n"
    + "2. macOS: 시스템 설정 → 개인정보 보호 및 보안 → 카메라 에서 사용 중인 브라우저 스위치를 켜기. (브라우저 권한과 별도의 시스템 권한임)\n"
    + "3. 위 설정 변경 후: 브라우저 완전 종료 → 재실행 → F5 후 다시 '트래킹 시작' 클릭.\n"
    + "4. 여전히 안 되면 '{url}' 로 직접 접속했는지, 다른 앱이 카메라 점유 중인지 확인.",
  insecureCall: "보안 접속 환경(HTTPS 또는 localhost)이 아니어서 브라우저가 카메라 접근 요청을 원천 차단했어요.\n\n"
    + "[해결 방법]\n"
    + "현재 주소가 비보안(HTTP IP 등)이에요. 로컬 개발은 'http://localhost:5173' (또는 dev server), 운영 환경은 HTTPS 주소({url})로 직접 접속해 주세요.",
  notFound: "연결된 카메라(웹캠) 장치를 찾을 수 없어요. 카메라가 컴퓨터에 올바르게 연결되어 있고 전원이 켜져 있는지 확인해 주세요.",
  busy: "카메라 장치를 사용할 수 없어요. 이미 다른 앱(Zoom, Discord, FaceTime, Skype, 또는 다른 브라우저 탭)에서 카메라를 사용 중일 가능성이 높아요. 카메라를 점유 중인 다른 프로그램을 완전히 종료하고 다시 시도해 주세요.",
  policy: "보안 정책(Feature Policy 또는 Sandbox) 제한이나 비보안 컨텍스트 문제로 인해 카메라에 접근할 수 없어요. '{url}' 주소로 직접 접속했는지 확인해 주세요.",
  other: "카메라 접근 오류 ({name}): {detail}\n\n브라우저 주소창의 자물쇠 설정과 macOS 시스템 보안 설정에서 카메라 권한이 켜져 있는지 다시 한번 확인해 주세요.",
  engineFailed: "얼굴 및 전신 동작 인식 엔진을 준비하지 못했어요. 네트워크를 확인한 뒤 다시 시도하고, 계속되면 페이지를 새로고침해 주세요.",
  previewUnopened: "카메라 미리보기를 열지 못했어요. 트래킹을 다시 시작해 주세요.",
  previewUnplayed: "카메라 미리보기를 재생하지 못했어요. 트래킹을 다시 시작해 주세요.",
  startFailed: "카메라 권한 접근에 실패했거나 트래킹 로드 오류가 발생했어요.",
}, {
  accessFailed: "The camera could not be accessed.",
  insecure: "The browser blocked the camera request without asking for permission because this is not a secure connection (HTTPS or localhost).\n\n"
    + "[How to fix it]\n"
    + "1. You are connected through an insecure address. Browsers allow the webcam only on HTTPS or localhost.\n"
    + "2. During local development, type 'http://localhost:5173' (or the current Vite port) into the address bar.\n"
    + "3. In production, always use the HTTPS address ({url}). The production domain must be served over HTTPS.\n"
    + "4. If you connect directly to an IP address (such as http://192.168.x.x:xxxx), use a domain or localhost instead, or an HTTPS tunnel such as ngrok or cloudflare tunnel.",
  denied: "The camera permission was denied or blocked right away. (The browser is not asking for permission.)\n\n"
    + "[Causes and fixes]\n"
    + "1. Click the lock icon on the left of the address bar and check that Camera is set to Allow. (Each site origin has its own setting: localhost and https://www.toonstudio.cloud are separate.)\n"
    + "2. macOS: in System Settings → Privacy & Security → Camera, turn on the switch for your browser. (This is a system permission, separate from the browser’s.)\n"
    + "3. After changing these settings, quit the browser completely, open it again, and press F5. Then click Start tracking again.\n"
    + "4. If it still does not work, check that you opened '{url}' directly and that no other app is using the camera.",
  insecureCall: "The browser blocked the camera request because this is not a secure connection (HTTPS or localhost).\n\n"
    + "[How to fix it]\n"
    + "The current address is insecure (an HTTP IP address, for example). Open 'http://localhost:5173' (or the dev server) for local development, or the HTTPS address ({url}) in production.",
  notFound: "No camera (webcam) was found. Check that the camera is properly connected to the computer and turned on.",
  busy: "The camera cannot be used. Another app (Zoom, Discord, FaceTime, Skype, or another browser tab) is probably using it. Quit that app completely and try again.",
  policy: "The camera cannot be accessed because of a security policy (Feature Policy or sandbox) or an insecure context. Check that you opened '{url}' directly.",
  other: "Camera access error ({name}): {detail}\n\nCheck once more that the camera is allowed in the lock settings of the address bar and in the macOS system security settings.",
  engineFailed: "The face and body tracking engine could not be prepared. Check the network and try again. If it keeps happening, refresh the page.",
  previewUnopened: "The camera preview could not be opened. Start tracking again.",
  previewUnplayed: "The camera preview could not be played. Start tracking again.",
  startFailed: "The camera could not be accessed, or tracking failed to load.",
});
