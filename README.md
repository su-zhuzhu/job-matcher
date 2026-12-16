# Job Matcher · AI 求职筛选助手

面向**个人本地使用**的 AI 求职助手：浏览器扩展自动在招聘网站上按求职意向 / 自定义关键词筛选职位，调用本地服务端的 LLM 评估匹配度，并在高匹配时提醒你人工确认；对满意的职位生成可直接发给 HR 的打招呼文本，对不满意的反馈则在后台异步学习你的求职偏好。

> 本项目定位为个人本地工具：单用户、无登录鉴权，服务端默认只监听 `127.0.0.1`，数据保存在本机 SQLite 数据库，不上传云端。

## 功能

- **支持站点**：BOSS直聘、智联招聘、猎聘（推荐页 / 搜索结果页）。
- **简历解析**：上传 PDF / DOCX / TXT / JSON 简历，服务端调用 LLM 解析为结构化基础数据并保存版本。
- **自动筛选**：扩展按站点适配器依次点击求职意向分组，再按设置顺序搜索最多 5 个自定义关键词；滚动加载、逐一查看职位详情，调用服务端 AI 匹配；已处理的职位自动去重跳过。
- **高匹配提醒**：以不遮挡页面的可拖动 / 可折叠悬浮窗展示需要留意的风险点，并播放提醒铃声（检测到用户操作后自动停止）；浮窗位置会被记住。
- **满意反馈**：点击“满意”时生成 100–200 字打招呼文本（突出与岗位匹配的优点、引导 HR 查看简历）；提交反馈后扫描自动继续，浮窗保留为可复制文本的便签。
- **不满意反馈**：反馈先保存到本地数据库并立即继续扫描；偏好学习在服务端后台异步执行、失败自动重试、重启可恢复。下次匹配会结合基础简历数据、最新偏好版本与历史反馈。
- **Token 用量日志**：服务端日志记录每次 LLM 调用的输入 / 输出 / 缓存命中 token 与费用估算。

## 目录结构

```
.
├── app/
│   ├── extension/          # Chrome / Edge Manifest V3 浏览器扩展（TypeScript + Vite）
│   │   ├── src/adapters/   # BOSS直聘 / 智联招聘 / 猎聘 站点适配器与通用扫描器
│   │   └── README.md       # 扩展构建、加载、使用与接口契约
│   └── server/             # NestJS + Prisma(SQLite) 本地服务端
│       ├── src/            # 简历解析、匹配、反馈、异步偏好学习、打招呼文本生成（所有 LLM 提示词在 src/prompts/）
│       ├── prisma/         # 数据模型与迁移
│       └── README.md       # 服务端配置、接口与实现说明
└── .gitignore
```

## 快速开始

### 1. 启动服务端

```bash
cd app/server
npm install
cp .env.example .env      # 填写 LLM_API_KEY（默认适配 DeepSeek）
npx prisma migrate deploy
npm run build
npm start                 # http://127.0.0.1:3000
```

详细配置、模型参数与接口说明见 [`app/server/README.md`](app/server/README.md)。

### 2. 构建并加载浏览器扩展

```bash
cd app/extension
npm install
npm run build
```

在 Chrome / Edge 打开 `chrome://extensions`（或 `edge://extensions`），开启“开发人员模式”，点击“加载已解压的扩展程序”，选择 `app/extension/dist`。

打开受支持的招聘页面（如 `https://www.zhipin.com/web/geek/jobs`、`https://www.zhaopin.com/jobs/?pageMode=recommend`、`https://www.liepin.com/zhaopin/`），点击扩展图标，先“同步简历数据”，再“开始筛选职位”。详细说明见 [`app/extension/README.md`](app/extension/README.md)。

## 隐私与安全

- `.env`（含 `LLM_API_KEY`）、本地 SQLite 数据库（`app/server/data/*.db`）、构建产物与浏览器调试配置目录均已加入 `.gitignore`，不会被提交到仓库；**请勿将你的 API Key、简历数据库或登录 Cookie 分享给他人**。
- 简历与职位文本会发送给你在 `.env` 中配置的 LLM 服务商用于解析、匹配、偏好学习与打招呼文本生成；如在意隐私，请自行确认服务商的数据政策。

## 免责声明

本项目仅用于个人求职效率辅助，请遵守目标招聘网站的用户协议与相关法律法规，合理设置点击间隔，避免高频操作。因使用本工具产生的任何账号风险或后果由使用者自行承担。
