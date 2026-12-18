/** Runs against the same Vite page and Chromium used by preset-browser. */
export async function checkFilter(page, check) {
  const result = await page.evaluate(async () => {
    const { lowpassDb } = await import('/phosphor/src/lib/synth/filter.ts');
    let worst = 0;
    for (const rate of [44100, 48000]) {
      const context = new OfflineAudioContext(1, 128, rate);
      const node = context.createBiquadFilter();
      node.type = 'lowpass';
      const hz = new Float32Array([100, 180, 390, 1000, 3000, 5200, 10000, 18000]);
      const gain = new Float32Array(hz.length);
      for (const cutoff of [180, 390, 5200, 18000]) {
        for (const resonance of [-3, 0.7, 3.8, 9]) {
          node.frequency.value = cutoff;
          node.Q.value = resonance;
          node.getFrequencyResponse(hz, gain, new Float32Array(hz.length));
          hz.forEach((f, i) => {
            const error = Math.abs(20 * Math.log10(gain[i]) - lowpassDb(f, cutoff, resonance, rate));
            worst = Math.max(worst, error);
          });
        }
      }
    }
    return worst;
  });
  check('filter response agrees with native Web Audio within 0.01 dB', result < 0.01, {maxDb: result});

  const button = name => page.getByRole('button', {name, exact:true});
  await button('Close').click();
  await page.setViewportSize({width: 1280, height: 900});
  await button('Session').click();
  page.once('dialog', d => d.accept());
  await button('Blue Hour · String Machine').click();
  await button('Play with notes').click();
  await button('Stop both').waitFor();
  await page.waitForFunction(async () => {
    const { synth } = await import('/phosphor/src/lib/synth/engine.ts');
    return synth.filter?.frequency.value > 430 && synth.filter.Q.value < 3.75 && synth.measurePeak() > 0.001;
  }, null, {timeout: 8000});
  check('scheduled strings move the audible lowpass and resonance', true);
  await button('Stop both').click();
  const state = await page.evaluate(async () => {
    const { useSynthStore } = await import('/phosphor/src/lib/synth/store.ts');
    const { noteLooper } = await import('/phosphor/src/lib/synth/looper-runtime.ts');
    return [useSynthStore.getState().motionPlaying, noteLooper.getSnapshot().state];
  });
  check('stopping the linked take stops its Motion', !state[0] && state[1] === 'stopped', state);

  await button('Play Motion').click();
  const plot = page.locator('svg[aria-label^="Low-pass response"]');
  const rect = await plot.boundingBox();
  const x = rect.x + rect.width * 0.5;
  const y = rect.y + rect.height * 0.5;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 30, y - 30, {steps:4});
  await page.mouse.up();
  check('graph takes over both axes and bounds resonance', await button('Stop Motion').isDisabled() &&
    (await plot.getAttribute('aria-label')).includes('9.0 dB'));
  await button('Reset resonance').click();
  check('reset restores original Q', (await plot.getAttribute('aria-label')).includes('0.7 dB'));
}
