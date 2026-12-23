import type { LocalMusicTrack } from "./studio-music-client";
import type { MusicBrief } from "@toonstudio/contracts/studio-music";

import { buildFlowItemMusicBrief } from "./flow-sound-brief";
import type { FlowImportableItem } from "./flow-sound-brief";
import { importExternalMusicTrack } from "./studio-music-import";

/** 내장 소리 하나를 받아 검사하고 보관함에 넣을 곡으로 만든다. 누르기 전에는 아무것도 받지 않는다. */
export async function importFlowSound(
  item: FlowImportableItem,
  brief: MusicBrief,
  ownerId: string,
  ko: boolean,
): Promise<LocalMusicTrack> {
  const t = (koText: string, enText: string) => (ko ? koText : enText);
  const { id, src, labelKo, labelEn } = item.data;
  let response: Response;
  try {
    response = await fetch(src);
  } catch {
    throw new Error(
      t(
        `오프라인이거나 네트워크가 끊겨 ${labelKo} 음원을 가져오지 못했어요. 연결을 확인한 뒤 다시 시도해 주세요.`,
        `Could not load ${labelEn} while offline or disconnected. Check your connection and try again.`,
      ),
    );
  }
  if (!response.ok) {
    throw new Error(
      t(
        `${labelKo} 음원을 불러오지 못했어요 (HTTP ${response.status}). 잠시 후 다시 시도해 주세요.`,
        `Could not load ${labelEn} (HTTP ${response.status}). Please try again later.`,
      ),
    );
  }
  const file = new File([await response.arrayBuffer()], `${id}.mp3`, { type: "audio/mpeg" });
  return importExternalMusicTrack(file, "ace-step-local", buildFlowItemMusicBrief(item, brief, ko), ownerId);
}
