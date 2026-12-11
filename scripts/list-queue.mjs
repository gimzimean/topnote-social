// 「성공한 남자 ○가지」 글 나열 릴스 대기열(2026-12-10 대표 「이 컨셉으로 계속 올려줘」 · 「한꺼번에 말고」).
// ai-reels/list/queue.json 의 아직 안 올린 편 하나를 reel.mjs로 인스타 릴스·스토리·스레드·틱톡에 올린다.
// 점심(KST 16시 전)·저녁 한 번씩, 하루 최대 2편. 기록: state.json 의 list_posted · list_last_slot.
// 캡션: ai-reels/list/<id>.txt (제목·항목·「비트 · 검증된 사람과 3분 대화부터.」·해시태그만. 「저장해 두고」「DM으로」 같은 부탁 문구 넣지 않음 — 대표 「허접하잖아」).
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { checkExternalCopy } from './check-external-copy.mjs';
const root = resolve(import.meta.dirname, '..');
const statePath = resolve(root, 'state.json');
const state = JSON.parse(readFileSync(statePath, 'utf8'));
state.list_posted ??= [];
const now = new Date();
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', hour: 'numeric', hourCycle: 'h23' }).format(now));
const slot = `${day}-${hour < 16 ? 'am' : 'pm'}`;
if (state.list_last_slot === slot && !process.argv.includes('--force')) { console.log('이번 시간대 글 나열 릴스는 이미 올림', slot); process.exit(0); }
const queue = JSON.parse(readFileSync(resolve(root, 'ai-reels/list/queue.json'), 'utf8'));
const next = queue.find((q) => !state.list_posted.includes(q.id));
if (!next) { console.log('글 나열 릴스 대기열 비어 있음'); process.exit(0); }
const capFile = resolve(root, 'ai-reels/list', `${next.id}.txt`);
const problems = checkExternalCopy(readFileSync(capFile, 'utf8'), { where: next.id });
if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
// GitHub Pages가 용량(1GB) 넘어 배포가 자주 실패해서(2026-12-10) jsDelivr로 같은 파일을 받는다.
const ref = process.env.GITHUB_SHA ?? execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root }).toString().trim(); // 같은 이름 파일을 고쳐도 옛 캐시가 안 나오게 커밋 고정
const base = `https://cdn.jsdelivr.net/gh/gimzimean/topnote-social@${ref}/docs/ai-reels`;
// 영상·표지 주소가 아직 안 열리면(페이지 배포 전) 기록 없이 다음 시간대로 미룬다.
for (const u of [`${base}/${next.id}.mp4`, `${base}/${next.id}-cover.jpg`]) {
  // 새 커밋은 jsDelivr가 처음 한 번 늦게 열린다(2026-12-11 점심 놓침) → 10초 간격으로 6번까지 다시 본다.
  let h = null;
  for (let i = 0; i < 6 && !h?.ok; i++) { if (i) await new Promise((r) => setTimeout(r, 10000)); h = await fetch(u, { method: 'HEAD' }).catch(() => null); }
  if (!h?.ok) { console.log('주소가 아직 안 열림 · 다음에', u); process.exit(0); }
}
// 기록을 먼저 남긴다: 한 곳(틱톡 등)만 실패해도 릴스를 두 번 올리지 않게, 실패해도 되돌리지 않는다.
state.list_posted.push(next.id); state.list_last_slot = slot;
writeFileSync(statePath, JSON.stringify(state, null, 1) + '\n');
try {
  execFileSync('node', [resolve(root, 'scripts/reel.mjs'), `${base}/${next.id}.mp4`, `${base}/${next.id}-cover.jpg`, capFile, next.comment], { stdio: 'inherit' });
  console.log('올림', next.id, slot);
} catch { console.error('일부 채널 실패(기록은 남김)', next.id); process.exitCode = 1; }
