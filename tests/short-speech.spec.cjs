const { test, expect } = require('@playwright/test');

test.use({ serviceWorkers: 'block' });

test('短い音声で端末内ASRの前処理を比較', async ({ page }) => {
  test.skip(process.env.EJ_RUN_SHORT_SPEECH !== '1', '公開モデルを使う実音声比較');
  await page.goto('/');
  await page.waitForFunction(() => typeof ejLocal !== 'undefined');
  const measurements = await page.evaluate(async () => {
    await ejLocalEnsure();
    if (!ejLocal.ready) throw Error(ejLocal.status);
    const pad = (pcm, leadingMs, trailingMs) => {
      const output = new Float32Array(pcm.length + (leadingMs + trailingMs) * 16);
      output.set(pcm, leadingMs * 16);
      return output;
    };
    const normalize = pcm => {
      const { peakDb } = ejLocalLevel(pcm);
      const gain = Math.min(4, Math.pow(10, (-3 - peakDb) / 20));
      return Float32Array.from(pcm, sample => sample * gain);
    };
    const modes = {
      original: pcm => pcm,
      padding200: pcm => pad(pcm, 200, 200),
      padding400: pcm => pad(pcm, 400, 400),
      trailing400: pcm => pad(pcm, 0, 400),
      slower95: pcm => ejFixtureTransform(pcm, 0.95),
      slower85: pcm => ejFixtureTransform(pcm, 0.85),
      peakGain: pcm => normalize(pcm),
      peakGainPadding: pcm => pad(normalize(pcm), 200, 200),
    };
    const cases = [
      ['us-f-good', 'Good', 'Good', './ej-asr-us-f-good.wav'],
      ['uk-m-good', 'Good', 'Good', './ej-asr-uk-m-good.wav'],
      ['partial-good', 'Good', 'Good', './ej-asr-part.wav'],
      ['us-f-god', 'Good', 'God', './ej-asr-us-f-god.wav'],
      ['uk-m-god', 'Good', 'God', './ej-asr-uk-m-god.wav'],
      ['sounds-good', 'Sounds good', 'Sounds good', './tests/generated-audio/1.wav'],
      ['good-morning', 'Good morning', 'Good morning', './ej-asr-normal.wav'],
      ['wrong-phrase', 'Good morning', 'Thank you', './ej-asr-wrong.wav'],
      ['silence', 'Good', '', null],
    ];
    const rows = [];
    for (const [id, target, expected, url] of cases) {
      let pcm = new Float32Array(16000);
      if (url) {
        const response = await fetch(url);
        if (!response.ok) throw Error(`fixture missing: ${url}`);
        pcm = await ejLocalTo16k(await response.arrayBuffer());
      }
      for (const [mode, transform] of Object.entries(modes)) {
        const result = await ejLocalInferPcm(transform(pcm), 'asr-short-comparison');
        const normalized = ejScoreWords(result.text).join(' ');
        rows.push({
          id, mode, transcript: normalized, target, expected,
          exact: similarity(target, result.text) === 100,
          correct: normalized === ejScoreWords(expected).join(' '),
          ms: result.ms,
        });
      }
    }
    return rows;
  });
  expect(measurements).toHaveLength(72);
  console.log('SHORT_SPEECH_JSON ' + JSON.stringify(measurements));
  expect(measurements.filter(row => row.id === 'silence' && row.transcript)).toEqual([]);
});
