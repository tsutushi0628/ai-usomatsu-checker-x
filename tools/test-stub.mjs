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
const relationsJs = readFileSync(`${root}/extension/relations.js`, 'utf8');
const js = readFileSync(`${root}/extension/content.js`, 'utf8');
const css = readFileSync(`${root}/extension/content.css`, 'utf8');
const optionsHtml = readFileSync(`${root}/extension/options.html`, 'utf8');
const fails = [];
const check = (ok, label) => { console.log(`${ok ? 'OK ' : 'NG '} ${label}`); if (!ok) fails.push(label); };
const followSection = `  <section>
    <h2>フォロー</h2>
    <label><input id="keepFollowing" type="checkbox"> フォローしている人の投稿は隠さない</label>
    <label><input id="markMutual" type="checkbox"> 相互フォローの人の名前を赤くする</label>
    <p class="note">フォローしている人の投稿は、嘘松・リプ誘導っぽくても、動画つきやバッジなしでも隠さず、判定にも送りません。フォローの関係は、X が画面を出すときに受け取るデータから読みます。</p>
  </section>`;
check(optionsHtml.includes(followSection), 'options.html に指定どおりのフォロー設定がある');

const ALL = { usomatsu: 0.71, teaser: 0.9, anecdote: 0.65, dialogue: 0.8, lure: 0.92, unfinished: 0.61 };
const ONE = { usomatsu: 0.1, teaser: 0.2, anecdote: 0.1, dialogue: 0.05, lure: 0.88 };
const LOW = { usomatsu: 0.1, teaser: 0.3, anecdote: 0.1, dialogue: 0.05, lure: 0.2 };
const RELATION_RESPONSE = {
  data: {
    users: [
      { legacy: { screen_name: 'following', following: true, followed_by: true } },
      { core: { screen_name: 'mutual' }, relationship_perspectives: { following: true, followed_by: true } },
      { legacy: { screen_name: 'mutual' } },
      { legacy: { screen_name: 'oneway', following: true, followed_by: false } },
      { legacy: { screen_name: 'quoteonly', following: true, followed_by: true } },
      { legacy: { screen_name: 'late', following: true, followed_by: true } },
      { legacy: { screen_name: 'invalid', following: 'true', followed_by: 1 } },
      { legacy: { screen_name: 'precedence', following: true, followed_by: true }, relationship_perspectives: { following: 'true', followed_by: 1 } },
    ],
  },
};
const XHR_RELATION_RESPONSE = { data: { user: { legacy: { screen_name: 'xhr-only', following: true } } } };
const OTHER_RELATION_RESPONSE = { data: { user: { legacy: { screen_name: 'ordinary-only', following: true, followed_by: true } } } };
const FOLLOWING_HIGH = { usomatsu: 0.93, teaser: 0.96, anecdote: 0.9, dialogue: 0.88, lure: 0.95 };

const browser = await chromium.launch({ headless: true });
async function open(settings, options = {}) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  let relationResponse = RELATION_RESPONSE;
  if (options.relationResponse) {
    relationResponse = options.relationResponse;
  }
  await page.route('https://x.com/**', (r) => r.fulfill({ contentType: 'text/html', body: fixture }));
  await page.route('https://x.com/i/api/graphql/xxx/HomeTimeline', async (r) => {
    await r.fulfill({ contentType: 'application/json', body: JSON.stringify(relationResponse) });
  });
  await page.route('https://x.com/i/api/graphql/xxx/Followers', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(XHR_RELATION_RESPONSE) }));
  await page.route('https://x.com/ordinary/json', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(OTHER_RELATION_RESPONSE) }));
  await page.route('https://x.com/i/api/graphql/not-json', (r) => r.fulfill({ contentType: 'text/plain', body: 'not json' }));
  await page.goto('https://x.com/home');
  await page.evaluate(([s, all, one, low, followingHigh]) => {
    const table = { 1: all, 2: one, 3: low, 4: followingHigh, 5: all, 6: all, 7: all, 8: all, 9: all, 10: all, 11: all, 12: all, 13: all };
    window.__judged = [];
    window.chrome = {
      runtime: {
        lastError: null,
        sendMessage: (m, cb) => {
          window.__judged.push(m);
          const scores = table[m.id];
          setTimeout(() => cb({ ok: true, p: Math.max(...Object.values(scores)), usomatsu: scores.usomatsu, scores }), 10);
        },
      },
      storage: { local: { get: (_k, cb) => cb(s) }, onChanged: { addListener() {} } },
    };
    addPost('all', '1', '短い');
    addPost('one', '2', '続きはリプで');
    addPost('low', '3', '今日は晴れ');
  }, [settings, ALL, ONE, LOW, FOLLOWING_HIGH]);
  if (options.extraPostsBeforeContent) await page.evaluate((posts) => posts.forEach((post) => addPost(...post)), options.extraPostsBeforeContent);
  await page.addStyleTag({ content: css });
  await page.addScriptTag({ content: relationsJs });
  if (options.loadBeforeContent !== false) {
    const response = await page.evaluate(() => window.loadTimeline());
    check(response.status === 200 && response.body === JSON.stringify(relationResponse), `GraphQL fetch が元の応答を返す（status=${response.status}）`);
  }
  const relationMessageCount = await page.evaluate(() => window.__relationMessages.length);
  await page.addScriptTag({ content: js });
  if (options.loadBeforeContent !== false) {
    await page.waitForFunction((count) => window.__relationMessages.length > count, relationMessageCount);
  }
  if (options.extraPosts) await page.evaluate((posts) => posts.forEach((post) => addPost(...post)), options.extraPosts);
  await page.waitForFunction(() => document.querySelectorAll('article[data-usof-score]').length >= 3);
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

const relationPosts = [
  ['Following', '4', '高確率の本文', 'now', false],
  ['mutual', '5', '相互フォローの本文', null, true],
  ['oneway', '6', '片方向フォローの本文', null, true],
  ['quoted-owner', '7', '引用を含む本文', null, true, { handle: 'quoteonly', text: '引用された本文' }],
  ['empty-owner', '9', '', null, true, { handle: 'quoteonly', text: '引用だけの本文' }],
  ['unknown', '10', '関係不明の本文', null, true],
  ['invalid', '11', 'boolean 以外の関係値', null, true],
  ['precedence', '13', '非booleanの優先フィールド', null, true],
];
const relationPage = await open({ autoMute: true, hideVideo: true, hideUnverified: true }, { extraPosts: relationPosts });
await relationPage.waitForFunction(() => {
  const unknown = document.querySelector('article a[href$="/status/10"]')?.closest('article')?.dataset.usofScore;
  const invalid = document.querySelector('article a[href$="/status/11"]')?.closest('article')?.dataset.usofScore;
  const precedence = document.querySelector('article a[href$="/status/13"]')?.closest('article')?.dataset.usofScore;
  return unknown && invalid && precedence;
});
const relationResults = await relationPage.evaluate(() => {
  const article = (id) => document.querySelector(`article a[href$="/status/${id}"]`).closest('article');
  const following = article('4');
  const mutual = article('5');
  const oneWay = article('6');
  const quoted = article('7');
  const emptyQuote = article('9');
  const unknown = article('10');
  const invalid = article('11');
  const precedence = article('13');
  const mutualLink = mutual.querySelector('[data-testid="User-Name"] a');
  return {
    following: { hidden: following.classList.contains('usof-hidden'), score: following.dataset.usofScore, judged: window.__judged.some((message) => message.id === '4'), muted: window.__muted.includes('Following') },
    mutual: { marked: mutualLink.hasAttribute('data-usof-mutual'), color: getComputedStyle(mutualLink).color },
    oneWay: { hidden: oneWay.classList.contains('usof-hidden'), marked: oneWay.querySelector('[data-testid="User-Name"] a').hasAttribute('data-usof-mutual'), judged: window.__judged.some((message) => message.id === '6') },
    quotedMarkedCount: quoted.querySelectorAll('[data-usof-mutual]').length,
    quotedText: window.__judged.find((message) => message.id === '7')?.text,
    emptyQuote: { score: emptyQuote.dataset.usofScore, judged: window.__judged.some((message) => message.id === '9') },
    unknown: { hidden: unknown.classList.contains('usof-hidden'), judged: window.__judged.some((message) => message.id === '10') },
    invalid: { hidden: invalid.classList.contains('usof-hidden'), judged: window.__judged.some((message) => message.id === '11') },
    precedence: { hidden: precedence.classList.contains('usof-hidden'), judged: window.__judged.some((message) => message.id === '13') },
  };
});
check(!relationResults.following.hidden && relationResults.following.score === undefined && !relationResults.following.judged && !relationResults.following.muted, `フォロー中の高確率・動画つき・バッジなし投稿は判定・自動ミュート・非表示にならない（${JSON.stringify(relationResults.following)}）`);
check(relationResults.mutual.marked && relationResults.mutual.color === 'rgb(244, 33, 46)', `相互フォローの表示名が指定色になる（${JSON.stringify(relationResults.mutual)}）`);
check(!relationResults.oneWay.hidden && !relationResults.oneWay.marked && !relationResults.oneWay.judged, `片方向フォローは赤くならず、隠れない（${JSON.stringify(relationResults.oneWay)}）`);
check(relationResults.quotedMarkedCount === 0, '引用先だけが相互フォローでも名前は赤くならない');
check(relationResults.quotedText === '引用を含む本文\n引用された本文', '本人の本文がある投稿は引用先の本文も含めて判定する');
check(relationResults.emptyQuote.score === undefined && !relationResults.emptyQuote.judged, '本人の本文が空で引用先だけ本文がある投稿は判定しない');
check(relationResults.unknown.hidden && relationResults.unknown.judged, '関係が不明な投稿は従来どおり判定して隠す');
check(relationResults.invalid.hidden && relationResults.invalid.judged, 'boolean 以外の関係値は不明として扱う');
check(relationResults.precedence.hidden && relationResults.precedence.judged, '非booleanの優先フィールドはlegacy値で置き換えない');
await relationPage.close();

const keepOffPage = await open({ keepFollowing: false, autoMute: true, hideVideo: true, hideUnverified: true }, { extraPosts: [relationPosts[0]] });
await art(keepOffPage, '4').waitFor({ state: 'attached' });
await keepOffPage.waitForFunction(() => window.__judged.some((message) => message.id === '4'));
// 自動ミュートの間は覆いの class を一時的に外すので、ミュートが済んでから見る
await keepOffPage.waitForFunction(() => window.__muted.includes('Following') && !document.querySelector('[role="menu"]'), null, { timeout: 10000 }).catch(() => {});
await keepOffPage.waitForTimeout(300);
check(await art(keepOffPage, '4').evaluate((article) => article.classList.contains('usof-hidden')), 'keepFollowing をオフにするとフォロー中でも判定して隠れる');
await keepOffPage.close();

const mutualOffPage = await open({ markMutual: false }, { extraPosts: [relationPosts[1]] });
await mutualOffPage.waitForFunction(() => document.querySelector('article a[href$="/status/5"]')?.closest('article')?.dataset.usofFollowing === 'true');
const mutualOff = await art(mutualOffPage, '5').evaluate((article) => !article.querySelector('[data-usof-mutual]'));
check(mutualOff, 'markMutual をオフにすると相互フォローでも赤くならない');
await mutualOffPage.close();

const latePage = await open({}, { loadBeforeContent: false, extraPostsBeforeContent: [['late', '8', '後から関係が届く本文', null, true]] });
await art(latePage, '8').waitFor({ state: 'attached' });
await latePage.waitForFunction(() => document.querySelector('article a[href$="/status/8"]')?.closest('article')?.classList.contains('usof-hidden'));
await latePage.evaluate(() => window.loadTimeline());
check(await art(latePage, '8').evaluate((article) => !article.classList.contains('usof-hidden')), '関係が後から届くと隠し覆いが外れる');
await latePage.close();

const xhrPage = await open({}, { loadBeforeContent: false, extraPostsBeforeContent: [['xhr-only', '12', 'XHR で関係が届く本文', null, true]] });
await art(xhrPage, '12').waitFor({ state: 'attached' });
const xhrResult = await xhrPage.evaluate(() => window.loadTimelineXhr());
await xhrPage.waitForFunction(() => window.__relationMessages.some((user) => user.handle === 'xhr-only'));
check(xhrResult.status === 200 && xhrResult.body === JSON.stringify(XHR_RELATION_RESPONSE), `XHR の応答を変えずに関係を読み取る（${JSON.stringify(xhrResult)}）`);
check(await art(xhrPage, '12').evaluate((article) => !article.classList.contains('usof-hidden')), 'XHR で届いたフォロー関係を投稿に反映する');
await xhrPage.close();

const fetchPage = await open({});
const fetchResults = await fetchPage.evaluate(() => window.probeFetches());
check(fetchResults.ordinaryStatus === 200 && fetchResults.ordinaryBody === JSON.stringify(OTHER_RELATION_RESPONSE) && fetchResults.nonJsonStatus === 200 && fetchResults.nonJsonBody === 'not json', `GraphQL 以外と JSON でない応答をそのまま返す（${JSON.stringify(fetchResults)}）`);
await fetchPage.evaluate(() => {
  addPost('ordinary-only', '11', 'GraphQL 以外の本文', null, true);
  addPost('text-only', '12', 'JSON でない GraphQL の本文', null, true);
});
await fetchPage.waitForFunction(() => document.querySelector('article a[href$="/status/11"]')?.closest('article')?.dataset.usofScore && document.querySelector('article a[href$="/status/12"]')?.closest('article')?.dataset.usofScore);
check(await art(fetchPage, '11').evaluate((article) => article.classList.contains('usof-hidden')) && await art(fetchPage, '12').evaluate((article) => article.classList.contains('usof-hidden')), '対象外応答から関係を取り込まず、投稿を従来どおり判定する');
await fetchPage.close();

await browser.close();
console.log(fails.length ? `NG ${fails.length}件` : 'ALL OK');
process.exit(fails.length ? 1 : 0);
