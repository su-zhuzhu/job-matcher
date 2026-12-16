import type { OffscreenRequest } from "../shared/messages";

/**
 * Offscreen document：仅负责循环播放圣诞铃声（打包在 public/sounds/sound1.mp3）。
 * 高匹配提醒：由内容脚本在检测到用户活动（鼠标移动、点击、按键、滚动等）或提交反馈后停止。
 * 任务完成提醒：可携带 maxDurationMs（当前为 15 秒），到时间自动停止，避免长时间播放。
 */
const SOUND_PATH = "sounds/sound1.mp3";

let audio: HTMLAudioElement | null = null;
let autoStopTimer: number | null = null;

function clearAutoStopTimer(): void {
  if (autoStopTimer !== null) {
    window.clearTimeout(autoStopTimer);
    autoStopTimer = null;
  }
}

function stopSiren(): void {
  clearAutoStopTimer();
  if (!audio) return;
  try {
    audio.pause();
    audio.currentTime = 0;
    audio.src = "";
    audio.load();
  } catch {
    // 忽略
  }
  audio = null;
}

function playSiren(maxDurationMs?: number): void {
  stopSiren();
  try {
    const el = new Audio(chrome.runtime.getURL(SOUND_PATH));
    el.loop = true;
    el.preload = "auto";
    el.volume = 0.85;
    audio = el;
    if (typeof maxDurationMs === "number" && maxDurationMs > 0) {
      autoStopTimer = window.setTimeout(() => {
        autoStopTimer = null;
        stopSiren();
      }, maxDurationMs);
    }
    void el.play().catch((err: unknown) => {
      console.warn("播放圣诞铃声失败：", err);
    });
  } catch (err) {
    console.warn("创建圣诞铃声失败：", err);
  }
}

chrome.runtime.onMessage.addListener(
  (message: OffscreenRequest, _sender, sendResponse) => {
    if (!message || (message as { target?: string }).target !== "offscreen") {
      return;
    }
    if (message.type === "SIREN_PLAY") {
      playSiren(message.maxDurationMs);
      sendResponse({ ok: true });
    } else if (message.type === "SIREN_STOP") {
      stopSiren();
      sendResponse({ ok: true });
    }
  },
);

window.addEventListener("pagehide", stopSiren);
