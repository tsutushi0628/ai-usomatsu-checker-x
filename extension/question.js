// Jev に聞く問い。拡張の裏側と、判定を試すスクリプトで同じものを使う
export const QUESTIONS = {
  usomatsu: {
    type: 'noul',
    instructions:
      'post は X（旧Twitter）の投稿の本文。この投稿は、いいねや共感を集めるために作られた疑いが強い体験談（日本のネットでいう「嘘松」）か。' +
      '目安: 本人や身近な人の出来事として語られ、できすぎた展開（見知らぬ人の名言、周りからの拍手、悪役が言い負かされる、子どもが大人びた正論を言う など）や、確かめようのない感動・スカッとする結末で締めている。' +
      '体験談でない投稿（意見、告知、ニュース、日常のつぶやき、冗談だと分かる大喜利）や、ありふれた出来事を淡々と書いた体験談は、当たらない。',
  },
  teaser: {
    type: 'noul',
    instructions: '`post` は、身近な人や居合わせた人とのもめ事や変わった言動や謎を、見せ場を作って語る、実話ふうの読み物か。',
    criteria: {
      true: '人物どうしの対立や不可解な出来事や極端な言動を、読む人を引き込むように盛り上げ、続きやオチを楽しませている',
      false: '書き手の経験、仕事、暮らし、困りごと、感想、知らせを伝えている',
    },
  },
  anecdote: {
    type: 'noul',
    instructions: '`post` は、身近な人や居合わせた人とのやり取りを、読む人に受けるように話を盛って書いた体験談か。',
    criteria: {
      true: '相手の極端な言動や言い返しを見せ場にし、オチや嘆きや呼びかけで締めている',
      false: '書き手の経験、仕事、暮らし、困りごと、感想、知らせを伝えている',
    },
  },
  dialogue: {
    type: 'noul',
    instructions: '`post` の主な部分は、人どうしの会話を台詞のまま並べたものか。',
    criteria: {
      true: '話し手どうしの言葉のやり取りを、台本のように台詞の行で並べている',
      false: '地の文の中で発言を引いている。または、質問と回答の案内、項目と説明、告知、一覧',
    },
  },
  lure: {
    type: 'noul',
    instructions: '`post` は、続きや残りや答えや補足のあるリプ欄や次の投稿へ、読む人を言葉や記号で誘っているか。',
    criteria: {
      true: '続き、残り、答え、詳しい説明が、リプ、ツリー、スレッドなど、この投稿の下や次の投稿にあると伝えている。リプ欄や次の投稿を指す矢印、「続き」、スレッドの印、1/5 のような投稿の通し番号だけで誘う書き方も当たる',
      false: '誘う言葉も記号も無い。または、この投稿の中の言葉や画像や引用を指す矢印、日付や割合や期間を表す分数、途中で切れた文章（「詳細：」で切れた告知を含む）、外部のページへのリンク、連載や作品の更新と次回の予定の告知、返信やコメントをくれた人への応答、暮らしや作業の予定',
    },
  },
};

// 全文が届いた投稿にだけ足す質問
const UNFINISHED = {
  type: 'noul',
  instructions: '`post` は、話や一覧や手順や問いを途中まで見せて、結末や残りを書かずに終わっているか。',
  criteria: {
    true: '話や一覧や手順や問いの中身が書かれていて、結末、上の順位、残りの項目や手順、答えの手前で止まっている',
    false: '短いつぶやき、言いさしの独り言、予定や気持ちで終わる近況、連載や作品や外部のページの知らせ。または、書くことを書き終えている',
  },
};

export const questionsFor = (full) => (full ? { ...QUESTIONS, unfinished: UNFINISHED } : QUESTIONS);

// 隠す確率、自動ミュートに使う確率、質問ごとの確率（隠した理由を出すのに使う）を返す
export function readAnswers(answers, full) {
  const ids = Object.keys(questionsFor(full));
  const values = ids.map((id) => answers?.[id]?.noul);
  if (!values.every(Number.isFinite)) throw new Error('Jev の返事に確率がない');
  const scores = Object.fromEntries(ids.map((id, i) => [id, values[i]]));
  return { p: Math.max(...values), usomatsu: answers.usomatsu.noul, scores };
}
