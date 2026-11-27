# 奶记 · MilkLog

给宝贝记喂奶：时间、奶量（ml）、奶粉还是母乳。一个网页，加到 iPhone / iPad 主屏幕就能当 App 用。

## 界面

| 记录 | 亲喂 | 时间选择 |
|:---:|:---:|:---:|
| <img src="docs/screenshots/phone-home.png" width="240" alt="记录页"> | <img src="docs/screenshots/phone-nursing.png" width="240" alt="亲喂"> | <img src="docs/screenshots/phone-picker.png" width="240" alt="时间选择器"> |

| 横屏 | iPad |
|:---:|:---:|
| <img src="docs/screenshots/phone-landscape.png" width="440" alt="横屏"> | <img src="docs/screenshots/ipad-home.png" width="440" alt="iPad"> |

> 截图里是示例数据。

## 用起来

1. 打开部署好的地址，输入口令。
2. 点分享 → **添加到主屏幕**，之后从主屏幕打开就是全屏。
3. 另一台设备（手机、iPad）打开同一地址、输入同一个口令，看到的是同一份记录。

> 喂养台那台设备可以一直开着；断网时照样能记，联网后自动补传，右上角会显示「待同步 N」。

## 记录方式

- 时间默认「现在」；点时间打开应用内的时间选择器：快捷（10 分钟前 / 30 分钟前 / 1 小时前）、月历、时/分滚轮。
- 类型：奶粉 / 母乳；选母乳后再选 **亲喂 / 瓶喂**：
  - 亲喂：记时长（5–30 分钟或自定义）和左右侧，不填毫升
  - 瓶喂：照常填 ml
- 奶量：30 / 60 / 90 / 120 / 150 一键选，或「其他」自定义。
- 汇总按「奶粉 ml / 母乳瓶喂 ml / 亲喂 次数 · 分钟」分开统计，不再把亲喂硬凑成毫升。
- 点列表里任意一条可以改或删。

## 技术

- 前端：`public/`，原生 ES 模块 + Service Worker（PWA、离线可用），无构建步骤。
  - `js/app.js` 启动、事件、渲染调度；`js/view.js` 模板；`js/data.js` 状态与本地存储；
    `js/sync.js` 同步引擎；`js/util.js` 日期与格式化。
  - 渲染按区域 diff（顶部栏 / 摘要 / 编辑器 / 列表 / 底栏），同步时不会重绘整页。
- 后端：`src/index.js`，Cloudflare Worker，只有这几个接口：
  - `GET /api/records?since=<ms>`（`serverTime` 在查询前取，游标不会漏记录）
  - `POST /api/records`（按 `id` upsert；`updatedAt` 由服务端单调分配，后写覆盖）
  - `GET/POST /api/passcode`（自定义口令，PBKDF2 哈希存 D1）
- 数据：Cloudflare D1，表结构见 `schema.sql`。
- 浏览器基线：Safari / iOS 16.4+。弹层用原生 `<dialog>` + `::backdrop`；Safari 暂不支持 `closedby`，用指针位置回退实现「点背景关闭」。
- 鉴权：请求头 `x-app-token` 与 `settings` 表里的口令哈希比对；还没设自定义口令时回退到 Worker 的 `APP_TOKEN`。

## 本地开发

```bash
pnpm install
cp wrangler.example.jsonc wrangler.jsonc   # 填上你自己的 D1 database_id
cp .dev.vars.example .dev.vars             # APP_TOKEN=dev-token-123
pnpm exec wrangler d1 execute naiji-db --local --file=./schema.sql
pnpm exec wrangler dev
```

## 部署

```bash
pnpm exec wrangler deploy
```

首次部署：

```bash
pnpm exec wrangler d1 create naiji-db      # 把 database_id 写进 wrangler.jsonc
pnpm exec wrangler d1 execute naiji-db --remote --file=./schema.sql
echo -n "<你的口令>" | pnpm exec wrangler secret put APP_TOKEN
```

需要自己的域名时，在 `wrangler.jsonc` 里取消注释 `routes` 并填上域名，或者部署后在 Cloudflare 后台的
Workers → Triggers 里绑定；不配域名也能用 `*.workers.dev` 地址访问。

换口令：应用内「设置 → 更换口令」，填当前口令和新口令即可，两台设备共用新口令。

忘记口令时，删掉自定义口令会回退到部署时的 `APP_TOKEN`：

```bash
pnpm exec wrangler d1 execute naiji-db --remote --command "DELETE FROM settings WHERE key='passcode_hash'"
```

口令以 PBKDF2(SHA-256, 10k 次) 加盐哈希存在 D1 的 `settings` 表里，不保存明文。

## 目录

```
public/                静态页面（index.html / styles.css / sw.js / manifest / js/*）
src/index.js           Worker：/api/* ，其余交给静态资源
schema.sql             D1 表结构
migrations/            增量迁移
scripts/               图标生成（Pillow）
wrangler.example.jsonc 部署配置模板（复制成 wrangler.jsonc 再填）
```
