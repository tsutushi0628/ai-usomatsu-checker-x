import { DEFAULTS } from './settings.js';

const $ = (id) => document.getElementById(id);

async function load() {
  const v = { ...DEFAULTS, ...(await chrome.storage.local.get(Object.keys(DEFAULTS))) };
  for (const [k, val] of Object.entries(v)) {
    if (k === 'hideMode') {
      document.querySelector(`input[name="hideMode"][value="${val}"]`).checked = true;
    } else if (typeof val === 'boolean') {
      $(k).checked = val;
    } else {
      $(k).value = val;
    }
  }
  const { lastError = '' } = await chrome.storage.local.get('lastError');
  $('lastError').textContent = lastError ? `最後のエラー: ${lastError}` : 'エラーはありません';
}

async function save(e) {
  const t = e.target;
  let value;
  if (t.name === 'hideMode') value = t.value;
  else if (t.type === 'checkbox') value = t.checked;
  else if (t.type === 'number') value = Math.min(1, Math.max(0, Number(t.value)));
  else value = t.value.trim();
  const key = t.name === 'hideMode' ? 'hideMode' : t.id;
  await chrome.storage.local.set({ [key]: value });
  $('saved').textContent = '保存しました';
}

document.addEventListener('change', save);
load();
