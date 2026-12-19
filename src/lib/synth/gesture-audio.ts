import { gestureValues, type Gesture, type GestureTarget } from "./gesture";

type Axis = keyof ReturnType<typeof gestureValues>;
const axes: Axis[] = ["tone", "gain", "pan"];

/** Loop the control signal on the same clock as the notes. A critically damped
 * low-pass smooths finger steps, changes of source and the loop seam. */
export class GestureAudio {
  private ctx: BaseAudioContext;
  private controls: Record<Axis, ConstantSourceNode>;
  private inputs: Record<Axis, BiquadFilterNode>;
  private loops: AudioBufferSourceNode[] = [];

  constructor(ctx: BaseAudioContext, filter: BiquadFilterNode, master: GainNode, output: AudioNode) {
    this.ctx = ctx;
    const level = ctx.createGain();
    const stereo = ctx.createStereoPanner();
    level.channelCount = 2;
    level.channelCountMode = "explicit";
    const input = (param: AudioParam) => {
      const node = ctx.createBiquadFilter();
      node.frequency.value = 32;
      node.Q.value = -6.1;
      node.connect(param);
      return node;
    };
    const control = (axis: Axis) => {
      const node = ctx.createConstantSource();
      node.offset.value = 0;
      node.connect(this.inputs[axis]);
      node.start();
      return node;
    };
    this.inputs = { tone: input(filter.detune), gain: input(level.gain), pan: input(stereo.pan) };
    this.controls = { tone: control("tone"), gain: control("gain"), pan: control("pan") };
    master.disconnect(output);
    master.connect(level).connect(stereo).connect(output);
  }

  private clearLoops() {
    for (const source of this.loops) {
      source.stop();
      source.disconnect();
    }
    this.loops = [];
  }

  live(target: GestureTarget, value: number) {
    this.clearLoops();
    const values = gestureValues(target, value);
    for (const axis of axes) this.controls[axis].offset.value = values[axis];
  }

  stop() { this.live("cutoff", .5); }

  play(gesture: Gesture, origin: number, seconds: number, holdAt?: number) {
    this.stop();
    const path = gesture.path;
    if (!gesture.enabled || !path || seconds <= 0) return;
    const ctx = this.ctx;
    // An offline chord export includes the previous pass before time zero.
    // An edit mid-pass resumes at the current playhead.
    const now = ctx.currentTime;
    const cycles = (now - origin) / seconds;
    const phase = cycles - Math.floor(cycles);
    const points = path.map(v => gestureValues(gesture.target, v));
    for (const axis of axes) {
      if (!points.some(p => p[axis] !== 0)) continue;
      const buffer = ctx.createBuffer(1, path.length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      points.forEach((p, i) => { data[i] = p[axis]; });
      const source = ctx.createBufferSource();
      source.loop = true;
      source.buffer = buffer;
      source.playbackRate.value = buffer.duration / seconds;
      source.connect(this.inputs[axis]);
      source.start(now, phase * buffer.duration);
      if (holdAt !== undefined) {
        // Do not repeat the opening gesture over the release of a finite take.
        source.stop(holdAt);
        this.controls[axis].offset.setValueAtTime(data[data.length - 1], holdAt);
      }
      this.loops.push(source);
    }
  }

  dispose() {
    this.clearLoops();
    for (const axis of axes) this.controls[axis].stop();
  }
}
