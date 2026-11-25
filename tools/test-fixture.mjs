// 拡張を読み込んだ Chromium で X の見本ページを開き、隠す・表示する・ミュートが動くかを確かめる
// 使い方: TYPESAFE_API_KEY=... PLAYWRIGHT_DIR=<playwright の場所（例: ../x-autolike/node_modules/playwright）> npm test
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_DIR);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ext = path.join(root, 'extension');
const samples = JSON.parse(readFileSync(path.join(root, 'tools/samples.json'), 'utf8'));
const fixture = readFileSync(path.join(root, 'tools/fixture-x.html'), 'utf8');
const failures = [];
const check = (ok, label) => {
  console.log(`${ok ? 'OK ' : 'NG '} ${label}`);
  if (!ok) failures.push(label);
};

const ctx = await chromium.launchPersistentContext(path.join(root, '.tmp', 'fixture-profile'), {
  channel: 'chromium',
  headless: true,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});
let [sw] = ctx.serviceWorkers();
if (!sw) sw = await ctx.waitForEvent('serviceworker');

async function run(settings) {
  await sw.evaluate(
    async ([key, s]) => {
      await chrome.storage.local.clear();
      await chrome.storage.local.set({ apiKey: key, ...s });
    },
    [process.env.TYPESAFE_API_KEY, settings],
  );
  const page = await ctx.newPage();
  await page.route('https://x.com/**', (r) => r.fulfill({ contentType: 'text/html', body: fixture }));
  await page.goto('https://x.com/home');
  await page.evaluate((list) => {
    list.forEach((s, i) => addPost(`${s.label}${i}`, String(1000 + i), s.text));
  }, samples);
  await page.waitForFunction(
    (n) => document.querySelectorAll('article[data-usof-score]').length === n,
    samples.length,
    { timeout: 30000 },
  );
  return page;
}

// 1. 隠す（帯に差し替え）と表示する、手動ミュート
let page = await run({ showScore: true });
const state = await page.evaluate(() =>
  [...document.querySelectorAll('article')].map((a) => ({
    handle: a.querySelector('[data-testid="User-Name"] a').textContent,
    score: Number(a.dataset.usofScore),
    hidden: a.classList.contains('usof-hidden'),
    textVisible: a.querySelector('[data-testid="tweetText"]').offsetParent !== null,
  })),
);
for (const s of state) console.log(`   ${s.handle}\t${s.score}\t${s.hidden ? '隠した' : '出した'}`);
check(state.filter((s) => s.handle.startsWith('uso')).every((s) => s.hidden && !s.textVisible), '作り話っぽい例は全部隠れて本文も見えない');
check(state.filter((s) => s.handle.startsWith('normal')).every((s) => !s.hidden && s.textVisible), 'ふつうの投稿は1件も隠れない');

const firstId = await page.locator('article.usof-hidden').first().getAttribute('data-usof-id');
const first = page.locator(`article[data-usof-id="${firstId}"]`);
await first.locator('.usof-placeholder button', { hasText: 'ミュート' }).click();
await page.waitForFunction(() => window.__muted.length === 1, null, { timeout: 5000 }).catch(() => {});
const afterMute = await page.evaluate(() => ({ muted: window.__muted, opened: window.__opened ?? null, menu: document.querySelector('[role="menu"]') !== null }));
check(afterMute.muted.length === 1 && afterMute.muted[0].startsWith('uso'), `ミュートのボタンで投稿者がミュートされる（${afterMute.muted}）`);
check(afterMute.opened === null, '帯のボタンを押しても投稿が開かない');
check(!afterMute.menu, 'ミュート後にメニューが残らない');
check(await first.locator('.usof-placeholder button', { hasText: 'ミュートしました' }).count() === 1, 'ボタンが「ミュートしました」に変わる');
check(await first.evaluate((a) => a.classList.contains('usof-hidden')), 'ミュートした後も隠れたまま');

await first.locator('.usof-placeholder button', { hasText: '表示する' }).click();
check(await first.evaluate((a) => !a.classList.contains('usof-hidden') && a.querySelector('[data-testid="tweetText"]').offsetParent !== null), '「表示する」で本文が出る');
const opened = await page.evaluate(() => window.__opened ?? null);
check(opened === null, '「表示する」を押しても投稿が開かない');
await page.close();

// 2. 自動ミュートと跡を残さず消す
page = await run({ autoMute: true, muteThreshold: 0.85, hideMode: 'remove' });
await page.waitForTimeout(3000);
const auto = await page.evaluate(() => ({
  muted: window.__muted,
  expected: [...document.querySelectorAll('article')].filter((a) => Number(a.dataset.usofScore) >= 0.85).map((a) => a.querySelector('[data-testid="User-Name"] a').textContent),
  removed: document.querySelectorAll('article.usof-removed').length,
  hiddenUso: [...document.querySelectorAll('article.usof-removed')].every((a) => a.querySelector('[data-testid="User-Name"] a').textContent.startsWith('uso')),
}));
console.log(`   自動ミュート: ${auto.muted.join(', ')} / 期待: ${auto.expected.join(', ')}`);
check(auto.muted.slice().sort().join() === auto.expected.slice().sort().join(), '0.85 以上の投稿者だけが自動ミュートされる');
check(auto.removed === samples.filter((s) => s.label === 'uso').length && auto.hiddenUso, '跡を残さず消すで、作り話っぽい例だけ消える');
await page.close();

await ctx.close();
console.log(failures.length ? `NG ${failures.length} 件` : '全部 OK');
process.exit(failures.length ? 1 : 0);
