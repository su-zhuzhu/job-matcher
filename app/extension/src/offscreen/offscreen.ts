import type { OffscreenRequest, SirenSound } from "../shared/messages";

/**
 * Offscreen document：负责循环播放提示音。
 * - alert（默认）：高匹配提醒，sound1.mp3；由内容脚本在检测到用户活动或提交反馈后停止。
 * - complete：任务完成/出错提醒，xm4221.mp3；携带 maxDurationMs（当前为 15 秒），到时间自动停止。
 */
const SOUND_PATHS: Record<SirenSound, string> = {
  alert: "sounds/sound1.mp3",
  complete: "sounds/xm4221.mp3",
};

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

function playSiren(maxDurationMs?: number, sound: SirenSound = "alert"): void {
  stopSiren();
  try {
    const el = new Audio(chrome.runtime.getURL(SOUND_PATHS[sound] || SOUND_PATHS.alert));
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
      playSiren(message.maxDurationMs, message.sound);
      sendResponse({ ok: true });
    } else if (message.type === "SIREN_STOP") {
      stopSiren();
      sendResponse({ ok: true });
    }
  },
);

window.addEventListener("pagehide", stopSiren);
