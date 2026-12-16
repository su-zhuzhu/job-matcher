import type { OffscreenRequest } from "../shared/messages";

/**
 * Offscreen document：仅负责循环播放圣诞铃声（打包在 public/sounds/sound1.mp3）。
 * 由内容脚本在检测到用户活动（鼠标移动、点击、按键、滚动等）或提交反馈后停止。
 */
const SOUND_PATH = "sounds/sound1.mp3";

let audio: HTMLAudioElement | null = null;

function stopSiren(): void {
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

function playSiren(): void {
  stopSiren();
  try {
    const el = new Audio(chrome.runtime.getURL(SOUND_PATH));
    el.loop = true;
    el.preload = "auto";
    el.volume = 0.85;
    audio = el;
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
      playSiren();
      sendResponse({ ok: true });
    } else if (message.type === "SIREN_STOP") {
      stopSiren();
      sendResponse({ ok: true });
    }
  },
);

window.addEventListener("pagehide", stopSiren);
