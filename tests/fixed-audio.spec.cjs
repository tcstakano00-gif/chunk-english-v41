const { test, expect } = require('@playwright/test');
test.use({ serviceWorkers: "block" });

test('固定合成音声100件を実際に端末内ASRへ入力', async ({ page }) => {
  test.skip(process.env.EJ_RUN_FIXED_AUDIO !== '1', '公開モデルへの接続が必要な任意検査');
  test.setTimeout(600000);
  page.on("requestfailed", request => console.log("ASR resource", new URL(request.url()).hostname, request.failure()?.errorText));
  await page.goto('/');
  await page.waitForFunction(() => typeof ejLocal !== 'undefined');
  await page.waitForLoadState();
  const results = await page.evaluate(async () => {
    await ejLocalEnsure();
    if (!ejLocal.ready) throw Error(ejLocal.status);
    const rows = [];
    for (const chunk of BASE_CHUNKS) {
      const response = await fetch(`./tests/generated-audio/${chunk.id}.wav`);
      if (!response.ok) throw Error(`fixture missing ${chunk.id}`);
      const pcm = await ejLocalTo16k(await response.arrayBuffer());
      const inference = await ejLocalInferPcm(pcm, 'asr-fixed-chunk');
      rows.push({ id: chunk.id, score: similarity(chunk.en, inference.text), ms: inference.ms });
    }
    return rows;
  });
  expect(results).toHaveLength(100);
  console.log('固定音声の結果（ID・一致度・処理時間）', JSON.stringify(results));
  expect(results.filter(row => row.score !== 100)).toEqual([]);
});
