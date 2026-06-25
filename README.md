# 📚 轻量收藏夹 (Bookmark Everything)

一个零依赖 Docker、直接本地运行的私人收藏工具。收藏链接 → 自动抓取标题/正文/截图/AI 标签。

## 功能

- 🔗 收藏链接，自动抓取标题、描述、正文全文
- 📸 网页截图（使用系统自带 Edge 浏览器）
- 🏷️ AI 自动标签（支持 DeepSeek / OpenAI / Ollama）
- 🌐 英文内容自动翻译为中文
- 🔍 全文搜索 + 标签筛选
- 📌 浏览器小书签一键收藏
- 📥 导出/导入 JSON 备份

## 快速开始

```bash
# 1. 安装依赖
npm install

# 2. （可选）配置 AI 标签
# 编辑 .env，填入 DeepSeek 或 OpenAI API Key

# 3. 启动
npm start
```

浏览器打开 `http://localhost:3000`。

## 小书签

打开 `http://localhost:3000/api/bookmarklet`，把蓝色按钮拖到浏览器书签栏。浏览任意网页时点一下即可收藏。

## 技术栈

- Node.js + Express
- SQLite（sql.js，纯 JS 零编译）
- Playwright（截图，使用系统 Edge）
- @mozilla/readability（正文提取）
- DeepSeek / OpenAI API（AI 标签和翻译）
