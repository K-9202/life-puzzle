# 生命拼图（Life Puzzle）

一款以「家庭安全」为主题的互动小游戏。玩家在一天的生活流程中完成安全检查、合理饮食、清洁整理等任务。

## 技术栈

- Phaser 4（游戏引擎）
- TypeScript
- Vite（构建工具）

## 本地运行

需要 Node.js 18 及以上版本。

```bash
# 1. 安装依赖
npm install

# 2. 启动开发服务器
npm run dev

# 浏览器打开终端提示的地址（通常是 http://localhost:5173）
```

## 构建与预览

```bash
# 构建静态产物，输出到 dist/
npm run build

# 本地预览构建后的版本
npm run preview
```

> 注意：不要直接双击 `dist/index.html` 打开。Vite 打包出的页面使用 ES Module，
> 需要通过本地服务器访问（`npm run preview` 或 `python -m http.server 8080 -d dist`）。

## 目录说明

```
src/              游戏源码（场景、任务数据、音频、HUD 等）
public/
  images/         游戏图片素材
  audio/          背景音乐与环境音
  video/          CG 动画（开场 / 过场 / 结尾）
dist/             构建产物（部署时上传此目录）
```

## 部署说明

本项目为纯静态站点，没有后端和数据库。构建后的 `dist/` 目录可直接部署到任意静态托管平台：

- **本地预览**：`npm run preview`
- **Python 简易服务器**：`python -m http.server 8080 -d dist`
- **Vercel / Netlify**：上传 `dist/` 目录
- **GitHub Pages**：将 `dist/` 内容推送到仓库并开启 Pages

`vite.config.ts` 中已配置 `base: "./"`，使用相对路径，适合部署到子目录。
