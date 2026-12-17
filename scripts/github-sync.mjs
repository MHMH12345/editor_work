import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync, unlinkSync, appendFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BRANCH = 'main';
const INTERVAL_MS = 5000;
const EXCLUDED = [
  /^\.git(?:\/|$)/i,
  /^node_modules(?:\/|$)/i,
  /^dist(?:\/|$)/i,
  /^storage(?:\/|$)/i,
  /^uploads?(?:\/|$)/i,
  /^\.env(?:\.|$)/i,
  /^run\.bat$/i,
  /^package(?:-lock)?\.json$/i,
  /^scripts\/github-sync\.mjs$/i,
  /^\.github-sync-state$/i,
];

function git(args, options = {}) {
  return execFileSync('git', args, {
    cwd: ROOT,
    encoding: options.encoding ?? 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: options.stdio ?? ['ignore', 'pipe', 'pipe'],
  });
}

function log(message) {
  const line = `[${new Date().toLocaleString('en-GB')}] [GitHub Sync] ${message}`;
  console.log(line);
  try { appendFileSync(path.join(ROOT, '.github-sync.log'), `${line}\r\n`, 'utf8'); } catch {}
}

function safePath(relativePath) {
  const normalized = relativePath.replaceAll('\\', '/');
  if (!normalized || normalized.startsWith('/') || normalized.split('/').includes('..')) return false;
  return !EXCLUDED.some(pattern => pattern.test(normalized));
}

function exists(relativePath) {
  return existsSync(path.join(ROOT, ...relativePath.split('/')));
}

function isCleanAtBase(relativePath, base) {
  try {
    git(['diff', '--quiet', base, '--', relativePath]);
    return true;
  } catch {
    return false;
  }
}

function isTracked(relativePath) {
  try {
    git(['ls-files', '--error-unmatch', '--', relativePath]);
    return true;
  } catch {
    return false;
  }
}

function applyChange(status, relativePath, base, head) {
  if (!safePath(relativePath)) {
    log(`تخطي مسار محمي: ${relativePath}`);
    return;
  }

  const target = path.join(ROOT, ...relativePath.split('/'));
  const tracked = isTracked(relativePath);
  const present = exists(relativePath);

  if (status === 'A') {
    if (present) {
      log(`تعارض (الملف موجود محليًا)، لم يتم استبداله: ${relativePath}`);
      return;
    }
    const content = git(['show', `${head}:${relativePath}`], { encoding: null });
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
    log(`تمت إضافة: ${relativePath}`);
    return;
  }

  if (!tracked || !present || !isCleanAtBase(relativePath, base)) {
    log(`تعارض محلي، تم الحفاظ على ملفك: ${relativePath}`);
    return;
  }

  if (status === 'D') {
    unlinkSync(target);
    log(`تم حذف: ${relativePath}`);
    return;
  }

  const content = git(['show', `${head}:${relativePath}`], { encoding: null });
  writeFileSync(target, content);
  log(`تم تحديث: ${relativePath}`);
}

function syncOnce() {
  let base = '';
  try {
    base = git(['rev-parse', `refs/remotes/origin/${BRANCH}`]).trim();
  } catch {}

  git(['fetch', 'origin', BRANCH]);
  const head = git(['rev-parse', `refs/remotes/origin/${BRANCH}`]).trim();

  if (!base) {
    log(`تم إعداد نقطة البداية عند ${head.slice(0, 7)}. ستُطبّق التحديثات الجديدة تلقائيًا.`);
    return;
  }

  if (base === head) {
    log('لا توجد تحديثات جديدة.');
    return;
  }

  const raw = git(['diff', '--name-status', '-z', '--no-renames', base, head]);
  const fields = raw.split('\\0').filter(Boolean);
  for (let i = 0; i < fields.length;) {
    const status = fields[i++];
    const relativePath = fields[i++];
    if (relativePath) applyChange(status[0], relativePath, base, head);
  }
  log(`اكتمل فحص التحديثات — ${base.slice(0, 7)} → ${head.slice(0, 7)}`);
}

try {
  const root = git(['rev-parse', '--show-toplevel']).trim();
  if (path.resolve(root) !== ROOT) throw new Error('المجلد الحالي ليس جذر مستودع Git.');
  git(['remote', 'get-url', 'origin']);
  log(`المراقبة تعمل على origin/${BRANCH} كل ${INTERVAL_MS / 1000} ثوانٍ.`);
  log(`ملف سجل التشغيل: ${path.join(ROOT, '.github-sync.log')}`);
} catch (error) {
  log(`تعذر البدء: ${error.message}`);
  log('تأكد أن Git مثبت وأن هذا المجلد نسخة مستنسخة من المستودع وبها remote باسم origin.');
  process.exit(1);
}

function tick() {
  try {
    syncOnce();
  } catch (error) {
    log(`تعذر جلب التحديثات: ${error.message}`);
  }
}

tick();
setInterval(tick, INTERVAL_MS);
