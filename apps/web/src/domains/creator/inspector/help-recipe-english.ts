/** 증상별 문제 해결 글의 영어 짝. 한국어는 help-content.ts에서 온다. 점검 순서는 그 파일과 같다. */
import type { StudioHelpRecipe } from "./help-content";

type Bilingual = (ko: string, en: string) => string;
type Check = readonly [title: string, body: string];

interface EnglishRecipe {
  readonly title: string;
  readonly summary: string;
  readonly checks: readonly [Check, Check, Check];
  readonly actions: readonly [primary: string, secondary: string];
  /** 영어로 찾을 때 쓰는 말. 화면에는 나오지 않는다. */
  readonly keywords: string;
}

const RECIPES_EN: Readonly<Record<string, EnglishRecipe>> = {
  "stroke-not-visible": {
    title: "My strokes or eraser don't show",
    summary: "Before you blame the tool, check the layer, Quick Mask, and the color, in that order.",
    checks: [
      ["Layer", "Check that the layer is visible, unlocked, and on the right page."],
      ["Quick Mask", "While it is on, strokes go into the selection instead of your drawing. Turn it off to draw again."],
      ["Tool and color", "Check the tool, size, opacity, and transparency of the color, then draw a short test line."],
    ],
    actions: ["Check the current tool", "Open the input check"],
    keywords: "pen brush line doesn't show not drawing nothing appears erase invisible",
  },
  "fill-leaks": {
    title: "Fill leaks out or leaves an edge",
    summary: "Check gaps in the outline and the tolerance separately, and you find the cause without clicking again and again.",
    checks: [
      ["Zoom in on the outline", "Look at corners and narrow passages for see-through gaps."],
      ["Try a small area", "Fill a small closed area where the problem happens and compare."],
      ["Change one value at a time", "Don't change the tolerance and the edge expansion together. Adjust one, then the other."],
    ],
    actions: ["Open the fill guide", "Find fill settings"],
    keywords: "bucket leak gap border white line tolerance",
  },
  "selection-confusing": {
    title: "Only part of the canvas can be edited, or the selection looks wrong",
    summary: "A leftover selection or Quick Mask is easy to miss, and it limits what you can edit.",
    checks: [
      ["Selection", "Check the outline and the status display to see if a selection is still there."],
      ["Quick Mask", "If Quick Mask is on, turn it off to go back to normal editing."],
      ["Layer", "Check in the layer panel that you are editing the layer and object you want."],
    ],
    actions: ["Open the selection guide", "Find Deselect"],
    keywords: "lasso marquee mask outline stuck limited area",
  },
  "missing-object": {
    title: "An object or layer seems to be gone",
    summary: "Before you decide it was deleted, check whether it is visible, locked, behind something, on another page, or off the canvas.",
    checks: [
      ["Layer", "Check the eye icon, the lock, the opacity, and whether its group is visible."],
      ["Stacking order", "Check whether it is hidden behind another object or the background."],
      ["Position and page", "Fit the whole canvas on screen and check that you are on the right page."],
    ],
    actions: ["Find layer commands", "Check the recovery history"],
    keywords: "disappeared lost hidden invisible page",
  },
  "lost-on-canvas": {
    title: "I zoomed in and lost my place",
    summary: "Fit the canvas to the screen and use the Hand tool to find your place again.",
    checks: [
      ["Fit to screen", "Use the view command that shows the whole canvas."],
      ["Move to the center", "Hold Space and drag to bring your work to the middle of the screen."],
      ["Use a comfortable zoom", "Before detail work, look around at one zoom step lower."],
    ],
    actions: ["Open the Hand tool guide", "Find view commands"],
    keywords: "zoom pan navigate position where",
  },
  "canvas-lag": {
    title: "Lines lag or the canvas stutters",
    summary: "Find out first whether it is input or rendering, then change the brush size, canvas zoom, and effects one at a time.",
    checks: [
      ["Capture diagnostics", "While the problem is happening, check the input, renderer, and GPU information first."],
      ["Compare with less", "Lower the brush size or the zoom and see if the lag changes."],
      ["Separate the effects", "Hide heavy effects or several layers for a moment to find what slows it down."],
    ],
    actions: ["Open system diagnostics", "Prepare a bug report"],
    keywords: "slow lag latency performance gpu input rendering freeze",
  },
  "save-and-recovery": {
    title: "I'm not sure my work was saved, or I want an earlier version",
    summary: "Before you redo your work, check what can be recovered and whether the current state is saved.",
    checks: [
      ["Keep the current state", "If you can, save it as a separate version so you lose nothing more."],
      ["Compare what can be recovered", "Use the time and page information to find the latest good version."],
      ["Check after recovering", "Check the page count, layers, and latest changes before you go on."],
    ],
    actions: ["Open the recovery center", "Read the user manual"],
    keywords: "save autosave draft version undo lost restore",
  },
  "shortcut-conflict": {
    title: "I forgot a shortcut, or it does something else",
    summary: "Check whether a text field has the focus or the browser uses the same keys, then look up the current key in command search.",
    checks: [
      ["Where the focus is", "Canvas shortcuts may not work while a text field or search box has the focus."],
      ["Command search", "Press F1 and search for the feature to see its command and shortcut."],
      ["Browser conflicts", "Check whether the browser takes the keys first, and run the same feature from the menu."],
    ],
    actions: ["Open command search", "Read about shortcuts"],
    keywords: "keyboard hotkey conflict command",
  },
  "terminology-gap": {
    title: "I can't find a feature by the name another app uses",
    summary: "Search the name you know in Korean or English, and it leads you to the ToonStudio command.",
    checks: [
      ["Terminology", "Look up the app or feature name you know to find its match."],
      ["Command search", "Type the ToonStudio name in F1 search and check that you can run it."],
      ["Compare the current tool", "See the other names and related commands of the tool you are using."],
    ],
    actions: ["Open terminology", "Open command search"],
    keywords: "photoshop clip studio synonym name translate",
  },
  "export-result": {
    title: "The exported file has a different size, margin, or sharpness",
    summary: "Check the file format, canvas size, crop, and transparent background one by one.",
    checks: [
      ["Canvas area", "Check that the crop and page size don't include margins you don't need."],
      ["Export settings", "Check that the format, scale, background, and quality fit your purpose."],
      ["Check at real size", "Open the file at 100% and compare it with the editor, not with the zoomed view."],
    ],
    actions: ["Find download commands", "Read the user manual"],
    keywords: "download resolution transparent quality blurry",
  },
  "collaboration-state": {
    title: "A teammate's changes or comments look out of date",
    summary: "Check the project, page, and online status, note what happened, then run the diagnostics.",
    checks: [
      ["Same project and page", "First check that you both have the same project and page open."],
      ["Compare a new change", "Make one small change and see when it shows on both screens."],
      ["Keep the details", "Write down the time, page, steps, and diagnostics so the sync problem can be traced."],
    ],
    actions: ["Open system diagnostics", "Write a bug report"],
    keywords: "sync collaborate comment cursor online conflict team",
  },
};

/** 화면 언어로 보여 줄 문제 해결 글. 영어 짝이 없는 글은 받은 그대로다. */
export function helpRecipeCopy(bt: Bilingual, recipe: StudioHelpRecipe): StudioHelpRecipe {
  const english = RECIPES_EN[recipe.id];
  if (english === undefined) return recipe;
  const { primaryAction, secondaryAction } = recipe;
  return {
    ...recipe,
    title: bt(recipe.title, english.title),
    summary: bt(recipe.summary, english.summary),
    checks: recipe.checks.map((check, index) => ({
      title: bt(check.title, english.checks[index]?.[0] ?? check.title), body: bt(check.body, english.checks[index]?.[1] ?? check.body),
    })),
    primaryAction: { ...primaryAction, label: bt(primaryAction.label, english.actions[0]) },
    ...(secondaryAction ? { secondaryAction: { ...secondaryAction, label: bt(secondaryAction.label, english.actions[1]) } } : {}),
  };
}

/** 영어로 찾아도 글이 나오게 검색 글에 더하는 말. */
export function helpRecipeEnglishText(recipeId: string): string {
  const english = RECIPES_EN[recipeId];
  return english === undefined ? "" : [english.title, english.summary, english.keywords, ...english.checks.flat()].join(" ");
}
