const QUICKSTART_KEY = "toonstudio-studio-quick-start-dismissed";
const MOBILE_HINT_KEY = "toonstudio-studio-mobile-hint-dismissed";
const AUTOSAVE_PREFIX = "toonstudio-studio-autosave";

export const STORAGE_PRIMING_SOURCE = String.raw`
(() => {
  try {
    window.localStorage.setItem("${QUICKSTART_KEY}", "1");
    window.localStorage.setItem("${MOBILE_HINT_KEY}", "1");
    for (let index = window.localStorage.length - 1; index >= 0; index -= 1) {
      const key = window.localStorage.key(index);
      if (key && key.indexOf("${AUTOSAVE_PREFIX}") === 0) {
        window.localStorage.removeItem(key);
      }
    }
  } catch (error) {
    // Storage is optional; every measurement below reads the live scene graph.
  }
})();
`;

/**
 * Installed before any app script. Counts real react-dom commits (production
 * react-dom calls the DevTools hook too) and samples the Konva scene graph on
 * every animation frame while a drag gesture is armed.
 */
export const PAGE_INSTRUMENTATION_SOURCE = String.raw`
(() => {
  const state = {
    reactCommits: 0,
    reactRenderersInjected: 0,
    sampling: false,
    samples: [],
    frameIntervals: [],
    lastFrame: 0,
    pair: null,
    kind: "transformer",
    rafHandle: 0,
  };

  const hook = {
    renderers: new Map(),
    supportsFiber: true,
    isDisabled: false,
    checkDCE: function () {},
    inject: function (renderer) {
      state.reactRenderersInjected += 1;
      hook.renderers.set(state.reactRenderersInjected, renderer);
      return state.reactRenderersInjected;
    },
    onCommitFiberRoot: function () { state.reactCommits += 1; },
    onPostCommitFiberRoot: function () {},
    onCommitFiberUnmount: function () {},
    setStrictMode: function () {},
    getFiberRoots: function () { return new Set(); },
    getInternalModuleRanges: function () { return []; },
    registerInternalModuleStart: function () {},
    registerInternalModuleStop: function () {},
    emit: function () {},
    on: function () {},
    off: function () {},
    sub: function () { return function () {}; },
  };
  Object.defineProperty(globalThis, "__REACT_DEVTOOLS_GLOBAL_HOOK__", {
    value: hook,
    configurable: true,
    writable: true,
  });

  function activeStage() {
    const konva = globalThis.Konva;
    if (!konva || !konva.stages) return null;
    // The editor mounts exactly one stage; extra stages would be export scratch.
    for (let index = konva.stages.length - 1; index >= 0; index -= 1) {
      const stage = konva.stages[index];
      if (stage && stage.getLayers && stage.getLayers().length > 0) return stage;
    }
    return null;
  }

  function activeTransformer(stage) {
    const found = stage.find("Transformer");
    for (const candidate of found) {
      if (candidate.nodes && candidate.nodes().length > 0) return candidate;
    }
    return null;
  }

  // The draw(선화) selection indicator is an unnamed dashed Rect painted with the
  // shared persimmon accent. Matching on stroke + dash + listening(false) finds it
  // without needing a product change, so the baseline can be measured as shipped.
  var DRAW_SELECTION_ACCENT = "oklch(0.72 0.185 42 / 0.9)";
  function drawSelectionRect(stage) {
    var hits = [];
    var rects = stage.find("Rect");
    for (var index = 0; index < rects.length; index += 1) {
      var rect = rects[index];
      var dash = rect.dash && rect.dash();
      if (!dash || dash.length === 0) continue;
      if (rect.stroke && rect.stroke() === DRAW_SELECTION_ACCENT && !rect.listening()) {
        hits.push(rect);
      }
    }
    return hits.length > 0 ? hits[0] : null;
  }

  // The free-scale/group resize proxy is a second, independent piece of selection chrome: a
  // Transformer bound to an invisible proxy Rect rather than to the object itself.
  function resizeProxyTransformer(stage) {
    var found = stage.find("Transformer");
    for (var index = 0; index < found.length; index += 1) {
      var candidate = found[index];
      if (!candidate.nodes) continue;
      var bound = candidate.nodes();
      for (var nodeIndex = 0; nodeIndex < bound.length; nodeIndex += 1) {
        if (bound[nodeIndex].name && /studio-group-uniform-resize-proxy/.test(bound[nodeIndex].name())) {
          return candidate;
        }
      }
    }
    return null;
  }

  function draggingElementNode(stage) {
    var dragged = null;
    stage.find(function (candidate) {
      if (dragged) return false;
      if (
        candidate.getAttr &&
        candidate.getAttr("studioElementId") &&
        candidate.isDragging &&
        candidate.isDragging()
      ) {
        dragged = candidate;
      }
      return false;
    });
    return dragged;
  }

  /** Resolves the pair being compared: the moved object and its selection chrome. */
  function resolvePair(kind) {
    var stage = activeStage();
    if (!stage) return null;
    if (kind === "transformer") {
      var transformer = activeTransformer(stage);
      if (!transformer) return null;
      var trNode = transformer.nodes()[0];
      if (!trNode) return null;
      return { node: trNode, chrome: transformer, stage: stage };
    }
    if (kind === "resize-proxy") {
      var proxy = resizeProxyTransformer(stage);
      if (!proxy) return null;
      return { node: draggingElementNode(stage), chrome: proxy, stage: stage };
    }
    var rect = drawSelectionRect(stage);
    if (!rect) return null;
    // The dragged draw wrapper is the node carrying a studioElementId that Konva
    // currently reports as dragging; before the gesture starts there is none, so
    // the caller resolves the node lazily on the first dragging frame.
    var dragged = null;
    stage.find(function (candidate) {
      if (dragged) return false;
      if (
        candidate.getAttr &&
        candidate.getAttr("studioElementId") &&
        candidate.isDragging &&
        candidate.isDragging()
      ) {
        dragged = candidate;
      }
      return false;
    });
    return { node: dragged, chrome: rect, stage: stage };
  }

  function sampleOnce(kind) {
    var pair = state.pair && state.pair.node ? state.pair : resolvePair(kind);
    if (!pair) return null;
    if (!pair.node) {
      // Keep the resolved chrome, wait for the drag to name the node.
      var again = resolvePair(kind);
      if (!again || !again.node) return null;
      pair = again;
    }
    state.pair = pair;
    var nodeAbs = pair.node.getAbsolutePosition();
    var chromeAbs = pair.chrome.getAbsolutePosition();
    return {
      t: performance.now(),
      nodeX: nodeAbs.x,
      nodeY: nodeAbs.y,
      trX: chromeAbs.x,
      trY: chromeAbs.y,
      pointerX: null,
      pointerY: null,
      dragging: Boolean(pair.node.isDragging && pair.node.isDragging()),
    };
  }

  function tick(now) {
    if (!state.sampling) return;
    if (state.lastFrame !== 0) state.frameIntervals.push(now - state.lastFrame);
    state.lastFrame = now;
    var sample = sampleOnce(state.kind);
    if (sample) state.samples.push(sample);
    state.rafHandle = requestAnimationFrame(tick);
  }

  // Attribution probes. Konva is only reachable once the app bundle has run, so
  // the patch is installed on demand (before a measured gesture), never at load.
  var probes = {
    installed: false,
    layerDrawMs: 0,
    layerDrawCalls: 0,
    clientRectMs: 0,
    clientRectCalls: 0,
  };

  function installProbes() {
    if (probes.installed) return false;
    var konva = globalThis.Konva;
    if (!konva || !konva.Layer || !konva.Node) return false;
    var drawScene = konva.Layer.prototype.drawScene;
    konva.Layer.prototype.drawScene = function () {
      var t0 = performance.now();
      var out = drawScene.apply(this, arguments);
      probes.layerDrawMs += performance.now() - t0;
      probes.layerDrawCalls += 1;
      return out;
    };
    var getClientRect = konva.Node.prototype.getClientRect;
    konva.Node.prototype.getClientRect = function () {
      var t0 = performance.now();
      var out = getClientRect.apply(this, arguments);
      probes.clientRectMs += performance.now() - t0;
      probes.clientRectCalls += 1;
      return out;
    };
    probes.installed = true;
    return true;
  }

  globalThis.__dragSync = {
    installProbes: installProbes,
    resetProbes: function () {
      probes.layerDrawMs = 0;
      probes.layerDrawCalls = 0;
      probes.clientRectMs = 0;
      probes.clientRectCalls = 0;
    },
    readProbes: function () {
      return {
        installed: probes.installed,
        layerDrawMs: probes.layerDrawMs,
        layerDrawCalls: probes.layerDrawCalls,
        clientRectMs: probes.clientRectMs,
        clientRectCalls: probes.clientRectCalls,
      };
    },
    reactCommits: function () { return state.reactCommits; },
    reactRenderersInjected: function () { return state.reactRenderersInjected; },
    hasStage: function () { return activeStage() !== null; },
    hasChrome: function (kind) {
      var stage = activeStage();
      if (!stage) return false;
      if (kind === "transformer") return activeTransformer(stage) !== null;
      if (kind === "resize-proxy") return resizeProxyTransformer(stage) !== null;
      return drawSelectionRect(stage) !== null;
    },
    /** Absolute stage-space position of the selection chrome, for aiming the pointer. */
    chromeBox: function (kind) {
      var stage = activeStage();
      if (!stage) return null;
      var chrome =
        kind === "transformer"
          ? activeTransformer(stage)
          : kind === "resize-proxy"
            ? resizeProxyTransformer(stage)
            : drawSelectionRect(stage);
      if (!chrome) return null;
      var box = chrome.getClientRect({ relativeTo: stage });
      return { x: box.x, y: box.y, width: box.width, height: box.height };
    },
    start: function (kind) {
      state.samples = [];
      state.frameIntervals = [];
      state.lastFrame = 0;
      state.pair = null;
      state.kind = kind;
      state.sampling = true;
      state.rafHandle = requestAnimationFrame(tick);
    },
    stop: function () {
      state.sampling = false;
      if (state.rafHandle) cancelAnimationFrame(state.rafHandle);
      state.rafHandle = 0;
      return { samples: state.samples, frameIntervals: state.frameIntervals };
    },
  };
})();
`;

export interface RawSample {
  t: number;
  nodeX: number;
  nodeY: number;
  trX: number;
  trY: number;
  pointerX: number | null;
  pointerY: number | null;
  dragging: boolean;
}
