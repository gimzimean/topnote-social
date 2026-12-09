// 스토어 새 후기 자동 게시(2026-12-09 대표 「리뷰 자동으로 올리게 예약 걸어줘」).
// 앱스토어·플레이 ★4~5 새 후기 → 사람 장면 위에 후기 글(스토리 1080×1920 · 피드 1080×1350)
// → 인스타 스토리 + 인스타 피드 + 틱톡(전용 브라우저로 공개 게시, 안 되면 받은 편지함 초안).
// 이미 올린 후기는 docs/reviews/posted.json. 외부 문구 검사(탑노트·무료·금액 등)에 걸리는 후기는 건너뛴다.
// 작업 스케줄러 BeetReviewAuto(매일 19:30) → scripts/review-auto.vbs. 수동: node scripts/review-auto.mjs [--dry]
import { createRequire } from 'node:module';
import { createPrivateKey, createSign, sign } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdirSync, appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { loadLocalEnv, loadTokens } from './tokens.mjs';
import { postToTiktok } from './tiktok.mjs';
import { tiktokCaption } from './tiktok-caption.mjs';
import { uploadTiktokVideo, imageToTiktokVideo } from './tiktok-web.mjs';

const root = resolve(import.meta.dirname, '..');
const dry = process.argv.includes('--dry');
const log = (...a) => { const l = `${new Date().toISOString()} ${a.join(' ')}`; console.log(l); appendFileSync(resolve(root, 'logs-review-auto.txt'), l + '\n'); };
const dir = resolve(root, 'docs/reviews');
mkdirSync(dir, { recursive: true });
const stateFile = resolve(dir, 'posted.json');
const posted = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : [];
const b64 = (s) => Buffer.from(s).toString('base64url');
const now = Math.floor(Date.now() / 1000);

// 1) 후기 모으기
const reviews = [];
{
  const key = createPrivateKey(readFileSync('C:/zzend-keys/AuthKey_Q645RX5FCT.p8', 'utf8'));
  const u = `${b64(JSON.stringify({ alg: 'ES256', kid: 'Q645RX5FCT', typ: 'JWT' }))}.${b64(JSON.stringify({ iss: '1b1111fc-f92e-4fdf-a111-b497a042f37c', iat: now, exp: now + 1200, aud: 'appstoreconnect-v1' }))}`;
  const jwt = `${u}.${sign('sha256', Buffer.from(u), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
  const out = execFileSync('curl', ['-s', '-g', '--connect-timeout', '60', '-H', `authorization: Bearer ${jwt}`, 'https://api.appstoreconnect.apple.com/v1/apps/6813747102/customerReviews?sort=-createdDate&limit=50'], { encoding: 'utf8' });
  for (const x of JSON.parse(out).data ?? []) reviews.push({ id: `ios-${x.id}`, store: '앱스토어', rating: x.attributes.rating, title: x.attributes.title ?? '', body: x.attributes.body ?? '', nick: x.attributes.reviewerNickname ?? '' });
}
{
  const sa = JSON.parse(readFileSync('C:/zzend-keys/play-sa-kr.json', 'utf8'));
  const claim = `${b64(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/androidpublisher', aud: sa.token_uri, iat: now, exp: now + 3600 }))}`;
  const jwt = `${claim}.${createSign('RSA-SHA256').update(claim).sign(sa.private_key).toString('base64url')}`;
  const tok = (await (await fetch(sa.token_uri, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }) })).json()).access_token;
  const g = await (await fetch('https://androidpublisher.googleapis.com/androidpublisher/v3/applications/com.topnote.app/reviews?maxResults=100', { headers: { authorization: `Bearer ${tok}` } })).json();
  for (const x of g.reviews ?? []) { const c = x.comments.find((c) => c.userComment)?.userComment; if (c) reviews.push({ id: `play-${x.reviewId}`, store: '플레이스토어', rating: c.starRating, title: '', body: c.text.trim(), nick: x.authorName ?? '' }); }
}
const fresh = reviews.filter((r) => r.rating >= 4 && !posted.includes(r.id) && /[가-힣]/.test(r.title + r.body) && (r.title + r.body).trim().length >= 8);
log(`후기 ${reviews.length}개 · 새 ★4~5 ${fresh.length}개`);
if (!fresh.length) process.exit(0);

// 2) 글 다듬기: 큰 따옴표 글 = 제목 또는 첫 문장, 아래 = 본문 앞부분
const clean = (s) => s.replace(/[ㅜㅠ]{2,}/g, 'ㅠ ').replace(/\s+/g, ' ').trim();
const cut = (s, n) => (s.length > n ? s.slice(0, n).replace(/[\s,.!?~]+\S*$/, '') + '…' : s);
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const CLIPS = ['pepero-ai3-3.mp4', 'redo-ai14-1.mp4', 'bar-ai1-1.mp4', 'pepero-ai1-2.mp4', 'bar-ai2-3.mp4', 'talk-ai1-3.mp4', 'redo-ai2-2.mp4', 'pepero-ai2-1.mp4'];
const loadCheck = () => resolve('C:/topnote-app/scripts/check-external-copy.mjs');
const copyOk = (text) => { try { execFileSync('node', [loadCheck(), '--text', text], { stdio: 'pipe' }); return true; } catch { return false; } };

const require = createRequire('C:/topnote-app/package.json');
const { chromium } = require('playwright');
const fb = (p) => readFileSync(p).toString('base64');
const font = `@font-face{font-family:SongMyung;src:url(data:font/ttf;base64,${fb(resolve(root, 'assets/fonts/SongMyung-Regular.ttf'))})}`;
const css = (w, h, bottom) => `${font}*{margin:0;padding:0;box-sizing:border-box}body{width:${w}px;height:${h}px;position:relative;overflow:hidden;font-family:'Malgun Gothic',sans-serif;background:#1A1512}
img{position:absolute;inset:0;width:${w}px;height:${h}px;object-fit:cover}
.g{position:absolute;left:0;right:0;bottom:0;height:${Math.round(h * 0.6)}px;background:linear-gradient(0deg,rgba(23,20,17,.95) 0%,rgba(23,20,17,.8) 45%,rgba(23,20,17,0) 100%)}
.box{position:absolute;left:80px;right:80px;bottom:${bottom}px}
.tag{display:inline-block;font-size:30px;font-weight:700;color:#1A1512;background:#E9B44C;padding:8px 22px;border-radius:99px;margin-bottom:28px}
.q{font-family:SongMyung;font-size:64px;line-height:1.3;color:#F3EBDD;word-break:keep-all;margin-bottom:24px}
.a{font-size:36px;line-height:1.55;color:#E8DCCB;word-break:keep-all;font-weight:600}
.src{font-size:26px;color:rgba(243,235,221,.65);margin-top:18px}`;

const browser = await chromium.launch();
const done = [];
for (const [i, r] of fresh.entries()) {
  const first = clean(r.title || r.body.split(/(?<=[.!?~])\s|\n/)[0]);
  const q = cut(first, 34);
  const rest = clean(r.title ? r.body : r.body.slice(first.length));
  const a = cut(rest, 70);
  const nick = r.nick ? `${r.store} · ${cut(r.nick, 10)} 님` : r.store;
  const stars = '★'.repeat(r.rating);
  const textAll = `${q} ${a}`;
  if (!copyOk(textAll)) { log('건너뜀(외부 문구 검사)', r.id); posted.push(r.id); continue; }
  const clip = CLIPS[(posted.length + i) % CLIPS.length];
  const fr = resolve(tmpdir(), `rv-${i}.jpg`);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', '2.5', '-i', resolve(root, 'ai-reels/src', clip), '-frames:v', '1', '-q:v', '2', fr]);
  const key = r.id.replace(/[^\w-]/g, '').slice(0, 40);
  const html = `<img src="data:image/jpeg;base64,${fb(fr)}"><div class="g"></div><div class="box"><div class="tag">${r.store} 후기 ${stars}</div><div class="q">“${esc(q)}”</div>${a ? `<div class="a">${esc(a)}</div>` : ''}<div class="src">${esc(nick)}</div></div>`;
  for (const [suffix, w, h, bottom] of [['story', 1080, 1920, 300], ['feed', 1080, 1350, 120]]) {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    await page.setContent(`<style>${css(w, h, bottom)}</style>${html}`);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: resolve(dir, `${key}-${suffix}.jpg`), type: 'jpeg', quality: 90 });
    await page.close();
  }
  done.push({ r, key, q, a });
}
await browser.close();
if (dry) { log('dry: 그림만 만듦', done.map((d) => d.key).join(',')); process.exit(0); }
if (!done.length) { writeFileSync(stateFile, JSON.stringify(posted, null, 1)); process.exit(0); }

// 3) 그림을 공개 주소(깃허브 페이지)로
const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' });
git('add', 'docs/reviews'); git('commit', '-q', '-m', `새 스토어 후기 그림 ${done.length}개`); git('pull', '-q', '--rebase', 'origin', 'main'); git('push', '-q', 'origin', 'HEAD:main');
const url = (k, s) => `https://gimzimean.github.io/topnote-social/reviews/${k}-${s}.jpg`;
for (let t = 0; t < 60; t++) { if ((await fetch(url(done.at(-1).key, 'feed'), { method: 'HEAD' })).ok) break; await new Promise((ok) => setTimeout(ok, 10000)); }

// 4) 올리기
loadLocalEnv();
const tokens = loadTokens();
const t = tokens.instagram;
const IG = t.access_token.startsWith('EAA') ? 'https://graph.facebook.com/v23.0' : 'https://graph.instagram.com/v23.0';
const j = async (res) => { const x = await res.json(); if (x.error) throw new Error(JSON.stringify(x.error)); return x; };
const call = async (p, params) => j(await fetch(`${IG}/${p}`, { method: 'POST', body: new URLSearchParams({ ...params, access_token: t.access_token }) }));
const publish = async (params) => {
  const box = await call(`${t.user_id}/media`, params);
  for (let k = 0; k < 40; k++) { const s = await j(await fetch(`${IG}/${box.id}?fields=status_code&access_token=${t.access_token}`)); if (s.status_code === 'FINISHED') break; await new Promise((ok) => setTimeout(ok, 3000)); }
  return (await call(`${t.user_id}/media_publish`, { creation_id: box.id })).id;
};
for (const { r, key, q, a } of done) {
  const caption = `${r.store} 실제 후기 ${'★'.repeat(r.rating)}\n“${q}”${a ? `\n${a}` : ''}\n\n사진 말고 목소리로 먼저. 전자서명으로 검증된 전문직·사업가·대기업과 3분 통화.\n말이 통하면 그때 사진, 둘 다 원하면 번호.\n\n비트 — 검증된 사람과 3분 통화 소개팅부터.\n👉 프로필 링크 beet.my/ig\n\n#전화소개팅 #소개팅앱 #솔크탈출 #비트`;
  try { log('인스타 스토리', r.id, await publish({ media_type: 'STORIES', image_url: url(key, 'story') })); } catch (e) { log('스토리 실패', r.id, e.message.slice(0, 200)); }
  try { log('인스타 피드', r.id, await publish({ image_url: url(key, 'feed'), caption })); } catch (e) { log('피드 실패', r.id, e.message.slice(0, 200)); }
  // 틱톡: 전용 브라우저로 공개 게시(12/9) → 실패하면 예전처럼 받은 편지함 초안
  const ttCap = tiktokCaption(caption, { seed: `후기 ${key}` });
  try { const mp4 = imageToTiktokVideo(resolve(dir, `${key}-story.jpg`), resolve(tmpdir(), `tt-${key}.mp4`), posted.length); log('틱톡 웹', r.id, JSON.stringify(await uploadTiktokVideo(mp4, ttCap))); }
  catch (e) { log('틱톡 웹 실패', r.id, e.message.slice(0, 200));
    try { await postToTiktok(tokens, { kind: 'photo', urls: [url(key, 'feed')], caption: ttCap, title: `${r.store} 후기 ${'★'.repeat(r.rating)}`, name: `review-${key}`, cover: url(key, 'feed') }); log('틱톡 초안', r.id); } catch (e2) { log('틱톡 실패', r.id, e2.message.slice(0, 200)); } }
  posted.push(r.id);
}
writeFileSync(stateFile, JSON.stringify(posted, null, 1));
git('add', 'docs/reviews/posted.json', 'state.json', 'tokens.enc'); try { git('commit', '-q', '-m', '스토어 후기 자동 게시 기록'); git('push', '-q', 'origin', 'HEAD:main'); } catch {}
