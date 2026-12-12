(function () {
  "use strict";
  // Keep in parity with shared/lib/theme-presets.ts (covered by bootstrap contract tests).
  var themes = ["aurora", "blossom", "starlight", "dark", "light", "graphite", "midnight", "sepia", "contrast", "system"];
  var lightThemes = ["aurora", "blossom", "light", "sepia"];
  var chrome = {
    aurora: "#eff7fe", blossom: "#fef3f2", starlight: "#070a14",
    dark: "#0c1016", light: "#fbf9f5", graphite: "#202020",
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
    if (home && media) {
      var cover = document.createElement("link");
      cover.rel = "preload";
      cover.as = "image";
      cover.setAttribute("fetchpriority", "high");
      if (media("(max-width: 480px)").matches) {
        cover.href = "/brand/ink-tide/courier-small.jpg";
      } else if ("imageSrcset" in cover) {
        cover.imageSrcset = "/brand/ink-tide/courier-small.jpg 768w, /brand/ink-tide/courier.jpg 1536w";
        cover.imageSizes = "(max-width: 767px) 94vw, (max-width: 1536px) 55vw, 810px";
      }
      if (cover.href || cover.imageSrcset) document.head.appendChild(cover);
    }
    var script = document.currentScript;
    var hints = script && script.getAttribute(home ? "data-first-home" : "data-first-discover");
    if (!hints) return;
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
