export const STORAGE_PRIMING_SOURCE = String.raw`
(() => {
  try {
    localStorage.setItem("toonstudio-studio-quick-start-dismissed", "1");
    localStorage.setItem("toonstudio-studio-mobile-hint-dismissed", "1");
    const keys = Object.keys(localStorage);
    for (let i = 0; i < keys.length; i += 1) {
      if (keys[i].indexOf("toonstudio-studio-autosave") === 0) localStorage.removeItem(keys[i]);
    }
  } catch (error) {
    // Private mode: the studio still boots, just without the primed flags.
  }
})();
`;

/**
 * Page-side measuring tape. Shipped as source text, not a serialized closure:
 * the tsx/esbuild transform emits `__name(...)` helpers that do not exist in a
 * fresh page realm.
 */
export const MEASURE_SOURCE = String.raw`
(() => {
  function rectOf(node) {
    const r = node.getBoundingClientRect();
    return { left: r.left, top: r.top, width: r.width, height: r.height };
  }
  function visible(node) {
    const r = node.getBoundingClientRect();
    if (!(r.width > 0) || !(r.height > 0)) return false;
    const style = getComputedStyle(node);
    return style.visibility !== "hidden" && style.display !== "none" && style.opacity !== "0";
  }
  function distancePointToRect(point, rect) {
    const dx = Math.max(rect.left - point.x, 0, point.x - (rect.left + rect.width));
    const dy = Math.max(rect.top - point.y, 0, point.y - (rect.top + rect.height));
    return Math.hypot(dx, dy);
  }
  function distanceRectToRect(rect, anchor) {
    const corners = [
      { x: rect.left, y: rect.top },
      { x: rect.left + rect.width, y: rect.top },
      { x: rect.left, y: rect.top + rect.height },
      { x: rect.left + rect.width, y: rect.top + rect.height },
    ];
    let worst = 0;
    for (const corner of corners) {
      const d = distancePointToRect(corner, anchor);
      if (d > worst) worst = d;
    }
    return worst;
  }
  function centerOf(rect) {
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }

  const INTERACTIVE = [
    "button", "input", "select", "textarea", "a[href]",
    '[role="button"]', '[role="slider"]', '[role="tab"]', '[role="menuitem"]',
    '[role="checkbox"]', '[role="switch"]', '[tabindex]:not([tabindex="-1"])',
  ].join(",");

  globalThis.__uxPointerDistance = {
    /** Distance from a viewport point to every brush HUD control. */
    brushHud: function (point) {
      const hud = document.querySelector('[data-studio-brush-hud="true"]');
      if (!hud || !visible(hud)) return null;
      const controls = [];
      const nodes = hud.querySelectorAll('[role="slider"], button');
      for (let i = 0; i < nodes.length; i += 1) {
        const node = nodes[i];
        const rect = rectOf(node);
        const center = centerOf(rect);
        controls.push({
          label: node.getAttribute("aria-label") || node.getAttribute("data-studio-brush-hud-cell") || "?",
          rect: rect,
          centerDistancePx: Math.hypot(center.x - point.x, center.y - point.y),
          edgeDistancePx: distancePointToRect(point, rect),
        });
      }
      return {
        side: hud.getAttribute("data-studio-brush-hud-side"),
        withinBudgetFlag: hud.getAttribute("data-studio-brush-hud-within-budget"),
        rect: rectOf(hud),
        controls: controls,
      };
    },

    selectionBar: function (anchorRect, pointerPoint) {
      const bar = document.querySelector('[data-studio-selection-context-bar="true"]');
      if (!bar || !visible(bar)) return null;
      const controls = [];
      const nodes = bar.querySelectorAll("[data-studio-selection-command]");
      for (let i = 0; i < nodes.length; i += 1) {
        const node = nodes[i];
        const rect = rectOf(node);
        const center = centerOf(rect);
        controls.push({
          command: node.getAttribute("data-studio-selection-command"),
          rect: rect,
          fromSelectionBoxPx: distancePointToRect(center, anchorRect),
          fromPointerPx: Math.hypot(center.x - pointerPoint.x, center.y - pointerPoint.y),
        });
      }
      return {
        side: bar.getAttribute("data-studio-selection-bar-side"),
        rect: rectOf(bar),
        barToSelectionPx: distanceRectToRect(rectOf(bar), anchorRect),
        controls: controls,
      };
    },

    layerRow: function () {
      const row = document.querySelector('[data-studio-layer-row="true"]');
      if (!row || !visible(row)) return null;
      const rowRect = rectOf(row);
      const rowCenter = centerOf(rowRect);
      const actions = [];
      const nodes = row.querySelectorAll("[data-studio-layer-row-action]");
      for (let i = 0; i < nodes.length; i += 1) {
        const node = nodes[i];
        const rect = rectOf(node);
        const center = centerOf(rect);
        actions.push({
          action: node.getAttribute("data-studio-layer-row-action"),
          label: node.getAttribute("aria-label"),
          rect: rect,
          fromRowCenterPx: Math.hypot(center.x - rowCenter.x, center.y - rowCenter.y),
        });
      }
      return {
        rect: rowRect,
        rowCount: document.querySelectorAll('[data-studio-layer-row="true"]').length,
        actions: actions,
      };
    },

    /**
     * Baseline route: the row's own action popover, which before Wave C was the
     * only place 잠금 and 불투명도 lived. Resolved through the menu button's
     * aria-controls id so it can never accidentally match an inline control.
     */
    layerPopoverControl: function (rowRect, pattern) {
      const menu = document.querySelector('[data-studio-layer-row-action="menu"]');
      const popoverId = menu ? menu.getAttribute("aria-controls") : null;
      const popover = popoverId ? document.getElementById(popoverId) : null;
      if (!popover || !visible(popover)) return null;
      const rowCenter = centerOf(rowRect);
      const nodes = popover.querySelectorAll(INTERACTIVE);
      const re = new RegExp(pattern, "u");
      let best = null;
      for (let i = 0; i < nodes.length; i += 1) {
        const node = nodes[i];
        if (!visible(node)) continue;
        const text = (node.getAttribute("aria-label") || node.textContent || "").trim();
        if (!re.test(text)) continue;
        const rect = rectOf(node);
        const center = centerOf(rect);
        const distance = Math.hypot(center.x - rowCenter.x, center.y - rowCenter.y);
        if (best === null || distance < best.distancePx) {
          best = { label: text.slice(0, 40), rect: rect, distancePx: distance };
        }
      }
      return best;
    },

    /**
     * Audit parity: nearest interactive control of any kind to a point.
     * Layout containers that merely carry a tab stop (the canvas workspace itself)
     * are skipped — they are not commands, and the audit did not count them.
     */
    nearestInteractive: function (point, excludeSelector) {
      const stage = document.querySelector(".konvajs-content");
      const nodes = document.querySelectorAll(INTERACTIVE);
      const excluded = excludeSelector ? document.querySelectorAll(excludeSelector) : [];
      const excludedSet = new Set();
      for (let i = 0; i < excluded.length; i += 1) excludedSet.add(excluded[i]);
      let best = null;
      for (let i = 0; i < nodes.length; i += 1) {
        const node = nodes[i];
        if (!visible(node)) continue;
        let skip = false;
        let cursor = node;
        while (cursor) {
          if (excludedSet.has(cursor)) { skip = true; break; }
          cursor = cursor.parentElement;
        }
        if (skip) continue;
        if (stage && node.contains(stage)) continue;
        const rect = rectOf(node);
        if (rect.width > 320 || rect.height > 320) continue;
        const center = centerOf(rect);
        const distance = Math.hypot(center.x - point.x, center.y - point.y);
        if (best === null || distance < best.distancePx) {
          best = {
            label: (node.getAttribute("aria-label") || node.textContent || "").trim().slice(0, 40),
            distancePx: distance,
            rect: rect,
          };
        }
      }
      return best;
    },
  };
})();
`;

export interface SurfaceRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface BrushHudReading {
  side: string | null;
  withinBudgetFlag: string | null;
  rect: SurfaceRect;
  controls: {
    label: string;
    rect: SurfaceRect;
    centerDistancePx: number;
    edgeDistancePx: number;
  }[];
}

export interface SelectionBarReading {
  side: string | null;
  rect: SurfaceRect;
  barToSelectionPx: number;
  controls: {
    command: string | null;
    rect: SurfaceRect;
    fromSelectionBoxPx: number;
    fromPointerPx: number;
  }[];
}

export interface LayerRowReading {
  rect: SurfaceRect;
  rowCount: number;
  actions: {
    action: string | null;
    label: string | null;
    rect: SurfaceRect;
    fromRowCenterPx: number;
  }[];
}

export interface NearestReading {
  label: string;
  distancePx: number;
  rect: SurfaceRect;
}

export interface UxPointerDistanceBridge {
  brushHud: (point: { x: number; y: number }) => BrushHudReading | null;
  selectionBar: (
    anchorRect: SurfaceRect,
    pointerPoint: { x: number; y: number },
  ) => SelectionBarReading | null;
  layerRow: () => LayerRowReading | null;
  layerPopoverControl: (
    rowRect: SurfaceRect,
    pattern: string,
  ) => { label: string; rect: SurfaceRect; distancePx: number } | null;
  nearestInteractive: (
    point: { x: number; y: number },
    excludeSelector: string | null,
  ) => NearestReading | null;
}
