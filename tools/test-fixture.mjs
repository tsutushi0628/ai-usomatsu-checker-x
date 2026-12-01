// 拡張を読み込んだ Chromium で X の見本ページを開き、隠す・表示する・ミュート・動画を隠す動きを確かめる
// 使い方: TYPESAFE_API_KEY=... PLAYWRIGHT_DIR=<playwright の場所（例: ../x-autolike/node_modules/playwright）> npm test
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { DEFAULTS } from '../extension/settings.js';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_DIR);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ext = path.join(root, 'extension');
const samples = JSON.parse(readFileSync(path.join(root, 'tools/samples.json'), 'utf8'));
const fixture = readFileSync(path.join(root, 'tools/fixture-x.html'), 'utf8');
const videos = [
  { handle: 'video0', text: '週末のキャンプの様子を動画にまとめました', video: 'now' },
  { handle: 'video1', text: '今日の練習のシュート動画', video: 'later' },
  { handle: 'video2', text: '', video: 'now' },
];
const textPosts = samples.length + videos.filter((v) => v.text).length;
const hiddenSampleCount = samples.filter(
  (s) => s.label === 'uso' || s.label === 'kaiwa' || (s.label === 'bait' && s.text.includes('続きはリプ欄へ')),
).length;
const failures = [];
const check = (ok, label) => {
  console.log(`${ok ? 'OK ' : 'NG '} ${label}`);
  if (!ok) failures.push(label);
};

// 毎回新しいプロファイルで開く。使い回すと、前の版の拡張が動くことがある
mkdirSync(path.join(root, '.tmp'), { recursive: true });
const profile = mkdtempSync(path.join(root, '.tmp', 'fixture-profile-'));
const ctx = await chromium.launchPersistentContext(profile, {
  channel: 'chromium',
  headless: true,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});
let [sw] = ctx.serviceWorkers();
if (!sw) sw = await ctx.waitForEvent('serviceworker');

// extra: 見本に足す投稿 { handle, id, text, verified, quote, showMore, imageAlt }
async function run(settings, settle = 3000, extra = []) {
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
  await page.evaluate(
    ([list, vids, more]) => {
      list.forEach((s, i) => addPost(`${s.label}${i}`, String(1000 + i), s.text));
      vids.forEach((v, i) => addPost(v.handle, String(2000 + i), v.text, v.video));
      more.forEach((m) => addPost(m.handle, m.id, m.text, null, m.verified, m.quote, m.showMore, m.imageAlt));
    },
    [samples, videos, extra],
  );
  await page.waitForFunction((n) => document.querySelectorAll('article[data-usof-score]').length === n, textPosts + extra.filter((m) => m.text || m.imageAlt).length, { timeout: 30000 });
  await page.waitForTimeout(settle); // 後から読み込まれる動画と、自動ミュートを待つ
  return page;
}

const snapshot = async (page) => {
  await page.evaluate(coverJs);
  return snapshot0(page);
};
const snapshot0 = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('article')].map((a) => ({
      id: a.dataset.usofId,
      handle: a.querySelector('[data-testid="User-Name"] a').textContent,
      score: a.dataset.usofScore ? Number(a.dataset.usofScore) : null,
      p: a.dataset.usofP ? Number(a.dataset.usofP) : null,
      usomatsu: a.dataset.usofUsomatsu ? Number(a.dataset.usofUsomatsu) : null,
      full: a.dataset.usofFull ?? null,
      hidden: a.classList.contains('usof-hidden') || a.classList.contains('usof-removed'),
      removed: a.classList.contains('usof-removed'),
      by: a.dataset.usofHiddenBy ?? null,
      band: a.querySelector('.usof-placeholder span')?.textContent ?? null,
      muteButton: [...a.querySelectorAll('.usof-placeholder button')].some((b) => b.textContent.includes('ミュート')),
      textVisible: window.readable(a),
      covered: window.covered(a),
    })),
  );

// 覆いが投稿の枠いっぱいに重なり、ぼかしが効いているか
const coverJs = `
  window.covered = (a) => {
    const ov = a.querySelector(':scope > .usof-placeholder');
    if (!ov) return false;
    const o = ov.getBoundingClientRect();
    const r = a.getBoundingClientRect();
    const css = getComputedStyle(ov);
    return o.width > 0 && Math.abs(o.left - r.left) < 1 && Math.abs(o.right - r.right) < 1 && Math.abs(o.top - r.top) < 1 && Math.abs(o.bottom - r.bottom) < 1 && css.backdropFilter.includes("blur(") && css.position === 'absolute';
  };
  window.readable = (a) => {
    const t = a.querySelector('[data-testid="tweetText"]');
    if (!t) return true;
    if (t.offsetParent === null) return false;
    return !window.covered(a);
  };`;
const only = (rows, prefix) => rows.filter((r) => r.handle.startsWith(prefix));
const byId = (page, id) => page.locator(`article[data-usof-id="${id}"]`);

// 1. 既定の設定（帯にミュートのボタンを出す、自動ミュートしない、動画は隠さない）
let page = await run({ showScore: true });
let rows = await snapshot(page);
const float = await page.evaluate(() => {
  const article = [...document.querySelectorAll('article:not(.usof-hidden)')].find((a) => a.querySelector(':scope > .usof-score'));
  const badge = article.querySelector(':scope > .usof-score');
  article.scrollIntoView({ block: 'center' });
  const css = getComputedStyle(badge);
  const b = badge.getBoundingClientRect();
  const a = article.getBoundingClientRect();
  const hit = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
  const out = {
    position: css.position,
    background: css.backgroundColor,
    inside: b.left >= a.left && b.right <= a.right && b.top >= a.top && b.bottom <= a.bottom,
    through: hit !== badge && article.contains(hit),
    single: [...document.querySelectorAll('article')].every((x) => x.querySelectorAll(':scope > .usof-score').length <= 1),
  };
  badge.style.display = 'none';
  out.sameHeight = article.getBoundingClientRect().height === a.height;
  badge.style.display = '';
  return out;
});
console.log('  ', JSON.stringify(float));
check(float.position === 'absolute' && float.inside, '嘘松度が投稿の中に重なって出る');
check(/0\.6\)$/.test(float.background), '嘘松度の背景が半透明');
check(float.through, '嘘松度の下にある物を押せる');
check(float.sameHeight, '嘘松度を出しても投稿の高さが変わらない');
check(float.single, '嘘松度は1つの投稿に1枚だけ');
for (const r of rows) console.log(`   ${r.handle}\t${r.score}\t${r.hidden ? '隠した' : '出した'}`);
check(only(rows, 'uso').every((r) => r.hidden && r.by === 'usomatsu' && !r.textVisible), '作り話っぽい例は全部隠れて本文も見えない');
check(only(rows, 'uso').every((r) => r.covered), '隠した投稿は、投稿の枠いっぱいをぼかしの覆いで隠す');
const keep = await page.evaluate(() => {
  const list = [...document.querySelectorAll('article[data-usof-hidden-by="usomatsu"]')];
  const a = list[list.length - 1];
  const h = a.getBoundingClientRect().height;
  a.className = 'rerendered'; // X が描き直して class を付け替えたときの再現
  return { id: a.dataset.usofId, h };
});
await page.waitForTimeout(300);
const kept = await byId(page, keep.id).evaluate((a) => ({ covered: window.covered(a), readable: window.readable(a), h: a.getBoundingClientRect().height }));
console.log('  ', JSON.stringify({ keep, kept }));
check(kept.covered && !kept.readable && kept.h === keep.h, 'X が class を付け替えても、覆いが外れず投稿の高さも変わらない');
const kaiwaRow = only(rows, 'kaiwa')[0];
check(kaiwaRow?.hidden && kaiwaRow.by === 'usomatsu' && kaiwaRow.band?.startsWith('嘘松・リプ誘導っぽい投稿を隠しました'), '会話形式の例は新しい帯で隠れる');
check(kaiwaRow?.p >= DEFAULTS.muteThreshold && kaiwaRow?.usomatsu < DEFAULTS.muteThreshold, '会話形式の例は統合確率が0.85以上、嘘松確率が0.85未満');
check(only(rows, 'normal').every((r) => !r.hidden && r.textVisible), 'ふつうの投稿は1件も隠れない');
const baitSamples = samples.map((s, i) => ({ ...s, id: String(1000 + i) })).filter((s) => s.label === 'bait');
const baitRows = only(rows, 'bait');
const replyLureRow = baitRows.find((r) => r.id === baitSamples[0].id);
const unfinishedRow = baitRows.find((r) => r.id === baitSamples[1].id);
check(baitRows.length === 2 && replyLureRow?.hidden && !unfinishedRow?.hidden, '目印がないとき、リプ誘導は隠れ、途中で切れた一覧は残る');
check(only(rows, 'video').every((r) => !r.hidden), '動画を隠すがオフなら、動画つきの投稿は隠れない');
check(only(rows, 'uso').every((r) => r.muteButton), '既定では、帯にミュートのボタンが出る');
check((await page.evaluate(() => window.__muted)).length === 0, '自動ミュートがオフなら、だれもミュートされない');
const target = only(rows, 'uso')[0];
await byId(page, target.id).locator('.usof-placeholder button', { hasText: 'ミュート' }).click();
await page.waitForFunction((h) => window.__muted.includes(h), target.handle, { timeout: 5000 }).catch(() => {});
let after = await page.evaluate(() => ({ muted: window.__muted.slice(), opened: window.__opened ?? null, menu: !!document.querySelector('[role="menu"]') }));
check(after.muted.join() === target.handle, `帯のボタンで、その投稿者だけがミュートされる（${after.muted}）`);
check(after.opened === null && !after.menu, '帯のボタンを押しても投稿が開かず、メニューも残らない');
check((await byId(page, target.id).locator('.usof-placeholder button', { hasText: 'ミュートしました' }).count()) === 1, 'ボタンが「ミュートしました」に変わり、投稿は隠れたまま');
await byId(page, target.id).locator('.usof-placeholder button', { hasText: '表示する' }).click();
check(await byId(page, target.id).evaluate((a) => !a.classList.contains('usof-hidden') && a.querySelector('[data-testid="tweetText"]').offsetParent !== null), '「表示する」で本文が出る');
check((await page.evaluate(() => window.__opened ?? null)) === null, '「表示する」を押しても投稿が開かない');
const rehide = await byId(page, target.id).evaluate((a) => {
  const label = a.querySelector(':scope > button.usof-score');
  return label && { text: label.textContent, background: getComputedStyle(label).backgroundColor };
});
check(rehide && /^嘘松度 \d+%$/.test(rehide.text), `「表示する」で出した投稿に、嘘松度のラベルが出る（${rehide?.text}）`);
check(rehide && /^rgba?\(220, 38, 38/.test(rehide.background), `隠す確率以上のラベルは赤い（${rehide?.background}）`);
await byId(page, target.id).locator(':scope > button.usof-score').click();
check(await byId(page, target.id).evaluate((a) => a.classList.contains('usof-hidden') && !!a.querySelector(':scope > .usof-placeholder') && !a.querySelector(':scope > button.usof-score')), '赤いラベルを押すと、また隠れる');
check((await page.evaluate(() => window.__opened ?? null)) === null, '赤いラベルを押しても投稿が開かない');
await byId(page, target.id).locator('.usof-placeholder button', { hasText: '表示する' }).click();
check(await byId(page, target.id).evaluate((a) => !a.classList.contains('usof-hidden') && !!a.querySelector(':scope > button.usof-score')), 'また隠した投稿も「表示する」で出て、赤いラベルが戻る');
await page.close();

// 1a. リプ誘導、途中で切れた一覧、折り畳み、絵文字画像の本文
const morePosts = [
  { handle: 'collapsed', id: '4000', text: '週末に読んだ本の感想です', showMore: true },
  { handle: 'emoji-alt', id: '4001', text: '', imageAlt: '続きはリプ欄へ👇' },
];
page = await run({ showScore: true }, 3000, morePosts);
rows = await snapshot(page);
const marked = rows.find((r) => r.id === '4000');
check(only(rows, 'bait').length === 2 && only(rows, 'bait').every((r) => r.hidden), '目印つき投稿がある回では、リプ誘導と途中で切れた一覧が隠れる');
check(marked?.full === 'false', '畳まれている投稿に全文扱いの質問を送らない');
const emojiRow = only(rows, 'emoji-alt')[0];
check(emojiRow !== undefined && emojiRow.score !== null && emojiRow.hidden, '絵文字画像の alt が本文に入り、リプ誘導として隠れる');
await byId(page, '4000').evaluate((article) => {
  delete article.dataset.usofScore;
  delete article.dataset.usofP;
  delete article.dataset.usofUsomatsu;
  article.querySelectorAll(':scope > .usof-score').forEach((badge) => badge.remove());
});
await byId(page, '4000').locator('[data-testid="tweet-text-show-more-link"]').click();
await page.waitForFunction(() => {
  const article = document.querySelector('article[data-usof-id="4000"]');
  return article?.dataset.usofFull === 'true' && article.dataset.usofScore !== undefined;
}, null, { timeout: 30000 });
check(
  await byId(page, '4000').evaluate((article) => article.dataset.usofFull === 'true' && article.dataset.usofScore !== undefined),
  '目印を押して消すと、全文扱いで聞き直す',
);
await page.close();

// 2. ミュートのボタンを出さない
page = await run({ muteButton: false });
rows = await snapshot(page);
check(only(rows, 'uso').every((r) => r.hidden && !r.muteButton), 'ボタンをオフにすると、帯にミュートのボタンが出ない');
await page.close();

// 3. 自動ミュート（メニューが遅れて開いても、1人ずつ正しく押す）
page = await run({ autoMute: true, muteThreshold: DEFAULTS.muteThreshold }, 8000);
rows = await snapshot(page);
const auto = await page.evaluate(() => window.__muted.slice());
const expected = rows.filter((r) => r.usomatsu !== null && r.usomatsu >= DEFAULTS.muteThreshold).map((r) => r.handle);
console.log(`   自動ミュート: ${auto.join(', ')} / 期待: ${expected.join(', ')}`);
check(expected.length > 0 && auto.slice().sort().join() === expected.slice().sort().join(), '嘘松確率が0.85以上の投稿者が、もれなく重ならずにミュートされる');
const kaiwaHandle = only(rows, 'kaiwa')[0]?.handle;
check(kaiwaHandle !== undefined && !auto.includes(kaiwaHandle), '会話形式の例は自動ミュートされない');
check(!(await page.evaluate(() => !!document.querySelector('[role="menu"]'))), '自動ミュートの後にメニューが残らない');
check(only(rows, 'uso').every((r) => r.hidden), '自動ミュートした投稿も隠れたまま');
await page.close();

// 4. 動画つきの投稿を隠す
page = await run({ hideVideo: true });
rows = await snapshot(page);
for (const r of only(rows, 'video')) console.log(`   ${r.handle}\t${r.band}`);
check(only(rows, 'video').every((r) => r.hidden && r.by === 'video' && r.band?.startsWith('動画つきの投稿を隠しました')), '動画つきの投稿は、後から動画が読み込まれた投稿と本文のない投稿も含めて隠れる');
check(only(rows, 'uso').every((r) => r.hidden) && only(rows, 'normal').every((r) => !r.hidden), '動画のない投稿の隠し方は変わらない');
await byId(page, '2000').locator('.usof-placeholder button', { hasText: '表示する' }).click();
await page.waitForTimeout(500);
check(await byId(page, '2000').evaluate((a) => !a.classList.contains('usof-hidden') && a.querySelector('video').offsetParent !== null), '動画つきの投稿も「表示する」で出て、また隠れない');
await page.close();

// 5. バッジのないアカウントの投稿を隠す
const badgePosts = [
  { handle: 'badge-normal', id: '3000', text: '明日の天気は晴れの予報です', verified: true },
  { handle: 'badge-uso', id: '3001', text: samples.find((s) => s.label === 'uso').text, verified: true },
  { handle: 'nobadge-quotes-badge', id: '3002', text: 'これは同意', verified: false, quote: { handle: 'someone', verified: true } },
  { handle: 'badge-quotes-nobadge', id: '3003', text: 'これは同意', verified: true, quote: { handle: 'someone', verified: false } },
];
const badgeRows = async (page) => (await snapshot(page)).filter((r) => r.handle.includes('badge'));
page = await run({}, 3000, badgePosts);
rows = await snapshot(page);
check(rows.filter((r) => r.by === 'unverified').length === 0, 'バッジの設定がオフなら、バッジで隠れる投稿はない');
await page.close();
page = await run({ hideUnverified: true }, 3000, badgePosts);
rows = await snapshot(page);
for (const r of await badgeRows(page)) console.log(`   ${r.handle}\t${r.by ?? '出した'}`);
const get = (h) => rows.find((r) => r.handle === h);
check(only(rows, 'normal').every((r) => r.hidden && r.by === 'unverified' && r.band?.startsWith('バッジのないアカウントの投稿を隠しました')), 'バッジのないふつうの投稿は、バッジを理由に隠れる');
check(!get('badge-normal').hidden, 'バッジのあるふつうの投稿は出る');
check(get('badge-uso').hidden && get('badge-uso').by === 'usomatsu', 'バッジがあっても、作り話っぽい投稿は隠れる');
check(get('nobadge-quotes-badge').hidden && get('nobadge-quotes-badge').by === 'unverified', 'バッジのない人がバッジのある投稿を引用したら隠れる');
check(!get('badge-quotes-nobadge').hidden, 'バッジのある人がバッジのない投稿を引用したら出る');
const nb = only(rows, 'normal')[0];
await byId(page, nb.id).locator('.usof-placeholder button', { hasText: '表示する' }).click();
await page.evaluate(() => document.body.append(document.createElement('div'))); // 画面の変化で見直しを走らせる
await page.waitForTimeout(800);
check(await byId(page, nb.id).evaluate((a) => !a.classList.contains('usof-hidden') && a.querySelector('[data-testid="tweetText"]').offsetParent !== null), 'バッジで隠れた投稿も「表示する」で出て、また隠れない');
await page.close();

// 6. 跡を残さず消す
page = await run({ hideMode: 'remove', hideVideo: true });
rows = await snapshot(page);
check(rows.filter((r) => r.removed).length === hiddenSampleCount + videos.length && only(rows, 'normal').every((r) => !r.hidden), '跡を残さず消すで、対象例と動画つきの投稿だけ消える');
await page.close();

await ctx.close();
rmSync(profile, { recursive: true, force: true });
console.log(failures.length ? `NG ${failures.length} 件` : '全部 OK');
process.exit(failures.length ? 1 : 0);
