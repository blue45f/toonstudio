(function () {
  "use strict";
  // Keep in parity with shared/lib/theme-presets.ts (covered by bootstrap contract tests).
  var themes = ["aurora", "blossom", "starlight", "dark", "light", "graphite", "midnight", "sepia", "contrast", "system"];
  var lightThemes = ["aurora", "blossom", "light", "sepia"];
  var chrome = {
    aurora: "#eff7fe", blossom: "#fef3f2", starlight: "#070a14",
    dark: "#12100e", light: "#fbf9f5", graphite: "#202020",
    midnight: "#101724", sepia: "#eee5d4", contrast: "#050505",
  };
  var state = {};
  try {
    var serialized = localStorage.getItem("toonstudio-theme") || localStorage.getItem("webdex-theme");
    var envelope = serialized ? JSON.parse(serialized) : null;
    if (envelope && envelope.state && typeof envelope.state === "object") state = envelope.state;
  } catch { /* Blocked or damaged storage must not prevent the first paint. */ }

  var studio = /^\/studio(?:\/|$)/.test(location.pathname);
  var preference = themes.indexOf(state.preference) >= 0
    ? state.preference
    : state.theme === "light" || state.theme === "dark" ? state.theme : "dark";
  var source = "manual";
  var inherited = false;
  if (studio) {
    if (themes.indexOf(state.studioPreference) >= 0) preference = state.studioPreference;
    else {
      source = "inherit";
      inherited = true;
    }
  }

  var media = typeof window.matchMedia === "function" ? window.matchMedia.bind(window) : null;
  var systemContrast = Boolean(media && (
    media("(prefers-contrast: more)").matches || media("(forced-colors: active)").matches
  ));
  var rawPreference = preference;
  if (preference === "system") {
    if (!inherited) source = "system";
    preference = systemContrast
      ? "contrast"
      : !media || media("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }

  var mode = lightThemes.indexOf(preference) >= 0 ? "light" : "dark";
  var root = document.documentElement;
  root.setAttribute("data-theme", mode);
  root.setAttribute("data-design-theme", preference);
  root.setAttribute("data-theme-preference", rawPreference);
  root.setAttribute("data-theme-scope", studio ? "studio" : "site");
  root.setAttribute("data-theme-source", source);
  root.setAttribute("data-contrast", systemContrast || preference === "contrast" ? "more" : "standard");
  root.style.colorScheme = mode;

  if (typeof document.querySelector === "function") {
    var themeColor = document.querySelector('meta[name="theme-color"]');
    if (themeColor && chrome[preference]) themeColor.setAttribute("content", chrome[preference]);
  }

  // 첫 화면을 결정하는 원화와 현재 경로의 파일만 일찍 읽는다. 인증이나 저장소를 기다리지 않는다.
  function warmFirstPage() {
    var home = location.pathname === "/" && !location.hash;
    var discover = location.pathname === "/discover" || location.pathname === "/discover/";
    if ((!home && !discover) || !document.head || typeof document.createElement !== "function") return;
    if (window.navigator && window.navigator.connection && window.navigator.connection.saveData) return;
    if (home && !location.search && media) {
      var cover = document.createElement("link");
      if ("imageSrcset" in cover) {
        cover.rel = "preload";
        cover.as = "image";
        cover.setAttribute("fetchpriority", "high");
        var base = "/brand/ink-tide/scenes/courier-cover";
        cover.imageSrcset = media("(width < 768px)").matches
          ? base + "-portrait-450.webp 450w, " + base + "-portrait-810.webp 810w, " + base + "-portrait-1422.webp 1422w"
          : base + "-1280.webp 1280w, " + base + "-1920.webp 1920w, " + base + "-2720.webp 2720w";
        cover.imageSizes = "(min-width: 768px) 65vw, 100vw";
        document.head.appendChild(cover);
      }
    }
    var script = document.currentScript;
    var hints = script && script.getAttribute(home ? "data-first-home" : "data-first-discover");
    if (!hints) return;
    var resources = document.getElementById && document.getElementById("app-resources");
    if (resources) {
      // 서비스 워커가 문서에서 지운 미리 읽기를 다시 만들지 않는다.
      if (!resources.content.querySelector('link[rel="modulepreload"]')) return;
      resources.addEventListener("app-resources-ready", function () { preloadPage(hints, home); }, { once: true });
    } else {
      preloadPage(hints, home);
    }
  }
  function preloadPage(hints, home) {
    hints.split(" ").forEach(function (file) {
      if (!/^\/assets\/(?:UnifiedHomePage|CreatorHomeExperience|DiscoverHubPage)-[\w-]{6,64}\.(?:js|css)$/.test(file)) return;
      var link = document.createElement("link");
      link.rel = /\.css$/.test(file) ? "preload" : "modulepreload";
      if (link.rel === "preload") link.as = "style";
      link.setAttribute("data-first-page", home ? "home" : "discover");
      link.crossOrigin = "anonymous";
      link.href = file;
      document.head.appendChild(link);
    });
  }
  try { warmFirstPage(); } catch { /* 연결 정보나 동적 링크를 지원하지 않아도 화면 자체는 부팅한다. */ }
})();

// 저장된 원고나 로그인은 열지 않는다. 공개 홈과 탐색의 기본 동작만 앱보다 먼저 준비한다.
(function () {
  var path = location.pathname;
  var home = path === "/";
  if ((!home && path !== "/discover" && path !== "/discover/") ||
      location.search || location.hash || typeof document.addEventListener !== "function") return;
  function openFirstPage() {
    if (document.readyState === "loading") return;
    document.removeEventListener("readystatechange", openFirstPage);
    if (location.pathname !== path || location.search || location.hash ||
        (window.navigator && window.navigator.connection && window.navigator.connection.saveData)) return;
    var root = document.getElementById("root");
    var template = document.getElementById("public-opening-template");
    if (!root || root.firstChild || !template || !template.content) return;
    var language = document.documentElement.lang || "ko";
    try {
      var saved = JSON.parse(localStorage.getItem("toonstudio-lang") || "null");
      if (saved && saved.state && typeof saved.state.lang === "string") language = saved.state.lang;
    } catch { /* 저장소를 쓰지 못하면 문서 언어를 그대로 쓴다. */ }
    if (!/^(ko|en)(?:-|$)/i.test(language)) return;
    var fragment = template.content.cloneNode(true);
    var page = fragment.querySelector("#public-opening");
    var other = page.querySelector(home ? ".opening-discover" : ".opening-home");
    other.parentNode.removeChild(other);
    page.setAttribute("data-surface", home ? "home" : "discover");
    var input = page.querySelector("input");
    if (/^en(?:-|$)/i.test(language)) {
      page.lang = "en";
      var nav = page.querySelector(".opening-discover nav");
      if (nav) nav.setAttribute("aria-label", "Story discovery destinations");
      var labels = page.querySelectorAll("[data-en]");
      for (var i = 0; i < labels.length; i++) labels[i].textContent = labels[i].getAttribute("data-en");
      if (input) {
        input.setAttribute("aria-label", "Search stories, creators or tags");
        input.placeholder = "Search stories, creators or tags";
      }
    }
    if (input) {
      input.addEventListener("compositionstart", function () { page.setAttribute("data-composing", ""); });
      input.addEventListener("compositionend", function () { page.removeAttribute("data-composing"); });
      input.addEventListener("blur", function () { page.removeAttribute("data-composing"); });
    }
    root.parentNode.insertBefore(fragment, root);
  }
  document.addEventListener("readystatechange", openFirstPage);
  openFirstPage();
})();

// 새 진입 스크립트만 내려받지 못해도 이전과 같은 모듈과 스타일로 부팅한다.
(function () {
  var resources = document.getElementById && document.getElementById("app-resources");
  if (!resources) return;
  function restore() {
    if (!resources.isConnected || resources.hasAttribute("data-claimed")) return;
    document.head.appendChild(document.importNode(resources.content, true));
    resources.remove();
  }
  // 공개 첫 방문 이외에는 추가 스크립트가 도착하기 전부터 원래 자산을 내려받는다.
  if (!/^\/(?:discover\/?)?$/.test(location.pathname) || location.search || location.hash ||
      document.hidden || !resources.content.querySelector('link[rel="modulepreload"]') ||
      (window.navigator && window.navigator.connection && window.navigator.connection.saveData)) {
    var fragment = document.importNode(resources.content, true);
    var entry = fragment.querySelector('script[type="module"]');
    entry.remove();
    document.head.appendChild(fragment);
    resources.remove();
    function mount() {
      if (document.readyState === "loading") return;
      document.removeEventListener("readystatechange", mount);
      document.head.appendChild(entry);
    }
    document.addEventListener("readystatechange", mount);
    mount();
    return;
  }
  document.addEventListener("DOMContentLoaded", restore, { once: true });
})();
