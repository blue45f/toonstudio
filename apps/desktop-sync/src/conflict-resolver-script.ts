export const CONFLICT_RESOLVER_SCRIPT = `
function readCapabilityFragment() {
  const token = new URLSearchParams(location.hash.slice(1)).get("token") || "";
  if (location.hash) history.replaceState(null, "", location.pathname);
  return token;
}

let token = readCapabilityFragment();

const root = document.querySelector("#conflicts");
const statusNode = document.querySelector("#status");
const applyButton = document.querySelector("#apply");
const confirmNode = document.querySelector("#confirm");
let report = null;
let applyPending = false;
const previewObjectUrls = [];

function revokePreviewUrls() {
  while (previewObjectUrls.length > 0) {
    const url = previewObjectUrls.pop();
    if (url) URL.revokeObjectURL(url);
  }
}

function targetName() {
  if (report?.folderScope?.targetKind === "filesystem") return "연결 폴더";
  if (report?.folderScope?.targetKind === "cloud") return "클라우드";
  return "동기화 대상";
}

function decisionLabel(conflict, resolution) {
  const target = targetName();
  if (resolution === "use-local" && !conflict.local.exists) {
    return ["이 기기의 삭제 상태 적용", target + " 파일을 이 기기에 백업한 뒤 " + target + "에서 삭제합니다."];
  }
  if (resolution === "use-local" && !conflict.remote.exists) {
    return ["이 기기 버전으로 복원", "이 기기의 파일을 " + target + "에 다시 저장합니다."];
  }
  if (resolution === "use-remote" && !conflict.remote.exists) {
    return [target + "의 삭제 상태 적용", "이 기기 파일을 백업한 뒤 원래 경로에서 삭제합니다."];
  }
  if (resolution === "use-remote" && !conflict.local.exists) {
    return [target + " 버전으로 복원", target + " 파일을 이 기기에 다시 저장합니다."];
  }
  const labels = {
    "use-local": ["이 기기 버전 사용", target + " 버전을 이 기기에 백업한 뒤 원래 경로를 이 기기 버전으로 맞춥니다."],
    "use-remote": [target + " 버전 사용", "이 기기 버전을 백업한 뒤 원래 경로를 " + target + " 버전으로 맞춥니다."],
    "keep-both-local-primary": ["둘 다 보관 · 이 기기 버전을 원래 경로에", target + " 버전은 별도 사본과 백업으로 보존합니다."],
    "keep-both-remote-primary": ["둘 다 보관 · " + target + " 버전을 원래 경로에", "이 기기 버전은 별도 사본과 백업으로 보존합니다."],
  };
  return labels[resolution];
}

const errorMessages = Object.freeze({
  "conflict-resolution-failed": "충돌 해결에 실패했습니다.",
  "decision-invalid": "선택한 해결 방법이 유효하지 않습니다.",
  "decision-missing": "모든 충돌의 해결 방법을 선택해 주세요.",
  "integrity": "파일 무결성 검증에 실패했습니다. 다시 비교해 주세요.",
  "invalid-json": "요청 형식이 올바르지 않습니다.",
  "invalid-request": "요청 내용이 올바르지 않습니다.",
  "no-conflicts": "현재 해결할 충돌이 없습니다.",
  "request-too-large": "요청 데이터가 너무 큽니다.",
  "unresolved-after-apply": "적용 후에도 충돌이 남아 있습니다. 다시 비교해 주세요.",
});

function headers(extra = {}) {
  return { "X-ToonStudio-Token": token, ...extra };
}

function shortHash(value) {
  return value ? value.slice(0, 12) + "…" : "—";
}

function bytes(value) {
  if (value === null) return "—";
  const units = ["B", "KiB", "MiB", "GiB"];
  let size = value;
  let index = 0;
  while (size >= 1024 && index < units.length - 1) {
    size /= 1024;
    index++;
  }
  return size.toFixed(index ? 1 : 0) + " " + units[index];
}

function createElement(tagName, className, text) {
  const node = document.createElement(tagName);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = String(text);
  return node;
}

function appendMetaRow(list, label, value, title) {
  const term = createElement("dt", "", label);
  const description = createElement("dd", "", value);
  if (title) description.title = title;
  list.append(term, description);
}

function renderFolderScope() {
  if (!report.folderScope) return;
  const paths = document.querySelector("#folder-paths");
  appendMetaRow(paths, "이 기기 폴더", report.folderScope.localRoot);
  appendMetaRow(paths, targetName(), report.folderScope.target);
  document.querySelector("#folder-scope").classList.remove("hidden");
}

function responseErrorMessage(body, fallback) {
  const code = body && typeof body === "object" && typeof body.code === "string"
    ? body.code
    : "";
  return Object.prototype.hasOwnProperty.call(errorMessages, code)
    ? errorMessages[code]
    : fallback;
}

function sideCard(conflict, side) {
  const value = conflict[side];
  const section = createElement("section", "side");
  section.append(createElement("h3", "", side === "local" ? "이 기기" : targetName()));

  const meta = createElement("dl", "meta");
  appendMetaRow(meta, "상태", value.exists ? "파일 있음" : "삭제됨");
  appendMetaRow(meta, "크기", bytes(value.size));
  appendMetaRow(meta, "해시", shortHash(value.sha256), value.sha256 || "");
  appendMetaRow(meta, "버전", value.version ? shortHash(value.version) : "—");
  section.append(meta);

  if (value.exists && /[.](png|jpe?g|webp|gif)$/i.test(conflict.relativePath)) {
    const button = createElement("button", "preview-button", "미리보기 불러오기");
    button.type = "button";
    button.addEventListener("click", async () => {
      button.disabled = true;
      try {
        const response = await fetch(
          "/api/preview?conflictId=" + encodeURIComponent(conflict.id) + "&side=" + side,
          { headers: headers() },
        );
        if (!response.ok) throw new Error("preview-failed");
        const image = createElement("img", "preview");
        image.alt = (side === "local" ? "이 기기" : targetName()) + " 충돌 파일 미리보기";
        const previewUrl = URL.createObjectURL(await response.blob());
        previewObjectUrls.push(previewUrl);
        image.src = previewUrl;
        section.append(image);
        button.remove();
      } catch {
        button.disabled = false;
        button.textContent = "미리보기 실패 · 다시 시도";
      }
    });
    section.append(button);
  }

  return section;
}

function renderConflict(conflict, index) {
  const article = createElement("article", "conflict");
  const head = createElement("div", "conflict-head");
  const copy = createElement("div");
  copy.append(
    createElement("div", "path", conflict.relativePath),
    createElement("div", "reason", "충돌 원인: " + conflict.reason),
  );
  head.append(
    copy,
    createElement("span", "badge", (index + 1) + " / " + report.conflicts.length),
  );
  article.append(head);

  const grid = createElement("div", "grid");
  grid.append(sideCard(conflict, "local"), sideCard(conflict, "remote"));
  article.append(grid);

  const choices = createElement("div", "choices");
  choices.setAttribute("role", "radiogroup");
  choices.setAttribute("aria-label", conflict.relativePath + " 해결 방법");

  for (const value of conflict.allowedResolutions) {
    const labelCopy = decisionLabel(conflict, value);
    if (!labelCopy) continue;

    const label = createElement("label", "choice");
    const input = document.createElement("input");
    input.type = "radio";
    input.name = "decision-" + conflict.id;
    input.value = value;
    input.required = true;
    input.addEventListener("change", updateReady);

    const copyNode = createElement("span");
    copyNode.append(
      createElement("strong", "", labelCopy[0]),
      createElement("span", "", labelCopy[1]),
    );
    label.append(input, copyNode);
    choices.append(label);
  }

  article.append(choices);
  return article;
}

function selectedDecisions() {
  return report.conflicts
    .map((conflict) => {
      const selected = document.querySelector(
        'input[name="decision-' + CSS.escape(conflict.id) + '"]:checked',
      );
      return selected
        ? { conflictId: conflict.id, resolution: selected.value }
        : null;
    })
    .filter(Boolean);
}

function updateReady() {
  applyButton.disabled = !(
    report
    && !applyPending
    && selectedDecisions().length === report.conflicts.length
    && confirmNode.checked
  );
}

function setApplyPending(pending) {
  applyPending = pending;
  confirmNode.disabled = pending;
  for (const radio of root.querySelectorAll('input[type="radio"]')) radio.disabled = pending;
  updateReady();
}

function displayResult(result, heading) {
  revokePreviewUrls();
  heading.tabIndex = -1;
  root.replaceChildren(result);
  document.querySelector("#footer").classList.add("hidden");
  heading.focus();
}

function renderReportRecovery(headingText, nextStep, badge) {
  const result = createElement("section", "result");
  const heading = createElement("h2", "", headingText);
  const instructions = createElement("p");
  instructions.append(
    "터미널에서 Ctrl+C를 눌러 현재 검토를 닫고 같은 옵션으로 ",
    createElement("code", "", "toonstudio-sync resolve"),
    "를 다시 실행해 주세요.",
  );
  result.append(heading, createElement("p", "", nextStep), instructions);
  document.querySelector("#count").parentElement.textContent = badge;
  report = null;
  displayResult(result, heading);
}

function renderSuccess(receipt) {
  const result = createElement("section", "result");
  const heading = createElement("h2", "", "충돌 해결 완료");
  result.append(
    heading,
    createElement("p", "", "동기화를 마쳤습니다. 파일별 적용 결과와 백업 위치는 동기화 폴더 기준입니다."),
  );
  const meta = createElement("dl", "meta");
  appendMetaRow(meta, "영수증", shortHash(receipt.receiptSha256), receipt.receiptSha256);
  appendMetaRow(meta, "세션", receipt.sessionId);

  const conflictsById = new Map(report.conflicts.map((conflict) => [conflict.id, conflict]));
  const decisions = createElement("ul", "receipt-list");
  for (const decision of receipt.decisions) {
    const conflict = conflictsById.get(decision.conflictId);
    const item = createElement("li", "side");
    const details = createElement("dl", "meta");
    appendMetaRow(details, "적용한 방법", decisionLabel(conflict, decision.resolution)[0]);
    if (decision.sidecarPath) appendMetaRow(details, "별도 보관 사본", decision.sidecarPath);
    for (const backup of decision.backups) {
      const label = backup.side === "local" ? "이 기기 버전 백업" : targetName() + " 버전 백업";
      appendMetaRow(details, label, backup.backupPath, backup.sha256);
    }
    if (decision.backups.length === 0) appendMetaRow(details, "백업", "보호 복사가 필요한 기존 파일 없음");
    item.append(createElement("h3", "path", decision.relativePath), details);
    decisions.append(item);
  }

  result.append(meta, decisions);
  document.querySelector("#count").textContent = String(receipt.finalSync.conflict);
  displayResult(result, heading);
}

confirmNode.addEventListener("change", updateReady);
applyButton.addEventListener("click", async () => {
  if (applyButton.disabled) return;
  const decisions = selectedDecisions();
  setApplyPending(true);
  statusNode.className = "status";
  statusNode.textContent = "변경될 기존 파일을 백업하고 선택한 해결 방법을 적용하는 중…";

  try {
    const response = await fetch("/api/apply", {
      method: "POST",
      headers: headers({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        reportId: report.reportId,
        decisions,
      }),
    });
    const body = await response.json();
    if (!response.ok) {
      if (body.code === "stale-report") {
        renderReportRecovery("파일이 변경됐어요", "새 검토에서 현재 파일을 비교하고 해결 방법을 다시 선택해 주세요.", "재검토 필요");
        return;
      }
      if (body.code === "folder-access-denied") {
        renderReportRecovery("폴더 권한을 확인해 주세요", "파일 또는 백업 위치에 접근할 수 없어요. 권한을 복구하고 현재 파일과 백업을 확인한 뒤 새로 비교해 주세요.", "권한 확인 필요");
        return;
      }
      statusNode.className = "status error";
      statusNode.textContent = responseErrorMessage(body, "충돌 해결에 실패했습니다.");
      setApplyPending(false);
      applyButton.focus();
      return;
    }
    renderSuccess(body.receipt);
  } catch {
    statusNode.className = "status error";
    statusNode.textContent = "충돌 해결에 실패했습니다. 다시 시도해 주세요.";
    setApplyPending(false);
    applyButton.focus();
  }
});

async function load() {
  if (!token) {
    statusNode.className = "status error";
    statusNode.textContent = "보안 토큰이 없어 해결 화면을 열 수 없습니다. 터미널에서 표시한 주소를 다시 열어 주세요.";
    return;
  }

  try {
    const response = await fetch("/api/report", { headers: headers() });
    if (response.status === 401) {
      token = "";
      return load();
    }
    if (!response.ok) throw new Error("report-load-failed");
    report = await response.json();
    renderFolderScope();
    document.querySelector("#count").textContent = String(report.conflicts.length);

    if (report.conflicts.length === 0) {
      const result = createElement("section", "result");
      result.append(
        createElement("h2", "", "충돌 없음"),
        createElement("p", "", "현재 해결할 충돌이 없습니다."),
      );
      root.replaceChildren(result);
      document.querySelector("#footer").classList.add("hidden");
      return;
    }

    report.conflicts.forEach((conflict, index) => root.append(renderConflict(conflict, index)));
    statusNode.className = "status";
    statusNode.textContent = "모든 파일의 해결 방법을 선택하세요.";
    updateReady();
  } catch {
    statusNode.className = "status error";
    statusNode.textContent = "충돌 정보를 불러오지 못했습니다. 다시 열어 주세요.";
  }
}

window.addEventListener("pagehide", revokePreviewUrls);
window.addEventListener("hashchange", () => {
  const supplied = readCapabilityFragment();
  if (token || !supplied) return;
  token = supplied;
  void load();
});
load();
`;
