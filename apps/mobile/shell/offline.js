const { studioUrl: retryUrl, missingConnection } = window.toonStudioMobileConnection;
const retryButton = document.querySelector("#retry");
const statusMessage = document.querySelector("#status");
let retryTimeout;

function finishRetry(message) {
  window.clearTimeout(retryTimeout);
  retryButton.removeAttribute("aria-disabled");
  statusMessage.textContent = message;
}

if (!retryUrl) {
  statusMessage.textContent = missingConnection;
} else {
  statusMessage.textContent = navigator.onLine === false
    ? "네트워크 연결이 감지되지 않아요. 연결을 확인해 주세요."
    : "스튜디오 응답을 확인하지 못했어요. 잠시 후 다시 연결해 보세요.";
  document.querySelector("#open-studio").setAttribute("href", retryUrl);
  document.querySelector("#actions").hidden = false;
  retryButton.addEventListener("click", () => {
    if (retryButton.getAttribute("aria-disabled") === "true") return;

    retryButton.setAttribute("aria-disabled", "true");
    statusMessage.textContent = "툰스튜디오에 다시 연결하는 중…";
    retryTimeout = window.setTimeout(() => finishRetry("아직 연결되지 않았어요. 다시 시도할 수 있어요."), 4000);
    try {
      window.location.replace(retryUrl);
    } catch {
      finishRetry("연결을 시작하지 못했어요. 다시 시도할 수 있어요.");
    }
  });

  window.addEventListener("online", () => {
    if (retryButton.getAttribute("aria-disabled") !== "true") {
      statusMessage.textContent = "네트워크 연결이 감지됐어요. 스튜디오에 다시 연결해 보세요.";
    }
  });
  window.addEventListener("offline", () => finishRetry("네트워크 연결이 끊겼어요."));
}
