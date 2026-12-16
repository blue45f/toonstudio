/** Web Audio SFX · BGM 전용 버스 노드 그래프 생성기. */

export function createSfxBusNode(ctx: AudioContext, master: AudioNode): GainNode {
  const input = ctx.createGain();
  const highpass = ctx.createBiquadFilter();
  const lowpass = ctx.createBiquadFilter();
  const compressor = ctx.createDynamicsCompressor();

  input.gain.setValueAtTime(0.86, ctx.currentTime);
  highpass.type = "highpass";
  highpass.frequency.setValueAtTime(85, ctx.currentTime);
  highpass.Q.setValueAtTime(0.55, ctx.currentTime);
  lowpass.type = "lowpass";
  lowpass.frequency.setValueAtTime(6400, ctx.currentTime);
  lowpass.Q.setValueAtTime(0.45, ctx.currentTime);
  compressor.threshold.setValueAtTime(-20, ctx.currentTime);
  compressor.knee.setValueAtTime(18, ctx.currentTime);
  compressor.ratio.setValueAtTime(3, ctx.currentTime);
  compressor.attack.setValueAtTime(0.004, ctx.currentTime);
  compressor.release.setValueAtTime(0.12, ctx.currentTime);

  input.connect(highpass);
  highpass.connect(lowpass);
  lowpass.connect(compressor);
  compressor.connect(master);
  return input;
}

export function createBgmBusNode(ctx: AudioContext, master: AudioNode, initialBgmGain: number): GainNode {
  const input = ctx.createGain();
  const highpass = ctx.createBiquadFilter();
  const lowpass = ctx.createBiquadFilter();
  const compressor = ctx.createDynamicsCompressor();
  const dry = ctx.createGain();
  const wet = ctx.createGain();
  const convolver = ctx.createConvolver();

  input.gain.setValueAtTime(initialBgmGain, ctx.currentTime);
  highpass.type = "highpass";
  highpass.frequency.setValueAtTime(38, ctx.currentTime);
  highpass.Q.setValueAtTime(0.55, ctx.currentTime);
  lowpass.type = "lowpass";
  lowpass.frequency.setValueAtTime(9200, ctx.currentTime);
  lowpass.Q.setValueAtTime(0.35, ctx.currentTime);
  compressor.threshold.setValueAtTime(-19, ctx.currentTime);
  compressor.knee.setValueAtTime(22, ctx.currentTime);
  compressor.ratio.setValueAtTime(2.4, ctx.currentTime);
  compressor.attack.setValueAtTime(0.018, ctx.currentTime);
  compressor.release.setValueAtTime(0.32, ctx.currentTime);
  dry.gain.setValueAtTime(0.92, ctx.currentTime);
  wet.gain.setValueAtTime(0.11, ctx.currentTime);

  const seconds = 1.35;
  const frames = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const impulse = ctx.createBuffer(2, frames, ctx.sampleRate);
  for (let channel = 0; channel < impulse.numberOfChannels; channel += 1) {
    const data = impulse.getChannelData(channel);
    let seed = (0x9e3779b9 ^ (channel * 0x85ebca6b)) >>> 0;
    for (let index = 0; index < frames; index += 1) {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      const noise = (seed >>> 0) / 2147483648 - 1;
      const envelope = (1 - index / frames) ** 3.2;
      data[index] = noise * envelope;
    }
  }
  convolver.buffer = impulse;

  input.connect(highpass);
  highpass.connect(lowpass);
  lowpass.connect(compressor);
  compressor.connect(dry);
  dry.connect(master);
  compressor.connect(convolver);
  convolver.connect(wet);
  wet.connect(master);
  return input;
}
