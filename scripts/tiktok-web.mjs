// 틱톡 웹 업로드(2026-12-09 대표 「브라우저로 해줘」): 앱 심사 없이 공개 게시.
// 평소 크롬(대표 개인 틱톡)과 따로 쓰는 전용 프로필에 비트 틱톡 계정을 대표가 한 번 로그인해 둔다.
//   로그인:  node scripts/tiktok-web.mjs login      → 창이 뜨면 비트 틱톡으로 로그인(최대 1시간 기다림)
//   확인:    node scripts/tiktok-web.mjs whoami
//   시험:    node scripts/tiktok-web.mjs dry <영상.mp4> "글"   → 올리기 버튼 누르기 직전까지만
// 다른 스크립트에서: import { uploadTiktokVideo, imageToTiktokVideo } from './tiktok-web.mjs'
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const PROFILE = resolve(root, '.tiktok-web-profile');
const ACCOUNT = resolve(root, '.tiktok-web-account.json');
const require = createRequire(existsSync(resolve(root, 'node_modules/playwright')) ? resolve(root, 'package.json') : 'C:/topnote-app/package.json');
const { chromium } = require('playwright');
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

const open = (visible) => chromium.launchPersistentContext(PROFILE, {
  channel: 'chrome', headless: false, viewport: { width: 1280, height: 900 }, locale: 'ko-KR',
  args: visible ? [] : ['--window-position=-2400,0'],
});

async function accountOf(ctx) {
  const page = ctx.pages()[0] ?? await ctx.newPage();
  const res = await page.request.get('https://www.tiktok.com/passport/web/account/info/?aid=1988');
  const j = await res.json().catch(() => ({}));
  if (j?.data?.username) return { username: j.data.username, name: j.data.screen_name ?? '' };
  // 위 주소가 막히면: 로그인 쿠키가 있을 때 /profile 이 /@아이디 로 넘어가는 것으로 확인
  if (!(await ctx.cookies('https://www.tiktok.com')).some((c) => c.name === 'sessionid' && c.value)) return null;
  const p2 = await ctx.newPage();
  try { await p2.goto('https://www.tiktok.com/profile', { waitUntil: 'domcontentloaded', timeout: 30000 }); await wait(4000); const m = p2.url().match(/\/@([\w.]+)/); return m ? { username: m[1], name: '' } : null; }
  catch { return null; } finally { await p2.close(); }
}
export const hasSession = async (ctx) => (await ctx.cookies('https://www.tiktok.com')).some((c) => c.name === 'sessionid' && c.value);

// 후기 그림(9:16) → 8초 영상(천천히 당김 + 우리 곡). 틱톡 웹은 영상 올리기가 가장 안정적.
export function imageToTiktokVideo(jpg, out, seed = 0) {
  const tracks = JSON.parse(readFileSync(resolve(root, 'music/tracks.json'), 'utf8'));
  const t = tracks[Math.abs(seed) % tracks.length];
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-loop', '1', '-i', jpg, '-ss', String(t.start), '-i', resolve(root, 'music', t.file),
    '-t', '8', '-vf', "scale=1188:2112,zoompan=z='min(zoom+0.0006,1.1)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=240:s=1080x1920:fps=30,format=yuv420p",
    '-af', 'afade=t=in:d=0.5,afade=t=out:st=7:d=1', '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-c:a', 'aac', '-b:a', '160k', '-shortest', out]);
  return out;
}

export async function uploadTiktokVideo(file, caption, { dry = false } = {}) {
  if (!existsSync(ACCOUNT)) throw new Error('전용 프로필 로그인 안 됨(node scripts/tiktok-web.mjs login)');
  const expected = JSON.parse(readFileSync(ACCOUNT, 'utf8')).username;
  const ctx = await open(false);
  try {
    const who = await accountOf(ctx);
    if (!who) throw new Error('로그인 풀림 — 다시 로그인 필요');
    if (who.username !== expected) throw new Error(`다른 계정(${who.username})이라 올리지 않음`);
    const page = ctx.pages()[0] ?? await ctx.newPage();
    await page.goto('https://www.tiktok.com/tiktokstudio/upload?from=webapp', { waitUntil: 'domcontentloaded' });
    await page.locator('input[type=file]').first().setInputFiles(file, { timeout: 60000 });
    const editor = page.locator('div[contenteditable="true"]').first();
    await editor.waitFor({ timeout: 120000 });
    await wait(3000);
    await editor.click();
    await page.keyboard.press('Control+A');
    await page.keyboard.press('Backspace');
    // 해시태그를 치면 추천 목록이 떠서 글이 꼬인다 → 줄마다 치고, # 단어 뒤엔 Escape 로 목록 닫기
    for (const [i, line] of caption.split('\n').entries()) {
      if (i) await page.keyboard.press('Shift+Enter');
      for (const word of line.split(/(\s+)/)) {
        if (!word) continue;
        await page.keyboard.insertText(word);
        if (word.startsWith('#') || word.startsWith('@')) { await wait(800); await page.keyboard.press('Escape'); }
      }
    }
    const post = page.locator('button[data-e2e="post_video_button"]');
    for (let k = 0; k < 120; k++) { if (await post.isEnabled().catch(() => false) && !(await page.getByText(/업로드 중|Uploading/).count())) break; await wait(2000); }
    await page.screenshot({ path: resolve(root, 'logs-tiktok-web.png') });
    if (dry) return { dry: true, account: who.username };
    await post.click();
    // 「그래도 게시할까요?」 같은 확인 창이 뜨면 지금 게시
    await wait(3000);
    const again = page.getByRole('button', { name: /지금 게시|Post now/ });
    if (await again.count()) await again.first().click();
    for (let k = 0; k < 60; k++) { if (/tiktokstudio\/content/.test(page.url()) || await page.getByText(/게시되었|업로드됨|Your video has been uploaded|Manage your posts|게시물 관리/).count()) return { ok: true, account: who.username }; await wait(2000); }
    await page.screenshot({ path: resolve(root, 'logs-tiktok-web.png') });
    throw new Error('게시 완료 화면을 못 봄(logs-tiktok-web.png)');
  } finally { await ctx.close(); }
}

const cmd = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url) ? process.argv[2] : null;
if (cmd === 'login') {
  const ctx = await open(true);
  const page = ctx.pages()[0] ?? await ctx.newPage();
  await page.goto('https://www.tiktok.com/login');
  let who = null;
  // 로그인 쿠키가 생길 때까지(최대 1시간) 기다린 뒤 아이디 확인 — 로그인 도중 페이지를 건드리지 않는다
  for (let k = 0; k < 1200 && !(await hasSession(ctx).catch(() => false)); k++) await wait(3000);
  for (let k = 0; k < 5 && !who; k++) { await wait(3000); who = await accountOf(ctx).catch(() => null); }
  if (who) { writeFileSync(ACCOUNT, JSON.stringify(who)); console.log('로그인됨:', who.username, who.name); } else console.log('로그인 안 됨(1시간 지남)');
  await wait(2000); await ctx.close();
} else if (cmd === 'whoami') {
  const ctx = await open(false); console.log(await accountOf(ctx)); await ctx.close();
} else if (cmd === 'dry') {
  console.log(await uploadTiktokVideo(process.argv[3], process.argv[4] ?? '시험', { dry: true }));
}
