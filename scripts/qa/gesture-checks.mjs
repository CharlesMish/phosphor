/** Test the rendered signal as well as the performance controls. */
export async function checkGestures(page, check) {
  const levels = await page.evaluate(async () => {
    const { GestureAudio } = await import('/phosphor/src/lib/synth/gesture-audio.ts');
    const { GESTURE_SIZE } = await import('/phosphor/src/lib/synth/gesture.ts');
    const { renderChordLoop } = await import('/phosphor/src/lib/synth/chord-loop-render.ts');
    const { createFactorySession } = await import('/phosphor/src/lib/synth/session-apply.ts');
    const rate = 48000, ctx = new OfflineAudioContext(2, rate*3, rate);
    const dc = ctx.createConstantSource(), input = ctx.createGain();
    dc.connect(input).connect(ctx.destination);
    dc.start();
    const bus = new GestureAudio(ctx, ctx.createBiquadFilter(), input, ctx.destination);
    const path = Array.from({length: GESTURE_SIZE}, (_,i) => i/GESTURE_SIZE);
    bus.play({enabled:true, target:'level', path}, .25, 1, 2.25);
    const signal = (await ctx.startRendering()).getChannelData(0);
    const probes = [.5, 1, 1.5, 2, 2.6].map(t => signal[Math.floor(rate*t)]);
    const s = createFactorySession();
    s.gesture = {enabled:true, target:'level', path};
    s.envelope = {attack:.01, release:.05};
    s.motion.bpm = 120;
    const rendered = await renderChordLoop(s, {
      chords:[{notes:[60,67],beats:2}], transpose:0, times:2, ending:'loop',
    });
    const peaks = [.15,.8,1.15,1.8].map(t => {
      const p = Math.round(t*rate);
      return Math.max(...rendered.channels[0].slice(p,p+1500).map(Math.abs));
    });
    return {probes, peaks};
  });
  check('gesture audio tracks pre-roll and holds the final value through release',
    levels.probes.every((n,i) => Math.abs(n - [.28,.76,.28,.76,1][i]) < .025), levels);
  check('chord WAV repeats the gesture once per progression', levels.peaks[0] > 0 &&
    levels.peaks[1] > levels.peaks[0]*2 && levels.peaks[3] > levels.peaks[2]*2, levels.peaks);

  const button = name => page.getByRole('button', {name, exact:true});
  const state = () => page.evaluate(async () => {
    const { captureSession } = await import('/phosphor/src/lib/synth/session-apply.ts');
    const { gesture, noteLoop } = captureSession();
    return {gesture, notes:JSON.stringify(noteLoop)};
  });
  await button('Session').click();
  page.once('dialog', d => d.accept());
  await button('Shore Lights · Performance').click();
  const first = await state();
  await button('Record gesture').click();
  const box = await page.getByLabel('Performance strip').boundingBox();
  await page.mouse.move(box.x + box.width * .06, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * .93, box.y + 23, {steps:6});
  await page.mouse.up();
  const pending = await state();
  check('open pass does not leak into the saved session',
    JSON.stringify(first) === JSON.stringify(pending));
  await button('Keep pass').click();
  await button('Stop performance').click();
  const recorded = await state();
  check('recording movement preserves the take and holds the last point',
    recorded.notes === first.notes && recorded.gesture.path.at(-1) > .9 &&
    Math.min(...recorded.gesture.path) < .1);
  await button('Reverse').click();
  await button('Pan').click();
  const reversed = await state();
  check('the same hand movement can be reversed and reassigned',
    reversed.gesture.target === 'pan' && reversed.gesture.path[0] === recorded.gesture.path.at(-1));
  await button('Undo gesture').click();
  await button('Undo gesture').click();
  await button('Record gesture').click();
  await page.keyboard.press('Escape');
  check('undo and panic preserve the previous completed pass',
    JSON.stringify(recorded) === JSON.stringify(await state()));

  await button('Session').click();
  page.once('dialog', d => d.accept());
  await button('New session').click();
  await button('Perform').click();
  // Prior chord tests leave a progression in browser storage across sessions.
  await page.getByLabel('Performance backing', { exact:true }).selectOption('notes');
  await button('Record both').click();
  await page.evaluate(async () => {
    const { performanceInput } = await import('/phosphor/src/lib/synth/looper-runtime.ts');
    const { gestureTransport } = await import('/phosphor/src/lib/synth/gesture-runtime.ts');
    performanceInput.noteOn('qa-gesture', 60);
    gestureTransport.move(.15);
    await new Promise(r => setTimeout(r, 160));
    gestureTransport.move(.8);
    performanceInput.noteOff('qa-gesture');
  });
  await page.waitForFunction(() => {
    const session = JSON.parse(localStorage.getItem('phosphor.session.v5'));
    return session?.noteLoop.events.length === 2 && session.gesture.path?.at(-1) === .8;
  }, null, {timeout:10000});
  check('a joint take saves notes and movement while the loop is still playing',
    await button('Stop performance').isVisible());
  await button('Stop performance').click();
}
