// 정해 둔 시각에 스레드 연재(원글 + 답글)를 하나씩 올린다. 대표가 검수한 글만 넣는다.
// node scripts/threads-queue.mjs threads/queue-2026-11-27.json        (로컬: 끝날 때까지 기다리며 올림)
// node scripts/threads-queue.mjs --once threads/queue-*.json           (서버: 시각 지난 글만 올리고 끝, .github/workflows/threads-queue.yml)
// 큐 파일에서 글을 지우거나 "skip": true 로 바꾸면 그 글은 안 올라간다(올릴 차례마다 파일을 다시 읽음).
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadLocalEnv, loadTokens } from './tokens.mjs';
import { checkExternalCopy } from './check-external-copy.mjs';

loadLocalEnv();
const once = process.argv.includes('--once');
const files = process.argv.slice(2).filter((a) => a !== '--once').map((f) => resolve(f));
const TH = 'https://graph.threads.net/v1.0';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const json = async (r) => { const b = await r.json(); if (!r.ok || b.error) throw new Error(`${r.status} ${JSON.stringify(b.error ?? b)}`); return b; };
const t = loadTokens().threads;
const call = async (path, params) => json(await fetch(`${TH}/${path}`, { method: 'POST', body: new URLSearchParams({ ...params, access_token: t.access_token }) }));
const publish = async (params) => {
  const box = await call(`${t.user_id}/threads`, params);
  if (params.video_url) { // 영상은 처리가 끝나야 올릴 수 있다(최대 5분)
    for (let i = 0; ; i++) { await sleep(5000); const st = await json(await fetch(`${TH}/${box.id}?fields=status,error_message&access_token=${t.access_token}`)); if (st.status === 'FINISHED') break; if (st.status === 'ERROR' || i > 60) throw new Error(`영상 처리 실패 ${st.error_message ?? st.status}`); }
  } else await sleep(params.image_url ? 15000 : 3000);
  return (await call(`${t.user_id}/threads_publish`, { creation_id: box.id })).id;
};

// 서버(--once)는 GitHub 예약이 몇 시간씩 밀릴 수 있어서(2026-12-01 확인: 저녁 글이 새벽에 몰려 올라감)
// ① 2시간 넘게 밀린 글은 몰아서 올리지 않고 다음 빈 시간(08~23시, 다른 글과 40분 이상 간격)으로 미룬다
// ② 한 번 돌 때 1개만 올린다.
const LATE = 2 * 3600e3, GAP = 40 * 60e3;
if (once) {
  const all = files.map((f) => ({ f, q: JSON.parse(readFileSync(f, 'utf8')) }));
  const pending = () => all.flatMap(({ q }) => q.filter((x) => !x.posted && !x.skip));
  const kstHour = (ms) => new Date(ms + 9 * 3600e3).getUTCHours();
  const free = (ms) => kstHour(ms) >= 8 && kstHour(ms) <= 23 && pending().every((x) => Math.abs(new Date(x.at).getTime() - ms) >= GAP);
  for (const { f, q } of all) {
    let moved = false;
    for (const x of q.filter((x) => !x.posted && !x.skip && Date.now() - new Date(x.at).getTime() > LATE)) {
      x.lateFrom ??= x.at; x.at = '1970-01-01T00:00:00Z'; // 자기 자리는 빈 것으로 보고 찾는다
      let t = Math.ceil((Date.now() + 10 * 60e3) / 600e3) * 600e3;
      while (!free(t)) t += 600e3;
      x.at = new Date(t + 9 * 3600e3).toISOString().slice(0, 19) + '+09:00';
      console.log('[밀려서 미룸]', x.key, '→', x.at); moved = true;
    }
    if (moved) { q.sort((a, b) => new Date(a.at) - new Date(b.at)); writeFileSync(f, JSON.stringify(q, null, 2) + '\n'); }
  }
  const due = all.flatMap(({ f, q }) => q.filter((x) => !x.posted && !x.skip && new Date(x.at) <= Date.now()).map((x) => ({ f, x })))
    .sort((a, b) => new Date(a.x.at) - new Date(b.x.at))[0];
  files.length = 0; if (due) files.push(due.f); else console.log('지금 올릴 글 없음');
}
let postedOnce = false;
for (const file of files) for (;;) {
  if (once && postedOnce) break;
  const q = JSON.parse(readFileSync(file, 'utf8'));
  const next = q.find((x) => !x.posted && !x.skip);
  if (!next) { console.log('큐 끝', file); break; }
  const wait = new Date(next.at).getTime() - Date.now();
  if (wait > 0 && once) { console.log(`[아직] ${next.key} → ${next.at}`); break; }
  if (wait > 0) { console.log(`[대기] ${next.key} → ${next.at} (${Math.round(wait / 60000)}분)`); await sleep(Math.min(wait, 10 * 60000)); continue; }
  const bad = checkExternalCopy(next.parts.join('\n'), { where: next.key });
  if (bad.length) { console.error('[검사 걸림 · 안 올림]', bad.join(' / ')); const f2 = JSON.parse(readFileSync(file, 'utf8')); Object.assign(f2.find((x) => x.key === next.key), { skip: true, blocked: bad }); writeFileSync(file, JSON.stringify(f2, null, 2) + '\n'); continue; }
  // "image": "threads-img/파일.jpg" 이 있으면 원글에 사진(공개 사이트 docs/ 아래 주소)을 붙인다.
  // "video": "reels/…/파일.mp4" 이 있으면 원글에 영상(2026-12-01 대표 「스레드에도 올려줘」).
  // 2026-12-11: 기록 저장(push)이 실패하면 다음 실행 때 같은 글을 또 올렸다(12/10 「크리스마스 파티」 21:31·21:41 두 번).
  // 올리기 전에 최근 내 글에 같은 첫 줄이 있으면 올리지 않고 그 글을 올린 것으로 적는다.
  try {
    const mine = await json(await fetch(`${TH}/me/threads?fields=id,text,timestamp&limit=30&access_token=${t.access_token}`));
    const head = next.parts[0].slice(0, 40);
    const dup = (mine.data ?? []).find((p) => (p.text ?? '').startsWith(head) && Date.now() - new Date(p.timestamp).getTime() < 3 * 86400e3);
    if (dup) {
      console.log('[이미 올라가 있음 · 기록만]', next.key, dup.id);
      const f3 = JSON.parse(readFileSync(file, 'utf8'));
      Object.assign(f3.find((x) => x.key === next.key), { posted: dup.timestamp, id: dup.id });
      writeFileSync(file, JSON.stringify(f3, null, 2) + '\n');
      continue;
    }
  } catch (e) { console.error('[중복 확인 실패 · 안 올림]', e.message); break; }
  const media = next.video ? { media_type: 'VIDEO', video_url: `https://gimzimean.github.io/topnote-social/${next.video}` } : next.image ? { media_type: 'IMAGE', image_url: `https://gimzimean.github.io/topnote-social/${next.image}` } : { media_type: 'TEXT' };
  const id = await publish({ ...media, text: next.parts[0].slice(0, 500), topic_tag: next.topic });
  console.log('[원글]', next.key, id);
  let parent = id;
  for (const text of next.parts.slice(1)) {
    await sleep((5 + Math.random() * 10) * 1000);
    try { parent = await publish({ media_type: 'TEXT', text: text.slice(0, 500), reply_to_id: parent }); console.log('[답글]', parent); }
    catch (e) { console.error('[답글 실패]', e.message); break; }
  }
  const fresh = JSON.parse(readFileSync(file, 'utf8'));
  Object.assign(fresh.find((x) => x.key === next.key), { posted: new Date().toISOString(), id });
  writeFileSync(file, JSON.stringify(fresh, null, 2) + '\n');
  postedOnce = true;
}
