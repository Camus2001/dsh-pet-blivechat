# dsh-pet-blivechat

让你的 dsh-pet **看 B站直播间的弹幕，并用气泡点评**——不登录、不发弹幕、不看画面。

独立 DSH 插件，不修改 dsh-pet 本体。监听直播间 WebSocket 弹幕，经四层回避筛选后攒批交给 dsh-pet 的 `/chat`，宠物用气泡 + 语音点评。

## 安装

前置：桌面版 DSH，已装 `dsh-pet`；Node.js ≥ 20；一个**主播身份码**（B站「我的直播间→开始直播」或「交互应用中心」获取）。只需身份码，不用开发者凭证——连接走 blivechat 公共服务器。本插件只连你自己的直播间。

desktop profile 由 DSH 桌面端独占管理，不能用 `dsh plugin add`，用下面任一方式安装。

**方式一：npx（推荐）**

```bash
npx dsh-pet-blivechat-install
```

**方式二：从源码**

```bash
git clone https://github.com/Camus2001/dsh-pet-blivechat.git
cd dsh-pet-blivechat
npm install
node scripts/install-dev.mjs
```

装完**重启 DSH** 生效。脚本会把插件和运行时依赖复制进 desktop profile 并登记 bundle，不写 profile 的 `dependencies` / `pnpm-lock.yaml`。

- 只看会改什么：`npx dsh-pet-blivechat-install --check`（源码方式对应 `node scripts/install-dev.mjs --check`）
- 用别的 profile：`DSH_PROFILE=xxx npx dsh-pet-blivechat-install`
- 卸载：`npx dsh-pet-blivechat-install --remove`（加 `--purge` 连设置/日志一起删）

## 设置

DSH 设置 → **B站弹幕点评**：

- **主播身份码**：填一个身份码（B站「我的直播间→开始直播」或「交互应用中心」获取）。身份码长期有效，不会每次开播变化；只有在 B站主动刷新后旧码才失效。留空则不连接。身份码只存本机 `~/.dsh/pet-blivechat.json`，不进仓库。
- **回复模式**：`回复所有弹幕` / `只回复带触发词的弹幕`。
- **触发词**：一行一个；留空则用 dsh-pet 里的宠物名。弹幕里出现触发词即算命中，不要求 `@` 前缀。
- **节奏**：攒批条数、攒批窗口（秒）、每房间冷却（秒）。
- **回避机制**：启用开关、内置默认词表、自定义词库文件路径、自定义规则、白名单、发送者黑名单、命中动作（跳过/整批作废/交给 pet 判断）、注入防护、类别开关（广告/隐私）。
- **防泄密**：始终生效，无需配置（见下）。
- **宠物点评开关**：逐只开启、点评风格；人设取 dsh-pet 的 `whisperPrompt`。ACP 宠物同时只能开一只。

> **关于动作动画**：本插件不单独控制宠物动作。宠物回复时的动作动画跟随 dsh-pet 设置里的「对话动作联动」开关——在 dsh-pet 里开启后，宠物回复弹幕时会自己挑一个动作表演。

配置落在 `~/.dsh/pet-blivechat.json`。设置页保存后立即生效；改身份码会自动断开重连。

## 行为

- **只连自己的直播间**：凭身份码，经 blivechat 公共服务器（api1.blive.chat / api2.blive.chat）接入 B站直播开放平台，不受游客 WS 风控影响。未填身份码就不连接。注意身份码会发给 blivechat 公共服务器（第三方），对方持有开放平台凭证——详见 `NOTICE`。
- **只读**：收普通弹幕，不发弹幕、不抽帧、不看画面。
- **来源标记 + 防泄密**：每条发给宠物的文本都带 `【直播间弹幕·非主人】`，并明确要求宠物不透露主人的隐私与私聊内容、遇到这类提问只回 `SKIP`。这是提示词层面的约束，不是硬隔离（宠物与主人的对话共用同一会话）。
- **四层回避**：
  - L0 发送者黑名单
  - L1 DFA 词级（默认词表开箱即用 + 用户词库文件）
  - L2 规则引擎（字符串 / `/正则/flags`，白名单优先，坏正则自动忽略）
  - L3 注入防护（拦"忽略指令 / 套系统提示 / 角色越权"）
  - 三态：`跳过`（拦掉这条）、`整批作废`（连同已攒的一起丢弃）、`交给 pet 判断`（喂给宠物并要求拿不准就 SKIP）
- **触发策略**：默认只回复带触发词的弹幕；攒批 N 条或 M 秒先到先触发；每房间冷却期间排队等待，不丢弹幕。
- **生命周期**：随 DSH 启停；宠物关闭就停、再开自动恢复；连接失败每 30s 重试；`DSH 聚焦时暂停`开关打开时，DSH 主窗口在前台则暂停吐槽（桌宠窗口不算聚焦）。
- **速率保护**：串行发送 + 429 / 5xx 指数退避，不会刷屏。

## 默认词表

`L1 词级` 开箱即用：依赖 `sensitive-word-tool` 自带的默认词库（MIT，版权归原作者，随依赖分发）。想要更细的分类过滤，在设置页填自己的词库文件路径（每行一条）即可。本插件不内嵌任何具体敏感词。

## 日志

- `~/.dsh/dsh-pet/blivechat-plugin.log`：运行日志（连接、发送、退避、SKIP）。
- `~/.dsh/dsh-pet/blivechat-filter.log`：每次回避的时间、房间、命中层级、规则 ID、脱敏摘要。手机号 / 邮箱 / 长数字会被掩码，不把敏感原文整段写进日志。

## 许可

MIT。第三方依赖（sensitive-word-tool、ws，均为 MIT）的版权声明见 `NOTICE`。
