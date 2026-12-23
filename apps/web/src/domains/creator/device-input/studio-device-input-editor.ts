/**
 * `/devices`에서 정한 대로 발판 페달·게임패드·MIDI 기기의 입력을 편집기에서 실행하고, 도구 단축키를 누르는 동안만
 * 그 도구를 쓰게 한다. 편집기가 열린 뒤에 불러온다.
 */
import { studioActionKeyPress } from "../shortcuts/studio-action-key-press";
import { installStudioCommandKeys } from "../shortcuts/studio-command-key-channel";
import { studioInputGoesElsewhere } from "../shortcuts/studio-quick-launcher-key";
import type { StudioAppSettings } from "../studio-app-settings";
import { createStudioDeviceInputRunner, type StudioDeviceInputEditor } from "./studio-device-input-runner";
import { readStudioDeviceInput, studioDeviceInputUsesMidi, subscribeStudioDeviceInput } from "./studio-device-input-settings";
import {
  listenStudioDeviceKeys,
  listenStudioGamepads,
  listenStudioMidi,
  studioMidiAllowed,
} from "./studio-device-input-source";
import {
  holdStudioTool,
  rememberStudioTool,
  studioToolComesBack,
  studioToolShortcut,
  type StudioHeldToolEditor,
} from "./studio-held-tool";
import { listenStudioSpringLoadedTools } from "./studio-spring-loaded-tools";

/** 편집기가 기기 입력에 내주는 것. 렌더마다 새로 만들어도 된다. */
export interface StudioDeviceInputHost extends StudioHeldToolEditor, Pick<StudioDeviceInputEditor, "scrollBy" | "strokeActive"> {
  /** 편집기의 단축키 처리기. */
  readonly pressShortcut: (press: KeyboardEvent, shortcuts: StudioAppSettings["shortcuts"]) => void;
  readonly settings: () => StudioAppSettings;
  readonly onCanvas: (target: Node) => boolean;
  /** 선화 레이어를 새로 만들어 그리기 대상으로 삼는다. */
  readonly createDrawingLayer: () => void;
  /** 뗀 뒤에도 채우기나 픽셀 선택을 계산하고 있다. 이때 도구를 바꾸면 결과가 사라진다. */
  readonly calculating: () => boolean;
}

/** 초점이 남아 있어도 글자를 입력하는 것이 아닌 칸. 크기 막대를 끈 뒤에도 페달이 들어야 한다. */
const NOT_TYPING = "input:is([type='range'], [type='checkbox'], [type='radio'], [type='color'], [type='button'])";

const acceptsDeviceInput = (): boolean => {
  const focused = document.activeElement;
  return !studioInputGoesElsewhere(focused?.matches(NOT_TYPING) ? null : focused);
};

export function attachStudioDeviceInput(view: Window, host: () => StudioDeviceInputHost): () => void {
  let settings = readStudioDeviceInput();
  let stopped = false;
  let stopMidi: (() => void) | null = null;
  let connectingMidi = false;
  const run: StudioDeviceInputEditor["run"] = (action) => {
    const { press, shortcuts } = studioActionKeyPress(action);
    host().pressShortcut(press, shortcuts);
  };
  const runner = createStudioDeviceInputRunner({
    settings: () => settings,
    editor: {
      run,
      hold: (tool) => holdStudioTool(tool, host, run),
      scrollBy: (x, y) => host().scrollBy(x, y),
      strokeActive: () => host().strokeActive(),
    },
    accepts: acceptsDeviceInput,
    view,
  });
  const connectMidi = async () => {
    if (stopped || stopMidi || connectingMidi || !studioDeviceInputUsesMidi(settings)) return;
    connectingMidi = true;
    try {
      if (!(await studioMidiAllowed(view)) || stopped) return;
      const stop = await listenStudioMidi(view, runner).catch(() => null);
      if (stopped || stopMidi) stop?.();
      else stopMidi = stop;
    } finally { connectingMidi = false; }
  };
  const stopKeys = listenStudioDeviceKeys(view, (input) => settings.buttons[input] !== undefined && acceptsDeviceInput(), runner.button);
  const stopGamepads = listenStudioGamepads(view, runner);
  const stopToolKeys = listenStudioSpringLoadedTools(view, {
    shortcuts: () => host().settings().shortcuts,
    enabled: () => host().settings().other.holdToolKeys,
    accepts: acceptsDeviceInput,
    activeTool: () => studioToolShortcut(host()),
    remember: () => (studioToolComesBack(host()) ? rememberStudioTool(host, run) : null),
    onCanvas: (target) => target instanceof Node && host().onCanvas(target),
    strokeActive: () => host().strokeActive(),
    calculating: () => host().calculating(),
    run,
  });
  const stopCommandKeys = installStudioCommandKeys((action) => {
    if (action === "new-layer") host().createDrawingLayer();
    else if (action === "tool-hand") host().activateHand();
    else run(action);
  });
  const stopSettings = subscribeStudioDeviceInput(view, () => {
    settings = readStudioDeviceInput();
    void connectMidi();
  });
  void connectMidi();
  return () => {
    stopped = true;
    stopSettings();
    stopCommandKeys();
    stopKeys();
    stopGamepads();
    stopToolKeys();
    stopMidi?.();
    runner.stop();
  };
}
