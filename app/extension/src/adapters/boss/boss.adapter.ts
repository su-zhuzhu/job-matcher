import { isSupportedBossJobsUrl } from "../../shared/boss";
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
  BOSS_SELECTORS,
  extractDetailTitle,
  extractJobFromDom,
  findCardElementById,
  findDetailRoot,
  getCardElements,
  getDetailSignature,
  isVisibleElement,
  parseCardElement,
  titlesMatch,
} from "./boss.parser";

interface TabEntry {
  id: string;
  name: string;
  active: boolean;
  el: HTMLAnchorElement;
}

/**
 * BOSS直聘「推荐」页适配器（仅 /web/geek/jobs）。
 * 负责：求职意向分组切换、列表滚动加载、卡片点击、右侧详情 DOM 提取。
 */
export class BossAdapter implements JobSourceAdapter {
  readonly source = "boss";
  readonly siteName = "BOSS直聘";

  isSupportedPage(): boolean {
    return isSupportedBossJobsUrl(location.href);
  }

  getBlockedReason(): string | null {
    const url = location.href;
    if (/\/web\/user|verify|captcha|security-check|safe-check/i.test(url)) {
      return `页面跳转到 ${url}`;
    }
    const text = (document.body?.innerText || "").slice(0, 5000);
    const m = text.match(
      /(请完成安全验证|滑动验证|拖动滑块|人机验证|安全验证|操作过于频繁|操作频繁|访问异常|账号异常|系统检测到)/,
    );
    if (m) return `页面出现“${m[1]}”`;
    return null;
  }

  private getTabEntries(): TabEntry[] {
    return Array.from(document.querySelectorAll<HTMLAnchorElement>(BOSS_SELECTORS.tab))
      .filter(isVisibleElement)
      .map((el, index) => ({
        id: `boss-group-${index}`,
        name: cleanText(el.innerText || el.textContent || "") || `分组 ${index + 1}`,
        active: el.classList.contains("active"),
        el,
      }));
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

  /** 在目标元素上派发一套接近真实鼠标操作的指针/鼠标事件（不使用默认跳转行为） */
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

    // 先把鼠标移动到目标附近，再移动到目标上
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
    const indexFromId = Number(group.id.replace("boss-group-", ""));
    const entry =
      entries.find((e) => e.id === group.id && e.name === group.name) ||
      entries.find((e) => e.name === group.name) ||
      entries[Number.isFinite(indexFromId) ? indexFromId : -1];
    if (!entry) {
      throw new Error(`找不到求职分组标签：${group.name}`);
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
    while (Date.now() - t0 < PACING.groupSwitchMaxWaitMs) {
      throwIfAborted(signal);
      const blockedNow = this.getBlockedReason();
      if (blockedNow) throw new Error(`页面受限：${blockedNow}`);

      const activeId = this.getActiveGroupId();
      const sig = this.cardsSignature();
      if (activeId === group.id && sig.length > 0) {
        const listChanged = wasDifferentGroup && sig !== beforeSig;
        const settled = Date.now() - clickAt > 2000;
        if (listChanged || settled) {
          await sleep(randInt(500, 1000), signal);
          return;
        }
      }
      await sleep(200, signal);
    }
    throw new Error(`切换到求职分组「${group.name}」超时，列表未更新`);
  }

  async searchKeyword(keyword: string, signal?: AbortSignal): Promise<void> {
    throwIfAborted(signal);
    const blocked = this.getBlockedReason();
    if (blocked) throw new Error(`页面受限：${blocked}`);

    const normalized = keyword.replace(/\s+/g, " ").trim();
    if (!normalized) throw new Error("关键词不能为空");

    const input = this.findVisibleElement<HTMLInputElement>(BOSS_SELECTORS.searchInput);
    const button = this.findVisibleElement<HTMLElement>(BOSS_SELECTORS.searchButton);
    if (!input) throw new Error("找不到 BOSS直聘 搜索框");
    if (!button) throw new Error("找不到 BOSS直聘 搜索按钮");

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

      const query = (new URLSearchParams(location.search).get("query") || "")
        .replace(/\s+/g, " ")
        .trim()
        .toLowerCase();
      const sig = this.cardsSignature();
      if (query === want && sig.length > 0) {
        const listChanged = sig !== beforeSig;
        const settled = Date.now() - clickAt > 2500;
        if (listChanged || settled) {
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
    const target = Math.max(1, Math.min(50, Math.floor(totalPages) || 1));
    let loadedPages = 1;
    let beforeCount = this.getCards().length;
    onProgress?.(loadedPages, beforeCount);

    for (let page = 2; page <= target; page++) {
      throwIfAborted(signal);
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
          beforeCount = nowCount;
          break;
        }
      }
      if (!success) break;
      onProgress?.(loadedPages, beforeCount);
      await sleep(randInt(500, 1000), signal);
    }
    return loadedPages;
  }

  getCards(): JobCard[] {
    const cards: JobCard[] = [];
    const seen = new Set<string>();
    for (const el of getCardElements()) {
      const info = parseCardElement(el);
      if (!info || !info.sourceJobId) continue;
      if (seen.has(info.sourceJobId)) continue;
      seen.add(info.sourceJobId);
      cards.push({
        sourceJobId: info.sourceJobId,
        title: info.title,
        url: info.url,
      });
    }
    return cards;
  }

  getDetailSignature(): string | null {
    return getDetailSignature();
  }

  async clickCard(sourceJobId: string, signal?: AbortSignal): Promise<void> {
    throwIfAborted(signal);
    const blocked = this.getBlockedReason();
    if (blocked) throw new Error(`页面受限：${blocked}`);

    const cardEl = findCardElementById(sourceJobId);
    if (!cardEl) throw new Error("页面找不到该职位卡片");

    cardEl.scrollIntoView({ block: "center" });
    await sleep(randInt(500, 850), signal);
    throwIfAborted(signal);

    let target: HTMLElement =
      cardEl.querySelector<HTMLElement>(BOSS_SELECTORS.cardSalary) ||
      cardEl.querySelector<HTMLElement>(BOSS_SELECTORS.cardInfo) ||
      cardEl;
    if (target.closest("a[href]")) {
      target =
        cardEl.querySelector<HTMLElement>(BOSS_SELECTORS.cardBody) || cardEl;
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

      const root = findDetailRoot();
      if (root) {
        const title = extractDetailTitle(root);
        const text = cleanMultiline(root.innerText || "");
        const sig = getDetailSignature();

        if (text.length > 0 && sig && titlesMatch(title, expectedTitle)) {
          if (previousSignature === null || sig !== previousSignature) {
            await sleep(randInt(250, 450), signal);
            return;
          }
          // 详情签名未变化（例如同一职位被再次点击）：确认卡片激活并等待片刻后接受
          const cardEl = findCardElementById(sourceJobId);
          const active = !!cardEl && cardEl.classList.contains("active");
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
    return extractJobFromDom(card);
  }
}
