import { defineConfig } from "vite";

export default defineConfig({
  // 用相对路径打包：放到任意目录、任意平台（GitHub Pages / Vercel / 本地子目录）都能正常加载图片、音频、视频
  base: "./",
  server: {
    host: true
  }
});
