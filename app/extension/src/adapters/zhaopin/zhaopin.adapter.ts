import { isSupportedZhaopinJobsUrl } from "../../shared/boss";
import { PACING } from "../../shared/constants";
import type { RawJob } from "../../shared/types";
import {
  cleanMultiline,
  cleanText,
  randInt,
  randRange,
  sleep,
  throwIfAborted,
} from "../../shared/utils";
import type { JobCard, JobGroup, JobSourceAdapter } from "../adapter.interface";
import {
  ZHAOPIN_SELECTORS,
  extractZhaopinDetailTitle,
  extractZhaopinJobFromDom,
  findZhaopinCardElementById,
  findZhaopinDetailRoot,
  getZhaopinCardElements,
  getZhaopinDetailSignature,
  isVisibleElement,
  parseZhaopinCard,
  zhaopinTitlesMatch,
} from "./zhaopin.parser";

interface ZhaopinTabEntry {
  id: string;
  name: string;
  active: boolean;
  el: HTMLElement;
}

/**
 * 智联招聘「推荐」页适配器（https://www.zhaopin.com/jobs/?pageMode=recommend...）。
 * 负责：求职意向标签切换、列表滚动加载、卡片点击、右侧详情 DOM 提取。
 *
 * 说明：智联职位卡片 DOM 中没有职位链接/职位编号，因此使用卡片字段
 * （标题/公司/薪资/地点/标签）计算稳定指纹作为 sourceJobId；真实职位链接从右侧详情提取。
 */
export class ZhaopinAdapter implements JobSourceAdapter {
  readonly source = "zhaopin";
  readonly siteName = "智联招聘";

  isSupportedPage(): boolean {
    return isSupportedZhaopinJobsUrl(location.href);
  }

  getBlockedReason(): string | null {
    const url = location.href;
    if (
      /passport\.zhaopin|\/login|verify|captcha|security-check|safe-check/i.test(
        url,
      )
    ) {
      return `页面跳转到 ${url}`;
    }
    const text = (document.body?.innerText || "").slice(0, 5000);
    const m = text.match(
      /(请完成安全验证|滑动验证|拖动滑块|人机验证|安全验证|验证码|操作过于频繁|操作频繁|访问异常|账号异常|系统检测到|访问过于频繁)/,
    );
    if (m) return `页面出现“${m[1]}”`;
    return null;
  }

  private getTabEntries(): ZhaopinTabEntry[] {
    return Array.from(
      document.querySelectorAll<HTMLElement>(ZHAOPIN_SELECTORS.tab),
    )
      .filter(isVisibleElement)
      .map((el, index) => {
        const textEl = el.querySelector<HTMLElement>(ZHAOPIN_SELECTORS.tabText);
        const name =
          cleanText(textEl?.textContent || textEl?.innerText || "") ||
          cleanText(el.innerText || el.textContent || "") ||
          `意向 ${index + 1}`;
        return {
          id: `zhaopin-group-${index}`,
          name,
          active: el.classList.contains(ZHAOPIN_SELECTORS.activeTabClass),
          el,
        };
      });
  }

  getGroups(): JobGroup[] {
    return this.getTabEntries().map(({ id, name, active }) => ({
      id,
      name,
      active,
    }));
  }

  getActiveGroupId(): string | null {
    const active = this.getTabEntries().find((entry) => entry.active);
    return active ? active.id : null;
  }

  private cardsSignature(): string {
    return this.getCards()
      .map((card) => card.sourceJobId)
      .join(",");
  }

  /** 当前是否处于关键词搜索结果视图（?pageMode=search&kw=...） */
  private isSearchMode(): boolean {
    try {
      const mode = (new URL(location.href).searchParams.get("pageMode") || "")
        .toLowerCase();
      return mode === "search";
    } catch {
      return false;
    }
  }

  private findVisibleElement<T extends HTMLElement>(selector: string): T | null {
    const nodes = Array.from(document.querySelectorAll<T>(selector));
    return nodes.find((el) => isVisibleElement(el)) || null;
  }

  /** 等待职位卡片列表稳定（签名在 stableMs 内不再变化），最多等待 timeoutMs */
  private async waitCardsStable(
    signal?: AbortSignal,
    stableMs = 450,
    timeoutMs = 4000,
  ): Promise<void> {
    const start = Date.now();
    let lastSig = this.cardsSignature();
    let stableSince = Date.now();
    while (Date.now() - start < timeoutMs) {
      throwIfAborted(signal);
      const blocked = this.getBlockedReason();
      if (blocked) throw new Error(`页面受限：${blocked}`);
      await sleep(150, signal);
      const sig = this.cardsSignature();
      if (sig !== lastSig || sig.length === 0) {
        lastSig = sig;
        stableSince = Date.now();
      } else if (Date.now() - stableSince >= stableMs) {
        return;
      }
    }
  }

  private hasNoMore(): boolean {
    const left = document.querySelector<HTMLElement>(".job-split-layout__left");
    if (!left) return false;
    return (left.innerText || "").includes("没有更多了");
  }

  private async waitCardsSettled(
    signal?: AbortSignal,
    timeoutMs = 3000,
  ): Promise<void> {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      throwIfAborted(signal);
      const els = getZhaopinCardElements();
      if (els.length > 0 && els.every((el) => parseZhaopinCard(el) !== null)) {
        return;
      }
      await sleep(200, signal);
    }
  }

  private dispatchWiggleMouse(): void {
    const x = randInt(60, Math.max(80, window.innerWidth - 80));
    const y = randInt(120, Math.max(140, window.innerHeight - 120));
    const target = document.elementFromPoint(x, y) || document.body;
    if (!target) return;
    target.dispatchEvent(
      new MouseEvent("mousemove", {
        bubbles: true,
        clientX: x,
        clientY: y,
        view: window,
      }),
    );
  }

  private async humanClickElement(
    target: HTMLElement,
    signal?: AbortSignal,
  ): Promise<void> {
    const rect = target.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      throw new Error("点击目标不可见");
    }
    const x = Math.round(rect.left + rect.width * randRange(0.4, 0.6));
    const y = Math.round(rect.top + rect.height * randRange(0.4, 0.6));

    const mouseInit: MouseEventInit = {
      bubbles: true,
      cancelable: true,
      view: window,
      clientX: x,
      clientY: y,
      button: 0,
    };
    const pointerInit: PointerEventInit = {
      ...mouseInit,
      pointerId: 1,
      pointerType: "mouse",
      isPrimary: true,
    };
    const fireMouse = (type: string, extra: MouseEventInit = {}) => {
      target.dispatchEvent(new MouseEvent(type, { ...mouseInit, ...extra }));
    };
    const firePointer = (type: string, extra: PointerEventInit = {}) => {
      if (typeof PointerEvent !== "function") return;
      target.dispatchEvent(new PointerEvent(type, { ...pointerInit, ...extra }));
    };

    for (let i = 0; i < 2; i++) {
      throwIfAborted(signal);
      const px = x + randInt(-18, 18);
      const py = y + randInt(-8, 8);
      const under = document.elementFromPoint(px, py) || document.body || target;
      under.dispatchEvent(
        new MouseEvent("mousemove", {
          bubbles: true,
          clientX: px,
          clientY: py,
          view: window,
        }),
      );
      await sleep(randInt(60, 140), signal);
    }

    throwIfAborted(signal);
    firePointer("pointerover");
    fireMouse("mouseover");
    firePointer("pointermove");
    fireMouse("mousemove");
    await sleep(randInt(40, 90), signal);

    throwIfAborted(signal);
    firePointer("pointerdown", { buttons: 1 });
    fireMouse("mousedown", { buttons: 1 });
    await sleep(randInt(50, 110), signal);

    throwIfAborted(signal);
    firePointer("pointerup");
    fireMouse("mouseup");
    fireMouse("click", { detail: 1 });
  }

  async scrollToTop(signal?: AbortSignal): Promise<void> {
    for (let k = 0; k < 12; k++) {
      throwIfAborted(signal);
      const y = window.scrollY || document.documentElement.scrollTop || 0;
      if (y <= 40) break;
      this.dispatchWiggleMouse();
      window.scrollBy({ top: -randInt(500, 800), behavior: "auto" });
      await sleep(randInt(300, 600), signal);
    }
    await sleep(randInt(300, 500), signal);
  }

  async activateGroup(group: JobGroup, signal?: AbortSignal): Promise<void> {
    throwIfAborted(signal);
    const blocked = this.getBlockedReason();
    if (blocked) throw new Error(`页面受限：${blocked}`);

    const beforeActive = this.getActiveGroupId();
    const beforeSig = this.cardsSignature();
    await this.scrollToTop(signal);

    const entries = this.getTabEntries();
    const indexFromId = Number(group.id.replace("zhaopin-group-", ""));
    const entry =
      entries.find((e) => e.id === group.id && e.name === group.name) ||
      entries.find((e) => e.name === group.name) ||
      entries[Number.isFinite(indexFromId) ? indexFromId : -1];
    if (!entry) {
      throw new Error(`找不到求职意向标签：${group.name}`);
    }

    const el = entry.el;
    el.scrollIntoView({ block: "center" });
    await sleep(randInt(250, 450), signal);
    const r = el.getBoundingClientRect();
    if (r.top < 0 || r.bottom > window.innerHeight) {
      el.scrollIntoView({ block: "center" });
      await sleep(randInt(300, 500), signal);
    }

    const clickAt = Date.now();
    await this.humanClickElement(el, signal);

    const wasDifferentGroup = beforeActive !== group.id;
    const t0 = Date.now();
    while (Date.now() - t0 < 15000) {
      throwIfAborted(signal);
      const blockedNow = this.getBlockedReason();
      if (blockedNow) throw new Error(`页面受限：${blockedNow}`);

      const activeId = this.getActiveGroupId();
      const sig = this.cardsSignature();
      if (activeId === group.id && sig.length > 0) {
        const listChanged = wasDifferentGroup && sig !== beforeSig;
        const settled = Date.now() - clickAt > 2500;
        if (listChanged || settled) {
          await this.waitCardsSettled(signal, 3000);
          await sleep(randInt(400, 800), signal);
          return;
        }
      }
      await sleep(200, signal);
    }
    throw new Error(`切换到求职意向「${group.name}」超时，列表未更新`);
  }

  async searchKeyword(keyword: string, signal?: AbortSignal): Promise<void> {
    throwIfAborted(signal);
    const blocked = this.getBlockedReason();
    if (blocked) throw new Error(`页面受限：${blocked}`);

    const normalized = keyword.replace(/\s+/g, " ").trim();
    if (!normalized) throw new Error("关键词不能为空");

    const input = this.findVisibleElement<HTMLInputElement>(
      ZHAOPIN_SELECTORS.searchInput,
    );
    const button = this.findVisibleElement<HTMLElement>(
      ZHAOPIN_SELECTORS.searchButton,
    );
    if (!input) throw new Error("找不到智联招聘搜索框");
    if (!button) throw new Error("找不到智联招聘搜索按钮");

    const beforeSig = this.cardsSignature();
    await this.scrollToTop(signal);

    // 通过原生 setter 赋值并派发 input/change 事件，确保 Vue 绑定能感知输入
    input.focus();
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    if (setter) setter.call(input, normalized);
    else input.value = normalized;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await sleep(randInt(200, 450), signal);
    throwIfAborted(signal);

    const clickAt = Date.now();
    await this.humanClickElement(button, signal);

    const want = normalized.toLowerCase();
    const t0 = Date.now();
    while (Date.now() - t0 < 15000) {
      throwIfAborted(signal);
      const blockedNow = this.getBlockedReason();
      if (blockedNow) throw new Error(`页面受限：${blockedNow}`);

      const params = new URLSearchParams(location.search);
      const mode = (params.get("pageMode") || "").toLowerCase();
      const kw = (params.get("kw") || "")
        .replace(/\s+/g, " ")
        .trim()
        .toLowerCase();
      const sig = this.cardsSignature();
      if (mode === "search" && kw === want && sig.length > 0) {
        const listChanged = sig !== beforeSig;
        const settled = Date.now() - clickAt > 2500;
        if (listChanged || settled) {
          await this.waitCardsSettled(signal, 3000);
          await this.waitCardsStable(signal);
          await sleep(randInt(400, 800), signal);
          return;
        }
      }
      await sleep(200, signal);
    }
    throw new Error(`搜索关键词「${normalized}」超时，职位列表未更新`);
  }

  async loadPages(
    totalPages: number,
    signal?: AbortSignal,
    onProgress?: (loadedPages: number, cardCount: number) => void,
  ): Promise<number> {
    // 智联搜索结果页一次展示约 20 条且没有滚动加载/分页，只扫描当前页
    if (this.isSearchMode()) {
      const count = this.getCards().length;
      onProgress?.(1, count);
      return 1;
    }
    const target = Math.max(1, Math.min(50, Math.floor(totalPages) || 1));
    let loadedPages = 1;
    let beforeCount = this.getCards().length;
    onProgress?.(loadedPages, beforeCount);

    for (let page = 2; page <= target; page++) {
      throwIfAborted(signal);
      if (this.hasNoMore()) break;
      const before = this.getCards().length;
      let success = false;
      for (let step = 1; step <= PACING.scrollMaxSteps; step++) {
        throwIfAborted(signal);
        const blocked = this.getBlockedReason();
        if (blocked) throw new Error(`页面受限：${blocked}`);

        this.dispatchWiggleMouse();
        window.scrollBy({
          top: randInt(PACING.scrollMinPx, PACING.scrollMaxPx),
          behavior: "auto",
        });
        await sleep(
          randInt(PACING.scrollStepMinWaitMs, PACING.scrollStepMaxWaitMs),
          signal,
        );

        const nowCount = this.getCards().length;
        if (nowCount > before) {
          success = true;
          loadedPages = page;
          await this.waitCardsSettled(signal, 3000);
          beforeCount = this.getCards().length;
          break;
        }
        if (this.hasNoMore()) break;
      }
      if (!success) break;
      onProgress?.(loadedPages, beforeCount);
      await sleep(randInt(500, 1000), signal);
    }
    return loadedPages;
  }

  getCards(): JobCard[] {
    const cards: JobCard[] = [];
    const counts = new Map<string, number>();
    const seen = new Set<string>();
    for (const el of getZhaopinCardElements()) {
      const info = parseZhaopinCard(el);
      if (!info) continue;
      const count = (counts.get(info.fingerprint) || 0) + 1;
      counts.set(info.fingerprint, count);
      const sourceJobId =
        count === 1 ? info.fingerprint : `${info.fingerprint}-${count}`;
      if (seen.has(sourceJobId)) continue;
      seen.add(sourceJobId);
      cards.push({
        sourceJobId,
        title: info.title,
        url: "",
      });
    }
    return cards;
  }

  getDetailSignature(): string | null {
    return getZhaopinDetailSignature();
  }

  async clickCard(sourceJobId: string, signal?: AbortSignal): Promise<void> {
    throwIfAborted(signal);
    const blocked = this.getBlockedReason();
    if (blocked) throw new Error(`页面受限：${blocked}`);

    const cardEl = findZhaopinCardElementById(sourceJobId);
    if (!cardEl) throw new Error("页面找不到该职位卡片");

    cardEl.scrollIntoView({ block: "center" });
    await sleep(randInt(500, 850), signal);
    throwIfAborted(signal);

    let target: HTMLElement =
      cardEl.querySelector<HTMLElement>(ZHAOPIN_SELECTORS.cardSalary) ||
      cardEl.querySelector<HTMLElement>(".job-card__skill-tags") ||
      cardEl;
    if (target.closest("a[href]")) {
      target = cardEl;
    }

    let rect = target.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      target = cardEl;
      rect = target.getBoundingClientRect();
    }
    if (rect.top < 60 || rect.bottom > window.innerHeight - 10) {
      target.scrollIntoView({ block: "center" });
      await sleep(randInt(450, 750), signal);
      throwIfAborted(signal);
      rect = target.getBoundingClientRect();
    }
    if (rect.width <= 0 || rect.height <= 0) {
      throw new Error("职位卡片不可见，无法点击");
    }

    await this.humanClickElement(target, signal);
  }

  async waitForDetail(
    sourceJobId: string,
    previousSignature: string | null,
    signal?: AbortSignal,
  ): Promise<void> {
    const card = this.getCards().find((c) => c.sourceJobId === sourceJobId);
    const expectedTitle = card?.title || "";
    const start = Date.now();
    let sameSignatureSince = 0;

    while (Date.now() - start < PACING.detailMaxWaitMs) {
      throwIfAborted(signal);
      const blocked = this.getBlockedReason();
      if (blocked) throw new Error(`页面受限：${blocked}`);

      const root = findZhaopinDetailRoot();
      if (root) {
        const title = extractZhaopinDetailTitle(root);
        const text = cleanMultiline(root.innerText || "");
        const sig = getZhaopinDetailSignature();

        if (text.length > 0 && sig && zhaopinTitlesMatch(title, expectedTitle)) {
          if (previousSignature === null || sig !== previousSignature) {
            await sleep(randInt(250, 450), signal);
            return;
          }
          const cardEl = findZhaopinCardElementById(sourceJobId);
          const active =
            !!cardEl && cardEl.classList.contains(ZHAOPIN_SELECTORS.activeCardClass);
          if (active) {
            if (!sameSignatureSince) sameSignatureSince = Date.now();
            if (Date.now() - sameSignatureSince > 2000) return;
          }
        }
      }
      await sleep(250, signal);
    }
    throw new Error(
      `等待职位详情加载超时${expectedTitle ? `：${expectedTitle}` : ""}`,
    );
  }

  extractJob(card: JobCard): RawJob {
    return extractZhaopinJobFromDom(card);
  }
}
