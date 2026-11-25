// Jev の判定が、作り話っぽい投稿とふつうの投稿で分かれるかを確かめる
// 使い方: TYPESAFE_API_KEY=... node tools/probe-jev.mjs tools/samples.json
import { readFileSync } from 'node:fs';
import { QUESTION } from '../extension/question.js';

const key = process.env.TYPESAFE_API_KEY;
if (!key) throw new Error('TYPESAFE_API_KEY がない');
const samples = JSON.parse(readFileSync(process.argv[2], 'utf8'));

async function ask(text) {
  const res = await fetch('https://api.typesafe.ai/v1/systemone', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'jev-latest', state: { post: text }, questions: { usomatsu: QUESTION } }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`${res.status} ${JSON.stringify(body).slice(0, 200)}`);
  return { p: body.answers.usomatsu.noul, model: body.model };
}

for (const s of samples) {
  const t0 = Date.now();
  const r = await ask(s.text);
  console.log(`${s.label}\t${r.p.toFixed(2)}\t${Date.now() - t0}ms\t${s.text.slice(0, 40)}`);
}
