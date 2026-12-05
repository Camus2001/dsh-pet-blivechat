#!/usr/bin/env node
/**
 * 源码安装：把本插件复制进 DSH 的 desktop profile 并登记 bundle。
 *
 *   node scripts/install-dev.mjs            # 安装 / 同步
 *   node scripts/install-dev.mjs --check    # 只看状态不改
 *   node scripts/install-dev.mjs --remove   # 卸载（保留设置/日志）
 *   node scripts/install-dev.mjs --remove --purge  # 卸载并清理本插件设置/日志
 *
 * 为什么不用 dsh plugin add：desktop profile 由 DSH 桌面端独占管理，
 * `dsh plugin --profile desktop ...` 会被拒绝（"managed exclusively by the Electron application"）。
 * 为什么用复制不是软链：Node 解析裸包名要走真实路径才能找到依赖。
 * 源码安装不写 profile 的 dependencies / pnpm-lock：桌面 profile 的包管理归 Electron。
 * 插件只靠 node_modules 副本 + dsh.profile.bundles 加载；旧版本留下的 file: 依赖和
 * lockfile 条目会在安装/卸载时清掉。装完重启 DSH 生效。可用 DSH_PROFILE 指定其它 profile。
 */
import { cp, readFile, writeFile, rm } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const DSH_HOME = process.env.DSH_HOME || join(homedir(), '.dsh');
const PROFILE = process.env.DSH_PROFILE || 'desktop';
const PROFILE_DIR = join(DSH_HOME, 'profiles', PROFILE);
const MODULES = join(PROFILE_DIR, 'node_modules');
const PKG_NAME = 'dsh-pet-blivechat';
const DEST = join(MODULES, PKG_NAME);
const BACKUP = join(PROFILE_DIR, 'package.json.bak-blivechat');
const PET_DIR = join(DSH_HOME, 'dsh-pet');
const PLUGIN_LOG = join(PET_DIR, 'blivechat-plugin.log');
const FILTER_LOG = join(PET_DIR, 'blivechat-filter.log');
const CFG = join(DSH_HOME, 'pet-blivechat.json');

const SKIP = new Set(['node_modules', '.git', 'test', '.tmp', 'scripts', 'debug']);

const requireFromScript = createRequire(import.meta.url);

/** 找包的真实目录：优先 exports 暴露的 package.json，否则从入口文件往上找。 */
function findPackageDir(name) {
  try {
    return dirname(requireFromScript.resolve(`${name}/package.json`));
  } catch { /* 有的包 exports 不暴露 package.json */ }
  try {
    let dir = dirname(requireFromScript.resolve(name));
    for (let i = 0; i < 12; i += 1) {
      const pj = join(dir, 'package.json');
      if (existsSync(pj)) {
        try {
          if (JSON.parse(readFileSync(pj, 'utf8')).name === name) return dir;
        } catch { /* 坏 json 就继续往上 */ }
      }
      const up = dirname(dir);
      if (up === dir) break;
      dir = up;
    }
  } catch { /* 解析不到 */ }
  return null;
}

/**
 * 递归收集运行时依赖（含传递依赖），返回 name -> { dir, pkg }。
 * 不假设 ROOT/node_modules 存在：npm 安装时依赖会被提升到上层 node_modules，
 * 从源码目录复制会整个漏掉，所以必须按 Node 的解析规则真实定位。
 */
function collectRuntimeDeps(pkgJson) {
  const found = new Map();
  const queue = Object.keys(pkgJson.dependencies || {});
  while (queue.length > 0) {
    const name = queue.shift();
    if (found.has(name)) continue;
    const dir = findPackageDir(name);
    if (!dir) { console.warn(`[install-dev] 未找到依赖 ${name}，跳过`); continue; }
    let pkg = {};
    try { pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')); } catch { /* ignore */ }
    found.set(name, { dir, pkg });
    for (const dep of Object.keys(pkg.dependencies || {})) {
      if (!found.has(dep)) queue.push(dep);
    }
  }
  return found;
}

const mode = process.argv.includes('--remove') ? 'remove'
  : process.argv.includes('--check') ? 'check' : 'install';
const purge = process.argv.includes('--purge');

if (mode !== 'remove' && purge) {
  console.error('[install-dev] --purge 只能和 --remove 一起用');
  process.exit(2);
}
if (!existsSync(PROFILE_DIR)) {
  console.error(`[install-dev] profile 不存在：${PROFILE_DIR}（先启动一次 DSH 桌面端初始化该 profile）`);
  process.exit(2);
}

const pkgPath = join(PROFILE_DIR, 'package.json');
const readJson = async (p) => JSON.parse(await readFile(p, 'utf8'));

async function editProfile({ add }) {
  const pkg = await readJson(pkgPath);
  const bundles = pkg.dsh?.profile?.bundles ?? [];
  if (add && !existsSync(BACKUP)) {
    await writeFile(BACKUP, await readFile(pkgPath));
    console.log(`[install-dev] 已备份 package.json → ${BACKUP}`);
  }
  if (pkg.dependencies) delete pkg.dependencies[PKG_NAME];
  pkg.dsh = pkg.dsh ?? {};
  pkg.dsh.profile = pkg.dsh.profile ?? {};
  if (add) {
    if (!bundles.includes(PKG_NAME)) pkg.dsh.profile.bundles = [...bundles, PKG_NAME];
  } else if (pkg.dsh?.profile?.bundles) {
    pkg.dsh.profile.bundles = pkg.dsh.profile.bundles.filter((b) => b !== PKG_NAME);
  }
  await writeFile(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
}

function removeYamlBlock(lines, keyPattern, indent) {
  const out = [];
  let skipping = false;
  for (const line of lines) {
    if (!skipping && keyPattern.test(line)) { skipping = true; continue; }
    if (skipping) {
      if (line.trim() === '') continue;
      const lead = line.match(/^ */)?.[0].length ?? 0;
      if (lead <= indent) { skipping = false; out.push(line); }
      continue;
    }
    out.push(line);
  }
  return out;
}

async function cleanLockfile() {
  const lockPath = join(PROFILE_DIR, 'pnpm-lock.yaml');
  if (!existsSync(lockPath)) return false;
  const before = await readFile(lockPath, 'utf8');
  let lines = before.split(/\r?\n/);
  lines = removeYamlBlock(lines, /^ {6}dsh-pet-blivechat:\s*$/, 6);
  lines = removeYamlBlock(lines, /^ {2}dsh-pet-blivechat@/, 2);
  const after = `${lines.join('\n').replace(/\n+$/, '')}\n`;
  if (after === before) return false;
  await writeFile(lockPath, after, 'utf8');
  return true;
}

async function purgePluginData() {
  await rm(CFG, { force: true });
  await rm(PLUGIN_LOG, { force: true });
  await rm(FILTER_LOG, { force: true });
}

async function report() {
  const pkg = await readJson(pkgPath);
  const bundles = pkg.dsh?.profile?.bundles ?? [];
  const installed = existsSync(DEST);
  const registered = bundles.includes(PKG_NAME);
  console.log(`[install-dev] profile : ${PROFILE_DIR}`);
  console.log(`[install-dev] ${PKG_NAME}: ${installed ? '已安装' : '未安装'}，bundle ${registered ? '已注册' : '未注册'}`);
  console.log(`[install-dev] bundles 共 ${bundles.length} 项：${bundles.join(', ')}`);
  const repoVersion = (await readJson(join(ROOT, 'package.json'))).version;
  const missingDeps = [...collectRuntimeDeps(await readJson(join(ROOT, 'package.json'))).keys()]
    .filter((name) => !existsSync(join(MODULES, name)));
  if (missingDeps.length > 0) {
    console.log(`[install-dev] ⚠ profile 缺少运行时依赖：${missingDeps.join(', ')}（重新运行安装同步）`);
  }
  if (installed) {
    const copyVersion = await readJson(join(DEST, 'package.json')).then((p) => p.version).catch(() => null);
    console.log(`[install-dev] 源版本  : ${repoVersion}`);
    console.log(`[install-dev] 安装版本: ${copyVersion ?? '未知'}${copyVersion === repoVersion ? '  ✓ 一致' : '  ⚠ 与源不一致（可能加载到旧代码）'}`);
    if (copyVersion !== repoVersion) console.log('\n  提示：重新运行 `node scripts/install-dev.mjs` 同步，然后**重启 DSH**。');
  }
  return { installed, registered };
}

if (mode === 'check') { await report(); process.exit(0); }

if (mode === 'remove') {
  await rm(DEST, { recursive: true, force: true });
  await editProfile({ add: false });
  const cleaned = await cleanLockfile();
  if (cleaned) console.log('[install-dev] 已清理 pnpm-lock 里的旧条目');
  if (purge) { await purgePluginData(); console.log('[install-dev] 已清理本插件设置 / 日志'); }
  console.log('[install-dev] 已卸载，重启 DSH 生效。');
  await report();
  process.exit(0);
}

await rm(DEST, { recursive: true, force: true });
await cp(ROOT, DEST, { recursive: true, filter: (s) => !SKIP.has(s.split(/[\\/]/).pop()) });
// 依赖要放进 profile/node_modules 才能被插件解析。按 Node 的解析规则找真实路径，
// 这样源码目录（npm install 在本地）和 npm 全局/局部安装（依赖被提升到上层）都能用。
const selfPkg = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'));
const runtimeDeps = collectRuntimeDeps(selfPkg);
let copiedDeps = 0;
for (const [name, { dir }] of runtimeDeps) {
  const dst = join(MODULES, name);
  if (existsSync(dst)) continue;                    // profile 已有同名包就不覆盖
  await cp(dir, dst, { recursive: true });
  console.log(`[install-dev] 已复制依赖 ${name}`);
  copiedDeps += 1;
}
if (runtimeDeps.size === 0) {
  console.warn('[install-dev] ⚠ 没解析到运行时依赖，插件在 DSH 里可能加载失败');
} else if (copiedDeps === 0) {
  console.log(`[install-dev] 运行时依赖已在 profile 中（${runtimeDeps.size} 个）`);
}
await editProfile({ add: true });
const cleaned = await cleanLockfile();
if (cleaned) console.log('[install-dev] 已清理 pnpm-lock 里的旧条目');
console.log('[install-dev] 已安装（源码安装不写 profile 依赖），重启 DSH 生效。日志：~/.dsh/dsh-pet/blivechat-plugin.log');
await report();
