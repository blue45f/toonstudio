const { studioUrl: launchUrl, missingConnection } = window.toonStudioMobileConnection;
const title = document.querySelector("#title");
const statusMessage = document.querySelector("#status");
const skeleton = document.querySelector("[data-mobile-skeleton]");
const recovery = document.querySelector("#recovery");
const retryButton = document.querySelector("#retry");
let connectionTimeout;

function showLaunchFailure(message) {
  window.clearTimeout(connectionTimeout);
  title.textContent = "스튜디오를 열 수 없어요";
  statusMessage.textContent = message;
  skeleton.hidden = true;
  recovery.hidden = !launchUrl;
  retryButton.removeAttribute("aria-disabled");
}

function isConnecting() {
  return retryButton.getAttribute("aria-disabled") === "true";
}

function openStudio() {
  if (isConnecting()) return;

  retryButton.setAttribute("aria-disabled", "true");
  title.textContent = "스튜디오 연결 중";
  statusMessage.textContent = "이 앱에 설정된 주소를 열고 있어요.";
  connectionTimeout = window.setTimeout(() => {
    showLaunchFailure("연결이 완료되지 않았어요. 네트워크를 확인해 주세요.");
  }, 4000);
  try {
    window.location.replace(launchUrl);
  } catch {
    showLaunchFailure("연결을 시작하지 못했어요. 네트워크를 확인해 주세요.");
  }
}

if (launchUrl) {
  retryButton.addEventListener("click", openStudio);
  window.addEventListener("offline", () => showLaunchFailure("네트워크 연결이 끊겼어요. 연결을 확인해 주세요."));
  window.addEventListener("online", () => {
    if (!isConnecting()) {
      statusMessage.textContent = "네트워크 연결이 감지됐어요. 스튜디오에 다시 연결해 보세요.";
    }
  });
  openStudio();
} else {
  showLaunchFailure(missingConnection);
}
