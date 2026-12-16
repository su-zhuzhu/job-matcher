import type { RawJob } from "../shared/types";

export interface JobGroup {
  id: string;
  name: string;
  active: boolean;
}

export interface JobCard {
  sourceJobId: string;
  title: string;
  url: string;
}

/**
 * 招聘网站适配器接口。
 * 不同网站分别实现该接口；扫描流程（BossScanner）只依赖此接口与统一职位结构。
 */
export interface JobSourceAdapter {
  readonly source: string;
  /** 站点中文名，用于状态与错误提示，例如 "BOSS直聘" / "智联招聘" */
  readonly siteName: string;

  /** 当前页面是否为该网站受支持的页面 */
  isSupportedPage(): boolean;

  /** 若页面出现安全验证 / 风控 / 跳转登录，返回原因；否则返回 null */
  getBlockedReason(): string | null;

  /** 获取求职分组（BOSS：顶部求职意向标签） */
  getGroups(): JobGroup[];

  getActiveGroupId(): string | null;

  /** 点击切换到指定求职分组，并等待列表更新 */
  activateGroup(group: JobGroup, signal?: AbortSignal): Promise<void>;

  /** 通过站点搜索框按关键词搜索，并等待列表更新为搜索结果 */
  searchKeyword(keyword: string, signal?: AbortSignal): Promise<void>;

  /** 在当前分组内向下滚动加载更多页，返回实际已加载的页数 */
  loadPages(
    totalPages: number,
    signal?: AbortSignal,
    onProgress?: (loadedPages: number, cardCount: number) => void,
  ): Promise<number>;

  /** 读取当前列表中的所有职位卡片 */
  getCards(): JobCard[];

  /** 当前右侧详情面板的签名（用于判断点击后详情是否刷新） */
  getDetailSignature(): string | null;

  /** 模拟点击某个职位卡片（触发右侧详情加载） */
  clickCard(sourceJobId: string, signal?: AbortSignal): Promise<void>;

  /** 等待右侧详情更新为指定职位的详情 */
  waitForDetail(
    sourceJobId: string,
    previousSignature: string | null,
    signal?: AbortSignal,
  ): Promise<void>;

  /** 从当前右侧详情 DOM 提取统一职位结构 */
  extractJob(card: JobCard): RawJob;

  /** 回到页面顶部 */
  scrollToTop(signal?: AbortSignal): Promise<void>;
}
