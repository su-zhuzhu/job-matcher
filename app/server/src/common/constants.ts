export const DEFAULT_USER_ID = "default";

export const MAX_RESUME_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_RESUME_TEXT_CHARS = 120_000;

/** 匹配时带给 LLM 的最近反馈条数 */
export const RECENT_FEEDBACK_LIMIT = 20;
/** 偏好学习时使用的历史反馈条数 */
export const PREFERENCE_FEEDBACK_LIMIT = 100;

export const PROMPT_VERSIONS = {
  resumeParser: "resume-parser-v2",
  jobMatcher: "job-matcher-v2",
  preferenceLearner: "preference-learner-v2",
  greetingGenerator: "greeting-generator-v3",
} as const;
