export type TestTapChannel =
  | "tool"
  | "command"
  | "shortcut"
  | "panel-dock"
  | "autosave"
  | "layout";

export interface TestTapEvent<T = unknown> {
  readonly channel: TestTapChannel;
  readonly name: string;
  readonly timestampMs: number;
  readonly detail?: T;
}

export interface EditorTestTap {
  readonly emit: <T = unknown>(channel: TestTapChannel, name: string, detail?: T) => void;
  readonly events: (channel?: TestTapChannel) => readonly TestTapEvent[];
  readonly clear: () => void;
}

export function createTestTap(maxEvents = 256): EditorTestTap {
  const buffer: TestTapEvent[] = [];
  const cap = Math.max(16, maxEvents);

  function emit<T = unknown>(channel: TestTapChannel, name: string, detail?: T): void {
    if (buffer.length >= cap) {
      buffer.shift();
    }
    buffer.push({ channel, name, timestampMs: Date.now(), detail });
  }

  function events(channel?: TestTapChannel): readonly TestTapEvent[] {
    if (!channel) return [...buffer];
    return buffer.filter((entry) => entry.channel === channel);
  }

  function clear(): void {
    buffer.length = 0;
  }

  return { emit, events, clear };
}
