const { test, expect } = require('@playwright/test');

async function open(page) {
  await page.goto('/');
  await page.waitForFunction(() => sessionStorage.getItem("v41_ej4205_sw_controller_reloaded") === "1");
  await page.waitForFunction(() => typeof state !== "undefined" && Boolean(document.querySelector("#app")?.firstElementChild));
  await expect(page.locator('meta[name=ej-release]')).toHaveAttribute('content', 'v4.2.5-beta');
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
  await expect(page.locator('meta[name=ej-release]')).toHaveAttribute('content', 'v4.2.5-beta');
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

test('一語Whisperの選択、無音と失敗時のフォールバック', async ({ page }) => {
  await open(page);
  const outcomes = await page.evaluate(async () => {
    const pcm = new Float32Array(8000).fill(0.04);
    const settingsCase = { reference: 'Really?', shortWhisper: true, kind: 'chunk' };
    let calls = 0;
    const options = {
      isCurrent: () => true,
      loadWhisper: async () => {
        calls++;
        return async () => ({ text: 'Really' });
      },
      inferDefault: async () => ({ text: 'default' }),
    };
    const whisper = await ejInferStudyAudio(pcm, settingsCase, options);
    const disabled = await ejInferStudyAudio(pcm, { ...settingsCase, shortWhisper: false }, options);
    const sentence = await ejInferStudyAudio(pcm, { ...settingsCase, reference: 'Sounds good' }, options);
    const silent = await ejInferStudyAudio(new Float32Array(8000), settingsCase, options);
    const fallback = await ejInferStudyAudio(pcm, settingsCase, {
      ...options, loadWhisper: async () => { throw Error('unavailable'); },
    });
    return { text: whisper.text, method: whisper.method, calls, disabled: disabled.text, sentence: sentence.text, silent: silent.text, fallback: fallback.text };
  });
  expect(outcomes).toEqual({
    text: 'Really', method: 'on-device-whisper-tiny-en', calls: 1,
    disabled: 'default', sentence: 'default', silent: '', fallback: 'default',
  });
});

test('録音上限時に発話がなければモデルへ送らず録音を解放', async ({ page }) => {
  await open(page);
  const result = await page.evaluate(() => {
    const historySize = state.history.length;
    function tryLimit(observation) {
      let releases = 0;
      const s = {
        phase: 'recording', kind: 'chunk', endpointPlan: { maxMs: 10000 },
        vadObservation: observation, recorder: { state: 'recording', stop() { this.state = 'inactive'; } },
        stream: { getTracks: () => [{ stop() { releases++; } }] },
      };
      ejFileRecognitionSession = s;
      ejHandleRecordingLimit(s, 10000);
      const outcome = { cancelled: !!s.cancelled, phase: s.phase, releases };
      if (ejFileRecognitionSession) ejCancelFileRecognition();
      return outcome;
    }
    return {
      silent: tryLimit({ samples: 150, lastSampleAt: 9950, firstVoice: null }),
      voiced: tryLimit({ samples: 150, lastSampleAt: 9950, firstVoice: 1300 }),
      unavailable: tryLimit(null),
      stale: tryLimit({ samples: 150, lastSampleAt: 9000, firstVoice: null }),
      historyUnchanged: historySize === state.history.length,
    };
  });
  expect(result).toEqual({
    silent: { cancelled: true, phase: 'recording', releases: 1 },
    voiced: { cancelled: false, phase: 'stopping', releases: 0 },
    unavailable: { cancelled: false, phase: 'stopping', releases: 0 },
    stale: { cancelled: false, phase: 'stopping', releases: 0 },
    historyUnchanged: true,
  });
});

test('一語や語の一致なしでは間の連続性を百分率で表示しない', async ({ page }) => {
  await open(page);
  const outcomes = await page.evaluate(() => {
    const speechQuality = { durationMs: 800, pauseCount: 0, pauseMs: 0, maxPauseMs: 0, continuity: 100 };
    const mismatch = { target: 'Really?', heard: 'Riley', score: 0, speechQuality };
    return {
      mismatch: ejRadarMetrics(mismatch),
      oneWord: ejRadarMetrics({ ...mismatch, heard: 'Really', score: 100 }),
      phrase: ejRadarMetrics({ ...mismatch, target: 'Sounds good', heard: 'Sounds good', score: 100 }),
      message: ejRadarHTML(mismatch).includes('認識した単語が課題と一致しませんでした。'),
    };
  });
  expect(outcomes).toEqual({
    mismatch: [0, 0, null, null, null], oneWord: [100, 100, 100, null, null],
    phrase: [100, 100, 100, 100, null], message: true,
  });
});

test('同じPCMの比較は比較用の点数だけを記録し通常の採点を維持する', async ({ page }) => {
  await open(page);
  const outcome = await page.evaluate(async () => {
    const pcm = new Float32Array(8000).fill(0.04);
    const s = { reference: 'Really?', shortWhisper: true, shortCompare: true, kind: 'chunk' };
    let sameAudio = false;
    const result = await ejInferStudyAudio(pcm, s, {
      isCurrent: () => true,
      loadWhisper: async () => async () => ({ text: 'Riley' }),
      inferDefault: async audio => {
        sameAudio = audio === pcm;
        return { text: 'Really' };
      },
    });
    const log = speechDiagnostics.findLast(event => event.event === 'short-model-comparison');
    return { sameAudio, gradedText: result.text, detail: log?.detail };
  });
  expect(outcome.sameAudio).toBe(true);
  expect(outcome.gradedText).toBe('Riley');
  expect(outcome.detail).toMatch(/^whisper=0,moonshine=100,status=ok,control-ms=\d+$/);
});

test('保存済み音声の端末内比較は学習履歴を更新しない', async ({ page }) => {
  await open(page);
  const result = await page.evaluate(async () => {
    state.page = 'settings';
    render();
    const input = document.querySelector('#ejShortWhisperSettings input[type=file]');
    const pcm = new Float32Array(48000);
    pcm.fill(0.04, 16000, 24000);
    const lengths = [];
    const moonshineInputs = [];
    const whisperInputs = [];
    Object.defineProperty(input, 'files', { value: [new File(['fixture'], 'test.wav')] });
    ejLocalTo16k = async () => pcm;
    ejLoadShortWhisper = async () => async audio => {
      lengths.push(audio.length);
      whisperInputs.push(audio);
      return { text: audio === pcm ? 'Really' : 'Yuri' };
    };
    ejLocalRunRecover = async audio => {
      moonshineInputs.push(audio);
      return { text: audio === pcm ? 'Riley' : '' };
    };
    const count = state.history.length;
    await ejCompareShortAudioFile(input);
    return { lengths, sameInputs: moonshineInputs.length === 3 && moonshineInputs.every((audio, i) => audio === whisperInputs[i]), text: document.querySelector('#shortAudioFileResult').textContent, unchanged: count === state.history.length };
  });
  expect(result).toEqual({
    lengths: [48000, 11840, 48000],
    sameInputs: true,
    text: 'Whisper（元の音声）：Really（英文一致度 100%） ／ Whisper（余白短縮）：Yuri（英文一致度 0%） ／ Whisper（音量補正）：Yuri（英文一致度 0%） ／ Moonshine（元の音声）：Riley（英文一致度 0%） ／ Moonshine（余白短縮）：文字起こしなし ／ Moonshine（音量補正）：文字起こしなし',
    unchanged: true,
  });
});
