// defer 실행 시 검색과 바로가기는 이미 동작한다. 첫 그림을 그리거나 사용자가 입력하면 앱을 시작한다.
(function () {
  "use strict";
  function onEarlyInstallPrompt(event) {
    if (window.__toonstudioPwaCaptureReady) {
      window.removeEventListener("beforeinstallprompt", onEarlyInstallPrompt);
      return;
    }
    event.preventDefault();
    window.__toonstudioEarlyInstallPrompt = event;
  }
  window.addEventListener("beforeinstallprompt", onEarlyInstallPrompt);
  var source = document.getElementById("app-resources");
  if (!source || !source.content) return;
  var fragment = document.importNode(source.content, true);
  var entry = fragment.querySelector('script[type="module"]');
  var style = fragment.querySelector('link[rel="stylesheet"]');
  if (!entry || !style) return;
  var events = ["keydown", "pointerdown", "touchstart", "wheel", "visibilitychange", "pagehide", "popstate"];
  var timer;
  var active = false;
  var mounted = false;
  var canPreload = fragment.querySelector('link[rel="modulepreload"]');
  entry.remove();

  function mount() {
    if (mounted) return;
    mounted = true;
    clearTimeout(timer);
    document.head.appendChild(entry);
  }
  function start() {
    if (active) return;
    active = true;
    clearTimeout(timer);
    events.forEach(function (name) { window.removeEventListener(name, start, true); });
    if (canPreload) {
      var preload = document.createElement("link");
      preload.rel = "modulepreload";
      preload.crossOrigin = entry.crossOrigin;
      preload.href = entry.src;
      document.head.appendChild(preload);
    }
    // 모듈은 스타일과 함께 내려받는다. 응답이 멈추더라도 앱 시작을 무한정 기다리지 않는다.
    style.addEventListener("load", mount);
    style.addEventListener("error", mount);
    timer = setTimeout(mount, 1500);
    document.head.appendChild(fragment);
    source.dispatchEvent(new Event("app-resources-ready"));
    source.remove();
    if (!canPreload) mount();
  }
  function paint() {
    if (!active) window.requestAnimationFrame(function () { window.requestAnimationFrame(start); });
  }

  var opening = document.getElementById("public-opening");
  if (!opening || !canPreload || document.hidden || !window.requestAnimationFrame ||
      location.search || location.hash || (navigator.connection && navigator.connection.saveData)) {
    start();
    return;
  }
  events.forEach(function (name) { window.addEventListener(name, start, { capture: true, passive: true }); });
  timer = setTimeout(start, 750);
  var picture = opening.querySelector("img[fetchpriority=high]");
  if (!picture || picture.complete) paint();
  else {
    picture.addEventListener("load", paint, { once: true });
    picture.addEventListener("error", start, { once: true });
  }
  source.setAttribute("data-claimed", "");
})();
