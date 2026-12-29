// 릴스 한 편을 다섯 번 쓰기(2026-12-29 대표 「이것도 해줘」): 글 나열 릴스마다
//   ① 첫 릴스(list-queue) → ② 다음 날 같은 영상을 체험 릴스(trial, 팔로워 아닌 사람에게 먼저)로
//   → ③ 30일 뒤 장면만 좌우 반전한 판(<id>-flip.mp4, PC의 refill.py --flips가 미리 만들어 둠)
//   → ④ 첫 게시 90일 뒤 원본 다시 → ⑤ 그 90일 뒤(180일) 원본을 한 번 더(피드에도 보이게).
// 재활용은 인스타 릴스에만(스토리·스레드·틱톡에는 다시 안 올림), 하루 한 편. 기록: state.json recycle · recycle_last_day.
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { loadLocalEnv, loadTokens } from './tokens.mjs';
const root = resolve(import.meta.dirname, '..');
const statePath = resolve(root, 'state.json');
const state = JSON.parse(readFileSync(statePath, 'utf8'));
const kst = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(d);
const today = kst(new Date());
const plus = (day, n) => kst(new Date(Date.parse(`${day}T12:00:00+09:00`) + n * 864e5));
state.recycle ??= {};
for (const id of state.list_posted ?? []) state.recycle[id] ??= { first: today };
const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
if (hour < 16 && !process.argv.includes('--force')) { console.log('재활용은 저녁에만'); process.exit(0); } // 점심엔 새 편, 저녁엔 재활용 한 편 더
if (state.recycle_last_day === today && !process.argv.includes('--force')) { console.log('오늘 재활용 릴스는 이미 올림'); writeFileSync(statePath, JSON.stringify(state, null, 1) + '\n'); process.exit(0); }
const STEPS = [
  { key: 'trial', after: 1, file: (id) => id, trial: true },
  { key: 'flip', after: 30, file: (id) => `${id}-flip` },
  { key: 'again', after: 90, file: (id) => id },
  { key: 'feed', after: 180, file: (id) => id },
];
const ref = process.env.GITHUB_SHA ?? execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root }).toString().trim();
const base = `https://cdn.jsdelivr.net/gh/gimzimean/topnote-social@${ref}/docs/ai-reels`;
const due = [];
for (const [id, r] of Object.entries(state.recycle)) {
  if (r.skip) continue;
  for (const s of STEPS) {
    if (r[s.key]) continue;
    if (s.key === 'trial' && plus(r.first, 29) <= today) { r.trial = '건너뜀(체험 릴스 조건 안 됨)'; continue; } // 한 달 넘게 못 했으면 다음 단계로
    if (plus(r.first, s.after) <= today) due.push({ id, s, at: plus(r.first, s.after) });
    break; // 단계는 차례대로
  }
}
due.sort((a, b) => a.at.localeCompare(b.at));
// 체험 릴스는 팔로워 수 조건이 있다(2026-12-29 시험: 「파일럿 릴스 팔로워 부족」). 게시 안 되는 상자만 만들어 보고, 안 되면 이번엔 체험 단계를 건너뛴다(조건이 차면 저절로 시작).
async function trialAllowed(video) {
  loadLocalEnv();
  const it = loadTokens().instagram;
  const IG = it.access_token.startsWith('EAA') ? 'https://graph.facebook.com/v23.0' : 'https://graph.instagram.com/v23.0';
  const r = await fetch(`${IG}/${it.user_id}/media`, { method: 'POST', body: new URLSearchParams({ media_type: 'REELS', video_url: video, caption: '.', trial_params: JSON.stringify({ graduation_strategy: 'SS_PERFORMANCE' }), access_token: it.access_token }) }).catch(() => null);
  const body = await r?.json().catch(() => ({}));
  if (r?.ok) return true;
  console.log('체험 릴스 안 됨:', body?.error?.error_user_title ?? body?.error?.message ?? r?.status);
  return false;
}
let trialOk = null;
for (const { id, s } of due) {
  const name = s.file(id);
  if (s.trial) {
    trialOk ??= await trialAllowed(`${base}/${name}.mp4`);
    if (!trialOk) continue;
  }
  const ok = await Promise.all([`${base}/${name}.mp4`, `${base}/${name}-cover.jpg`].map((u) => fetch(u, { method: 'HEAD' }).then((h) => h.ok).catch(() => false)));
  if (!ok.every(Boolean)) { console.log('파일 아직 없음 · 다음 편', name); continue; }
  if (process.env.DRY) { console.log('[시험] 올릴 차례', id, s.key, name); process.exit(); }
  const capFile = resolve(root, 'ai-reels/list', `${id}.txt`);
  const queue = JSON.parse(readFileSync(resolve(root, 'ai-reels/list/queue.json'), 'utf8'));
  const comment = queue.find((q) => q.id === id)?.comment ?? '여러분은 어떠세요?';
  state.recycle[id][s.key] = today; state.recycle_last_day = today;
  writeFileSync(statePath, JSON.stringify(state, null, 1) + '\n');
  try {
    execFileSync('node', [resolve(root, 'scripts/reel.mjs'), `${base}/${name}.mp4`, `${base}/${name}-cover.jpg`, capFile, comment], { stdio: 'inherit', env: { ...process.env, ONLY: '릴스', IG_TRIAL: s.trial ? '1' : '' } });
    console.log('재활용 올림', id, s.key);
  } catch { console.error('재활용 실패(기록은 남김)', id, s.key); process.exitCode = 1; }
  process.exit();
}
writeFileSync(statePath, JSON.stringify(state, null, 1) + '\n');
console.log('오늘 재활용할 릴스 없음');
