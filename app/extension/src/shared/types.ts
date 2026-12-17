/** 扩展与服务端共享的类型定义 */

export type ResumeStatusCode = "READY" | "NOT_PARSED" | "PARSING" | "ERROR" | (string & {});

export interface ResumeCurrentResponse {
  exists: boolean;
  status: ResumeStatusCode;
  resumeVersion?: number;
}

export interface ParseResumeResponse {
  exists?: boolean;
  status?: ResumeStatusCode;
  resumeVersion?: number;
  message?: string;
}

export interface CreateScanSessionResponse {
  sessionId: string;
  status?: string;
}

export interface RawJob {
  source: "boss" | (string & {});
  sourceJobId: string;
  url: string;
  title: string;
  company: string;
  salary?: string | null;
  city?: string | null;
  district?: string | null;
  experience?: string | null;
  education?: string | null;
  description: string;
  requirements?: string | null;
  rawContent?: string;
}

export interface MatchAdvantage {
  requirement: string;
  resumeEvidence: string;
  analysis: string;
}

export interface MatchConcern {
  item: string;
  analysis: string;
}

export interface CareerTransition {
  possible: boolean;
  analysis: string;
}

export interface MatchResponse {
  evaluationId?: string;
  skipped?: boolean;
  matchLevel?: string;
  matchScore?: number;
  shouldNotify?: boolean;
  confidence?: string;
  summary?: string;
  /** 兼容服务端使用 analysis 字段描述总结的情况 */
  analysis?: string;
  advantages?: Array<MatchAdvantage | string>;
  concerns?: Array<MatchConcern | string>;
  careerTransition?: CareerTransition;
  recommendation?: string;
  /** 本次匹配实际消耗的 token（服务端返回） */
  usage?: {
    inputTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
  };
  /** 本次匹配预估费用（人民币元，服务端返回） */
  estimatedCost?: number;
}

export interface FeedbackRequest {
  satisfied: boolean;
  reasons: string[];
  note?: string;
  preferenceStrength?: "hard" | "soft";
}

export interface FilteredEvaluationJob {
  id: string;
  source: string;
  sourceJobId: string;
  url: string;
  title: string;
  company: string;
  salary?: string | null;
  city?: string | null;
  district?: string | null;
  experience?: string | null;
  education?: string | null;
  description?: string | null;
  requirements?: string | null;
}

/** 被 AI 自动过滤（MEDIUM / LOW）且尚未复核的职位评估记录 */
export interface FilteredEvaluationItem {
  evaluationId: string;
  matchLevel: string;
  matchScore: number;
  summary: string;
  concerns?: Array<MatchConcern | string>;
  createdAt?: string;
  job: FilteredEvaluationJob;
}

export interface FilteredEvaluationListResponse {
  items: FilteredEvaluationItem[];
}

export interface FeedbackResponse {
  ok?: boolean;
  preferenceLearning?: string;
  [key: string]: unknown;
}

export interface GreetingResponse {
  greeting: string;
  cached?: boolean;
}

export interface StopScanRequest {
  reason?: string;
}

export interface ExtensionSettings {
  apiBaseUrl: string;
  pagesPerGroup: number;
  clickMinSeconds: number;
  clickMaxSeconds: number;
  thinkingEnabled: boolean;
  /** 自定义关键词（最多 5 个），在求职意向分组全部扫描完后依次搜索 */
  keywords: string[];
}

export type ScanPhase = "intentions" | "keywords" | "";

export type ScanStatus =
  | "idle"
  | "scanning"
  | "paused_for_feedback"
  | "completed"
  | "stopped"
  | "error";

export interface ScanState {
  status: ScanStatus;
  sessionId: string | null;
  /** 当前阶段：intentions=求职意向分组，keywords=自定义关键词 */
  phase: ScanPhase;
  groupIndex: number;
  groupCount: number;
  currentGroup: string;
  keywordIndex: number;
  keywordCount: number;
  currentKeyword: string;
  currentJobTitle: string;
  processedCount: number;
  skippedCount: number;
  matchedCount: number;
  /** 本次筛选累计消耗的 token 总数 */
  totalTokens: number;
  /** 本次筛选预估累计费用（人民币元） */
  estimatedCost: number;
  message: string;
  error: string;
  startedAt?: number;
  finishedAt?: number;
}

export function createIdleScanState(): ScanState {
  return {
    status: "idle",
    sessionId: null,
    phase: "",
    groupIndex: 0,
    groupCount: 0,
    currentGroup: "",
    keywordIndex: 0,
    keywordCount: 0,
    currentKeyword: "",
    currentJobTitle: "",
    processedCount: 0,
    skippedCount: 0,
    matchedCount: 0,
    totalTokens: 0,
    estimatedCost: 0,
    message: "",
    error: "",
  };
}
