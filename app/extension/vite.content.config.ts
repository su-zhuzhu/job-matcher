import { resolve } from "node:path";
import { defineConfig } from "vite";

// 内容脚本必须是经典的 IIFE（MV3 content_scripts 不支持 ES module），
// 单独构建并把所有依赖内联，输出 dist/content.js。
export default defineConfig({
  root: __dirname,
  publicDir: false,
  build: {
    outDir: resolve(__dirname, "dist"),
    emptyOutDir: false,
    sourcemap: false,
    target: "chrome110",
    rollupOptions: {
      input: resolve(__dirname, "src/content/index.ts"),
      output: {
        format: "iife",
        name: "JobMatcherContent",
        entryFileNames: "content.js",
        inlineDynamicImports: true,
      },
    },
  },
});
