// 投稿の本文を Jev に送り、判定結果を返す。API キーを使うのはここだけ
import { QUESTIONS, readAnswers } from './question.js';
import { DEFAULTS } from './settings.js';

const API_URL = 'https://api.typesafe.ai/v1/systemone';
const PARALLEL = 4;

const cache = new Map(); // 投稿ID → 判定結果（ブラウザを閉じるまで）
const inflight = new Map(); // 投稿ID → 判定中の Promise
const queue = [];
let running = 0;

async function getSettings() {
  return { ...DEFAULTS, ...(await chrome.storage.local.get(Object.keys(DEFAULTS))) };
}

async function callJev(apiKey, text) {
  const res = await fetch(API_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'jev-latest', state: { post: text }, questions: QUESTIONS }),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Jev ${res.status}: ${body.slice(0, 200)}`);
  }
  return readAnswers((await res.json())?.answers);
}

function pump() {
  while (running < PARALLEL && queue.length) {
    const job = queue.shift();
    running++;
    job().finally(() => {
      running--;
      pump();
    });
  }
}

function judge(id, text) {
  if (cache.has(id)) return Promise.resolve(cache.get(id));
  if (inflight.has(id)) return inflight.get(id);
  const promise = new Promise((resolve, reject) => {
    queue.push(async () => {
      try {
        const { apiKey } = await getSettings();
        if (!apiKey) throw new Error('API キーが未設定');
        const result = await callJev(apiKey, text);
        cache.set(id, result);
        resolve(result);
      } catch (e) {
        await chrome.storage.local.set({ lastError: `${new Date().toLocaleString()} ${e.message}` });
        reject(e);
      } finally {
        inflight.delete(id);
      }
    });
    pump();
  });
  inflight.set(id, promise);
  return promise;
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'judge') {
    judge(msg.id, msg.text).then(
      (result) => sendResponse({ ok: true, ...result }),
      (e) => sendResponse({ ok: false, error: e.message }),
    );
    return true;
  }
  return false;
});

chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());
