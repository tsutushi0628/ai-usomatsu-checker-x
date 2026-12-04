// X の画面で、投稿の本文を拾って判定に回し、嘘松・リプ誘導っぽい投稿を隠す・投稿者をミュートする。動画つきの投稿と、バッジのないアカウントの投稿も隠せる
(() => {
  // settings.js と同じ既定値（content script は import できないので写す）
  const DEFAULTS = {
    enabled: true,
    hideThreshold: 0.6,
    hideMode: 'placeholder',
    muteButton: true,
    autoMute: false,
    muteThreshold: 0.85,
    hideVideo: false,
    hideUnverified: false,
    showScore: false,
    keepFollowing: true,
    markMutual: true,
  };
  let S = { ...DEFAULTS };
  let moreSeen = false;
  const relations = new Map();
  const revealed = new Set(); // 「表示する」を押した投稿ID
  const muted = new Set(); // このタブでミュートした投稿者

  const STATUS_RE = /^\/([^/]+)\/status\/(\d+)/;

  // 隠した理由として覆いに出す、質問ごとの呼び名（question.js の質問と同じ並び）
  const REASONS = {
    usomatsu: '作り話っぽい体験談',
    teaser: '続きを読ませる話',
    anecdote: '盛った体験談',
    dialogue: '会話を台詞のまま並べた投稿',
    lure: '続きや補足をリプで読ませる投稿',
    unfinished: '途中で止めて残りを書いていない投稿',
  };

  // 隠す確率以上になった質問を、確率の高い順に「呼び名 ○%」で並べる
  function reasonsOf(article) {
    let scores = {};
    try {
      scores = JSON.parse(article.dataset.usofScores || '{}');
    } catch {}
    return Object.entries(scores)
      .filter(([id, v]) => id in REASONS && v >= S.hideThreshold)
      .sort((a, b) => b[1] - a[1])
      .map(([id, v]) => `${REASONS[id]} ${Math.round(v * 100)}%`);
  }

  function textOf(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      return node.data;
    }
    if (node.nodeName === 'IMG') {
      return node.alt;
    }
    if (node.nodeName === 'BR') {
      return '\n';
    }
    return [...node.childNodes].map(textOf).join('');
  }

  function readPost(article) {
    const timeLink = [...article.querySelectorAll('a[href*="/status/"]')].find((a) => a.querySelector('time'));
    const m = timeLink && new URL(timeLink.href).pathname.match(STATUS_RE);
    if (!m) return null;
    const textElements = [...article.querySelectorAll('[data-testid="tweetText"]')];
    const text = textElements
      .map((el) => textOf(el).trim())
      .filter(Boolean)
      .join('\n');
    const ownText = textElements
      .filter((el) => {
        const quote = el.closest('[role="link"]'); // 引用された投稿の枠。article の外の role="link" は見ない
        return !quote || !article.contains(quote);
      })
      .map((el) => textOf(el).trim())
      .filter(Boolean)
      .join('\n');
    const full =
      moreSeen && textElements.length === 1 && !article.querySelector('[data-testid="tweet-text-show-more-link"]');
    return { handle: m[1], id: m[2], text, ownText, full };
  }

  function isFollowing(post) {
    const relation = relations.get(post.handle.toLowerCase());
    return S.keepFollowing && relation?.following === true;
  }

  function updateMutualMarker(article, post) {
    article.querySelectorAll('[data-usof-mutual]').forEach((element) => element.removeAttribute('data-usof-mutual'));
    const name = article.querySelector('[data-testid="User-Name"]');
    const link = name?.querySelector('a');
    const relation = relations.get(post.handle.toLowerCase());
    if (S.markMutual && relation?.following === true && relation.followedBy === true && link) {
      link.setAttribute('data-usof-mutual', '');
    }
  }

  function send(msg) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(msg, (res) => resolve(chrome.runtime.lastError ? null : res));
      } catch {
        resolve(null); // 拡張を読み直した後の古いタブ
      }
    });
  }

  // 動画と GIF は、どちらも X では video 要素で出る
  function hasVideo(article) {
    return !!article.querySelector('video, [data-testid="videoPlayer"], [data-testid="videoComponent"]');
  }

  // 投稿者の名前の横に認証バッジ（青・金・灰）があるか。引用された投稿の名前は見ない
  function isUnverified(article) {
    const name = article.querySelector('[data-testid="User-Name"]');
    return !!name && !name.querySelector('[data-testid="icon-verified"]');
  }

  function reset(article) {
    article.classList.remove('usof-hidden', 'usof-removed');
    article.style.removeProperty('--usof-min');
    delete article.dataset.usofHiddenBy;
    delete article.dataset.usofMode;
    delete article.dataset.usofScore;
    delete article.dataset.usofP;
    delete article.dataset.usofUsomatsu;
    delete article.dataset.usofScores;
    delete article.dataset.usofFull;
    article.querySelectorAll(':scope > .usof-placeholder, :scope > .usof-score').forEach((el) => el.remove());
  }

  // 覆いだけを外す。判定の結果（data-usof-p など）は残し、嘘松度のラベルを出すのに使う
  function unhide(article) {
    article.classList.remove('usof-hidden', 'usof-removed');
    article.style.removeProperty('--usof-min');
    delete article.dataset.usofHiddenBy;
    delete article.dataset.usofMode;
    article.querySelectorAll(':scope > .usof-placeholder').forEach((el) => el.remove());
  }

  // 嘘松度のラベル。隠す確率以上の投稿を「表示する」で出したときは、赤いラベルを出し、押すとまた隠す
  function renderScore(article, post, p) {
    article.querySelectorAll(':scope > .usof-score').forEach((el) => el.remove()); // 判定が重なっても1枚だけ出す
    const over = p >= S.hideThreshold;
    const rehide = over && revealed.has(post.id);
    if (!S.showScore && !rehide) return;
    const label = document.createElement(rehide ? 'button' : 'span');
    label.className = over ? 'usof-score usof-over' : 'usof-score';
    label.textContent = `嘘松度 ${Math.round(p * 100)}%`;
    if (rehide) {
      label.type = 'button';
      label.title = 'もう一度隠す';
      label.addEventListener('click', (e) => {
        stop(e);
        revealed.delete(post.id);
        hide(article, post, 'usomatsu', p);
        renderScore(article, post, p); // 赤いボタンを外し、嘘松度を出す設定なら押せないラベルに戻す
      });
    }
    article.append(label);
  }

  function waitFor(find, timeout = 3000) {
    return new Promise((resolve) => {
      const t0 = Date.now();
      const tick = () => {
        const found = find();
        if (found || Date.now() - t0 > timeout) return resolve(found || null);
        setTimeout(tick, 100);
      };
      tick();
    });
  }

  function closeMenu() {
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
  }

  // ミュートは1人ずつ順に打つ。並べて「…」を押すと、別の人のメニューを開いたり閉じたりするため
  let muteChain = Promise.resolve();
  function muteUser(article, handle) {
    const result = muteChain.then(() => muteUserNow(article, handle));
    muteChain = result.catch(() => {});
    return result;
  }

  // 「…」メニューから「@xxx さんをミュート」を押す。押せたら true
  async function muteUserNow(article, handle) {
    if (muted.has(handle.toLowerCase())) return true;
    const caret = article.querySelector('[data-testid="caret"]');
    if (!caret) return false;
    const wasHidden = article.classList.contains('usof-hidden') || article.classList.contains('usof-removed');
    const keep = [...article.classList].filter((c) => c.startsWith('usof-'));
    article.classList.remove(...keep);
    caret.click();
    const item = await waitFor(() =>
      [...document.querySelectorAll('[role="menuitem"]')].find((el) =>
        el.innerText.toLowerCase().includes(`@${handle.toLowerCase()}`) && /ミュート|mute/i.test(el.innerText),
      ),
    );
    let ok = false;
    if (!item) {
      closeMenu();
    } else if (/解除|unmute/i.test(item.innerText)) {
      closeMenu(); // もうミュート済み
      ok = true;
    } else {
      item.click();
      ok = true;
    }
    await waitFor(() => !document.querySelector('[role="menu"]'), 2000);
    if (ok) muted.add(handle.toLowerCase());
    if (wasHidden) article.classList.add(...keep);
    return ok;
  }

  function stop(e) {
    e.stopPropagation(); // 投稿を開くクリックに伝わらないようにする
    e.preventDefault();
  }

  // reason: usomatsu＝作り話っぽい / video＝動画つき / unverified＝バッジなし
  function hide(article, post, reason, p) {
    if (article.dataset.usofHiddenBy) return; // もう隠してある
    // 見た目は data 属性で決める。X が描き直して class を付け替えても、覆いは外れない
    article.dataset.usofHiddenBy = reason;
    article.dataset.usofMode = S.hideMode;
    article.querySelectorAll('video').forEach((v) => v.pause());
    if (!article.dataset.usofPauseHook) {
      // 覆いの下で X が動画を自動再生したら止める。play は泡立たないので capture で受ける
      article.dataset.usofPauseHook = '1';
      article.addEventListener('play', (e) => {
        if (article.dataset.usofHiddenBy && e.target instanceof HTMLMediaElement) e.target.pause();
      }, true);
    }
    if (S.hideMode === 'remove') {
      article.classList.add('usof-removed');
      return;
    }
    const box = document.createElement('div');
    box.className = 'usof-placeholder';
    box.addEventListener('click', stop);
    const actions = document.createElement('div');
    actions.className = 'usof-actions';
    const msg = document.createElement('span');
    msg.textContent = {
      usomatsu: `嘘松・リプ誘導っぽい投稿を隠しました（@${post.handle}・${Math.round(p * 100)}%）`,
      video: `動画つきの投稿を隠しました（@${post.handle}）`,
      unverified: `バッジのないアカウントの投稿を隠しました（@${post.handle}）`,
    }[reason];
    box.append(msg);
    const reasons = reason === 'usomatsu' ? reasonsOf(article) : [];
    if (reasons.length) {
      const why = document.createElement('ul');
      why.className = 'usof-reasons';
      why.setAttribute('aria-label', '隠した理由');
      for (const r of reasons) {
        const li = document.createElement('li');
        li.textContent = r;
        why.append(li);
      }
      box.append(why);
    }
    const show = document.createElement('button');
    show.textContent = '表示する';
    show.addEventListener('click', (e) => {
      stop(e);
      revealed.add(post.id);
      unhide(article);
      if (article.dataset.usofP) renderScore(article, post, Number(article.dataset.usofP));
    });
    actions.append(show);
    if (S.muteButton) actions.append(muteButton(article, post));
    box.append(actions);
    article.append(box);
    article.classList.add('usof-hidden');
    // 理由が多いと、短い投稿の高さに覆いの中身が収まらない。中身の高さまで投稿を伸ばす
    article.style.setProperty('--usof-min', `${box.scrollHeight}px`);
  }

  function muteButton(article, post) {
    const mute = document.createElement('button');
    mute.textContent = muted.has(post.handle.toLowerCase()) ? 'ミュート済み' : `@${post.handle} をミュート`;
    mute.disabled = muted.has(post.handle.toLowerCase());
    mute.addEventListener('click', async (e) => {
      stop(e);
      mute.disabled = true;
      mute.textContent = 'ミュート中…';
      const ok = await muteUser(article, post.handle);
      mute.textContent = ok ? 'ミュートしました' : 'ミュートできませんでした';
      mute.disabled = ok;
    });
    return mute;
  }

  // スクロールのたびに全投稿に呼ばれる。動画は後から読み込まれるので、毎回見る
  function handle(article) {
    const post = readPost(article);
    if (!post || !S.enabled) return;
    updateMutualMarker(article, post);
    const following = isFollowing(post);
    if (article.dataset.usofId === post.id && article.dataset.usofFollowing === 'true' && !following) {
      delete article.dataset.usofId;
    }
    article.dataset.usofFollowing = String(following);
    if (article.dataset.usofId !== post.id) {
      reset(article);
      article.dataset.usofId = post.id;
      article.dataset.usofFull = String(post.full);
      // 「表示する」で出した投稿も、嘘松度のラベルを出すために聞く（結果は background が覚えている）
      if (post.text && post.ownText && !following) judge(article, post, post.full);
    } else if (article.dataset.usofFull !== String(post.full)) {
      // 「さらに表示」を開いた・引用が後から出た投稿は、全文かどうかが変わるので聞き直す
      article.dataset.usofFull = String(post.full);
      if (!article.dataset.usofHiddenBy && post.text && post.ownText && !following) {
        judge(article, post, post.full);
      }
    }
    if (following) {
      unhide(article);
      return;
    }
    if (revealed.has(post.id)) return;
    if (S.hideVideo && hasVideo(article)) hide(article, post, 'video');
    if (S.hideUnverified && isUnverified(article)) hide(article, post, 'unverified');
  }

  async function judge(article, post, full) {
    const res = await send({ type: 'judge', id: post.id, text: post.text, full });
    if (!res?.ok || article.dataset.usofId !== post.id || article.dataset.usofFull !== String(full)) return;
    if (isFollowing(post)) {
      unhide(article);
      return;
    }
    const { p, usomatsu } = res;
    article.dataset.usofScore = p.toFixed(2);
    article.dataset.usofP = String(p);
    article.dataset.usofUsomatsu = String(usomatsu);
    article.dataset.usofScores = JSON.stringify(res.scores ?? {});

    renderScore(article, post, p);
    if (p < S.hideThreshold || revealed.has(post.id)) return;
    if (S.autoMute && usomatsu >= S.muteThreshold) {
      if (isFollowing(post)) {
        unhide(article);
        return;
      }
      await muteUser(article, post.handle);
    }
    if (isFollowing(post)) {
      unhide(article);
      return;
    }
    if (article.dataset.usofId === post.id && !revealed.has(post.id)) hide(article, post, 'usomatsu', p);
  }

  window.addEventListener('message', (event) => {
    try {
      if (event.source !== window || event.data?.source !== 'usof-rel' || !Array.isArray(event.data.users)) return;
      const handles = new Set();
      for (const user of event.data.users) {
        if (!user || typeof user.handle !== 'string') continue;
        const handle = user.handle.toLowerCase();
        if (!handle) continue;
        let relation = {};
        const existing = relations.get(handle);
        if (existing) {
          relation = { ...existing };
        }
        if (typeof user.following === 'boolean') {
          relation.following = user.following;
        }
        if (typeof user.followedBy === 'boolean') {
          relation.followedBy = user.followedBy;
        }
        relations.set(handle, relation);
        handles.add(handle);
      }
      document.querySelectorAll('article[data-testid="tweet"]').forEach((article) => {
        const post = readPost(article);
        if (post && handles.has(post.handle.toLowerCase())) handle(article);
      });
    } catch {}
  });

  function scan() {
    if (!S.enabled) return;
    if (!moreSeen && document.querySelector('[data-testid="tweet-text-show-more-link"]')) {
      moreSeen = true;
    }
    document.querySelectorAll('article[data-testid="tweet"]').forEach(handle);
  }

  function rescanAll() {
    document.querySelectorAll('article[data-testid="tweet"]').forEach((a) => {
      reset(a);
      delete a.dataset.usofId;
    });
    scan();
  }

  let timer = null;
  new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(scan, 150);
  }).observe(document.body, { childList: true, subtree: true });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    const keys = Object.keys(changes).filter((k) => k in DEFAULTS || k === 'apiKey');
    if (!keys.length) return;
    for (const k of keys) if (k in DEFAULTS) S[k] = changes[k].newValue ?? DEFAULTS[k];
    rescanAll();
  });

  chrome.storage.local.get(Object.keys(DEFAULTS), (v) => {
    S = { ...DEFAULTS, ...v };
    scan();
  });
  try {
    window.postMessage({ source: 'usof-rel-ask' }, location.origin);
  } catch {}
})();
