# AI 求职助手 · 浏览器扩展（app/extension）

Chrome / Edge Manifest V3 扩展：插件首页检测当前页面是否为受支持页面，目前支持 **BOSS直聘 推荐页 / 搜索结果页**（`https://www.zhipin.com/web/geek/jobs`，搜索页为同一路径带 `?query=...`）、**智联招聘 推荐页 / 搜索结果页**（`https://www.zhaopin.com/jobs/?pageMode=recommend...` / `?pageMode=search&kw=...`）和 **猎聘 职位页 / 搜索结果页**（`https://www.liepin.com/zhaopin/`，搜索页为同一路径带 `?key=关键词`），支持时显示“同步简历数据”和“开始筛选职位”两个按钮，并完成：

- 同步简历：用户选择本地简历文件（PDF / DOCX / TXT / JSON）上传给服务端解析；未解析出简历数据前“开始筛选职位”禁用。
- 自动筛选职位：按站点适配器先依次点击推荐页的求职意向分组（BOSS：顶部 `.c-expect-select a.expect-item`；智联：顶部 `.intention-tabs__item`，如你的三个求职意向；猎聘：顶部 `.expect-row .expect-item` 求职期望），全部求职意向扫描完后，再按设置中配置的顺序依次用站点搜索框搜索每个自定义关键词（最多 5 个，BOSS 为 `/web/geek/jobs?query=关键词`，智联为 `/jobs/?pageMode=search&kw=关键词`，猎聘为 `/zhaopin/?key=关键词`）。每个分组 / 关键词都会按设置页数向下滚动加载列表（智联搜索结果页一次展示约 20 条且没有滚动加载，只扫描当前页；猎聘为内嵌列表 `.job-list-box` 滚动加载，每页约 40 条），逐个点击未处理职位卡片（点击前先与服务端去重），从右侧详情 DOM 提取职位信息（JD）并提交服务端 AI 匹配；请求与去重通过 `source`（`boss` / `zhaopin` / `liepin`）区分站点。
- 高匹配提醒：命中 `shouldNotify` 时暂停扫描，在页面右下角显示不遮挡页面的可拖动/可折叠悬浮小窗（只展示「需要留意」和满意/不满意反馈表单，标题保留职位名），同时循环播放圣诞铃声（`public/sounds/sound1.mp3`）。用户挂机时持续播放；一旦检测到用户在页面上的真实操作（移动鼠标、点击、按键、滚动等）或操作浮窗，立即停止铃声，避免查看 JD/公司地址时被打扰。浮窗拖动后的位置会保存在 `chrome.storage.local`（`dialogPosition`），下次弹窗自动恢复到上次位置（超出视口时自动收回可见区域）。满意时：点击“满意”选项即开始调用服务端 AI 生成 80–130 字打招呼文本（重点突出与职位匹配的优点并引导 HR 查看简历）；点击“确认并继续寻找下一个职位”提交成功后**立即恢复扫描（无需二次点击）**，原浮窗自动切换为只保留打招呼文本的便签面板（可复制、可关闭、可继续拖动/折叠，下一次弹窗打开时自动关闭旧便签）；不满意时：反馈提交落库后浮窗立即关闭并继续扫描，偏好学习由服务端后台异步完成。
- 扫描控制：popup 显示进度与统计（已评估 / 已跳过 / 高匹配，以及累计 TOKEN（以 k 为单位）与预估累计费用），支持“停止筛选”；关闭 popup 不中断扫描（扫描运行在页面内容脚本中）。
- 复核被过滤的职位：popup 中点击“复核被过滤的职位”用新标签页打开扩展复核页面（`review.html`，卡片式），加载服务端 `GET /api/review/filtered` 返回的全部历史 `MEDIUM` / `LOW` 评估记录（按最新时间倒序，同一时间再按 MEDIUM 优先于 LOW，已复核的不再出现）。上部展示职位基本信息与 JD（职位描述 / 任职要求），中部展示核心 AI 分析字段（匹配等级/分数、AI 总结、潜在顾虑），底部提供“不应该被过滤”（提交为服务端满意反馈，不自动切换卡片）、“打开网站链接”、“下一个”三个按钮；点击“下一个”会把当前记录标记为已复核（`POST /api/review/:evaluationId/reviewed`），下次不再显示。
- 完成/出错提醒：一轮扫描正常完成或出错时循环播放 `public/sounds/xm4221.mp3`，最多播放 15 秒（`COMPLETION_SIREN_MAX_MS = 15000`）；期间用户操作页面、开始新一轮扫描或停止扫描会提前停止。

## 构建与加载

```bash
cd app/extension
npm install
npm run build      # 类型检查 + 构建到 dist/
```

在 Chrome / Edge 打开 `chrome://extensions`（或 `edge://extensions`），开启“开发者模式”，点击“加载已解压的扩展程序”，选择 `app/extension/dist` 目录。

> 修改代码后重新 `npm run build`，并在扩展管理页点击“重新加载”；已打开的 BOSS直聘 / 智联招聘 / 猎聘 页面需刷新一次（或直接打开 popup 点击开始，会自动尝试注入内容脚本）。

## 使用步骤

1. 启动服务端（默认 `http://127.0.0.1:3000`，见下方接口契约；可在扩展“设置”中修改地址）。
2. 登录后打开受支持的推荐页：
   - BOSS直聘：`https://www.zhipin.com/web/geek/jobs`
   - 智联招聘：`https://www.zhaopin.com/jobs/?pageMode=recommend&jl=664`（`jl` 为城市编码，按你实际地址为准）
   - 猎聘：`https://www.liepin.com/zhaopin/`（保留 URL 中的 `city` / `dq` 等参数即可）
3. 点击扩展图标：
   - 非推荐页会显示“当前页面不支持”。
   - 推荐页会显示识别到的站点（BOSS直聘 / 智联招聘 / 猎聘）及简历数据状态（调用 `GET /api/resumes/current`）。
4. 点击“同步简历数据”，选择本地简历文件（支持 PDF / DOCX / TXT / JSON，最大 20MB），等待服务端解析，状态变为“已解析 · 基础数据版本 V{n}”。
5. 点击“开始筛选职位”：
   - 插件创建扫描会话（`POST /api/scan-sessions`，携带 `source`），随后在页面中自动切换求职意向分组、滚动加载、点击职位卡片、提取右侧详情并调用匹配接口（匹配请求携带 `thinking` 开关）。
   - 命中高匹配时显示悬浮提醒小窗（无全屏遮罩，页面可正常点击/滚动；按住标题栏可拖动，位置会被记住，点右上角按钮可折叠成小条）并循环播放圣诞铃声；检测到页面上的真实用户操作或用户操作浮窗后铃声自动停止。
   - 选择“满意”：点击满意选项时浮窗内立即显示“AI 打招呼文本 · 生成中…”，点击“确认并继续寻找下一个职位”提交反馈成功后扫描立即继续，浮窗自动变为打招呼便签并展示文本/“复制打招呼文本”按钮（无需再次点击筛选按钮；复制后点“关闭”即可，也可继续拖动/折叠）。生成失败时便签内显示错误并可点“重试生成”。
   - 选择“不满意”：填写原因并确认提交后，浮窗立即关闭并继续下一个职位；服务端先保存反馈，再在后台异步进行偏好学习。
   - 点击间隔为随机值，范围可在插件“设置”中配置（默认 4–8 秒）；另有连续 8 个职位后的长休息（20–35 秒）与滚动分步停顿（见 `src/shared/constants.ts` 的 `PACING`）。

扩展“设置”中可修改：

- **服务端地址**：默认 `http://127.0.0.1:3000`。改为非 localhost 地址时会向浏览器申请该地址的访问权限。
- **每个分组扫描页数**：1–10，默认 2（BOSS 推荐列表每页约 15 条；智联约 20 条，部分意向不足一页时显示“没有更多了”会提前结束）。
- **最小点击间隔 / 最大点击间隔（秒）**：0.5–300，默认 4 和 8；每次点击下一个职位前会在该区间内随机等待。
- **启用 Thinking 模式（AI 匹配职位时）**：复选框，默认开启；开启/关闭会随匹配请求发送 `thinking: true/false`，服务端据此在 LLM 请求中传 `{"thinking":{"type":"enabled"|"disabled"}}`。
- **自定义关键词**：最多 5 个（每行一个或用逗号/分号分隔，自动去重，超过 5 个时保存会提示错误）。扫描顺序固定为：先所有求职意向分组，再依次搜索每个关键词；自动跳过空项与重复关键词。

## 服务端接口契约

基础地址默认 `http://127.0.0.1:3000`（`chrome.storage.local` 的 `apiBaseUrl`）。以下为扩展与服务端约定的接口契约（服务端已实现）：

| 接口 | 请求 | 响应 |
| --- | --- | --- |
| `GET /api/resumes/current` | — | `{ "exists": boolean, "status": "READY" \| "NOT_PARSED" \| "PARSING" \| ..., "resumeVersion"?: number }`；仅 `exists === true && status === "READY"` 时启用“开始筛选职位” |
| `POST /api/resumes/parse` | `multipart/form-data`，字段 `file`（PDF / DOCX / TXT / JSON 统一上传） | `{ "exists"?: boolean, "status"?: string, "resumeVersion"?: number }`（上传成功后会再调用 `GET /api/resumes/current` 确认状态） |
| `POST /api/scan-sessions` | `{ "source": "boss" \| "zhaopin" \| "liepin" }` | `{ "sessionId": string, "status"?: string }`，必须包含 `sessionId` |
| `POST /api/jobs/check` | `{ "source": "boss" \| "zhaopin" \| "liepin", "sourceJobIds": string[] }`（BOSS 为卡片链接里的 `encryptJobId`；智联为卡片字段指纹 ID `zp_...`；猎聘为 `lp_<jobId>`） | `{ "processed": string[] }`（也兼容直接返回数组）；已处理的职位跳过不点击 |
| `POST /api/scan-sessions/:sessionId/match` | `{ "job": { "source": "boss" \| "zhaopin" \| "liepin", "sourceJobId", "url", "title", "company", "salary", "city", "district", "experience", "education", "description", "requirements": null, "rawContent" }, "thinking": boolean }`（`thinking` 来自插件设置） | `{ "evaluationId"?: string, "skipped"?: boolean, "matchLevel"?: "HIGH"\|"MEDIUM"\|"LOW", "matchScore"?: number, "shouldNotify"?: boolean, "confidence"?: string, "summary"?: string, "advantages"?: [{ "requirement", "resumeEvidence", "analysis" }], "concerns"?: [{ "item", "analysis" }], "careerTransition"?: { "possible", "analysis" }, "recommendation"?: string }`；`skipped: true` 时视为已处理跳过；`shouldNotify: true` 时必须返回 `evaluationId` |
| `POST /api/match-evaluations/:evaluationId/feedback` | `{ "satisfied": boolean, "reasons": string[], "note"?: string, "preferenceStrength"?: "hard" \| "soft" }` | `{ "ok": true, "evaluationId": string }`；不满意时额外返回 `preferenceLearning: "queued"`（仅表示已落库并转入后台异步偏好学习）。反馈失败（非 2xx）时弹窗会保留并允许重试 |
| `POST /api/match-evaluations/:evaluationId/greeting` | `{}`（无必填请求体） | `{ "greeting": string, "cached": boolean }`，根据该匹配记录对应的简历版本 + 职位 + 匹配参考生成 80–130 字打招呼文本；同一评估记录首次生成后缓存到数据库，后续直接返回 `cached: true` |
| `POST /api/scan-sessions/:sessionId/stop` | `{ "reason"?: string }`（`completed` / `user_stopped` / `error` / `start_failed`） | 任意成功响应；用于告知服务端扫描结束 |

`reasons` 的不满意原因取值为 `src/shared/constants.ts` 中的中文文案：薪资不符合预期、地点/通勤不合适、加班多/工作压力大、外包/驻场/出差、行业或业务方向不喜欢、岗位内容不感兴趣、技能/经验不匹配、公司/规模/稳定性不满意、其他。

所有服务端请求都由 background service worker 发出，统一处理后端超时与错误信息（简历解析最长 180s、职位匹配最长 180s、反馈最长 120s、打招呼文本生成最长 120s）。

## 目录结构

```
app/extension/
├── manifest.json              # 源文件在 public/manifest.json（构建后复制到 dist/）
├── popup.html                 # 扩展首页（两个按钮 + 进度 + 设置）
├── offscreen.html             # 提示音 offscreen document
├── public/manifest.json
├── vite.config.ts             # 构建 popup / offscreen / background
├── vite.content.config.ts     # 单独构建 IIFE 内容脚本
└── src/
    ├── shared/                # 类型、常量、消息封装、URL 识别、通用工具
    ├── background/            # service worker：API 客户端 + 消息路由 + 提示音管理
    ├── offscreen/             # 提示音循环播放（高匹配 sound1.mp3 / 完成与出错 xm4221.mp3）
    ├── popup/                 # 首页逻辑与样式
    ├── content/               # 内容脚本入口 + Shadow DOM 高匹配悬浮小窗
    └── adapters/
        ├── adapter.interface.ts
        ├── boss/
        │   ├── boss.adapter.ts    # 分组切换、滚动加载、拟人点击、详情等待
        │   ├── boss.parser.ts     # 右侧详情 DOM 提取与字段解析
        │   └── boss.scanner.ts    # 扫描流程编排（扫描/暂停/反馈/恢复/停止，通用）
        ├── zhaopin/
        │   ├── zhaopin.adapter.ts # 智联求职意向切换、滚动加载、卡片点击、详情等待
        │   └── zhaopin.parser.ts  # 智联 DOM 提取、字段解析与职位指纹 ID
        └── liepin/
            ├── liepin.adapter.ts  # 猎聘求职期望切换、内嵌列表滚动加载、关键词搜索、卡片点击、详情等待
            └── liepin.parser.ts   # 猎聘 DOM 提取、字段解析（职位编号来自卡片 data-tlg-scm）
```

以后接入其他招聘网站：新增 `src/adapters/<site>/` 实现 `JobSourceAdapter`，在内容脚本中按 URL 选择适配器即可；扫描流程与 AI 匹配逻辑无需重写。

## 说明与已知边界

- **DOM 提取（BOSS直聘）**：`boss.parser.ts` 中的选择器基于 BOSS直聘 推荐页当前结构（`.c-expect-select a.expect-item`、`.rec-job-list .job-card-wrap`、`a.job-name`、`.job-salary`、`.job-info`、`.job-detail-container`、`.job-sec-text`、`.job-address` 等），并带有若干兜底。BOSS 页面改版时只需调整 `BOSS_SELECTORS` 和提取函数。
- **DOM 提取（智联招聘）**：`zhaopin.parser.ts` 基于智联推荐页结构（`.intention-tabs__item` 求职意向分组、`.job-list-panel .job-card` 职位卡片、`.job-detail-modules` 右侧详情、`.job-detail-summary__title-text`/`__salary`/`__tag`、`.job-description__content`、`a[href*="/jobdetail/"]` 等）。智联卡片 DOM 本身不带职位编号/详情链接，因此用卡片字段（标题/公司/薪资/地点/标签）计算稳定指纹 `zp_<hash>` 作为 `sourceJobId` 用于去重与点击定位；真实职位链接从右侧详情中的 `/jobdetail/xxx.htm` 提取。列表滚动到底时自动加载下一页（每页约 20 条），出现“没有更多了”时提前停止加载。搜索视图（`pageMode=search`）复用同一套卡片/详情选择器（部分搜索结果卡片标题在 DOM 中为空，此时标题在点击后从右侧详情提取，指纹由其余卡片字段计算），且搜索视图无滚动加载/分页，只扫描第一页约 20 条。
- **DOM 提取（猎聘）**：`liepin.parser.ts` 基于猎聘职位页结构（`.expect-row .expect-item` 求职期望标签、`.job-list-box .job-list-item` 卡片、`.job-card-pc-container` 点击容器、`.search-job-card-name-text`/`__salary`/`__tag`/`__comp-name`/`__location`、右侧 `#search-job-detail` 详情、`[data-testid="detail-ready"]` 等）。职位编号从卡片的 `data-tlg-scm`（`cid=1_<jobId>`）提取，`sourceJobId = lp_<jobId>`；列表是内部滚动容器 `.job-list-box`，滚动到底会追加下一页（每页约 40 条）；点击动作需落在卡片内层 `.job-card-pc-container` 上。右侧详情通过 `data-job-id` 与 `data-status="ready"` 判断加载完成；详情里的部分类名是 CSS Modules 哈希，已避免依赖这些哈希类名，改用结构/文本（标题 `h2`、`h3` 职位描述等）提取。
- **关键词搜索**：`JobSourceAdapter.searchKeyword` 在页面搜索框输入关键词（原生 setter + `input/change` 事件）并拟人点击搜索按钮，等待 URL 出现对应 `query`（BOSS）、`pageMode=search&kw`（智联）或 `key`（猎聘）且卡片列表更新稳定；三个站点的搜索都是页内路由切换，内容脚本与扫描流程不会中断。
- **点击方式**：内容脚本通过派发 `pointer*/mouse*` 合成事件、调用 `window.scrollBy` 分步滚动来模拟点击/滑动（非平滑动画，避免后台标签页或系统“减少动态效果”下滚动失效），不直接调用 BOSS 的 `wapi` 接口，也不会修改页面脚本或绕过验证码。由于浏览器限制，扩展内容脚本无法生成 `isTrusted` 的真实输入事件；若 BOSS 后续拒绝合成事件，需要另行评估。
- **安全验证 / 风控**：扫描过程持续检测验证码/安全验证/频繁操作等页面状态，一旦出现立即停止扫描并在 popup 显示原因。
- **扫描中页面刷新或关闭**：内容脚本状态会丢失，popup 会提示“筛选已中断”；当前版本不会自动从服务端恢复扫描进度。
- **提醒浮窗**：不使用全屏遮罩，只在右下角占据约 344px 宽的小窗区域；可拖动到任意位置并折叠，页面其余区域可正常操作查看 JD/公司地址。只展示职位标题、「需要留意」（`concerns`）与反馈表单，不展示 AI 分析总结、匹配依据、职业转型评估和 AI 建议。
- **提示音**：高匹配提醒音频位于 `public/sounds/sound1.mp3`（构建后复制到 `dist/sounds/sound1.mp3`），由 `offscreen` 文档循环播放；检测到页面上的真实用户操作（`pointermove/mousedown/touchstart/keydown/wheel/scroll`，仅 `isTrusted` 事件）或用户与浮窗交互、提交反馈、停止扫描后停止播放。任务完成/出错提醒音频位于 `public/sounds/xm4221.mp3`，同样循环播放并在 15 秒后自动停止。若浏览器禁止 offscreen 音频，浮窗与扫描流程仍然正常。
- **去重**：扫描前按分组批量调用 `POST /api/jobs/check`，同时本地 `clickedIds` 也在本次扫描内去重；`match` 返回 `skipped: true` 时同样跳过。最终去重以服务端数据库唯一约束为准。
- **分组顺序**：先切换并扫描非当前激活的求职意向标签，最后扫描当前激活标签，尽量减少对页面最终状态的影响；求职意向全部完成后依次搜索自定义关键词，扫描完成后页面停留在最后一个关键词的搜索结果页（点击任一求职意向标签即可返回推荐页）。
