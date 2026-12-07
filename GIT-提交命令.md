# GitHub 源码仓库提交命令清单

本项目为纯前端静态游戏（Vite + Phaser + TypeScript）。以下清单用于把**完整源码**提交到 GitHub 仓库。

## 一、提交源文件时会包含什么

会提交：`src/`、`public/`、`docs/`、`index.html`、`package.json`、`package-lock.json`、`tsconfig.json`、`vite.config.ts`、`README.md`、`.gitignore`。

不会提交（已在 `.gitignore` 排除）：`node_modules/`（几百 MB，靠 `npm install` 还原）、`dist/`（构建产物，靠 `npm run build` 重建）、`.verify-*`/`_backup_*`（调试备份）、 Preview/临时截图。

## 二、首次提交（本机还没 git 时）

在 `E:/Life/1-project/life-puzzle` 目录打开终端，依次执行：

```bash
cd /e/Life/1-project/life-puzzle

# 1. 初始化仓库
git init

# 2. 查看将要提交的文件（确认没有 node_modules / dist / 调试目录）
git status

# 3. 暂存全部源码
git add .

# 4. 提交
git commit -m "initial commit: life puzzle game"

# 5. 关联远程仓库（先在 github.com 建好空仓库，复制它的地址）
git remote add origin https://github.com/你的用户名/life-puzzle.git

# 6. 推送到 GitHub
git branch -M main
git push -u origin main
```

> 如果 `git push` 要求登录：装 Git Credential Manager 或用 Personal Access Token 代替密码。

## 三、以后改完代码的日常提交

```bash
cd /e/Life/1-project/life-puzzle
git add .
git commit -m "说明这次改了什么"
git push
```

## 四、老师拿到源码后怎么运行

README 已写明，核心两步：

```bash
npm install      # 安装依赖
npm run dev      # 启动开发服务器
```

如需构建产物：`npm run build`，生成在 `dist/`，用 `npm run preview` 或 `python -m http.server 8080 -d dist` 打开。

## 五、常见问题

- **推送被拒（rejected）**：远程仓库有本地没有的提交，先 `git pull --rebase origin main` 再 `git push`。
- **体积过大**：确认 `node_modules`、`dist` 没被误加。若误加过，执行 `git rm -r --cached node_modules dist` 后再提交。
- **中文文件名乱码**：Git 默认可处理，若异常可设 `git config core.quotepath false`。
- **想换仓库地址**：`git remote set-url origin 新地址`。

## 六、如果还想用 GitHub Pages 发网站

源码仓库（上面这个）和 Pages 站点可以分开：

- 源码仓库：传完整源码，可设 Private。
- Pages 仓库：新建第二个仓库，只放 `dist/` 里的内容，设为 Public，在 Settings → Pages 开启。

或者同一个仓库用 gh-pages 分支发布构建产物。需要的话我可以帮你配好自动部署脚本。
