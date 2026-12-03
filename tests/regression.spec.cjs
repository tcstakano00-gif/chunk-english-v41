const { test, expect } = require('@playwright/test');

async function open(page) {
  await page.goto('/');
  await page.waitForFunction(() => sessionStorage.getItem("v41_ej4204_sw_controller_reloaded") === "1");
  await page.waitForFunction(() => typeof state !== "undefined" && Boolean(document.querySelector("#app")?.firstElementChild));
  await expect(page.locator('meta[name=ej-release]')).toHaveAttribute('content', 'v4.2.4-beta');
}

test('519例文・100チャンク・ワンポイント・既存の組み込み検査', async ({ page }) => {
  await open(page);
  const report = await page.evaluate(() => {
    runLocalQualitySelfTest();
    return lastLocalQualityReport;
  });
  expect(report.tests.filter(row => !row.ok)).toEqual([]);
  expect(report.languageAudit).toMatchObject({ sceneCount: 488, intentCount: 31, chunkCount: 100 });
  expect(report.shortAudit.count).toBe(519);
  console.log('語数レビュー対象', JSON.stringify(report.shortAudit.review));
});

test('オフライン起動と既存データの復元検証', async ({ page, context, browserName }) => {
  await open(page);
  const result = await page.evaluate(() => {
    const history = { id: 1, kind: 'chunk', target: 'Sounds good.', heard: 'Sounds good.', score: 100, feedback: '', date: '2026/12/03' };
    state.history = [history];
    state.chunkProgress = { 1: { best: 100, count: 1 } };
    const before = { history: state.history, chunkProgress: state.chunkProgress };
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key === 'test-fail') throw new DOMException('Quota exceeded', 'QuotaExceededError');
      setItem.call(this, key, value);
    };
    let rollback = false;
    try {
      ejWriteStorageBatch([['test-first', 'new'], ['test-fail', 'new']]);
    } catch {
      rollback = localStorage.getItem('test-first') === null;
    } finally {
      Storage.prototype.setItem = setItem;
    }
    if (!rollback) throw Error('rollback failed');
    persist();
    const backup = validateSaved({ ...state, settings });
    return { before, backup: { history: backup.history, chunkProgress: backup.chunkProgress } };
  });
  expect(result.backup).toEqual(result.before);
  // A genuine connection failure reaches the SW in both engines.
  await page.goto('/?ej-test-network-failure=1');
  if (browserName === 'chromium') {
    await context.setOffline(true);
    await page.reload();
  }
  await expect(page.locator('meta[name=ej-release]')).toHaveAttribute('content', 'v4.2.4-beta');
  expect(await page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  expect(await page.evaluate(() => state.history[0]?.score)).toBe(100);
});

test('認識結果の模擬イベント、PCM無音、採点境界', async ({ page }) => {
  await open(page);
  const outcome = await page.evaluate(async () => {
    const silence = await ejLocalInferPcm(new Float32Array(16000), 'test');
    class MockRecognition {
      start() { this.onstart(); }
      stop() { this.stopRequested = true; }
      abort() {}
    }
    window.SpeechRecognition = MockRecognition;
    settings.recognitionMode = 'native';
    state.id = 1;
    go('pron');
    const emit = (recognition, ...entries) => recognition.onresult({
      results: entries.map(([transcript, isFinal]) => Object.assign([{ transcript }], { isFinal })),
    });
    const initial = state.history.length;
    listen('chunk');
    const first = rec;
    emit(first, ['Sounds good.', false]);
    first.onend();
    const waitingWithoutFinal = state.history.length === initial;
    emit(first, ['Sounds god.', true]);
    const finalized = state.latest.score;
    go('pron');
    listen('chunk');
    const second = rec;
    emit(second, ['Sounds good.', true], ['to me', false]);
    const waitedForAll = !second.stopRequested;
    emit(second, ['Sounds good.', true], ['to me', true]);
    const stopBeforeScore = second.stopRequested && state.latest === null;
    second.onend();
    const extraWords = state.latest.score;
    go('pron');
    listen('chunk');
    const third = rec;
    const lateResult = third.onresult;
    finishListening();
    lateResult({ results: [] });
    third.onend?.();
    return {
      silence: silence.text, waitingWithoutFinal, finalized, waitedForAll, stopBeforeScore, extraWords,
      historyWrites: state.history.length - initial,
      boundaries: [similarity('Good', 'God'), similarity('Good', ''), similarity('I’m ready.', 'I am ready')],
    };
  });
  expect(outcome).toEqual({
    silence: '', waitingWithoutFinal: true, finalized: 50, waitedForAll: true,
    stopBeforeScore: true, extraWords: 67, historyWrites: 2, boundaries: [0, 0, 100],
  });
});

for (const [width, height] of [[375, 667], [390, 740], [390, 844], [414, 896]]) {
  test(`発音・例文全件の描画 ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    const result = await page.evaluate(async () => {
      const counts = { pron: 0, example: 0 };
      const issues = new Map();
      const issue = (reason, key) => {
        const row = issues.get(reason) || { count: 0, first: key };
        row.count++;
        issues.set(reason, row);
      };
      async function inspect(mode, key) {
        counts[mode]++;
        render();
        const app = document.querySelector('#app');
        const screen = app.querySelector('.v4-screen');
        const help = screen?.querySelector('.ej-chunk-help-btn');
        const footer = document.querySelector('.footer');
        if (!screen || !help || !footer) {
          issue('required controls', key);
          return;
        }
        for (const img of app.querySelectorAll('img')) {
          try { await img.decode(); } catch { issue('image decode', key); }
        }
        const controls = [...screen.querySelectorAll('button, a, select')];
        const visible = controls.map(el => el.getBoundingClientRect()).filter(rect => rect.width && rect.height);
        if (visible.some(r => r.left < -1 || r.right > innerWidth + 1 || r.top < -1 || r.bottom > innerHeight + 1)) {
          issue('control outside viewport', key);
        }
        if (app.scrollHeight > app.clientHeight + 1 && getComputedStyle(app).overflowY !== 'hidden') issue('vertical scrolling', key);
        const r = footer.getBoundingClientRect();
        if (getComputedStyle(footer).position !== 'fixed' || Math.abs(r.bottom - innerHeight) > 1) issue('footer position', key);
      }
      state.page = 'pron';
      for (const chunk of BASE_CHUNKS) {
        state.id = chunk.id;
        await inspect('pron', chunk.id);
      }
      state.page = 'example';
      for (const chunk of BASE_CHUNKS) {
        state.id = chunk.id;
        ejIntentMode = false;
        for (const [scene] of EJ_EXAMPLE_SCENES) {
          if (!ejQualitySceneAvailable(chunk.id, scene)) continue;
          exampleScene = scene;
          await inspect('example', `${chunk.id}:${scene}`);
        }
        ejIntentMode = true;
        for (const intent of ejIntentRows(chunk.id)) {
          ejIntentChoice[chunk.id] = intent[0];
          await inspect('example', `${chunk.id}:${intent[0]}`);
        }
      }
      state.id = 95;
      ejIntentMode = false;
      go('pron');
      return { counts, issues: Object.fromEntries(issues) };
    });
    expect(result.counts).toEqual({ pron: 100, example: 519 });
    expect(result.issues).toEqual({});
    await page.getByRole('button', { name: 'ワンポイント！！' }).click();
    const help = page.locator('#ejChunkHelp');
    await expect(help).toBeVisible();
    const body = help.locator('#ejChunkHelpBody');
    const pronunciationHelp = await body.innerHTML();
    expect(await body.locator('.ej-help-use').count()).toBeGreaterThan(1);
    expect(await body.locator('.ej-help-ja').count()).toBe(2 * await body.locator('.ej-help-use').count());
    await help.getByRole('button').last().click();
    await expect(help).toBeHidden();
    await page.getByRole('button', { name: 'ワンポイント！！' }).click();
    await expect(help).toBeVisible();
    expect(await help.evaluate(el => Math.max(...[el, ...el.querySelectorAll('*')].map(node => node.scrollTop || 0)))).toBe(0);
    await help.getByRole('button').last().click();
    await page.evaluate(() => {
      exampleScene = EJ_EXAMPLE_SCENES.find(([scene]) => ejQualitySceneAvailable(state.id, scene))[0];
      go('example');
    });
    await page.getByRole('button', { name: 'ワンポイント！！' }).click();
    await expect(help).toBeVisible();
    expect(await body.innerHTML()).toBe(pronunciationHelp);
  });
}
