/**
 * dsh-pet-blivechat — 设置页
 *
 * 分区：房间放行 / 触发（回复模式 + @pet 名称）/ 回避 / 防泄露 / 宠物 / 日志。
 * 动作动画不在此设置：pet 会自动跟随 dsh-pet 的「对话动作联动」全局开关。
 * 数据来自同源 /api/pet-blivechat/*。
 */
window.__ModuleLoader__.load({
  id: 'dsh-pet-blivechat',
  factory: require => {
    const module = { exports: {} };
    const exports = module.exports;
    const React = require('react');
    const { createElement: h, useState, useEffect, useCallback } = React;

    const NS = 'settings.petBlivechat';
    const API = '/api/pet-blivechat';
    const inject = ['slots', 'locale'];

    const TEXT = {
      nav: 'B站弹幕点评',
      title: 'B站直播间弹幕点评',
      desc: '监听 B站直播间弹幕，经回避筛选后让宠物用气泡点评。',
      actionNote: '宠物的动作动画跟随 dsh-pet 设置里的「对话动作联动」开关，本插件不单独控制。',
      loading: '加载中…',
      save: '保存',
      saving: '保存中…',
      saved: '已保存',
      failed: '保存失败',
      roomTitle: '主播身份码',
      roomHint: '填一个主播身份码（B站「我的直播间→开始直播」或「交互应用中心」获取）。身份码长期有效，不会每次开播变化；只有在 B站主动刷新后旧码才失效。留空则不连接。连接走 blivechat 公共服务器，身份码会发给对方（第三方），只存本机不进仓库。',
      replyMode: '回复模式',
      replyAll: '回复所有弹幕',
      replyMention: '只回复带触发词的弹幕',
      mentionNames: '触发词',
      mentionNamesHint: '一行一个；弹幕里出现即算命中，不要求 @ 前缀。留空则用 dsh-pet 里的宠物名。',
      nameMode: '弹幕昵称',
      nameModeHint: '决定发给宠物的弹幕里带不带观众昵称、以及要不要念出来。「由宠物决定」保持现状；「不念」是提示词约束，偶尔仍可能带出。昵称命中广告词时统一按「观众」处理，不会念出。',
      nameAnonymous: '全部匿名',
      namePlain: '带昵称，由宠物决定',
      nameSilent: '带昵称，不念',
      nameSpoken: '带昵称，念出',
      cadence: '节奏',
      batchSize: '攒批条数（N 条触发一次）',
      batchWindow: '攒批窗口（秒，先到先触发）',
      cooldown: '每房间冷却（秒）',
      pauseOnFocus: 'DSH 聚焦时暂停',
      avoidTitle: '回避机制',
      avoidEnabled: '启用回避过滤',
      defaultWords: '使用内置默认词表（开箱即用）',
      customWordFile: '自定义词库文件路径（每行一条，留空则不用）',
      regexRules: '自定义规则（每行一条：纯文本或 /正则/flags）',
      whitelist: '白名单（命中则优先放行；每行一条）',
      senderBlacklist: '发送者黑名单（UID 或昵称片段；每行一条）',
      hitAction: '命中后动作',
      hitSkip: '跳过这条',
      hitSkipBatch: '整批作废',
      hitReview: '交给 pet 用 SKIP 判断',
      injectionGuard: '拦截操控弹幕（忽略指令 / 套系统提示）',
      categories: '类别开关',
      cat_ad: '广告导流',
      cat_privacy: '隐私信息',
      privacyTitle: '防泄密',
      privacyHint: '发给宠物的弹幕会带【直播间弹幕·非主人】来源标记，并要求不透露主人隐私与私聊内容。此项无需配置，始终生效。',
      petsTitle: '宠物点评开关',
      petsHint: '逐只开启，同一批弹幕会分别交给每只已启用的宠物；ACP 宠物同一时间只能启用一只（多开会只取第一只）。',
      persona: '人设（来自 dsh-pet）',
      personaEmpty: '（未设置）',
      style: '点评风格 / 篇幅（留空用默认）',
      styleHint: '人设 + 风格 + 弹幕合计不要过长，避免触发宠物的消息长度限制。',
      enabled: '启用点评',
      stylePlaceholder: '自然随意地用短短一句聊聊这些弹幕，可以吐槽、接梗或置之不理；不想接就说 SKIP。',
      petOffline: '宠物未连接或未启用，先启动 dsh-pet 再刷新。',
      refresh: '刷新',
      displayNone: '该宠物 display=none，不会显示。',
      acpLocked: '已有其它 ACP 宠物启用，同一时间只能开一只。',
      acp: 'ACP',
      api: 'API',
      logTitle: '日志',
      logHint: '~/.dsh/dsh-pet/blivechat-plugin.log 与 blivechat-filter.log（回避记录已脱敏）。',
    };

    const t = (key) => TEXT[key] || key;

    function Row({ title, hint, children }) {
      return h('div', { style: { marginBottom: 18 } },
        h('div', { style: { fontWeight: 600, marginBottom: 4 } }, title),
        hint ? h('div', { style: { opacity: 0.65, fontSize: 12, marginBottom: 8 } }, hint) : null,
        children,
      );
    }
    // 多行框一律用「字符串」做受控值：用户输入什么就显示什么，换行原样保留；
    // 只在保存到后端时转成数组、从后端读取时转回字符串。
    function Lines({ value, onChange, placeholder, rows = 3, single = false }) {
      return h('textarea', {
        value: value || '',
        placeholder: placeholder || '',
        rows,
        onChange: e => onChange(e.target.value),
        style: { width: '100%', boxSizing: 'border-box', padding: '6px 8px', resize: 'vertical', fontFamily: 'monospace' },
      });
    }
    // 后端里这些字段是数组；UI 草稿里是字符串。
    const asLines = (v) => Array.isArray(v) ? v.join('\n') : (typeof v === 'string' ? v : '');
    const fromLines = (s) => String(s || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean);

    function SettingsPage() {
      const [values, setValues] = useState(null);
      const [drafts, setDrafts] = useState({});
      const [err, setErr] = useState('');
      const [state, setState] = useState('');
      const [saving, setSaving] = useState(false);

      const load = useCallback(() => {
        setErr('');
        fetch(`${API}/status`)
          .then(r => r.json())
          .then(j => {
            if (!j || !j.ok) { setErr(t('failed')); return; }
            // 把数组字段转成字符串草稿，多行框才能正确受控显示与换行
            const v = {
              ...j,
              mentionNames: asLines(j.mentionNames),
              avoid: {
                ...(j.avoid || {}),
                regexRules: asLines(j.avoid?.regexRules),
                whitelist: asLines(j.avoid?.whitelist),
                senderBlacklist: asLines(j.avoid?.senderBlacklist),
              },
            };
            setValues(v);
            const d = {};
            for (const p of (j.pets || [])) {
              d[p.id] = {
                enabled: p._settings?.enabled === true,
                commentStyle: p._settings?.commentStyle || '',
              };
            }
            setDrafts(d);
          })
          .catch(() => setErr(t('failed')));
      }, []);
      useEffect(() => { load(); }, [load]);

      const setField = (key, val) => setValues(v => ({ ...v, [key]: val }));
      const setAvoid = (key, val) => setValues(v => ({ ...v, avoid: { ...v.avoid, [key]: val } }));
      const setCat = (key, val) => setValues(v => ({ ...v, avoid: { ...v.avoid, categories: { ...v.avoid.categories, [key]: val } } }));
      const updatePet = (id, patch) => setDrafts(d => ({ ...d, [id]: { ...(d[id] || {}), ...patch } }));

      const activeAcp = (values?.pets || []).find(p => p.provider === 'acp' && drafts[p.id]?.enabled === true);
      const activeAcpId = activeAcp ? activeAcp.id : '';

      const save = () => {
        if (!values) return;
        setSaving(true); setErr(''); setState('');
        const body = {
          authCode: String(values.authCode || '').trim(),
          replyMode: values.replyMode,
          nameMode: values.nameMode || 'plain',
          mentionNames: fromLines(values.mentionNames),
          batchSize: values.batchSize,
          batchWindowSec: values.batchWindowSec,
          cooldownSec: values.cooldownSec,
          pauseOnFocus: values.pauseOnFocus,
          pets: drafts,
          avoid: {
            ...values.avoid,
            regexRules: fromLines(values.avoid.regexRules),
            whitelist: fromLines(values.avoid.whitelist),
            senderBlacklist: fromLines(values.avoid.senderBlacklist),
          },
        };
        fetch(`${API}/config`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        })
          .then(r => r.json())
          .then(j => { if (j && j.ok) { setState(t('saved')); load(); } else setErr((j && j.reason) || t('failed')); })
          .catch(() => setErr(t('failed')))
          .finally(() => setSaving(false));
      };

      if (values === null) {
        return h('div', { style: { maxWidth: 760, lineHeight: 1.6 } },
          h('h3', null, t('title')),
          err ? h('p', { style: { color: '#e55' } }, err) : null,
          h('p', null, t('loading')),
        );
      }

      const avoid = values.avoid || {};
      return h('div', { style: { maxWidth: 760, lineHeight: 1.6 } },
        h('h3', null, t('title')),
        h('p', { style: { opacity: 0.75, fontSize: 13 } }, t('desc')),
        h('p', { style: { opacity: 0.6, fontSize: 12 } }, t('actionNote')),
        err ? h('p', { style: { color: '#e55' } }, err) : null,

        h(Row, { title: t('roomTitle'), hint: t('roomHint') },
          h('input', {
            type: 'text',
            value: values.authCode || '',
            onChange: e => setField('authCode', e.target.value),
            placeholder: '身份码',
            style: { width: '100%', boxSizing: 'border-box', padding: '6px 8px' },
          }),
        ),

        h(Row, { title: t('replyMode') },
          h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 8, marginRight: 16 } },
            h('input', { type: 'radio', name: 'replyMode', checked: values.replyMode !== 'mention', onChange: () => setField('replyMode', 'all') }),
            h('span', null, t('replyAll')),
          ),
          h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 8 } },
            h('input', { type: 'radio', name: 'replyMode', checked: values.replyMode === 'mention', onChange: () => setField('replyMode', 'mention') }),
            h('span', null, t('replyMention')),
          ),
        ),
        h(Row, { title: t('nameMode'), hint: t('nameModeHint') },
          h('select', {
            value: values.nameMode || 'plain',
            onChange: e => setField('nameMode', e.target.value),
            style: { padding: '4px 8px', minWidth: 220 },
          },
            h('option', { value: 'anonymous' }, t('nameAnonymous')),
            h('option', { value: 'plain' }, t('namePlain')),
            h('option', { value: 'silent' }, t('nameSilent')),
            h('option', { value: 'spoken' }, t('nameSpoken')),
          ),
        ),
        h(Row, { title: t('mentionNames'), hint: t('mentionNamesHint') },
          h(Lines, { value: values.mentionNames, onChange: s => setField('mentionNames', s), rows: 3 }),
        ),

        h(Row, { title: t('cadence') },
          h('div', { style: { display: 'flex', gap: 16, flexWrap: 'wrap' } },
            ['batchSize', 'batchWindowSec', 'cooldownSec'].map(k => h('label', { key: k, style: { display: 'inline-flex', flexDirection: 'column', gap: 4, fontSize: 12 } },
              h('span', null, t(k === 'batchSize' ? 'batchSize' : k === 'batchWindowSec' ? 'batchWindow' : 'cooldown')),
              h('input', { type: 'number', min: 0, value: values[k], style: { width: 100 }, onChange: e => setField(k, e.target.value) }),
            )),
          ),
          h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 8, marginTop: 10 } },
            h('input', { type: 'checkbox', checked: values.pauseOnFocus !== false, onChange: e => setField('pauseOnFocus', e.target.checked) }),
            h('span', null, t('pauseOnFocus')),
          ),
        ),

        h(Row, { title: t('avoidTitle') },
          h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 8 } },
            h('input', { type: 'checkbox', checked: avoid.enabled !== false, onChange: e => setAvoid('enabled', e.target.checked) }),
            h('span', null, t('avoidEnabled')),
          ),
          h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 8, marginTop: 8 } },
            h('input', { type: 'checkbox', checked: avoid.defaultWords !== false, onChange: e => setAvoid('defaultWords', e.target.checked) }),
            h('span', null, t('defaultWords')),
          ),
          h('div', { style: { fontSize: 12, margin: '10px 0 4px' } }, t('customWordFile')),
          h('input', { type: 'text', value: avoid.customWordFile || '', onChange: e => setAvoid('customWordFile', e.target.value), style: { width: '100%', boxSizing: 'border-box', padding: '6px 8px' } }),
          h('div', { style: { fontSize: 12, margin: '10px 0 4px' } }, t('regexRules')),
          h(Lines, { value: avoid.regexRules, onChange: s => setAvoid('regexRules', s), rows: 3 }),
          h('div', { style: { fontSize: 12, margin: '10px 0 4px' } }, t('whitelist')),
          h(Lines, { value: avoid.whitelist, onChange: s => setAvoid('whitelist', s), rows: 2 }),
          h('div', { style: { fontSize: 12, margin: '10px 0 4px' } }, t('senderBlacklist')),
          h(Lines, { value: avoid.senderBlacklist, onChange: s => setAvoid('senderBlacklist', s), rows: 2 }),
          h('div', { style: { fontSize: 12, margin: '10px 0 4px' } }, t('hitAction')),
          h('select', { value: avoid.hitAction || 'skip', onChange: e => setAvoid('hitAction', e.target.value), style: { padding: '4px 8px' } },
            h('option', { value: 'skip' }, t('hitSkip')),
            h('option', { value: 'skipBatch' }, t('hitSkipBatch')),
            h('option', { value: 'review' }, t('hitReview')),
          ),
          h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 8, marginTop: 10 } },
            h('input', { type: 'checkbox', checked: avoid.injectionGuard !== false, onChange: e => setAvoid('injectionGuard', e.target.checked) }),
            h('span', null, t('injectionGuard')),
          ),
          h('div', { style: { fontWeight: 600, margin: '12px 0 6px', fontSize: 13 } }, t('categories')),
          h('div', { style: { display: 'flex', gap: 14, flexWrap: 'wrap' } },
            ['ad', 'privacy'].map(k =>
              h('label', { key: k, style: { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12 } },
                h('input', { type: 'checkbox', checked: (avoid.categories || {})[k] === true, onChange: e => setCat(k, e.target.checked) }),
                h('span', null, t(`cat_${k}`)),
              ),
            ),
          ),
        ),

        h(Row, { title: t('privacyTitle'), hint: t('privacyHint') }, null),

        h('div', { style: { marginBottom: 20 } },
          h('div', { style: { fontWeight: 600, marginBottom: 4 } }, t('petsTitle')),
          h('div', { style: { opacity: 0.65, fontSize: 12, marginBottom: 10 } }, t('petsHint')),
          (values.pets || []).length === 0
            ? h('div', null,
              h('p', { style: { opacity: 0.7, fontSize: 13 } }, t('petOffline')),
              h('button', { onClick: load, style: { padding: '4px 10px' } }, t('refresh')),
            )
            : (values.pets || []).map((pet, index) => {
              const draft = drafts[pet.id] || { enabled: false, commentStyle: '' };
              const acpLocked = pet.provider === 'acp' && activeAcpId !== '' && activeAcpId !== pet.id;
              const hidden = pet.display === 'none';
              return h('div', {
                key: pet.id,
                style: { border: '1px solid rgba(127,127,127,0.25)', borderRadius: 6, padding: '10px 12px', marginBottom: 12, opacity: acpLocked ? 0.6 : 1 },
              },
                h('div', { style: { fontWeight: 600, marginBottom: 6 } },
                  `${index + 1}. ${pet.name} / ${pet.id} `,
                  h('span', { style: { fontSize: 11, opacity: 0.7 } }, pet.provider === 'acp' ? t('acp') : t('api')),
                ),
                h('div', { style: { fontSize: 12, opacity: 0.7, marginBottom: 4 } }, t('persona')),
                h('div', { style: { fontSize: 12, whiteSpace: 'pre-wrap', maxHeight: 80, overflow: 'auto', background: 'rgba(127,127,127,0.08)', borderRadius: 4, padding: '6px 8px', marginBottom: 8 } }, pet.persona || t('personaEmpty')),
                h('div', { style: { fontSize: 13, marginBottom: 4 } }, t('style')),
                h('textarea', { value: draft.commentStyle || '', placeholder: t('stylePlaceholder'), rows: 2, disabled: acpLocked, onChange: e => updatePet(pet.id, { commentStyle: e.target.value }), style: { width: '100%', boxSizing: 'border-box', padding: '6px 8px' } }),
                h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 8, marginTop: 8 } },
                  h('input', { type: 'checkbox', checked: draft.enabled === true, disabled: acpLocked || hidden, onChange: e => updatePet(pet.id, { enabled: e.target.checked }) }),
                  h('span', null, t('enabled')),
                ),
                hidden ? h('div', { style: { fontSize: 11, opacity: 0.6, marginTop: 4 } }, t('displayNone')) : acpLocked ? h('div', { style: { fontSize: 11, opacity: 0.6, marginTop: 4 } }, t('acpLocked')) : null,
              );
            }),
        ),

        h(Row, { title: t('logTitle'), hint: t('logHint') }, null),

        h('div', { style: { display: 'flex', alignItems: 'center', gap: 12 } },
          h('button', { onClick: save, disabled: saving, style: { padding: '6px 16px' } }, saving ? t('saving') : t('save')),
          h('span', { style: { fontSize: 12, opacity: 0.7 } }, state),
        ),
      );
    }

    /**
     * 上报 DSH 窗口焦点，插件据此在聚焦时暂停（用 fetch keepalive，不依赖宿主 RPC）。
     * 事件之外每 15s 补一次心跳，宿主 30s 收不到就按"不在前台"处理。
     */
    function startFocusReporting() {
      const FOCUS_BEAT_MS = 15000;
      let stopped = false;
      const post = (focused) => {
        if (stopped) return;
        try {
          void fetch(`${API}/focus`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ focused }),
            keepalive: true,
          }).catch(() => {});
        } catch { /* ignore */ }
      };
      const report = () => post(document.hasFocus() === true);
      window.addEventListener('focus', report);
      window.addEventListener('blur', report);
      document.addEventListener('visibilitychange', report);
      report();
      const timer = setInterval(report, FOCUS_BEAT_MS);
      return () => {
        stopped = true;
        clearInterval(timer);
        window.removeEventListener('focus', report);
        window.removeEventListener('blur', report);
        document.removeEventListener('visibilitychange', report);
      };
    }

    function apply(ctx) {
      const stop = startFocusReporting();
      try { ctx.effect?.(() => stop); } catch { /* 老宿主随页面卸载 */ }
      ctx.slots.inject('settings.section', () => ctx.slots.register(
        { name: 'settings.section', id: 'pet-blivechat', order: 45, label: () => tNav(), locale: NS },
        () => h(SettingsPage),
      ));
    }
    function tNav() { return TEXT.nav; }

    exports.apply = apply;
    exports.inject = inject;
    exports.name = 'dsh-pet-blivechat';
    return module.exports;
  },
});
