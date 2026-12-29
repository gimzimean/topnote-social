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
// 잘된 편 먼저(대표 2026-12-29 「잘됐던 릴스·팔로우 데려온 릴스 … 자동으로」): 인스타 조회·저장으로 잘된 편을 골라 best 표시.
// 팔로워 수 25명이라 편별 팔로우 수는 인스타가 안 줘서 조회·저장·공유로 본다. 잘된 편은 반전판을 1주 뒤부터, 항상 먼저.
async function markBest() {
  loadLocalEnv();
  const it = loadTokens().instagram;
  const IG = it.access_token.startsWith('EAA') ? 'https://graph.facebook.com/v23.0' : 'https://graph.instagram.com/v23.0';
  const media = await fetch(`${IG}/${it.user_id}/media?fields=id,caption,media_product_type&limit=100&access_token=${it.access_token}`).then((r) => r.json()).catch(() => ({}));
  const firstLine = (t) => (t ?? '').split('\n')[0].trim();
  const byTitle = {};
  for (const id of Object.keys(state.recycle)) { try { byTitle[firstLine(readFileSync(resolve(root, 'ai-reels/list', `${id}.txt`), 'utf8'))] = id; } catch {} }
  const rows = [];
  for (const m of media.data ?? []) {
    const id = byTitle[firstLine(m.caption)];
    if (!id || m.media_product_type !== 'REELS') continue;
    const j = await fetch(`${IG}/${m.id}/insights?metric=views,saved,shares&access_token=${it.access_token}`).then((r) => r.json()).catch(() => ({}));
    const v = Object.fromEntries((j.data ?? []).map((x) => [x.name, x.values?.[0]?.value ?? 0]));
    rows.push({ id, views: v.views ?? 0, keep: (v.saved ?? 0) + (v.shares ?? 0) });
  }
  if (!rows.length) return;
  const sorted = rows.map((r) => r.views).sort((a, b) => a - b); const median = sorted[Math.floor(sorted.length / 2)];
  for (const r of rows) {
    const rec = state.recycle[r.id]; rec.views = Math.max(rec.views ?? 0, r.views);
    if (r.views >= Math.max(500, median * 2) || r.keep >= 3) rec.best ??= today;
  }
}
await markBest().catch((e) => console.log('성과 조회 실패', e.message));
console.log('잘된 편', Object.entries(state.recycle).filter(([, r]) => r.best).map(([id, r]) => `${id}(${r.views})`).join(' '));
const STEPS = [
  { key: 'trial', after: 1, file: (id) => id, trial: true },
  { key: 'flip', after: 30, best: 7, file: (id) => `${id}-flip` },
  { key: 'again', after: 90, file: (id) => id },
  { key: 'feed', after: 180, file: (id) => id },
];
const ref = process.env.GITHUB_SHA ?? execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root }).toString().trim();
const base = `https://cdn.jsdelivr.net/gh/gimzimean/topnote-social@${ref}/docs/ai-reels`;
const due = [];
let trialOk = null;
for (const [id, r] of Object.entries(state.recycle)) {
  if (r.skip) continue;
  for (const s of STEPS) {
    if (r[s.key]) continue;
    if (s.key === 'trial' && plus(r.first, 29) <= today) { r.trial = '건너뜀(체험 릴스 조건 안 됨)'; continue; } // 한 달 넘게 못 했으면 다음 단계로
    if (s.key === 'trial' && plus(r.first, 1) <= today) {
      trialOk ??= await trialAllowed(`${base}/${id}.mp4`);
      if (!trialOk) continue; // 체험 릴스가 아직 안 되면 기다리지 않고 다음 단계를 본다
    }
    const after = r.best && s.best ? s.best : s.after;
    if (plus(r.first, after) <= today) due.push({ id, s, at: plus(r.first, after), best: !!r.best });
    break; // 단계는 차례대로
  }
}
due.sort((a, b) => (b.best - a.best) || a.at.localeCompare(b.at));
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
for (const { id, s } of due) {
  const name = s.file(id);
  if (s.trial) {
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
