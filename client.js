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
      roomHint: [
        '填一个主播身份码（B站「我的直播间→开始直播」或「交互应用中心」获取）。身份码长期有效，不会每次开播变化；只有在 B站主动刷新后旧码才失效。留空则不连接。',
        '连接走 blivechat 公共服务器，身份码会发给对方（第三方），只存本机不进仓库。',
      ],
      ownerTitle: '主人识别',
      ownerHint: [
        '填你的 B站 UID（个人主页 space.bilibili.com/<UID> 或 App 个人资料里的数字 ID）。留空则不识别主人，所有弹幕都按观众处理。',
        '填了以后，这个 UID 发的弹幕会标成主人消息，不受回复模式和回避过滤限制，宠物会像平时一样回应你。',
        '防泄密说明：发给宠物的观众弹幕始终带【直播间弹幕·非主人】来源标记，并要求宠物不透露主人的隐私与私聊内容、遇到这类提问只回 SKIP。这是提示词层面的约束，不是硬隔离（宠物与主人的对话共用同一会话）。',
      ],
      replyMode: '回复模式',
      replyAll: '回复所有弹幕',
      replyMention: '只回复带触发词的弹幕',
      mentionNames: '触发词',
      mentionNamesHint: [
        '仅在选「只回复带触发词的弹幕」时生效。',
        '一行一个；弹幕里出现即算命中，不要求 @ 前缀。留空则用 dsh-pet 里的宠物名。',
      ],
      nameMode: '弹幕昵称',
      nameModeHint: [
        '决定发给宠物的观众弹幕里带不带观众昵称、以及要不要念出来。',
        '「由宠物决定」保持现状；「不念」是提示词约束，偶尔仍可能带出。',
        '昵称命中广告词时统一按「观众」处理，不会念出。主人弹幕固定显示为「主人」。',
      ],
      nameAnonymous: '全部匿名',
      namePlain: '带昵称，由宠物决定',
      nameSilent: '带昵称，不念',
      nameSpoken: '带昵称，念出',
      cadence: '节奏',
      batchSize: '攒批条数（N 条触发一次）',
      batchWindow: '攒批窗口（秒）',
      cadenceHint: [
        '攒批条数与攒批窗口先到先触发：攒够条数立即发送；不够条数则从第一条弹幕起等满窗口时间发送。',
        '发送间隔：两次成功发送之间的最小间隔，间隔内的弹幕排队等待，不丢弹幕。',
      ],
      cooldown: '发送间隔（秒）',
      pauseOnFocus: 'DSH 聚焦时暂停',
      avoidTitle: '回避机制',
      avoidIntro: [
        '开启后，弹幕先过回复模式，再按下列规则检查。',
        '命中词表或规则按「命中后动作」处理；白名单直接放行；发送者黑名单和操控弹幕拦截始终直接跳过。',
      ],
      avoidEnabled: '启用回避过滤',
      avoidEnabledHint: '关闭后以下词表、规则、黑名单、操控拦截全部停用，只按回复模式和触发词筛选。',
      defaultWords: '使用内置默认词表（开箱即用）',
      customWordFile: '自定义词库文件',
      customWordFileHint: '本地文本文件路径，每行一个词；适合批量维护词条，留空不用。',
      regexRules: '自定义规则',
      regexRulesHint: '每行一条；写普通文字表示包含即命中，写 /正则/flags 用正则匹配；适合精确规则。',
      whitelist: '白名单',
      whitelistHint: [
        '弹幕包含任一内容就直接放行，跳过注入、词表和规则检查。',
        '回复模式和发送者黑名单仍先生效；每行一条。',
      ],
      senderBlacklist: '发送者黑名单',
      senderBlacklistHint: [
        '按弹幕里的 UID 或昵称片段匹配；每行一条。',
        '命中始终直接跳过（不受命中后动作影响）。',
      ],
      hitAction: '命中后动作',
      hitActionHint: '适用于词表、自定义规则和内置广告/隐私规则。',
      hitSkip: '跳过这条',
      hitSkipBatch: '整批作废',
      hitReview: '交给 pet 用 SKIP 判断',
      injectionGuard: '拦截操控弹幕',
      injectionGuardHint: '拦截「忽略指令」「套系统提示」「角色越权」等操控话术，命中始终直接跳过（不受命中后动作影响）。',
      detectTitle: '检测内容',
      exceptTitle: '例外名单',
      categories: '内置规则类别',
      categoriesHint: '两类是内置话术规则，和默认词表相互独立。',
      cat_ad: '广告导流话术（加微信、链接、刷单等）',
      cat_privacy: '隐私信息（问住址、联系方式、私聊内容等）',
      petsTitle: '宠物点评开关',
      petsHint: '逐只开启，同一批弹幕会分别交给每只已启用的宠物；ACP 宠物同一时间只能启用一只（多开会只取第一只）。',
      persona: '人设（来自 dsh-pet）',
      personaEmpty: '（未设置）',
      style: '点评风格 / 篇幅（留空用默认）',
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
      const lines = Array.isArray(hint) ? hint : (hint ? [hint] : []);
      return h('div', { style: { marginBottom: 18 } },
        h('div', { style: { fontWeight: 600, marginBottom: lines.length ? 4 : 8 } }, title),
        lines.length ? h(Hint, { style: { marginTop: 0, marginBottom: 8 } }, lines) : null,
        children,
      );
    }
    function Hint({ children, style }) {
      const lines = Array.isArray(children) ? children : [children];
      return h('div', { style: { opacity: 0.65, fontSize: 12, marginTop: 4, ...(style || {}) } },
        lines.map((line, i) => h('div', { key: i, style: { marginTop: i ? 6 : 0 } }, line)),
      );
    }
    // 多行框一律用「字符串」做受控值：用户输入什么就显示什么，换行原样保留；
    // 只在保存到后端时转成数组、从后端读取时转回字符串。
    function Lines({ value, onChange, placeholder, rows = 3 }) {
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
          ownerUid: String(values.ownerUid || '').trim(),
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

        h(Row, { title: t('ownerTitle'), hint: t('ownerHint') },
          h('input', {
            type: 'text',
            inputMode: 'numeric',
            value: values.ownerUid || '',
            onChange: e => setField('ownerUid', e.target.value),
            placeholder: '主人 B站 UID（留空则不识别主人）',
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
          values.replyMode === 'mention'
            ? h('div', { style: { marginTop: 12, paddingLeft: 12, borderLeft: '2px solid rgba(127,127,127,0.3)' } },
              h('div', { style: { fontWeight: 600, marginBottom: 4, fontSize: 13 } }, t('mentionNames')),
              h(Hint, { style: { marginTop: 0, marginBottom: 6 } }, t('mentionNamesHint')),
              h(Lines, { value: values.mentionNames, onChange: s => setField('mentionNames', s), rows: 3 }),
            )
            : null,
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

        h(Row, { title: t('cadence') },
          h('div', { style: { display: 'flex', gap: 16, flexWrap: 'wrap' } },
            ['batchSize', 'batchWindowSec', 'cooldownSec'].map(k => h('label', { key: k, style: { display: 'inline-flex', flexDirection: 'column', gap: 4, fontSize: 12 } },
              h('span', null, t(k === 'batchSize' ? 'batchSize' : k === 'batchWindowSec' ? 'batchWindow' : 'cooldown')),
              h('input', { type: 'number', min: 0, value: values[k], style: { width: 100 }, onChange: e => setField(k, e.target.value) }),
            )),
          ),
          h(Hint, { style: { marginTop: 6, marginBottom: 4 } }, t('cadenceHint')),
          h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 8, marginTop: 10 } },
            h('input', { type: 'checkbox', checked: values.pauseOnFocus !== false, onChange: e => setField('pauseOnFocus', e.target.checked) }),
            h('span', null, t('pauseOnFocus')),
          ),
        ),

        h(Row, { title: t('avoidTitle'), hint: t('avoidIntro') },
          h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 8 } },
            h('input', { type: 'checkbox', checked: avoid.enabled !== false, onChange: e => setAvoid('enabled', e.target.checked) }),
            h('span', null, t('avoidEnabled')),
          ),
          h(Hint, null, t('avoidEnabledHint')),

          h('div', { style: { fontSize: 12, margin: '12px 0 4px' } }, t('hitAction')),
          h('select', { value: avoid.hitAction || 'skip', onChange: e => setAvoid('hitAction', e.target.value), style: { padding: '4px 8px' } },
            h('option', { value: 'skip' }, t('hitSkip')),
            h('option', { value: 'skipBatch' }, t('hitSkipBatch')),
            h('option', { value: 'review' }, t('hitReview')),
          ),
          h(Hint, null, t('hitActionHint')),

          h('div', { style: { fontWeight: 600, margin: '16px 0 8px', fontSize: 13 } }, t('detectTitle')),
          h('div', { style: { paddingLeft: 10, borderLeft: '2px solid rgba(127,127,127,0.25)' } },
            h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 8 } },
              h('input', { type: 'checkbox', checked: avoid.defaultWords !== false, onChange: e => setAvoid('defaultWords', e.target.checked) }),
              h('span', null, t('defaultWords')),
            ),
            h('div', { style: { fontSize: 13, margin: '12px 0 6px' } }, t('categories')),
            h('div', { style: { display: 'flex', gap: 14, flexWrap: 'wrap' } },
              ['ad', 'privacy'].map(k =>
                h('label', { key: k, style: { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12 } },
                  h('input', { type: 'checkbox', checked: (avoid.categories || {})[k] === true, onChange: e => setCat(k, e.target.checked) }),
                  h('span', null, t(`cat_${k}`)),
                ),
              ),
            ),
            h(Hint, null, t('categoriesHint')),

            h('div', { style: { fontSize: 13, margin: '12px 0 4px' } }, t('customWordFile')),
            h(Hint, { style: { margin: '0 0 4px' } }, t('customWordFileHint')),
            h('input', { type: 'text', value: avoid.customWordFile || '', onChange: e => setAvoid('customWordFile', e.target.value), style: { width: '100%', boxSizing: 'border-box', padding: '6px 8px' } }),

            h('div', { style: { fontSize: 13, margin: '12px 0 4px' } }, t('regexRules')),
            h(Hint, { style: { margin: '0 0 4px' } }, t('regexRulesHint')),
            h(Lines, { value: avoid.regexRules, onChange: s => setAvoid('regexRules', s), rows: 3 }),

            h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 8, marginTop: 12 } },
              h('input', { type: 'checkbox', checked: avoid.injectionGuard !== false, onChange: e => setAvoid('injectionGuard', e.target.checked) }),
              h('span', null, t('injectionGuard')),
            ),
            h(Hint, null, t('injectionGuardHint')),
          ),

          h('div', { style: { fontWeight: 600, margin: '16px 0 8px', fontSize: 13 } }, t('exceptTitle')),
          h('div', { style: { paddingLeft: 10, borderLeft: '2px solid rgba(127,127,127,0.25)' } },
            h('div', { style: { fontSize: 13, margin: '0 0 4px' } }, t('whitelist')),
            h(Hint, { style: { margin: '0 0 4px' } }, t('whitelistHint')),
            h(Lines, { value: avoid.whitelist, onChange: s => setAvoid('whitelist', s), rows: 2 }),

            h('div', { style: { fontSize: 13, margin: '12px 0 4px' } }, t('senderBlacklist')),
            h(Hint, { style: { margin: '0 0 4px' } }, t('senderBlacklistHint')),
            h(Lines, { value: avoid.senderBlacklist, onChange: s => setAvoid('senderBlacklist', s), rows: 2 }),
          ),
        ),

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
