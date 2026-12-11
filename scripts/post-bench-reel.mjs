// 벤치마킹 릴스 한 편을 인스타 릴스(+첫 댓글) · 스레드 영상(+링크 답글)으로 바로 올린다.
// 사용: node scripts/post-bench-reel.mjs <id> <설정.json>  (설정의 caption · threads · comment 사용)
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { loadLocalEnv, loadTokens, saveTokens } from './tokens.mjs';
import { withKeywords } from './keywords.mjs';
loadLocalEnv();
const [id, cfgPath] = process.argv.slice(2);
const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
const tokens = loadTokens();
const json = async (r) => { const b = await r.json(); if (!r.ok || b.error) throw new Error(`${r.status} ${JSON.stringify(b.error ?? b)}`); return b; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// GitHub Pages가 용량(1GB)을 넘어 배포가 실패해서(2026-12-10) list-queue처럼 jsDelivr(커밋 고정)로 받는다(2026-12-11).
const ref = process.env.GITHUB_SHA ?? execFileSync('git', ['rev-parse', 'HEAD'], { cwd: new URL('..', import.meta.url) }).toString().trim();
const base = `https://cdn.jsdelivr.net/gh/gimzimean/topnote-social@${ref}/docs/ai-reels`;
const video = `${base}/${id}.mp4`;
const cover = `${base}/${id}-cover.jpg`;
for (const u of [video, cover]) { const h = await fetch(u, { method: 'HEAD' }).catch(() => null); if (!h?.ok) { console.error('영상 주소가 안 열림', u); process.exit(1); } }

if (!process.argv.includes('--threads-only')) {
  const t = tokens.instagram;
  const fb = t.access_token.startsWith('EAA');
  const IG = fb ? 'https://graph.facebook.com/v23.0' : 'https://graph.instagram.com/v23.0';
  const call = async (path, p) => json(await fetch(`${IG}/${path}`, { method: 'POST', body: new URLSearchParams({ ...p, access_token: t.access_token }) }));
  const box = await call(`${t.user_id}/media`, { media_type: 'REELS', video_url: video, cover_url: cover, caption: cfg.noKeywords ? cfg.caption : withKeywords(cfg.caption), share_to_feed: 'true' });
  for (let i = 0; i < 100; i++) {
    const s = await json(await fetch(`${IG}/${box.id}?fields=status_code,status&access_token=${t.access_token}`));
    if (s.status_code === 'FINISHED') break;
    if (s.status_code === 'ERROR') throw new Error('인스타 처리 실패 ' + s.status);
    await sleep(3000);
  }
  const mid = (await call(`${t.user_id}/media_publish`, { creation_id: box.id })).id;
  console.log('[instagram]', mid);
  if (cfg.comment) await call(`${mid}/comments`, { message: cfg.comment }).catch((e) => console.error('[instagram] 댓글 실패', e.message));
  // --story: 같은 영상을 스토리에도(2026-11-13 대표 「피드·스토리·스레드 한 번에」).
  if (process.argv.includes('--story')) {
    try {
      const sb = await call(`${t.user_id}/media`, { media_type: 'STORIES', video_url: video });
      for (let i = 0; i < 100; i++) {
        const s = await json(await fetch(`${IG}/${sb.id}?fields=status_code,status&access_token=${t.access_token}`));
        if (s.status_code === 'FINISHED') break;
        if (s.status_code === 'ERROR') throw new Error('스토리 처리 실패 ' + s.status);
        await sleep(3000);
      }
      console.log('[story]', (await call(`${t.user_id}/media_publish`, { creation_id: sb.id })).id);
    } catch (e) { console.error('[story] 실패', e.message); }
  }
}

// 자동 편성에서는 인스타 릴스·스토리와 스레드 글을 분리한다.
if (process.argv.includes('--instagram-only')) {
  saveTokens(tokens);
  process.exit(0);
}

const th = tokens.threads;
const TH = 'https://graph.threads.net/v1.0';
const tcall = async (path, p) => json(await fetch(`${TH}/${path}`, { method: 'POST', body: new URLSearchParams({ ...p, access_token: th.access_token }) }));
const tbox = await tcall(`${th.user_id}/threads`, { media_type: 'VIDEO', video_url: video, text: cfg.threads, topic_tag: cfg.topic ?? '소개팅' });
for (let i = 0; i < 60; i++) {
  await sleep(5000);
  const s = await json(await fetch(`${TH}/${tbox.id}?fields=status,error_message&access_token=${th.access_token}`));
  if (s.status === 'FINISHED') break;
  if (s.status === 'ERROR') throw new Error('스레드 처리 실패 ' + s.error_message);
}
const tid = (await tcall(`${th.user_id}/threads_publish`, { creation_id: tbox.id })).id;
console.log('[threads]', tid);
// 스레드는 링크 답글을 자동으로 달지 않는다. 필요할 때만 명시적으로 켠다.
if (process.argv.includes('--threads-link') && cfg.threads_reply) {
  await sleep(8000);
  const r = await tcall(`${th.user_id}/threads`, { media_type: 'TEXT', text: cfg.threads_reply, reply_to_id: tid });
  await sleep(3000);
  console.log('[threads 답글]', (await tcall(`${th.user_id}/threads_publish`, { creation_id: r.id })).id);
}
saveTokens(tokens);
