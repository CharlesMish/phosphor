/** Exercise the actual audio parameters and timing, independently of the visual playheads. */
export async function checkLfos(page, check) {
  const stats = await page.evaluate(async () => {
    const { LfoRack } = await import('/phosphor/src/lib/synth/lfo-audio.ts');
    const { defaultLfos, lfoShape } = await import('/phosphor/src/lib/synth/lfo.ts');
    const rate = 48000;
    // A unity input allows direct measurement of the two serial attenuators.
    const ctx = new OfflineAudioContext(2, 2 * rate, rate);
    const input = ctx.createGain(), output = ctx.createGain(), dc = ctx.createConstantSource();
    dc.connect(input); dc.start(); output.connect(ctx.destination);
    const rack = new LfoRack(ctx, ctx.createBiquadFilter(), input, output);
    const pair = defaultLfos();
    Object.assign(pair[0], { enabled:true, beats:2, cutoff:0, tremolo:100 });
    Object.assign(pair[1], { enabled:true, hz:2, pitch:0, tremolo:-70, reverse:true, phase:90, path:lfoShape('Sine') });
    const lead = .185;
    rack.update(pair, 120, lead);
    const rendered = await ctx.startRendering();
    const left = rendered.getChannelData(0);
    let worst = 0;
    for (let i = 2000; i < left.length; i++) {
      const t = i / rate - lead;
      const ideal = (.5 + .5 * Math.sin(2*Math.PI*t)) * (.65 - .35 * Math.cos(4*Math.PI*t));
      worst = Math.max(worst, Math.abs(left[i] - ideal));
    }
    // Pitch must reach each oscillator's detune. Hard right also checks the
    // panner and an octave of cutoff modulation on a low, narrow-band input.
    async function tone(pitch, pan, cutoff) {
      const context = new OfflineAudioContext(2, rate, rate);
      const a = context.createGain(), b = context.createGain(), filter = context.createBiquadFilter();
      const osc = context.createOscillator();
      osc.frequency.value = 440;
      filter.frequency.value = 220;
      osc.connect(filter).connect(a);
      b.connect(context.destination);
      const bank = new LfoRack(context, filter, a, b);
      const lfos = defaultLfos();
      Object.assign(lfos[0], { enabled:true, pitch, pan, cutoff, path:lfos[0].path.map(() => 1) });
      bank.update(lfos, 120);
      bank.attach(osc);
      osc.start();
      const buffer = await context.startRendering();
      const r = buffer.getChannelData(1), l = buffer.getChannelData(0);
      let crossings = 0, peak = 0, opposite = 0;
      for (let i = 4800; i < r.length; i++) {
        if (r[i] >= 0 && r[i-1] < 0) crossings++;
        peak = Math.max(peak, Math.abs(r[i]));
        opposite = Math.max(opposite, Math.abs(l[i]));
      }
      return { hz:crossings / .9, peak, opposite };
    }
    return { worst, dry:await tone(0,0,0), moved:await tone(50,100,12) };
  });
  check('two audio-rate shapes follow phase, reverse, tempo and a pre-roll', stats.worst < .025, stats);
  check('signed depths reach filter, oscillator detune and stereo pan',
    Math.abs(stats.moved.hz - 440*2**(50/1200)) < 1.2 && stats.moved.opposite < .0001 &&
    stats.moved.peak > stats.dry.peak * 2.5, stats);

  const button = name => page.getByRole('button', {name, exact:true});
  await button('Session').click();
  page.once('dialog', d => d.accept());
  await button('The Last Ferry · Twin LFOs').click();
  await button('Play with notes').click();
  await button('Stop both').waitFor();
  await page.waitForFunction(async () => {
    const { synth } = await import('/phosphor/src/lib/synth/engine.ts');
    return synth.measurePeak() > .001;
  }, null, {timeout:8000});
  const curves = () => page.evaluate(async () => {
    const { captureSession } = await import('/phosphor/src/lib/synth/session-apply.ts');
    return captureSession().lfos.map(l => JSON.stringify(l.path));
  });
  const original = await curves();
  const rect = await page.getByLabel('LFO 2 drawing').boundingBox();
  await page.mouse.move(rect.x + 3, rect.y + 5);
  await page.mouse.down();
  await page.mouse.move(rect.x + rect.width * .6, rect.y + rect.height * .8, {steps:5});
  await page.mouse.up();
  const drawn = await curves();
  await button('Undo LFO drawing').click();
  const undo = await curves();
  await button('Redo LFO drawing').click();
  check('a live stroke and its undo affect only the edited LFO',
    original[0] === drawn[0] && original[1] !== drawn[1] && original[1] === undo[1] && (await curves())[1] === drawn[1]);
  await button('LFO 2 enabled').click();
  await page.waitForTimeout(120);
  await button('LFO 2 enabled').click();
  const relative = await page.evaluate(async () => {
    const { synth } = await import('/phosphor/src/lib/synth/engine.ts');
    const delta = synth.lfoPhase(1) - 4*synth.lfoPhase(0);
    return Math.abs(delta - Math.round(delta));
  });
  check('bypassed channel rejoins in phase', relative < .01, relative);
  await button('Stop both').click();
}
