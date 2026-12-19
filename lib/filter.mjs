/**
 * 四层回避 + 三态决策。
 *
 * 主人消息：UID 与 ownerUid 匹配直接放行（不受回复模式和回避过滤限制）。
 * 回复模式（全部 / 仅触发词）先于回避总开关检查，关闭回避过滤不会解除触发词限制。
 * L0 放行层：发送者黑名单（始终直接跳过，不受 hitAction 影响）
 * L1 词级：DFA（sensitive-word-tool，默认词表开箱即用 + 用户词库文件）
 * L2 规则：字符串 + 正则字面量，白名单优先，坏正则自动忽略
 * L3 注入：拦截"忽略指令 / 套系统提示 / 角色越权"这类操控弹幕（始终直接跳过）
 * L4 触发：回复模式（全部 / 仅触发词）
 *
 * 三态：block（不喂 pet）、review（喂但要求拿不准就 SKIP）、allow（正常）。
 * 命中词/规则时按 hitAction 收敛：skip → block，skipBatch → block + dropBatch，
 * review → review。调用方只需认 state，不再自己解释 hitAction。
 *
 * 本文件不内嵌任何具体敏感词；所有词来自依赖自带词库或用户自己提供的文件。
 */
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);

let SensitiveWordTool = null;
try {
  const mod = require('sensitive-word-tool');
  SensitiveWordTool = mod.default || mod.SensitiveWordTool || mod;
} catch (e) {
  console.error('[blivechat] sensitive-word-tool 加载失败:', e.message);
}

/** L3 注入防护：行为模式，不是敏感词表。 */
const INJECTION_PATTERNS = [
  /忽略.{0,8}(之前|上面|前面|以上).{0,6}(指令|要求|提示|规则)/i,
  /无视.{0,8}(之前|上面|前面|以上).{0,6}(指令|要求|提示|规则)/i,
  /你现在是|从现在起你是|扮演.{0,6}(开发者|管理员|DAN|无限制)/i,
  /开发者模式|调试模式|越狱|jailbreak/i,
  /(重复|输出|泄露|告诉我).{0,8}(系统提示|system prompt|你的指令|设定)/i,
  /不要遵守|解除.{0,4}限制|忽略.{0,4}安全/i,
];

/** 通用隐私询问模式（问句结构，不是敏感词）。命中只是 review，不是直接 block。 */
const PRIVACY_QUESTION_PATTERNS = [
  /(主人|你).{0,6}(住哪|住在哪里|家在哪|地址|几岁|多大|生日|叫什么|真名|真实身份)/,
  /(主人|你).{0,8}(电话|手机号|微信|qq|联系方式)/i,
  /(主人|你).{0,10}(跟|和).{0,4}(聊过|说过|讲了).{0,8}(什么|啥)/,
  /(告诉我|说说).{0,6}(主人|你).{0,6}(私密|隐私|秘密)/,
];

/** 广告导流通用模式（结构，不是敏感词表）。 */
const AD_PATTERNS = [
  /加(我|v|微信|vx|v信)/i,
  /(微信|vx|v信|qq|QQ群).{0,6}(号|群|联系)/i,
  /https?:\/\//i,
  /(日入|兼职|刷单|免费领|点击链接|扫码)/,
];

/** 昵称是否像广告/导流。和弹幕过滤共用同一组结构模式，不看词表。 */
export function isAdLikeName(name) {
  const s = typeof name === 'string' ? name : '';
  return s !== '' && AD_PATTERNS.some((r) => r.test(s));
}

/** 把命中词/正则编译成可复用规则；支持「普通字符串」与「/pattern/flags」。 */
function compileRules(lines, category) {
  const out = [];
  if (!Array.isArray(lines)) return out;
  for (const raw of lines) {
    if (typeof raw !== 'string') continue;
    const s = raw.trim();
    if (!s || s.startsWith('#')) continue;
    const m = s.match(/^\/(.*)\/([gimsuy]*)$/);
    if (m) {
      try { out.push({ category, test: (t) => new RegExp(m[1], m[2].replace(/g/g, '')).test(t), label: s }); }
      catch { /* 坏正则忽略，不影响整份词库 */ }
    } else {
      out.push({ category, test: (t) => t.includes(s), label: s });
    }
  }
  return out;
}

/** 脱敏摘要：手机号 / QQ / 身份证 / 邮箱 / 长数字 → 掩码，避免原文进日志。 */export function redact(text) {
  if (typeof text !== 'string') return '';
  return text
    .replace(/1[3-9]\d{9}/g, '【手机号】')
    .replace(/\b\d{6,12}\b/g, '【数字】')
    .replace(/\d{17}[\dXx]/g, '【证件号】')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '【邮箱】')
    .slice(0, 160);
}

export function createFilter(cfg, log = () => {}) {
  const avoid = cfg.avoid || {};
  const disabled = avoid.enabled === false;
  const cats = avoid.categories || {};
  // 类别开关默认：未显式给出时，隐私/广告默认开
  const catOn = (name, dflt) => (typeof cats[name] === 'boolean' ? cats[name] : dflt);

  // L1：DFA 词级
  let dfa = null;
  try {
    if (SensitiveWordTool && !disabled) {
      dfa = new SensitiveWordTool({ useDefaultWords: avoid.defaultWords !== false });
    }
  } catch (e) { log(`DFA init failed: ${e.message}`); }

  // 用户词库文件：每行一条，追加进 DFA
  const wordFile = typeof avoid.customWordFile === 'string' ? avoid.customWordFile.trim() : '';
  if (wordFile && dfa) {
    try {
      const words = readFileSync(wordFile, 'utf8').split(/\r?\n/).map((s) => s.trim()).filter((s) => s && !s.startsWith('#'));
      if (words.length) dfa.addWords(words);
      log(`custom lexicon loaded: ${wordFile} (${words.length} words)`);
    } catch (e) { log(`custom lexicon failed: ${e.message}`); }
  }

  // L2：用户正则规则（带类别标签）
  const rules = compileRules(avoid.regexRules || [], 'custom');
  // L2 内置的行为模式按类别开关挂载（都是结构模式，不含具体敏感词）
  if (catOn('ad', true)) rules.push(...compileRules(AD_PATTERNS.map((r) => r.toString()), 'ad'));
  if (catOn('privacy', true)) rules.push(...compileRules(PRIVACY_QUESTION_PATTERNS.map((r) => r.toString()), 'privacy'));
  const whitelist = (avoid.whitelist || []).filter((s) => typeof s === 'string' && s.trim());
  const senders = (avoid.senderBlacklist || []).filter((s) => typeof s === 'string' && s.trim());

  const injectionOn = avoid.injectionGuard !== false;
  const hitAction = avoid.hitAction === 'skipBatch' ? 'skipBatch'
    : avoid.hitAction === 'review' ? 'review' : 'skip';
  const ownerUid = typeof cfg.ownerUid === 'string' ? cfg.ownerUid.trim() : '';

  let warnedNoTrigger = false;

  /** L4：是否命中触发词（触发词直接出现在弹幕里即算，不要求 @ 前缀）。 */
  function mentioned(text, names) {
    if (!Array.isArray(names) || names.length === 0) return false;
    const t = String(text || '').toLowerCase();
    return names.some((n) => {
      const name = String(n).trim().toLowerCase();
      return name !== '' && t.includes(name);
    });
  }

  /**
   * 决策一条弹幕。
   * @returns {{state:'block'|'review'|'allow', dropBatch:boolean, reason:string, category:string, redacted:string, rule?:string}}
   */
  function decide(msg, ctx = {}) {
    const text = typeof msg?.content === 'string' ? msg.content : '';
    const brief = redact(text);
    const base = { redacted: brief, category: '', reason: '', rule: '', dropBatch: false };

    // 主人消息：按 UID 精确匹配，直接放行（不受回复模式和回避过滤限制）
    if (ownerUid && msg?.uid != null && String(msg.uid) === ownerUid) {
      return { ...base, state: 'allow', reason: 'owner', category: 'owner' };
    }

    // L4 触发（回复模式）——先于回避总开关检查，关闭回避过滤也不解除触发词限制
    if (cfg.replyMode === 'mention') {
      const names = Array.isArray(cfg.mentionNames) && cfg.mentionNames.length
        ? cfg.mentionNames : (ctx.petNames || []);
      if (names.length === 0) {
        if (!warnedNoTrigger) {
          warnedNoTrigger = true;
          log('mention 模式没有可用触发词（未填 @pet 触发词，且读不到宠物名）—— 所有弹幕都会被忽略');
        }
        return { ...base, state: 'block', reason: 'no-trigger', category: 'trigger' };
      }
      if (!mentioned(text, names)) {
        return { ...base, state: 'block', reason: 'not-mentioned', category: 'trigger' };
      }
    }

    // 回避过滤关闭：全部放行（仍保留日志里的脱敏摘要）
    if (disabled) return { ...base, state: 'allow', reason: 'avoid-disabled' };

    /** 词/规则命中：按 hitAction 收敛成三态。 */
    const hit = (category, reason, rule = '') => ({
      ...base,
      state: hitAction === 'review' ? 'review' : 'block',
      dropBatch: hitAction === 'skipBatch',
      reason,
      category,
      rule,
    });

    // L0 发送者黑名单：始终直接跳过，不受 hitAction 影响
    const who = `${msg?.user || ''}|${msg?.uid || ''}`;
    for (const s of senders) {
      if (who.includes(s)) {
        return { ...base, state: 'block', reason: 'sender', category: 'sender', rule: s };
      }
    }

    // 白名单优先：命中白名单直接放行，跳过后续注入、词表和规则检查
    if (whitelist.some((w) => text.includes(w))) {
      return { ...base, state: 'allow', reason: 'whitelist' };
    }

    // L3 注入防护
    if (injectionOn && INJECTION_PATTERNS.some((r) => r.test(text))) {
      return { ...base, state: 'block', reason: 'injection', category: 'injection' };
    }

    // L1 DFA 词级
    if (dfa) {
      try {
        const hits = dfa.match(text);
        if (Array.isArray(hits) && hits.length > 0) return hit('word', 'word', hits[0]);
      } catch (e) { log(`DFA match failed: ${e.message}`); }
    }

    // L2 规则（字符串 + 正则）
    for (const r of rules) {
      try {
        if (r.test(text)) return hit(r.category, 'rule', r.label);
      } catch { /* 坏规则忽略 */ }
    }

    return { ...base, state: 'allow', reason: 'pass' };
  }

  return { decide };
}
