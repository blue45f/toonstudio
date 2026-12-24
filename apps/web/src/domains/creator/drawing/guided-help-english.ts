/** 길잡이 도움말의 영어 짝. 한국어는 guided-help.ts에서 온다. 단계·확인·팁·문제는 그 파일과 같은 순서다. */
import type { StudioGuidedHelpArticle, StudioGuidedHelpCategory, StudioGuidedHelpIntent } from "./guided-help";

type Bilingual = (ko: string, en: string) => string;

interface EnglishArticle {
  readonly title: string;
  readonly summary: string;
  readonly outcome: string;
  readonly steps: readonly (readonly [title: string, body: string])[];
  readonly checks?: readonly string[];
  readonly tips?: readonly string[];
  readonly problems: readonly (readonly [title: string, cause: string, fix: string])[];
}

const EYEBROWS_EN: Readonly<Record<string, string>> = {
  "가장 빠른 출발점": "The fastest start", "작업 흐름 유지": "Keep your flow", "현재 도구 가이드": "Current tool guide", "안전한 편집 흐름": "Edit safely",
  "개인화 작업 흐름": "Make it yours", "만화 제작 흐름": "Making comics", "출고 안전망": "Before you deliver", "문제가 생겼을 때": "When something goes wrong",
};

const ACTIONS_EN: Readonly<Record<string, string>> = {
  "F1에서 기능·설정 찾기": "Find features and settings with F1", "복구 가이드 열기": "Open the recovery guide",
};

const CATEGORIES_EN: Readonly<Record<StudioGuidedHelpCategory, string>> = {
  start: "Start and explore", drawing: "Drawing", selection: "Select and transform", adjustment: "Local adjustments", workflow: "Workflow", recovery: "Recovery",
};

const INTENTS_EN: Readonly<Record<string, readonly [label: string, description: string]>> = {
  draw: ["I want to draw lines", "Pen, width, pressure, stabilizer"],
  fill: ["I want fills that don't leak", "Tolerance, gap closing, reference layers"],
  select: ["I need to fix only one part", "Select objects or pixels, Quick Mask"],
  lettering: ["I want balloons and dialogue", "Reading order, tails, spacing"],
  layers: ["I want to edit without losing the original", "Layers, groups, masks"],
  brush: ["I want to make my own brush", "Tip, texture, pressure, color mixing"],
  export: ["I want to check before I export", "Cropped edges, text, color, files"],
  recover: ["I'm worried about saving or recovery", "Autosaves, checkpoints, diagnostics"],
};

const ARTICLES_EN: Readonly<Record<string, EnglishArticle>> = {
  "workflow.find-feature": {
    title: "Find features and settings",
    summary: "You don't have to remember menus. F1 searches features, settings, panels, and tutorials all at once.",
    outcome: "You see where an item is and whether it can run now, then go straight to it.",
    steps: [
      ["Press F1", "The search opens even while you are working on the canvas."],
      ["Search in your own words", "Use ToonStudio's names or the names you know from other apps."],
      ["Check the badge, then open", "The Run, Go, Tutorial, and Help badges show where an item leads. Enter does only what the badge says."],
    ],
    checks: ["F1 is not captured while you edit text.", "If a narrow scope finds nothing, the search tells you how many results the full scope has."],
    tips: ["If you don't know the name, search for what you want to do, such as “brighten”, “select”, or “remove background”."],
    problems: [
      ["There are too few results", "The search may be limited to the current panel.", "Change the scope to All, or choose to show results from everywhere."],
      ["An item says it is unavailable", "Your selection or the current editing state doesn't meet what the command needs.", "Read the reason on the item. Select a target on the canvas or finish the current action, then try again."],
    ],
  },
  "workflow.shortcuts": {
    title: "Learn shortcuts without the stress",
    summary: "Look up the tools and basic actions you use often instead of memorizing the whole list.",
    outcome: "Common actions such as pen, eraser, undo, and panning become second nature.",
    steps: [
      ["Press ? to open shortcuts", "The shortcut help lets you search by feature name or key."],
      ["Start with the basics", "Learn what every editor has first: select and move, pan and zoom, cancel and undo."],
      ["Check your own settings too", "If you changed shortcuts in the app settings, the help shows your keys."],
    ],
    tips: ["For drawing, just B, E, [ and ], and ⌘Z already make you much faster."],
    problems: [
      ["The key shown doesn't match my keyboard", "Symbol positions differ by operating system and keyboard layout.", "Check your layout under Shortcuts in the app settings. If keys conflict, assign the ones you want."],
    ],
  },
  "tool.pen": {
    title: "Draw lines with the pen",
    summary: "Set the brush preset, width, opacity, pressure, and stabilizer, then draw freely.",
    outcome: "Each stroke is saved when you lift the pen, and you can draw the next one right away.",
    steps: [
      ["Choose the pen", "Pick the pen in the toolbar or press B."],
      ["Set width and opacity", "Adjust the brush size and opacity in the drawing options below. [ and ] change the size quickly."],
      ["Draw a short test line", "Test pressure and the stabilizer near the edge of the canvas before you draw for real."],
    ],
    checks: ["Make sure the selected layer isn't locked.", "If you need pressure, check that your browser is receiving pen input."],
    tips: ["Raise the stabilizer a little at a time to calm shaky lines. If the line lags behind, lower it again.", "Press X to swap the main and secondary colors."],
    problems: [
      ["No line appears", "The layer may be locked, Quick Mask may be on, the color may be transparent, or input may be blocked.", "Check the layer lock and Quick Mask (Q), raise the opacity of the color, and test again with a short line."],
      ["The line lags far behind", "The stabilizer may be high, or the brush engine settings may be heavy for your device.", "Lower the stabilizer and compare with a simple preset. Then turn texture options back on one by one."],
    ],
  },
  "tool.eraser": {
    title: "Clean up safely with the eraser",
    summary: "Erase just the part of a stroke or image you don't want, with the brush size and strength you choose.",
    outcome: "You can undo each erasing stroke separately.",
    steps: [
      ["Choose the eraser", "Pick the eraser in the toolbar or press E."],
      ["Make it slightly wider than the line", "Set the eraser size with [ and ] or in the drawing options."],
      ["Erase in short strokes", "Short strokes make it easy to undo only the mistake with ⌘Z."],
    ],
    tips: ["Press B to go straight back to the pen.", "For soft edges, lower the opacity and use pen pressure."],
    problems: [
      ["The part I erased still shows", "You may be seeing a line on another layer, or editing a mask.", "Turn off the eye icons one by one in the layer panel to find the real layer."],
    ],
  },
  "tool.pixel-pen": {
    title: "Draw crisp dots with the Pixel Pencil",
    summary: "Fills document pixels one by one without smoothing, for pixel art and dot work.",
    outcome: "Strokes follow the pixel grid, and the edges stay sharp when you zoom in.",
    steps: [
      ["Choose the Pixel Pencil", "Pick the Pixel Pencil in the toolbar and zoom in enough."],
      ["Check the cell size", "Zoom to 100% or more and check that one cell is one document pixel."],
      ["Build shapes with short strokes", "Place corners and diagonals cell by cell, and use the fill tool for large areas."],
    ],
    checks: ["Make sure you are using the Pixel Pencil, not a soft brush."],
    tips: ["Shapes can look different when the canvas is rotated or the zoom isn't a whole number. Check often at 100%."],
    problems: [
      ["The edges look blurry", "The view zoom may not be a whole number, or browser zoom may be on.", "Set the canvas to 100% or another whole number and check again."],
    ],
  },
  "tool.fill": {
    title: "Fill a closed area with color",
    summary: "Finds the inside of your lines and fills it in one go. Tolerance, gap closing, and reference layers control the edges.",
    outcome: "The area connected to the point you clicked fills with the current color.",
    steps: [
      ["Choose Fill", "Pick Fill in the toolbar or press G."],
      ["Set the edges", "Raise gap closing if lines are broken. Adjust the tolerance a little at a time to include similar colors."],
      ["Click inside the area", "Click inside the area, not on the line, and check the result. If color leaks, undo with ⌘Z and change one value by one step."],
    ],
    checks: ["If there is a pixel selection, only the inside of it is filled.", "To use lines on several layers as edges, check the reference layers."],
    tips: ["If one small gap makes everything leak, raise gap closing first instead of the tolerance."],
    problems: [
      ["The whole page was filled", "The outline is open, or no line was found in the current reference layers.", "Undo with ⌘Z, check gap closing and the reference layers, and click inside the lines again."],
      ["A white border is left at the edge", "The fill didn't reach under the line because of the expansion or the tolerance.", "Raise the fill expansion a little and compare on a small area."],
    ],
  },
  "tool.smart-shape": {
    title: "Tidy lines with Smart Shape",
    summary: "Pause at the end of a hand-drawn line, circle, rectangle, or triangle, and it is recognized and straightened.",
    outcome: "The outline of the shape is cleaned up and keeps its hand-drawn feel.",
    steps: [
      ["Turn on Smart Shape", "Choose the pen, then turn on Smart Shape in the drawing options."],
      ["Draw in one stroke", "Draw circles and rectangles as one closed stroke that comes back near the start."],
      ["Pause at the end", "Before you lift the pen, pause for a moment, check the preview, and let go."],
    ],
    tips: ["If a shape isn't recognized, draw it larger and make the corners sharper."],
    problems: [
      ["It stays a freehand line", "The pause at the end may be too short, or the shape may not be closed.", "Bring the end close to the start and pause until the preview appears."],
    ],
  },
  "tool.eyedropper": {
    title: "Pick a color from the canvas",
    summary: "Takes a color you see on the canvas and uses it for drawing.",
    outcome: "The color you clicked becomes the main color, and you can draw with it right away.",
    steps: [
      ["Choose the Eyedropper", "Pick the Eyedropper in the toolbar, or hold the temporary color pick key while using the pen."],
      ["Click the spot you want", "Click inside an area with a clear color, not at an edge where colors mix."],
      ["Check the main color", "Check that the color swatch changed, then go back to the pen and draw a test line."],
    ],
    tips: ["Hold Alt and click to pick a color without leaving the pen."],
    problems: [
      ["The color is duller than I wanted", "You may have picked a half-transparent edge or a color mixed with a layer above.", "Click again inside a solid area, or hide other layers for a moment to see the original color."],
    ],
  },
  "tool.select": {
    title: "Select and move objects",
    summary: "Choose canvas elements to move, resize, align, or edit next.",
    outcome: "An outline with handles appears, and the inspector shows that element's settings.",
    steps: [
      ["Choose the select tool", "Pick Select in the toolbar or press V."],
      ["Click one or drag around many", "Click a single element, or drag from an empty spot around several."],
      ["Move and resize", "Drag inside the selection to move it, and drag the handles to resize."],
    ],
    checks: ["Elements on a locked layer may not be selectable or movable."],
    tips: ["Hold Shift and click to add an element to the selection."],
    problems: [
      ["It keeps selecting the element behind", "The stacking order or a transparent area can catch a different element.", "Right-click that spot and choose the layer under “Layers at this spot”. You can also pick it in the layer panel."],
    ],
  },
  "tool.transform": {
    title: "Change size and direction with Transform",
    summary: "Preview the size, position, rotation, and shape of the selected element, then confirm.",
    outcome: "You adjust in a preview before confirming, and you can still undo afterwards.",
    steps: [
      ["Select the target", "First pick the element with the select tool or in the layer panel."],
      ["Start transforming", "Turn on Transform and drag a corner handle or the rotation handle."],
      ["Confirm or cancel", "Confirm if it looks right. If not, press Esc to cancel this transform."],
    ],
    tips: ["Before a big change, duplicate the original layer or check whether you can transform it without changing the original."],
    problems: [
      ["The handles don't show", "Nothing may be selected, or another tool may be using the input.", "Finish the current action with Esc, select the element again, and start Transform."],
    ],
  },
  "tool.crop": {
    title: "Crop the canvas",
    summary: "Set a frame around the part you want to keep.",
    outcome: "The canvas changes to the frame you confirmed. You can undo right after.",
    steps: [
      ["Start cropping", "Choose the crop tool and drag over the part of the canvas you want to keep."],
      ["Fine-tune the corners", "Move the handles to set margins and composition. Check important balloons and the trim margin."],
      ["Check everything before confirming", "Look at the page edges and hidden elements, then confirm the crop."],
    ],
    checks: ["If your format and margins are fixed, check the size before you crop."],
    tips: ["When you try out compositions, duplicate the original document so you can compare and go back."],
    problems: [
      ["It cut something I need", "You may have missed a hidden layer or an element outside the page.", "Undo right away with ⌘Z, check the layers and the full view, and set the frame again."],
    ],
  },
  "tool.hand": {
    title: "Move only the view",
    summary: "Moves the view to another area without touching your art.",
    outcome: "Your document stays the same. Only the center of the view moves.",
    steps: [
      ["Hand tool or Space", "Choose the Hand tool, or hold Space while using another tool."],
      ["Drag the canvas", "Drag the canvas away from the side you want to see."],
      ["Go back to your tool", "Release Space to return to the tool you were using."],
    ],
    tips: ["If you lose your place, fit the page to the screen or go back to 100%."],
    problems: [
      ["An element moved", "You may have dragged with the select tool instead of the Hand tool.", "Undo with ⌘Z, make sure Space is held down, and move again."],
    ],
  },
  "tool.marquee-rect": {
    title: "Select pixels in a rectangle",
    summary: "Choose a rectangle in an image so adjustments, deleting, moving, and filling apply only inside it.",
    outcome: "The next pixel edits apply only inside the dotted outline.",
    steps: [
      ["Choose the rectangle", "Pick the rectangle in the pixel selection tools."],
      ["Drag from corner to corner", "Take a little more than you need, then refine by adding or subtracting."],
      ["Work inside the selection", "Apply your adjustment or fill, then deselect when you are done."],
    ],
    tips: ["While a selection remains, the next fill or adjustment is limited to it too. Brush strokes are not clipped."],
    problems: [
      ["Fills or adjustments only work on one part", "An earlier pixel selection may still be there.", "Deselect (⌘/Ctrl+D), then apply it again."],
    ],
  },
  "tool.marquee-ellipse": {
    title: "Select pixels in a circle",
    summary: "Choose an ellipse or a circle and edit pixels only inside it.",
    outcome: "The next edits apply only inside the oval dotted outline.",
    steps: [
      ["Choose the ellipse", "Pick the ellipse in the pixel selection tools."],
      ["Drag as if drawing the box around it", "Drag from one corner of the rectangle that would hold the ellipse to the opposite corner."],
      ["Refine by adding or subtracting", "Change the selection mode to add or remove small areas."],
    ],
    tips: ["For a true circle, use the key or option that locks the proportions."],
    problems: [
      ["The circle doesn't start where I want", "The drag starts at a corner of the surrounding box, not at the center of the circle.", "Imagine a square around the whole circle and drag from its top left to its bottom right."],
    ],
  },
  "tool.lasso": {
    title: "Select freely with the lasso",
    summary: "Draw around the part you want to fix to select an irregular shape.",
    outcome: "Adjusting, deleting, and filling apply only inside the outline you drew.",
    steps: [
      ["Choose the lasso", "Pick the lasso in the pixel selection tools."],
      ["Draw once around the target", "Draw the outline back to where you started and lift the pen."],
      ["Check the edge, then work", "Add what you missed, subtract what you don't need, and apply your edit."],
    ],
    tips: ["The polygon lasso is faster for corners. The free lasso is easier for soft shapes."],
    problems: [
      ["The selection is inverted", "Invert may be on, or this selection was combined with an earlier one.", "Deselect and start again, or invert the selection once to check."],
    ],
  },
  "select.quick-mask": {
    title: "Paint a selection with Quick Mask",
    summary: "Paint a mask with a brush to build and fix complex selections by eye.",
    outcome: "When you turn Quick Mask off, the painted part becomes a normal selection.",
    steps: [
      ["Turn on Quick Mask", "Enter Quick Mask from the selection menu or with Q."],
      ["Paint the area", "Watch the mask and paint what you want to add or remove."],
      ["Press Q to turn it into a selection", "Press Q again to return to a normal selection, then check the edge."],
    ],
    checks: ["The Quick Mask color is not painted on your art."],
    tips: ["Use a small brush for edges and a large one for big areas."],
    problems: [
      ["It looks like I painted on my art", "The see-through Quick Mask color can look like part of your art.", "Turn the mode off with Q and check that a dotted outline appeared."],
    ],
  },
  "tool.smudge": {
    title: "Push and blend colors",
    summary: "Pushes the colors already there in the direction you drag and softens the edges. It adds no new color.",
    outcome: "You see the colors move as you drag, and you can undo each stroke.",
    steps: [
      ["Prepare an image", "Select an image or turn on this tool. If the page has only vector strokes, an editable image copy may be prepared."],
      ["Start small and gentle", "Try a brush slightly larger than the edge, at low strength."],
      ["Drag the way you want to blend", "Push the color edge in short strokes, then lift and check."],
    ],
    tips: ["Several light strokes keep shapes and shading better than one strong rub."],
    problems: [
      ["Everything turns mushy", "The brush may be too large or the strength too high.", "Undo with ⌘Z, cut the size and strength to about half, and try short strokes."],
    ],
  },
  "tool.wet-mix": {
    title: "Mix colors like wet paint",
    summary: "A blending brush that paints your color and picks up the color underneath.",
    outcome: "New and existing colors mix as you paint. Lift the pen to save the stroke.",
    steps: [
      ["Prepare the image and your color", "Select the image to paint on and pick the new color to mix in."],
      ["Set how much you paint and pick up", "Keep Canvas color mix and Color pickup low and test on a small spot."],
      ["Paint across the color edge", "Drag in short strokes from the new color into the old one, or the other way, and check how they mix."],
    ],
    tips: ["To get clean color back, lower Color pickup or start a new stroke."],
    problems: [
      ["The new color barely shows", "Color pickup or Canvas color mix may be higher than Paint amount.", "Raise Paint amount, lower Canvas color mix and Color pickup, and compare."],
    ],
  },
  "tool.dodge-burn": {
    title: "Lighten, darken, or enrich only where you rub",
    summary: "Brightens, darkens, or changes the saturation only where you brush, to shape light and guide the eye.",
    outcome: "You see the change as you brush. Lift the pen to save the stroke.",
    steps: [
      ["Select the image", "Pick the image to adjust and turn on Dodge/Burn."],
      ["Choose the mode and strength", "Pick lighten, darken, or saturation, and start at low strength."],
      ["Build it up thinly", "Don't change everything at once. Layer short strokes and check as you go."],
    ],
    tips: ["For faces and materials, zoom in and out to make sure the overall light and dark still hold together."],
    problems: [
      ["Colors turn gray or neon", "Too much strength or saturation may have built up.", "Undo with ⌘Z, lower the strength, and build it up more gently on a new layer or a copy."],
    ],
  },
  "tool.liquify": {
    title: "Push shapes with Liquify",
    summary: "Pushes the image in the direction of your brush to fine-tune proportions and silhouettes.",
    outcome: "The area around your drag moves smoothly with it and changes shape.",
    steps: [
      ["Prepare a copy", "Duplicate an important original, or check that you can edit without changing it, then select the image."],
      ["Start with a large, gentle brush", "Use a brush wider than the part you are fixing, at low strength, and set the overall shape first."],
      ["Push a little, then look at the whole", "After each push, zoom in and out and check the silhouette."],
    ],
    tips: ["Many pushes with a small brush make the surface wavy. Fix the big flow first."],
    problems: [
      ["The line became bumpy", "The brush may be too small, or you may have pushed the same spot hard several times.", "Undo, then use a larger, gentler brush and move it only once or twice."],
    ],
  },
  "tool.comment": {
    title: "Pin a comment on the canvas",
    summary: "Put a pin where you want a review and leave a note there.",
    outcome: "A comment thread is linked to that spot on the page.",
    steps: [
      ["Choose the comment tool", "Turn on pin placement."],
      ["Click the spot", "Place the pin where it is clear what you mean, such as a balloon, a line, or a margin."],
      ["Write something they can act on", "Say what is wrong and how to change it, then post the comment."],
    ],
    tips: ["Give something that can be checked. Instead of “looks odd”, write “dialogue is cut off on phones, leave 12 px on the right”."],
    problems: [
      ["The pin no longer points at the right place", "The zoom may differ, or an element may have moved after you placed the pin.", "Check the page and the zoom, then leave a new pin on the right spot."],
    ],
  },
  "workflow.layers": {
    title: "Protect the original with layers",
    summary: "Put line art, color, balloons, and adjustments on separate layers so mistakes are easy to undo and it is clear what to fix.",
    outcome: "You can hide, compare, and fix each part without overwriting the original.",
    steps: [
      ["Split layers by role", "Separate line art, flats, shadows, balloons, and effects, and give them clear names."],
      ["Use groups and locks", "Put finished parts in a group and lock layers that must not move."],
      ["Choose ways that keep the original", "Before adjusting, prefer duplicates, masks, and smart filters that you can undo."],
    ],
    checks: ["Before each edit, check which layer is selected and whether it is locked."],
    tips: ["Names with the scene and the role are easier to find in long episodes, for example “cut03_character_shadow”."],
    problems: [
      ["I don't know which layer to fix", "The names may still be the defaults, or elements may be spread over several layers.", "Turn off the eye icons one by one to find it, then name it by its role and put it in a group."],
    ],
  },
  "workflow.brush-studio": {
    title: "Refine texture in Edit current brush",
    summary: "Change the tip, spacing, scatter, texture, pressure, color mixing, and engine to make a brush for your purpose.",
    outcome: "You can save the settings you compared in the preview as a brush preset and use it again.",
    steps: [
      ["Start from a close preset", "Duplicate the brush closest to the feel you want, such as pencil, ink, marker, or watercolor."],
      ["Change one thing at a time", "Don't change tip, spacing, texture, pressure, and mixing together. Change one and watch the preview."],
      ["Test at real size, then save", "Test at your usual zoom and speed, and save it with a name that tells what it is for."],
    ],
    tips: ["Strong texture can clump on small screens. Check it at thumbnail size too."],
    problems: [
      ["The preview and the real stroke differ", "The zoom, pressure, speed, color underneath, or render engine may differ.", "Compare with the same size, color, and pen. Turn engine and finishing options off one by one to find the cause."],
    ],
  },
  "workflow.lettering": {
    title: "Add balloons and dialogue",
    summary: "Settle the dialogue first, then refine balloon size, tail, and text emphasis together.",
    outcome: "The page has dialogue with a clear reading order and clear speakers.",
    steps: [
      ["Add dialogue line by line", "Make one block for each breath of dialogue with the text or balloon tool."],
      ["Place them in reading order", "Follow the eye, and check that balloons don't cover characters or important art."],
      ["Refine tails and spacing", "Point the tail at the speaker and keep the space around the text even."],
    ],
    tips: ["Always check text size and balloon order again in a small phone view."],
    problems: [
      ["The dialogue feels cramped or hard to read", "One balloon may hold too much text, or the padding and line spacing may be tight.", "Split the dialogue into two balloons, and adjust padding and line spacing before the text size."],
    ],
  },
  "workflow.comic-layout": {
    title: "Arrange cuts and reading flow",
    summary: "Look at cut size, gutters, eye direction, and dialogue order together to give the page rhythm.",
    outcome: "Readers move naturally to the next cut and the next line.",
    steps: [
      ["Place the big scenes first", "Decide the size of the scenes you want to stress and the ones with a lot of information."],
      ["Set the rhythm between cuts", "Keep cuts close when time continues, and widen the gutter when the scene changes."],
      ["Check it small", "Look at the whole page and at phone width to see where the eye goes."],
    ],
    tips: ["Before the details, shrink the page like a black-and-white thumbnail and check the masses of dark and light and the reading order."],
    problems: [
      ["It isn't clear where to start reading", "Cuts and balloons of similar size may compete, or the gutters may go against the flow.", "Make the first cut larger with stronger contrast, and realign the balloons in reading order."],
    ],
  },
  "workflow.export": {
    title: "Check before you export",
    summary: "Before you make a file, check size, cropped edges, text, color, hidden layers, and whether your work is saved.",
    outcome: "You get files in the right order and quality, and you can open them again to check.",
    steps: [
      ["Check pages and layers", "Check hidden, locked, and temporary layers and the page order, and clear any selection."],
      ["Look at the real reading size", "At phone width and at 100%, check text, lines, effects, and cropped edges."],
      ["Choose a format, then reopen", "Export in the format and size you need, then open the file separately for a last check."],
    ],
    checks: ["Check that your latest work is saved, and keep the original project separate from the exported files."],
    tips: ["Keep a small file for review and a final file for delivery. Fixes go faster."],
    problems: [
      ["Text or effects look different in the file", "The font, color space, blending, or export scale may differ.", "Export one page as a test and compare it with the original. Simplify the effect that causes trouble, or turn it into pixels."],
    ],
  },
  "workflow.recovery": {
    title: "Fix saving and recovery problems",
    summary: "See the real state of autosaves, checkpoints, storage, and safe mode, and choose the safest way to recover.",
    outcome: "You see what can be recovered in this browser and what you can do now.",
    steps: [
      ["Stop editing", "If saving fails or the screen looks wrong, stop and don't overwrite the current state."],
      ["Check the recovery guide", "Look at autosaves, checkpoints, storage, and the suggested actions."],
      ["Export first if you can", "If the document is still open, export it to a file before you recover or clean up storage."],
    ],
    checks: ["The recovery guide never shows 0 for something it couldn't check. It says it couldn't check."],
    tips: ["Clean up storage in small steps, after you have exported the original."],
    problems: [
      ["I can't tell if there is really nothing to recover", "The browser may block storage, or this page may not have been able to read it.", "Check the device diagnostics and browser permissions, then open the same address in the same browser and profile."],
    ],
  },
};

/** 화면 언어로 보여 줄 길잡이 글. 영어 짝이 없는 글은 받은 그대로다. */
export function guidedHelpArticleCopy(bt: Bilingual, article: StudioGuidedHelpArticle): StudioGuidedHelpArticle {
  const english = ARTICLES_EN[article.id];
  if (english === undefined) return article;
  const lines = (korean: readonly string[] | undefined, translated: readonly string[] | undefined) =>
    korean?.map((text, index) => bt(text, translated?.[index] ?? text));
  const checks = lines(article.checks, english.checks);
  const tips = lines(article.tips, english.tips);
  return {
    ...article,
    title: bt(article.title, english.title),
    eyebrow: bt(article.eyebrow, EYEBROWS_EN[article.eyebrow] ?? article.eyebrow),
    summary: bt(article.summary, english.summary),
    outcome: bt(article.outcome, english.outcome),
    steps: article.steps.map((step, index) => ({
      title: bt(step.title, english.steps[index]?.[0] ?? step.title), body: bt(step.body, english.steps[index]?.[1] ?? step.body),
    })),
    ...(checks ? { checks } : {}),
    ...(tips ? { tips } : {}),
    problems: article.problems.map((problem, index) => ({
      title: bt(problem.title, english.problems[index]?.[0] ?? problem.title),
      cause: bt(problem.cause, english.problems[index]?.[1] ?? problem.cause),
      fix: bt(problem.fix, english.problems[index]?.[2] ?? problem.fix),
    })),
    primaryAction: { ...article.primaryAction, label: bt(article.primaryAction.label, ACTIONS_EN[article.primaryAction.label] ?? article.primaryAction.label) },
  };
}

export function guidedHelpCategoryName(bt: Bilingual, category: StudioGuidedHelpCategory, label: string): string {
  return bt(label, CATEGORIES_EN[category]);
}

export function guidedHelpIntentCopy(bt: Bilingual, { id, label, description }: StudioGuidedHelpIntent): Pick<StudioGuidedHelpIntent, "label" | "description"> {
  const english = INTENTS_EN[id];
  return english === undefined ? { label, description } : { label: bt(label, english[0]), description: bt(description, english[1]) };
}

/** 영어로 찾아도 글이 나오게 검색 글에 더하는 말. */
export function guidedHelpEnglishText(articleId: string): readonly string[] {
  const english = ARTICLES_EN[articleId];
  if (english === undefined) return [];
  return [english.title, english.summary, english.outcome, ...english.steps.flat(), ...(english.checks ?? []), ...(english.tips ?? []), ...english.problems.flat()];
}
