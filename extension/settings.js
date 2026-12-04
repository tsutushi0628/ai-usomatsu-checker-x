// 設定の既定値。値は tools/samples.json での試し判定（隠す例 0.66〜0.98、ふつうの投稿 0.02〜0.11）から置いた
export const DEFAULTS = {
  apiKey: '',
  enabled: true,
  hideThreshold: 0.6,
  hideMode: 'placeholder', // placeholder＝「隠しました」の帯に差し替える / remove＝跡を残さず消す
  muteButton: true, // 隠した投稿の帯に「@投稿者 をミュート」のボタンを出す
  autoMute: false, // 作り話っぽさの確率が muteThreshold 以上の投稿者を自動でミュートする
  muteThreshold: 0.85,
  hideVideo: false, // 動画（GIF を含む）つきの投稿を隠す
  hideUnverified: false, // 認証バッジのないアカウントの投稿を隠す
  showScore: false,
  keepFollowing: true,
  markMutual: true,
};
