import { resolve } from "node:path";
import { defineConfig } from "vite";

// 构建 popup / offscreen 页面与 background service worker（ES module）。
// 内容脚本由 vite.content.config.ts 单独构建为 IIFE，输出 dist/content.js。
export default defineConfig({
  root: __dirname,
  publicDir: resolve(__dirname, "public"),
  build: {
    outDir: resolve(__dirname, "dist"),
    emptyOutDir: true,
    sourcemap: false,
    target: "chrome110",
    rollupOptions: {
      input: {
        popup: resolve(__dirname, "popup.html"),
        review: resolve(__dirname, "review.html"),
        offscreen: resolve(__dirname, "offscreen.html"),
        background: resolve(__dirname, "src/background/service-worker.ts"),
      },
      output: {
        format: "es",
        entryFileNames: (chunk) =>
          chunk.name === "background" ? "background.js" : "assets/[name]-[hash].js",
        chunkFileNames: "assets/[name]-[hash].js",
        assetFileNames: "assets/[name]-[hash][extname]",
      },
    },
  },
});
