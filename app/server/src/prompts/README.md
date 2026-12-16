# LLM 提示词目录

所有调用 LLM 的 system prompt 与 user prompt 构造函数统一放在此目录，方便集中核对与修改：

| 文件 | 用途 | System Prompt | Prompt 版本（`src/common/constants.ts`） |
| --- | --- | --- | --- |
| `resume-parser.prompt.ts` | 简历结构化解析 | `RESUME_PARSER_SYSTEM_PROMPT` | `resume-parser-v2` |
| `job-matcher.prompt.ts` | 职位匹配评估 | `JOB_MATCHER_SYSTEM_PROMPT` | `job-matcher-v2` |
| `preference-learner.prompt.ts` | 根据反馈归纳求职偏好 | `PREFERENCE_LEARNER_SYSTEM_PROMPT` | `preference-learner-v2` |
| `greeting.prompt.ts` | 满意反馈的打招呼文本生成 | `GREETING_SYSTEM_PROMPT` | `greeting-generator-v3` |

## V2 提示词要点

- **resume-parser-v2**：输入改为 JSON 字段 `resumeText` 包装（避免 `<resume_content>` 标签逃逸）；补充工作年限计算规则；强调保留个人贡献与成果。
- **job-matcher-v2**：职位输入瘦身（`rawContent` 仅在 `description` 缺失/过短时兜底，描述上限 15000 / 要求上限 6000）；紧凑 JSON；明确 HIGH 80-100 / MEDIUM 55-79 / LOW 0-54 评分标尺、硬性门槛与 `hardConstraints` 否决、`shouldNotify` 严格条件、直接匹配/可迁移/需要学习三类区分、偏好字段消费规则、`recentFeedback` 字段说明。
- **preference-learner-v2**：明确 `feedbackHistory` 为最近最多 100 条全量反馈、`previousPreferences` 仅作基线不重复计数；用户反馈优先于 AI 评价；明确 hard/soft 边界与新旧冲突规则；各数组最多 8 条、`summary` ≤150 字；`workStyle.aspect` 使用标准词表。
- **greeting-generator-v3**：长度 80-130 汉字、2-3 句；突出 1-2 个真实匹配优点，证据不足允许只写 1 个；补充跨行业可迁移能力表达；去掉固定结尾模板句、提供多种自然收尾方向；忽略“未知公司”等占位值；职位描述上限 4000 / 要求 2000。

修改提示词内容后，如希望新生成记录与历史记录区分开，请同步更新 `src/common/constants.ts` 中的 `PROMPT_VERSIONS` 版本号。
