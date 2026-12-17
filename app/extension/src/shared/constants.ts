export const DEFAULT_API_BASE_URL = "http://127.0.0.1:3000";
export const DEFAULT_PAGES_PER_GROUP = 2;
export const MIN_PAGES_PER_GROUP = 1;
export const MAX_PAGES_PER_GROUP = 10;
export const MAX_RESUME_FILE_BYTES = 20 * 1024 * 1024;

export const DEFAULT_CLICK_MIN_DELAY_SECONDS = 4;
export const DEFAULT_CLICK_MAX_DELAY_SECONDS = 8;
export const MIN_CLICK_DELAY_SECONDS = 0.5;
export const MAX_CLICK_DELAY_SECONDS = 300;
export const DEFAULT_THINKING_ENABLED = true;
/** 一轮筛选任务完成或出错后提示音最长播放时间（毫秒） */
export const COMPLETION_SIREN_MAX_MS = 15_000;
/** 自定义关键词最多配置数量（在求职意向分组之后依次搜索） */
export const MAX_KEYWORDS = 5;

export const STORAGE_KEYS = {
  apiBaseUrl: "apiBaseUrl",
  pagesPerGroup: "pagesPerGroup",
  clickMinSeconds: "clickMinSeconds",
  clickMaxSeconds: "clickMaxSeconds",
  thinkingEnabled: "thinkingEnabled",
  keywords: "keywords",
  dialogPosition: "dialogPosition",
} as const;

export const BOSS_RECOMMEND_PATH = "/web/geek/jobs";

/** 不满意原因选项（提交给服务端作为学习数据） */
export const DISSATISFACTION_REASONS = [
  "薪资不符合预期",
  "地点/通勤不合适",
  "加班多/工作压力大",
  "外包/驻场/出差",
  "行业或业务方向不喜欢",
  "岗位内容不感兴趣",
  "技能/经验不匹配",
  "公司/规模/稳定性不满意",
  "其他",
] as const;

/** 拟人节奏参数（点击间隔由插件设置提供 clickMinDelayMs / clickMaxDelayMs） */
export const PACING = {
  longPauseEvery: 8,
  longPauseMinMs: 20000,
  longPauseMaxMs: 35000,

  scrollMinPx: 420,
  scrollMaxPx: 640,
  scrollMaxSteps: 14,
  scrollStepMinWaitMs: 900,
  scrollStepMaxWaitMs: 1700,

  groupSwitchMaxWaitMs: 12000,
  detailMaxWaitMs: 15000,
  feedbackResumeDelayMinMs: 1200,
  feedbackResumeDelayMaxMs: 2500,
} as const;
