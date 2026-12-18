import { lfoHz, sampleLfo, wrap, type Lfo, type Lfos, type LfoIndex } from "./lfo";

/** All rate, phase and routing work happens on the audio clock. RAF only reads it. */
type Clock = { time: number; phase: number; rate: number };
function phaseAt(clock: Clock, time: number) {
  return wrap(clock.phase + (time - clock.time) * clock.rate);
}

const fade = .012;
const tableSize = 4096;
type Source = { node: AudioBufferSourceNode; level: GainNode; start: number; fading: boolean };

class Channel {
  private ctx: BaseAudioContext;
  private input: BiquadFilterNode;
  private pitch: GainNode;
  private cutoff: GainNode;
  private pan: GainNode;
  private amount: GainNode;
  readonly volume: GainNode;
  private source?: Source;
  private clock?: Clock;
  private previous?: Lfo;

  constructor(ctx: BaseAudioContext, pitch: GainNode, filter: BiquadFilterNode, panner: StereoPannerNode) {
    this.ctx = ctx;
    // Round the sharp edges of steps and square waves before distributing them.
    this.input = ctx.createBiquadFilter();
    this.input.frequency.value = 180;
    this.input.Q.value = -6.1;
    const route = () => {
      const gain = ctx.createGain();
      this.input.connect(gain);
      return gain;
    };
    this.pitch = route();
    this.pitch.connect(pitch);
    this.cutoff = route();
    this.cutoff.connect(filter.detune);
    this.pan = route();
    this.pan.connect(panner.pan);
    this.volume = ctx.createGain();
    this.amount = route();
    this.amount.connect(this.volume.gain);
  }

  phase(now: number) {
    return this.clock ? phaseAt(this.clock, now) : (this.previous?.phase ?? 0) / 360;
  }

  private retire(now: number) {
    const old = this.source;
    if (!old) return;
    const gain = old.level.gain;
    // A second pointer sample may arrive before the previous crossfade ends.
    const here = old.fading ? Math.min(1, Math.max(0, (now - old.start) / fade)) : 1;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(here, now);
    gain.linearRampToValueAtTime(0, now + fade);
    old.node.stop(now + fade);
    old.node.onended = () => { old.node.disconnect(); old.level.disconnect(); };
    this.source = undefined;
  }

  update(lfo: Lfo, bpm: number, origin?: number) {
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const prev = this.previous;
    const rate = lfoHz(lfo, bpm) * (lfo.reverse ? -1 : 1);
    const change = !prev || prev.path !== lfo.path || rate !== this.clock?.rate ||
      prev.phase !== lfo.phase || origin !== undefined;
    this.previous = lfo;

    if (change) {
      // Start immediately, including during a lead-in. At origin both channels
      // will reach their authored phases together. Rate edits retain position.
      const phase = origin !== undefined || !this.clock || !prev
        ? wrap(lfo.phase / 360 + (now - (origin ?? now)) * rate)
        : wrap(this.phase(now) + (lfo.phase - prev.phase) / 360);
      this.clock = { phase, time: now, rate };
    }
    // Keep a silent channel on the same clock so bypass is reversible mid-bar.
    if (!lfo.enabled) {
      this.retire(now);
    } else if (change || !this.source) {
      const phase = this.phase(now);
      this.retire(now);
      const node = ctx.createBufferSource();
      const buffer = ctx.createBuffer(1, tableSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        data[i] = sampleLfo(lfo.path, phase + Math.sign(rate) * i / data.length);
      }
      node.buffer = buffer;
      node.loop = true;
      node.playbackRate.value = Math.abs(rate) * buffer.duration;
      const level = ctx.createGain();
      if (prev) {
        level.gain.setValueAtTime(0, now);
        level.gain.linearRampToValueAtTime(1, now + fade);
      }
      node.connect(level).connect(this.input);
      node.start(now);
      this.source = { node, level, start: now, fading: Boolean(prev) };
    }

    const depth = lfo.enabled ? lfo.depth : 0;
    function set(node: GainNode, value: number) {
      if (prev) node.gain.setTargetAtTime(value, now, .005);
      else node.gain.value = value;
    }
    set(this.pitch, depth * lfo.pitch);
    set(this.cutoff, depth * lfo.cutoff * 100);
    set(this.pan, depth * lfo.pan / 100);
    // Two independent attenuators in series. Even opposite full-depth shapes
    // can never boost the output or drive the envelope through zero.
    const amount = depth * lfo.tremolo / 200;
    set(this.amount, amount);
    set(this.volume, 1 - Math.abs(amount));
  }

  stop() {
    this.source?.node.stop();
    this.source = undefined;
  }
}

export class LfoRack {
  private pitch: GainNode;
  private channels: Channel[];

  constructor(ctx: BaseAudioContext, filter: BiquadFilterNode, input: GainNode, output: GainNode) {
    this.pitch = ctx.createGain();
    const pan = ctx.createStereoPanner();
    this.channels = [0, 1].map(() => new Channel(ctx, this.pitch, filter, pan));
    // Always feed a stereo pair to the panner. Its mono centre law would
    // otherwise attenuate a dry mono patch by 3 dB even with pan at zero.
    this.channels[0].volume.channelCount = 2;
    this.channels[0].volume.channelCountMode = "explicit";
    input.connect(this.channels[0].volume).connect(this.channels[1].volume).connect(pan).connect(output);
  }
  update(pair: Lfos, bpm: number, origin?: number) {
    this.channels.forEach((channel, i) => channel.update(pair[i], bpm, origin));
  }
  phase(index: LfoIndex, time: number) { return this.channels[index].phase(time); }
  attach(osc: OscillatorNode) { this.pitch.connect(osc.detune); }
  detach(osc: OscillatorNode) {
    try { this.pitch.disconnect(osc.detune); } catch { /* idempotent voice cleanup */ }
  }
  dispose() { this.channels.forEach(c => c.stop()); }
}
