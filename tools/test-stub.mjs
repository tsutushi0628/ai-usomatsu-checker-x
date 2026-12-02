// 使い方: PLAYWRIGHT_DIR=<playwright の場所> npm run test:stub
// Jev のキー無しで、隠した理由の表示と赤いラベルで隠し直す動きを確かめる。chrome API を差し替え、判定は決まった確率を返す
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_DIR);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixture = readFileSync(`${root}/tools/fixture-x.html`, 'utf8');
const js = readFileSync(`${root}/extension/content.js`, 'utf8');
const css = readFileSync(`${root}/extension/content.css`, 'utf8');
const fails = [];
const check = (ok, label) => { console.log(`${ok ? 'OK ' : 'NG '} ${label}`); if (!ok) fails.push(label); };

const ALL = { usomatsu: 0.71, teaser: 0.9, anecdote: 0.65, dialogue: 0.8, lure: 0.92, unfinished: 0.61 };
const ONE = { usomatsu: 0.1, teaser: 0.2, anecdote: 0.1, dialogue: 0.05, lure: 0.88 };
const LOW = { usomatsu: 0.1, teaser: 0.3, anecdote: 0.1, dialogue: 0.05, lure: 0.2 };

const browser = await chromium.launch({ headless: true });
async function open(settings) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  await page.route('https://x.com/**', (r) => r.fulfill({ contentType: 'text/html', body: fixture }));
  await page.goto('https://x.com/home');
  await page.evaluate(([s, all, one, low]) => {
    const table = { 1: all, 2: one, 3: low };
    window.chrome = {
      runtime: {
        lastError: null,
        sendMessage: (m, cb) => {
          const scores = table[m.id];
          setTimeout(() => cb({ ok: true, p: Math.max(...Object.values(scores)), usomatsu: scores.usomatsu, scores }), 10);
        },
      },
      storage: { local: { get: (_k, cb) => cb(s) }, onChanged: { addListener() {} } },
    };
    addPost('all', '1', '短い');
    addPost('one', '2', '続きはリプで');
    addPost('low', '3', '今日は晴れ');
  }, [settings, ALL, ONE, LOW]);
  await page.addStyleTag({ content: css });
  await page.addScriptTag({ content: js });
  await page.waitForFunction(() => document.querySelectorAll('article[data-usof-score]').length === 3);
  return page;
}
const art = (page, id) => page.locator(`article:has(a[href$="/status/${id}"])`);
const reasons = (page, id) => art(page, id).evaluate((a) => [...a.querySelectorAll('.usof-reasons li')].map((li) => li.textContent));
const fit = (page, id) => art(page, id).evaluate((a) => {
  const box = a.querySelector(':scope > .usof-placeholder');
  const ab = a.getBoundingClientRect();
  const kids = [...box.children].map((k) => k.getBoundingClientRect());
  return { boxScroll: box.scrollHeight, boxClient: box.clientHeight, inside: kids.every((k) => k.top >= ab.top - 0.5 && k.bottom <= ab.bottom + 0.5), height: Math.round(ab.height) };
});

for (const showScore of [false, true]) {
  const tag = `showScore=${showScore}`;
  const page = await open({ showScore });
  const r1 = await reasons(page, '1');
  check(JSON.stringify(r1) === JSON.stringify(['続きや補足をリプで読ませる投稿 92%', '続きを読ませる話 90%', '会話を台詞のまま並べた投稿 80%', '作り話っぽい体験談 71%', '盛った体験談 65%', '途中で止めて残りを書いていない投稿 61%']), `${tag} 6つ当たった投稿は、6つ全部を高い順に出す（${r1.join(' / ')}）`);
  const f1 = await fit(page, '1');
  check(f1.boxScroll <= f1.boxClient && f1.inside, `${tag} 理由が6つでも覆いの中身が投稿の中に収まる（${JSON.stringify(f1)}）`);
  const r2 = await reasons(page, '2');
  check(JSON.stringify(r2) === JSON.stringify(['続きや補足をリプで読ませる投稿 88%']), `${tag} 1つだけ当たった投稿は、その1つだけ出す（${r2.join(' / ')}）`);
  check(await art(page, '3').evaluate((a) => !a.classList.contains('usof-hidden')), `${tag} 低い投稿は隠れない`);

  await art(page, '1').locator('.usof-placeholder button', { hasText: '表示する' }).click();
  const label = await art(page, '1').evaluate((a) => {
    const b = a.querySelector(':scope > button.usof-score');
    return b && { text: b.textContent, bg: getComputedStyle(b).backgroundColor, pe: getComputedStyle(b).pointerEvents, hidden: a.classList.contains('usof-hidden'), min: a.style.getPropertyValue('--usof-min') };
  });
  check(label && !label.hidden && label.text === '嘘松度 92%' && /220, 38, 38/.test(label.bg) && label.pe === 'auto' && label.min === '', `${tag} 表示後は赤い押せる「嘘松度 92%」が出て、伸ばした高さも戻る（${JSON.stringify(label)}）`);
  await art(page, '1').locator(':scope > button.usof-score').click();
  const again = await art(page, '1').evaluate((a) => ({ hidden: a.classList.contains('usof-hidden'), btn: !!a.querySelector(':scope > button.usof-score'), span: !!a.querySelector(':scope > span.usof-score'), opened: window.__opened ?? null }));
  check(again.hidden && !again.btn && again.opened === null && again.span === showScore, `${tag} 赤いラベルを押すとまた隠れ、投稿は開かない（${JSON.stringify(again)}）`);
  check((await reasons(page, '1')).length === 6, `${tag} 隠し直した覆いにも理由が6つ出る`);
  await page.close();
}
await browser.close();
console.log(fails.length ? `NG ${fails.length}件` : 'ALL OK');
process.exit(fails.length ? 1 : 0);
