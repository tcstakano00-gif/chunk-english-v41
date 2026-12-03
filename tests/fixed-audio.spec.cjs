const { test, expect } = require('@playwright/test');
test.use({ serviceWorkers: "block" });

test('固定合成音声100件を実際に端末内ASRへ入力', async ({ page }) => {
  test.skip(process.env.EJ_RUN_FIXED_AUDIO !== '1', '公開モデルへの接続が必要な任意検査');
  test.setTimeout(390000);
  page.on("requestfailed", request => console.log("ASR resource", new URL(request.url()).hostname, request.failure()?.errorText));
  await page.goto('/');
  await page.waitForFunction(() => typeof ejLocal !== 'undefined');
  await page.waitForLoadState();
  const results = await page.evaluate(async () => {
    await ejLocalEnsure();
    if (!ejLocal.ready) throw Error(ejLocal.status);
    const measure = async (url, target) => {
      const response = await fetch(url);
      if (!response.ok) throw Error(`fixture missing ${url}`);
      const pcm = await ejLocalTo16k(await response.arrayBuffer());
      const inference = await ejLocalInferPcm(pcm, 'asr-fixed-chunk');
      const padded = await ejLocalInferPcm(ejFixtureTransform(pcm, 1), 'asr-fixed-chunk');
      const score = result => ejScoreWords(result.text).length ? similarity(target, result.text) : null;
      return { score: score(inference), ms: inference.ms, paddedScore: score(padded), paddedMs: padded.ms };
    };
    const controls = [];
    for (const [id, url, target, expected] of [
      ['good', './ej-asr-us-f-good.wav', 'Good', 100],
      ['god', './ej-asr-us-f-god.wav', 'Good', 0],
      ['different-phrase', './ej-asr-wrong.wav', 'Good morning', 0],
    ]) {
      controls.push({ id, expected, ...await measure(url, target) });
    }
    const silence = await ejLocalInferPcm(new Float32Array(16000), 'asr-fixed-chunk');
    controls.push({ id: 'silence-pcm', expected: null, score: ejScoreWords(silence.text).length || null });
    const rows = [];
    for (const chunk of BASE_CHUNKS) {
      rows.push({ id: chunk.id, ...await measure(`./tests/generated-audio/${chunk.id}.wav`, chunk.en) });
    }
    return { rows, controls };
  });
  expect(results.rows).toHaveLength(100);
  console.log('固定音声の結果（ID・一致度・処理時間）', JSON.stringify(results));
  expect([
    ...results.controls.filter(row => row.score !== row.expected),
    ...results.rows.filter(row => row.score !== 100),
  ]).toEqual([]);
});
