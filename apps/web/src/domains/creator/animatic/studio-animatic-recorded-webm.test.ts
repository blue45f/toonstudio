import { describe, expect, it } from "vitest";

import { EBML_ID, ebmlElement, ebmlIdBytes, ebmlUintBytes } from "../studio-webcodecs-webm";
import { finalizeStudioAnimaticRecordedWebm } from "./studio-animatic-recorded-webm";

const join = (...parts: Uint8Array[]) => new Uint8Array(Buffer.concat(parts));
const uint = (id: number, value: number) => ebmlElement(id, ebmlUintBytes(value));
const text = (id: number, value: string) => ebmlElement(id, new TextEncoder().encode(value));
const unknown = Uint8Array.of(0x01, 255, 255, 255, 255, 255, 255, 255);
function streamingFixture(lastVideoMs = 1000, lastAudioMs = lastVideoMs, blockGroupEnding = false) {
  const header = ebmlElement(EBML_ID.ebml, text(EBML_ID.docType, "webm"));
  const info = ebmlElement(EBML_ID.info, uint(EBML_ID.timestampScale, 1000000));
  const tracks = ebmlElement(EBML_ID.tracks, join(
    ebmlElement(EBML_ID.trackEntry, join(uint(EBML_ID.trackNumber, 1), uint(EBML_ID.trackType, 1), text(EBML_ID.codecId, "V_VP9"))),
    ebmlElement(EBML_ID.trackEntry, join(uint(EBML_ID.trackNumber, 2), uint(EBML_ID.trackType, 2), text(EBML_ID.codecId, "A_OPUS"))),
  ));
  const video = ebmlElement(EBML_ID.simpleBlock, Uint8Array.of(0x81, 0, 0, 0x80, 91, 92, 93));
  const audio = ebmlElement(EBML_ID.simpleBlock, Uint8Array.of(0x82, 0, 0, 0x80, 81, 82, 83));
  const cluster = (at: number, ...packets: Uint8Array[]) => join(ebmlIdBytes(EBML_ID.cluster), unknown, uint(EBML_ID.timestamp, at), ...packets);
  const lastVideo = blockGroupEnding
    ? ebmlElement(EBML_ID.blockGroup, ebmlElement(EBML_ID.block, Uint8Array.of(0x81, 0, 0, 0, 91, 92, 93)))
    : video;
  const tail = lastAudioMs === lastVideoMs
    ? cluster(lastVideoMs, lastVideo, audio)
    : join(cluster(lastVideoMs, lastVideo), cluster(lastAudioMs, audio));
  return { blob: new Blob([join(header, ebmlIdBytes(EBML_ID.segment), unknown, info, tracks, cluster(0, video, audio), tail)], { type: "video/webm;codecs=vp9,opus" }), video, audio };
}

describe("finalizing recorded storyboard video", () => {
  it("adds finite duration and a seek index while preserving both media tracks across streaming clusters", async () => {
    const fixture = streamingFixture();
    const output = await finalizeStudioAnimaticRecordedWebm(fixture.blob, 2400);
    const bytes = Buffer.from(await output.arrayBuffer());
    const durationAt = bytes.indexOf(Buffer.from(ebmlIdBytes(EBML_ID.duration)));
    expect(durationAt).toBeGreaterThan(0);
    expect(bytes[durationAt + 2]).toBe(0x88);
    expect(bytes.readDoubleBE(durationAt + 3)).toBe(2400);
    expect(bytes.indexOf(Buffer.from(ebmlIdBytes(EBML_ID.seekHead)))).toBeGreaterThan(0);
    expect(bytes.indexOf(Buffer.from(ebmlIdBytes(EBML_ID.cues)))).toBeGreaterThan(0);
    for (const packet of [fixture.video, fixture.audio]) {
      const first = bytes.indexOf(packet);
      expect(first).toBeGreaterThan(0);
      expect(bytes.indexOf(packet, first + 1)).toBeGreaterThan(first);
      expect(bytes.indexOf(packet, bytes.indexOf(packet, first + 1) + 1)).toBe(-1);
    }
    expect(bytes.includes(Buffer.from("V_VP9"))).toBe(true);
    expect(bytes.includes(Buffer.from("A_OPUS"))).toBe(true);
    expect(output.type).toBe(fixture.blob.type);
    const again = await finalizeStudioAnimaticRecordedWebm(output, 2400);
    expect(Buffer.from(await again.arrayBuffer())).toEqual(bytes);
  });
  it("rejects a short video track even when the audio and declared duration reach the ending", async () => {
    const { blob } = streamingFixture(1000, 2400);
    await expect(finalizeStudioAnimaticRecordedWebm(blob, 2400, { minVideoTimestampMs: 1900 })).rejects.toThrow("끝 장면");
  });
  it.each([false, true])("accepts a real ending video packet (BlockGroup=%s)", async (blockGroupEnding) => {
    const { blob } = streamingFixture(2380, 2400, blockGroupEnding);
    await expect(finalizeStudioAnimaticRecordedWebm(blob, 2400, { minVideoTimestampMs: 1900 })).resolves.toBeInstanceOf(Blob);
  });
  it("rejects truncated containers and invalid duration before publishing corrupt exports", async () => {
    const { blob } = streamingFixture();
    await expect(finalizeStudioAnimaticRecordedWebm(blob, Number.NaN)).rejects.toThrow("길이");
    await expect(finalizeStudioAnimaticRecordedWebm(blob.slice(0, -1), 2400)).rejects.toThrow("범위");
    await expect(finalizeStudioAnimaticRecordedWebm(new Blob([new Uint8Array(20)]), 2400)).rejects.toThrow("헤더");
  });

  it("delimits unknown-size clusters before Segment-level Tags/Chapters/Attachments without breaking on Cluster CRC-32", async () => {
    const header = ebmlElement(EBML_ID.ebml, text(EBML_ID.docType, "webm"));
    const info = ebmlElement(EBML_ID.info, uint(EBML_ID.timestampScale, 1000000));
    const tracks = ebmlElement(EBML_ID.tracks, ebmlElement(EBML_ID.trackEntry, join(
      uint(EBML_ID.trackNumber, 1), uint(EBML_ID.trackType, 1), text(EBML_ID.codecId, "V_VP9"),
    )));
    const crc = ebmlElement(0xbf, Uint8Array.of(1, 2, 3, 4));
    const video = ebmlElement(EBML_ID.simpleBlock, Uint8Array.of(0x81, 0, 0, 0x80, 91, 92, 93));
    const cluster = join(ebmlIdBytes(EBML_ID.cluster), unknown, crc, uint(EBML_ID.timestamp, 0), video);
    const tags = ebmlElement(0x1254c367, text(0x45a3, "TOONSTUDIO_TAG"));
    const chapters = ebmlElement(0x1043a770, text(0x45a3, "TOONSTUDIO_CHAPTER"));
    const attachments = ebmlElement(0x1941a469, text(0x466e, "cover.png"));
    const blob = new Blob([join(header, ebmlIdBytes(EBML_ID.segment), unknown, info, tracks, cluster, tags, chapters, attachments)], {
      type: "video/webm;codecs=vp9",
    });

    const output = await finalizeStudioAnimaticRecordedWebm(blob, 1500, { minVideoTimestampMs: 0 });
    const outBytes = Buffer.from(await output.arrayBuffer());
    expect(outBytes.includes(Buffer.from("TOONSTUDIO_TAG"))).toBe(true);
    expect(outBytes.includes(Buffer.from("TOONSTUDIO_CHAPTER"))).toBe(true);
    expect(outBytes.includes(Buffer.from("cover.png"))).toBe(true);
    // Finalized cluster should have finite size ending before Tags, not swallowing Tags into Cluster.
    const clusterAt = outBytes.indexOf(Buffer.from(ebmlIdBytes(EBML_ID.cluster)));
    const tagsAt = outBytes.indexOf(Buffer.from(ebmlIdBytes(0x1254c367)));
    expect(clusterAt).toBeGreaterThan(0);
    expect(tagsAt).toBeGreaterThan(clusterAt);
    expect(outBytes.subarray(clusterAt, tagsAt).includes(Buffer.from("TOONSTUDIO_TAG"))).toBe(false);
  });
});
