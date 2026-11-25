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
};

// 隠す確率と、自動ミュートに使う確率を返す
export function readAnswers(answers) {
  const values = Object.keys(QUESTIONS).map((id) => answers?.[id]?.noul);
  if (!values.every(Number.isFinite)) throw new Error('Jev の返事に確率がない');
  return { p: Math.max(...values), usomatsu: answers.usomatsu.noul };
}
