// Jev の判定が、対象の投稿とふつうの投稿で分かれるかを確かめる
// 使い方: TYPESAFE_API_KEY=... node tools/probe-jev.mjs tools/samples.json
import { readFileSync } from 'node:fs';
import { questionsFor, readAnswers } from '../extension/question.js';

const key = process.env.TYPESAFE_API_KEY;
if (!key) throw new Error('TYPESAFE_API_KEY がない');
const samples = JSON.parse(readFileSync(process.argv[2], 'utf8'));

async function ask(text) {
  const questions = questionsFor(true);
  const res = await fetch('https://api.typesafe.ai/v1/systemone', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'jev-latest', state: { post: text }, questions }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`${res.status} ${JSON.stringify(body).slice(0, 200)}`);
  const values = body.answers;
  return {
    ...readAnswers(values, true),
    values: Object.fromEntries(Object.keys(questions).map((id) => [id, values[id].noul])),
    model: body.model,
  };
}

for (const s of samples) {
  const t0 = Date.now();
  const r = await ask(s.text);
  const questions = Object.keys(questionsFor(true));
  const values = questions.map((id) => `${id}=${r.values[id].toFixed(2)}`).join('\t');
  const preview = s.text.replace(/\n/g, ' ').slice(0, 40);
  console.log(`${s.label}\tp=${r.p.toFixed(2)}\t${values}\t${Date.now() - t0}ms\t${preview}`);
}
