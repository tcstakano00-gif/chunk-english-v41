const { test, expect } = require('@playwright/test');

test.use({ serviceWorkers: 'block' });

test('短い音声で端末内ASRの前処理を比較', async ({ page }) => {
  test.skip(process.env.EJ_RUN_SHORT_SPEECH !== '1', '公開モデルを使う実音声比較');
  test.setTimeout(240000);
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
    const inputs = [];
    for (const [id, target, expected, url] of cases) {
      let pcm = new Float32Array(16000);
      if (url) {
        const response = await fetch(url);
        if (!response.ok) throw Error(`fixture missing: ${url}`);
        pcm = await ejLocalTo16k(await response.arrayBuffer());
      }
      inputs.push({ id, target, expected, pcm });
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
    const baselineRows = rows.slice();
    try {
      const { pipeline } = await import(ejLocal.library);
      await ejLocal.pipe.dispose?.();
      ejLocal.pipe = await pipeline('automatic-speech-recognition', 'Xenova/whisper-tiny.en', {
        device: 'wasm', dtype: 'q8',
      });
      for (const { id, target, expected, pcm } of inputs) {
        const result = await ejLocalInferPcm(pcm, 'asr-short-comparison');
        const transcript = ejScoreWords(result.text).join(' ');
        rows.push({
          id, mode: 'whisper-tiny-en', transcript, target, expected,
          exact: similarity(target, result.text) === 100,
          correct: transcript === ejScoreWords(expected).join(' '), ms: result.ms,
        });
      }
    } catch (error) {
      return { rows: baselineRows, alternativeError: String(error?.message || error) };
    }
    return { rows, alternativeError: null };
  });
  console.log('SHORT_SPEECH_JSON ' + JSON.stringify(measurements.rows));
  expect(measurements.alternativeError, '別モデルの計測エラー').toBeNull();
  expect(measurements.rows).toHaveLength(81);
  expect(measurements.rows.filter(row => row.id === 'silence' && row.transcript)).toEqual([]);
});

test('Reallyの固定音声対照でWhisperの録音前後の余白を比較', async ({ page }) => {
  test.skip(process.env.EJ_RUN_SHORT_SPEECH !== '1', '公開モデルを使う実音声比較');
  test.setTimeout(240000);
  await page.goto('/');
  await page.waitForFunction(() => typeof ejLoadShortWhisper === 'function');
  const rows = await page.evaluate(async () => {
    const whisper = await ejLoadShortWhisper();
    // Simulate the quiet interval before recording auto-stop.
    function insertQuiet(pcm) {
      const audio = new Float32Array(pcm.length + 16000);
      audio.set(pcm, 1600);
      return audio;
    }
    function trimQuiet(pcm) {
      const size = 320, margin = 1600;
      let start = -1, end = 0;
      for (let i = 0; i < pcm.length; i += size) {
        const frame = pcm.subarray(i, i + size);
        const { rmsDb } = ejLocalLevel(frame);
        if (rmsDb < -46) continue;
        if (start < 0) start = i;
        end = i + frame.length;
      }
      return start < 0 ? pcm : pcm.subarray(Math.max(0, start - margin), Math.min(pcm.length, end + margin));
    }
    const results = [];
    for (const voice of ['slt', 'rms', 'awb']) {
      for (const [phrase, expected, target] of [
        ['really', 'Really', 'Really'], ['riley', 'Riley', 'Really'],
        ['nearly', 'Nearly', 'Really'], ['really-good', 'Really good', 'Really'],
        ['exactly', 'Exactly', 'Exactly'],
      ]) {
        const response = await fetch(`./tests/generated-audio/short-${phrase}-${voice}.wav`);
        if (!response.ok) throw Error(`missing fixture: ${phrase} / ${voice}`);
        const pcm = insertQuiet(await ejLocalTo16k(await response.arrayBuffer()));
        for (const [mode, audio] of [['as-recorded', pcm], ['trim-quiet', trimQuiet(pcm)]]) {
          const start = performance.now();
          const result = await whisper(audio);
          const transcript = ejScoreWords(result?.text).join(' ');
          results.push({
            phrase, voice, mode, transcript,
            expected: ejScoreWords(expected).join(' '), score: similarity(target, transcript),
            ms: Math.round(performance.now() - start),
          });
        }
      }
    }
    for (const voice of ['slt', 'rms', 'awb']) {
      for (const [phrase, expected] of [['really', 'really'], ['riley', 'riley'], ['nearly', 'nearly']]) {
        const response = await fetch(`./tests/generated-audio/short-${phrase}-${voice}-aac.wav`);
        if (!response.ok) throw Error(`missing AAC fixture: ${phrase} / ${voice}`);
        const pcm = await ejLocalTo16k(await response.arrayBuffer());
        // Match the Voice Memos sample RMS without using the private recording.
        const setRms = (input, db) => {
          const gain = Math.pow(10, (db - ejLocalLevel(input).rmsDb) / 20);
          return Float32Array.from(input, sample => sample * gain);
        };
        const quiet = setRms(pcm, -41.7);
        const corrected = setRms(quiet, -28.5);
        for (const [mode, audio] of [
          ['aac', pcm], ['aac-trim-quiet', trimQuiet(pcm)],
          ['aac-quiet', quiet], ['aac-quiet-gain', corrected],
        ]) {
          const start = performance.now();
          const result = await whisper(audio);
          const transcript = ejScoreWords(result?.text).join(' ');
          results.push({ phrase, voice, mode, transcript, expected, score: similarity('Really', transcript), rms: ejLocalLevel(audio).rmsDb,
            ms: Math.round(performance.now() - start) });
        }
      }
    }
    return results;
  });
  expect(rows).toHaveLength(66);
  expect(rows.filter(row => row.mode === 'aac-quiet').every(row => Math.abs(row.rms + 41.7) <= 0.1)).toBe(true);
  console.log('REALLY_SPEECH_JSON ' + JSON.stringify(rows));
});

test('保存音声の診断は両モデルに同じ前処理を渡す', async ({ page }) => {
  await page.goto('/');
  await page.getByRole("button", { name: "設定", exact: true }).click();
  const result = await page.evaluate(async () => {
    const pcm = new Float32Array(16000);
    pcm.fill(0.04, 5120, 7680);
    const inputs = { whisper: [], moonshine: [] };
    const record = model => audio => {
      inputs[model].push([audio.length, ejLocalLevel(audio).peakDb]);
      return { text: 'Nearly' };
    };
    ejLocalTo16k = async () => pcm;
    ejLoadShortWhisper = async () => record('whisper');
    ejLocalRunRecover = record('moonshine');
    const input = { files: [new File(['fixture'], 'fixture.wav')], disabled: false };
    await ejCompareShortAudioFile(input);
    return { inputs, output: document.getElementById('shortAudioFileResult').textContent, disabled: input.disabled };
  });
  expect(result.inputs.whisper).toHaveLength(3);
  expect(result.inputs.moonshine).toEqual(result.inputs.whisper);
  expect(result.inputs.whisper[1][0]).toBeLessThan(result.inputs.whisper[0][0]);
  expect(result.inputs.whisper[2][1]).toBeGreaterThan(result.inputs.whisper[0][1]);
  expect(result.output.match(/英文一致度 0%/g)).toHaveLength(6);
  expect(result.disabled).toBe(false);
});
