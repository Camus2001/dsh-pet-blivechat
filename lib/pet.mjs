/**
 * dsh-pet 桥接：探活、读宠物目录、POST /chat、退避。
 *
 * 复用 see-live 验证过的做法：
 * - /config/meta 轻量探活（1s 超时）
 * - /config 读宠物目录（人设/显示位置），只在需要时读
 * - POST /chat?pet=&surface= 发点评，成功失败都是 HTTP 200，靠 body 里的 okResult 判断
 * - 429 / 5xx / generate-error 走指数退避
 */
export function petBaseOf(ctx, webServer) {
  let ws = webServer;
  if (!ws && ctx) {
    try { ws = ctx.webServer ?? null; } catch { /* 服务未就绪 */ }
  }
  const port = typeof ws?.port === 'number' ? ws.port : 0;
  return port > 0 ? `http://127.0.0.1:${port}/dsh-pet-7340` : null;
}

/**
 * 宿主 web 默认要求认证；插件进程没有浏览器的 cookie，打 pet 路由的请求统一过这里：
 * 先换 cookie，401 再强换一次。取 cookie 的办法由宿主侧注入。
 */
let petAuthCookie = async () => "";
export function setPetAuthCookie(fn) {
  if (typeof fn === "function") petAuthCookie = fn;
}
async function petFetch(url, init = {}) {
  const cookieOf = petAuthCookie;
  let cookie = "";
  try { cookie = await cookieOf(false); } catch { /* 拿不到就先裸试 */ }
  const headers = cookie ? { ...(init.headers || {}), cookie } : (init.headers || {});
  let r = await fetch(url, { ...init, headers });
  if (r.status === 401) {
    try { cookie = await cookieOf(true); } catch { cookie = ""; }
    if (cookie) r = await fetch(url, { ...init, headers: { ...(init.headers || {}), cookie } });
  }
  return r;
}

export async function probePet(ctx, webServer) {
  const base = petBaseOf(ctx, webServer);
  if (!base) return { up: false, base: null };
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 1000);
    let r;
    try { r = await petFetch(`${base}/config/meta`, { signal: ctrl.signal }); }
    finally { clearTimeout(t); }
    return { up: r.ok, base };
  } catch { return { up: false, base: null }; }
}

/** 从 dsh-pet 的 /config 提取宠物列表（与 see-live 同口径）。 */
export function petCatalogOf(config) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) return [];
  const out = [];
  for (const entry of Object.values(config)) {
    if (!entry || typeof entry !== 'object') continue;
    const provider = typeof entry.chatModel?.provider === 'string' ? entry.chatModel.provider : '';
    const pets = Array.isArray(entry.pets) ? entry.pets : [];
    for (const pet of pets) {
      if (!pet || typeof pet !== 'object' || typeof pet.id !== 'string' || pet.id === '') continue;
      const name = typeof pet.name === 'string' && pet.name.trim() !== '' ? pet.name.trim() : pet.id;
      out.push({
        id: pet.id,
        name,
        display: typeof pet.display === 'string' ? pet.display : 'desktop',
        provider,
        persona: personaOf(entry, pet),
      });
    }
  }
  return out;
}

function personaOf(entry, pet) {
  const own = pet?.whisperPrompt;
  if (typeof own === 'string' && own.trim() !== '') return own.trim();
  const inherited = entry?.whisperPrompt;
  if (typeof inherited === 'string' && inherited.trim() !== '') return inherited.trim();
  return '';
}

export async function readPetCatalog(base, log = () => {}) {
  if (!base) return [];
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 3000);
    let r;
    try { r = await petFetch(`${base}/config`, { signal: ctrl.signal }); }
    finally { clearTimeout(t); }
    if (!r.ok) return [];
    return petCatalogOf(await r.json());
  } catch (e) { log(`readPetCatalog failed: ${e.message}`); return []; }
}

/**
 * 把一批弹幕喂给 pet。
 * @returns {{status:number, body:string, skipped?:boolean}}
 */
export async function postChat(base, petId, surface, text, externalSignal, log = () => {}) {
  const payload = JSON.stringify({ text });
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 120000);
  const onAbort = () => ctrl.abort();
  if (externalSignal) {
    if (externalSignal.aborted) ctrl.abort();
    else externalSignal.addEventListener('abort', onAbort, { once: true });
  }
  try {
    const r = await petFetch(`${base}/chat?pet=${encodeURIComponent(petId)}&surface=${surface}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: payload,
      signal: ctrl.signal,
    });
    return { status: r.status, body: (await r.text()).trim() };
  } finally {
    clearTimeout(t);
    if (externalSignal) externalSignal.removeEventListener('abort', onAbort);
  }
}

/** 宠物回复是否表示"不接话"。dsh-pet 成功/失败都 200，需要从 JSON body 里取正文判断。 */
const SKIP_RE = /^\s*(?:\[?SKIP\]?|跳过|不接话|不回应)\s*[。.!！]?\s*$/i;

export function isSkip(body) {
  if (typeof body !== 'string') return false;
  if (SKIP_RE.test(body)) return true;
  try {
    const text = JSON.parse(body)?.text;
    return typeof text === 'string' && SKIP_RE.test(text);
  } catch { return false; }
}

/** 宿主访问门禁：先问 DSH，再做本机同源纵深防御；拿不到认证服务时 fail closed。 */
export function hostAccessRejection(connection, req) {
  if (!connection) return 503;
  const admit = connection.admit;
  if (typeof admit === 'function') {
    try {
      const a = admit.call(connection, req);
      if (!a || typeof a !== 'object') return 503;
      if ('rejection' in a) return a.rejection || undefined;
      if ('peer' in a) return undefined;
      return 503;
    } catch { return 503; }
  }
  const reject = connection.requestRejection;
  if (typeof reject !== 'function') return 503;
  try { return reject.call(connection, req) ?? undefined; }
  catch { return 503; }
}
