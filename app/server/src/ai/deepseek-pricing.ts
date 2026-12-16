/**
 * DeepSeek Flash 官方峰谷定价（单位：人民币元 / 百万 tokens）。
 * 官方规则（https://api-docs.deepseek.com/zh-cn/quick_start/pricing）：
 * - 高峰时段：北京时间周一至周五（不含中国法定节假日）09:00-12:00、14:00-18:00；
 * - 空闲时段：其余时段，包括周末及中国法定节假日全天；
 * - 空闲时段价格为高峰时段价格的一半。
 */
export type DeepSeekPriceTier = "peak" | "offPeak";

export interface DeepSeekPricing {
  cacheHit: number;
  cacheMiss: number;
  output: number;
}

export const DEEPSEEK_FLASH_PRICING: Record<DeepSeekPriceTier, DeepSeekPricing> = {
  peak: {
    cacheHit: 0.04,
    cacheMiss: 2,
    output: 8,
  },
  offPeak: {
    cacheHit: 0.02,
    cacheMiss: 1,
    output: 4,
  },
};

/**
 * 中国法定节假日（国务院办公厅公布的放假日期范围，含首尾日期，YYYY-MM-DD）。
 * 每年年底国务院公布下一年安排后，请在此追加；周末本身已按空闲时段计费。
 * 来源：国办发明电〔2025〕7号（2026年）、国办发明电〔2026〕10号（2027年）。
 */
export const CHINA_STATUTORY_HOLIDAY_RANGES: ReadonlyArray<
  readonly [string, string]
> = [
  // 2026 年
  ["2026-01-01", "2026-01-03"], // 元旦
  ["2026-02-15", "2026-02-23"], // 春节
  ["2026-04-04", "2026-04-06"], // 清明节
  ["2026-05-01", "2026-05-05"], // 劳动节
  ["2026-06-19", "2026-06-21"], // 端午节
  ["2026-09-25", "2026-09-27"], // 中秋节
  ["2026-10-01", "2026-10-07"], // 国庆节
  // 2027 年
  ["2027-01-01", "2027-01-03"], // 元旦
  ["2027-02-05", "2027-02-13"], // 春节
  ["2027-04-03", "2027-04-05"], // 清明节
  ["2027-05-01", "2027-05-05"], // 劳动节
  ["2027-06-09", "2027-06-09"], // 端午节
  ["2027-09-15", "2027-09-15"], // 中秋节
  ["2027-10-01", "2027-10-07"], // 国庆节
];

export interface DeepSeekUsageForCost {
  prompt_tokens?: number;
  completion_tokens?: number;
  prompt_cache_hit_tokens?: number;
  prompt_cache_miss_tokens?: number;
}

/** 区分缓存命中 / 未命中的费用计算（返回元） */
export function calculateCost(
  usage: DeepSeekUsageForCost,
  pricing: DeepSeekPricing,
): number {
  const {
    prompt_cache_hit_tokens = 0,
    prompt_cache_miss_tokens = 0,
    completion_tokens = 0,
  } = usage;
  return (
    (prompt_cache_hit_tokens * pricing.cacheHit +
      prompt_cache_miss_tokens * pricing.cacheMiss +
      completion_tokens * pricing.output) /
    1_000_000
  );
}

interface BeijingTimeParts {
  dateKey: string; // YYYY-MM-DD
  weekday: number; // 0=周日, 1=周一 ... 6=周六
  minutesOfDay: number;
}

/** 按北京时间（UTC+8，无夏令时）拆分请求实际发生时刻，不依赖服务器本地时区 */
export function getBeijingTimeParts(date: Date): BeijingTimeParts {
  const bj = new Date(date.getTime() + 8 * 60 * 60 * 1000);
  const year = bj.getUTCFullYear();
  const month = String(bj.getUTCMonth() + 1).padStart(2, "0");
  const day = String(bj.getUTCDate()).padStart(2, "0");
  return {
    dateKey: `${year}-${month}-${day}`,
    weekday: bj.getUTCDay(),
    minutesOfDay: bj.getUTCHours() * 60 + bj.getUTCMinutes(),
  };
}

export function isChinaStatutoryHoliday(dateKey: string): boolean {
  return CHINA_STATUTORY_HOLIDAY_RANGES.some(
    ([start, end]) => dateKey >= start && dateKey <= end,
  );
}

/** 根据请求实际发生时刻的北京时间、星期与法定节假日判断高峰/空闲时段 */
export function getDeepSeekPriceTier(requestTime: Date): DeepSeekPriceTier {
  const { dateKey, weekday, minutesOfDay } = getBeijingTimeParts(requestTime);
  if (weekday === 0 || weekday === 6) return "offPeak";
  if (isChinaStatutoryHoliday(dateKey)) return "offPeak";
  const morningPeak = minutesOfDay >= 9 * 60 && minutesOfDay < 12 * 60;
  const afternoonPeak = minutesOfDay >= 14 * 60 && minutesOfDay < 18 * 60;
  return morningPeak || afternoonPeak ? "peak" : "offPeak";
}

export function getDeepSeekPricingForTime(requestTime: Date): {
  tier: DeepSeekPriceTier;
  pricing: DeepSeekPricing;
} {
  const tier = getDeepSeekPriceTier(requestTime);
  return { tier, pricing: DEEPSEEK_FLASH_PRICING[tier] };
}

export function priceTierLabel(tier: DeepSeekPriceTier): string {
  return tier === "peak" ? "高峰" : "空闲";
}
