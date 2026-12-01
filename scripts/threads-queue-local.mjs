// 스레드 예약 글을 대표 PC에서 10분마다 올린다(2026-12-01 대표 「스레드는 PC에서 10분마다 돌게 해줘」).
// GitHub 예약(threads-queue.yml)이 몇 시간씩 밀려 글이 제시간에 안 올라가서, 작업 스케줄러 BeetThreadsQueue가 이걸 부른다.
// 순서: git pull → threads-queue.mjs --once(시각 지난 글 1개만) → 올린 기록(posted)을 커밋·푸시. 기록: %LOCALAPPDATA%\beet-threads-queue\run.log
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const logDir = join(process.env.LOCALAPPDATA ?? root, 'beet-threads-queue');
mkdirSync(logDir, { recursive: true });
const log = (s) => appendFileSync(join(logDir, 'run.log'), `${new Date().toISOString()} ${s}\n`);
const run = (cmd, args) => execFileSync(cmd, args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

try {
  run('git', ['pull', '--rebase', '--autostash', '-q']);
  const files = readdirSync(join(root, 'threads')).filter((f) => /^queue-.*\.json$/.test(f)).map((f) => `threads/${f}`);
  if (!files.length) process.exit(0);
  const out = run('node', ['scripts/threads-queue.mjs', '--once', ...files]);
  if (/\[원글\]|\[밀려서 미룸\]|검사 걸림/.test(out)) log(out.trim().replace(/\n/g, ' | '));
  if (run('git', ['status', '--porcelain', 'threads']).trim()) {
    run('git', ['add', 'threads']);
    run('git', ['commit', '-q', '-m', '스레드 예약: 올린 기록 (PC)']);
    run('git', ['push', '-q']);
  }
} catch (e) {
  log(`실패 ${String(e.stderr || e.message).slice(0, 500).replace(/\n/g, ' | ')}`);
}
