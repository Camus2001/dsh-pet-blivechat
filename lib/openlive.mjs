/**
 * 通过 blivechat 公共服务器接收 B站直播间弹幕（只填身份码，凭证由公共服务持有）。
 *
 * 协议参照 blivechat (xfgryujk, MIT) 的 relay 模式：
 *   - GET https://api1.blive.chat/api/endpoints → 可用服务器列表
 *   - WS  {base→ws}/api/chat
 *       加入：{cmd:1, data:{roomKey:{type:2, value:身份码}, config:{autoTranslate:false}}}
 *       心跳：收到 {cmd:0} 回 {cmd:0}
 *       弹幕：{cmd:2, data:[avatar,ts,uname,authorType,content,...]}
 *   - 无需 start_game：公共服务器的 relay 直接用 roomKey 连开放平台。
 *
 * 注意：身份码会发给 blivechat 公共服务器（第三方），它持有开放平台凭证。
 *       本项目不存储任何凭证，只把你填的身份码保存在本机 ~/.dsh/pet-blivechat.json。
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let WebSocket = null;
try {
  const mod = require('ws');
  WebSocket = mod.default || mod;
} catch { /* 缺失时下面报错 */ }

const DISCOVERY = ['https://api1.blive.chat', 'https://api2.blive.chat'];
const CMD_HEARTBEAT = 0;
const CMD_JOIN_ROOM = 1;
const CMD_ADD_TEXT = 2;
const CMD_FATAL_ERROR = 8;
/** FATAL_ERROR 的 data.type：1=身份码错误 2=重试耗尽 3=同房间连接超限。 */
const FATAL_TYPES = new Set([1, 2, 3]);
const RECEIVE_TIMEOUT_MS = 15_000;

async function discoverBases(log) {
  for (const base of DISCOVERY) {
    try {
      const r = await fetch(`${base}/api/endpoints`, { signal: AbortSignal.timeout(8000) });
      const j = await r.json();
      if (Array.isArray(j?.endpoints) && j.endpoints.length) {
        log(`endpoints: ${j.endpoints.join(', ')}`);
        return j.endpoints;
      }
    } catch (e) { log(`discover ${base} failed: ${e.message}`); }
  }
  return DISCOVERY;
}

/**
 * 连接 blivechat 公共服务器（relay 模式）。
 * @param {object} opts { authCode, onDanmu, onOpen, onClose, onError, log }
 * @returns {{close:()=>Promise<void>}}
 */
export async function openLiveConnect(opts) {
  const { authCode, onDanmu, onOpen, onClose, onError, log = () => {} } = opts;
  if (!WebSocket) throw new Error('缺少 ws 依赖，请先 npm install');
  const code = String(authCode || '').trim();
  if (!/^[0-9A-Z]{12,14}$/.test(code)) {
    throw new Error('身份码格式不对（应为 12-14 位数字/大写字母）');
  }

  let disposed = false;
  let ws = null;
  let receiveTimer = null;
  let reconnectTimer = null;
  let retry = 0;
  let fatal = null;
  let fatalType = 0;
  const roomKey = { type: 2, value: code };   // type 2 = 身份码模式

  function clearTimers() {
    if (receiveTimer) clearTimeout(receiveTimer);
    if (reconnectTimer) clearTimeout(reconnectTimer);
    receiveTimer = reconnectTimer = null;
  }
  function refreshReceive() {
    if (receiveTimer) clearTimeout(receiveTimer);
    receiveTimer = setTimeout(() => {
      log('接收超时，重连');
      try { ws?.close(); } catch { /* ignore */ }
    }, RECEIVE_TIMEOUT_MS);
  }

  async function connectOnce() {
    const bases = await discoverBases(log);
    let lastErr = null;
    for (const base of bases) {
      if (disposed) return;
      const wsUrl = base.replace(/^http/, 'ws') + '/api/chat';
      log(`WS connecting ${wsUrl}`);
      try {
        await new Promise((resolve, reject) => {
          let sock;
          try { sock = new WebSocket(wsUrl); }
          catch (e) { reject(e); return; }
          ws = sock;
          const openTimer = setTimeout(() => { try { sock.close(); } catch { /* ignore */ } }, 10_000);
          let joined = false;
          sock.on('open', () => {
            clearTimeout(openTimer);
            sock.send(JSON.stringify({
              cmd: CMD_JOIN_ROOM,
              data: { roomKey, config: { autoTranslate: false } },
            }));
            refreshReceive();
            joined = true;
            retry = 0;
            log('WS joined room');
            onOpen?.();
            resolve();
          });
          sock.on('message', (data) => {
            refreshReceive();
            let msg;
            try { msg = JSON.parse(data.toString()); } catch { return; }
            if (msg.cmd === CMD_HEARTBEAT) {
              try { sock.send(JSON.stringify({ cmd: CMD_HEARTBEAT })); } catch { /* ignore */ }
            } else if (msg.cmd === CMD_ADD_TEXT) {
              const d = Array.isArray(msg.data) ? msg.data : [];
              const content = typeof d[4] === 'string' ? d[4] : '';
              if (!content) return;
              onDanmu?.({
                kind: 'danmu',
                user: typeof d[2] === 'string' ? d[2] : '观众',
                // 开放平台 uid 是字符串且可能超过 2^53，保持原样，别转 Number
                uid: typeof d[16] === 'string' ? d[16] : (d[16] == null ? '' : String(d[16])),
                content,
                ts: Number(d[1]) || Date.now(),
              });
            } else if (msg.cmd === CMD_FATAL_ERROR) {
              const type = Number(msg.data?.type) || 0;
              const detail = JSON.stringify(msg.data || {}).slice(0, 200);
              log(`fatal error from server: type=${type} ${detail}`);
              // 身份码错误 / 重试耗尽 / 连接超限：站住，不盲重连
              if (FATAL_TYPES.has(type)) {
                fatalType = type;
                fatal = new Error(`server fatal(type=${type}): ${detail}`);
                clearTimers();
                try { sock.close(); } catch { /* ignore */ }
                if (!joined) { clearTimeout(openTimer); reject(fatal); }
              }
            }
          });
          sock.on('error', (e) => {
            clearTimeout(openTimer);
            if (!joined) reject(e);
            log(`WS error: ${e.message}`);
          });
          sock.on('close', () => {
            clearTimeout(openTimer);
            if (disposed) return;
            log('WS closed');
            onClose?.();
            if (fatal) { log('fatal: 不再重连'); return; }
            if (joined) scheduleReconnect().catch(() => {});
          });
        });
        return;   // 连上且加入成功
      } catch (e) {
        lastErr = e;
        if (fatal) throw fatal;
        log(`relay @ ${base} failed: ${e.message}`);
        try { ws?.close(); } catch { /* ignore */ }
      }
    }
    throw lastErr || new Error('所有 relay 服务器都连不上');
  }

  async function scheduleReconnect() {
    if (disposed) return;
    clearTimers();
    const delay = Math.min(30000, 1000 * 2 ** retry++);
    log(`reconnect in ${delay}ms`);
    reconnectTimer = setTimeout(() => {
      if (disposed) return;
      connectOnce().catch((e) => {
        log(`reconnect failed: ${e.message}`);
        scheduleReconnect().catch(() => {});
      });
    }, delay);
  }

  await connectOnce();

  return {
    /** 服务端 fatal 的类型（0 = 没遇到），内部不会自愈，由调用方决定何时重连。 */
    fatalType: () => fatalType,
    async close() {
      if (disposed) return;
      disposed = true;
      clearTimers();
      try { ws?.close(); } catch { /* ignore */ }
    },
  };
}
