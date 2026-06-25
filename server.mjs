import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

import { getDb, insertBookmark, getBookmarkById, listBookmarks, deleteBookmark, updateBookmark, getAllTags, closeDb } from './db.mjs';
import { extractContent } from './scraper.mjs';
import { takeScreenshot } from './screenshot.mjs';
import { autoTag, translateToChinese } from './tagger.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 3000;

// ---------- 中间件 ----------
app.use(cors());
app.use(express.json({ limit: '5mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// ---------- API 路由 ----------

// POST /api/bookmarks —— 收藏链接
app.post('/api/bookmarks', async (req, res) => {
  try {
    const { url } = req.body;
    if (!url) return res.status(400).json({ error: '请提供 URL' });

    console.log(`[收藏] ${url}`);

    // 1. 抓取网页 HTML（伪装成真实浏览器，减少被拦截）
    let html = '';
    try {
      const resp = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
        },
        signal: AbortSignal.timeout(15000),
      });
      html = await resp.text();
    } catch (err) {
      console.warn(`[抓取失败] ${url}: ${err.message}`);
    }

    // 2. 提取元数据 + 正文（小书签传来的优先）
    const scraped = extractContent(html, url);
    const finalTitle = req.body.title || scraped.title || url;
    const finalDescription = req.body.description || scraped.description || '';

    // 3. 先入库（截图和标签后台异步更新）
    const bookmark = insertBookmark({
      url,
      title: finalTitle,
      description: finalDescription,
      full_text: scraped.full_text,
      screenshot: null,
      tags: [],
    });

    if (!bookmark || !bookmark.id) {
      return res.status(500).json({ error: '数据库写入失败' });
    }

    // 异步截图 + AI 标签 + 翻译
    const bookmarkId = bookmark.id;
    Promise.all([
      takeScreenshot(url).then(filename => {
        if (filename) updateBookmark(bookmarkId, { screenshot: filename });
      }).catch(err => console.warn(`[截图失败] ${url}: ${err.message}`)),
      autoTag(finalTitle, scraped.full_text).then(tags => {
        if (tags.length > 0) updateBookmark(bookmarkId, { tags });
      }).catch(err => console.warn(`[标签失败] ${url}: ${err.message}`)),
      translateToChinese(scraped.title || finalTitle).then(cnTitle => {
        if (cnTitle && cnTitle !== finalTitle && cnTitle !== scraped.title) {
          updateBookmark(bookmarkId, { title: cnTitle });
        }
      }).catch(() => {}),
      translateToChinese(finalDescription).then(cnDesc => {
        if (cnDesc && cnDesc !== finalDescription) {
          updateBookmark(bookmarkId, { description: cnDesc });
        }
      }).catch(() => {}),
    ]).then(() => {
      console.log(`[完成] ${finalTitle}`);
    });

    // 4. 立即返回（不等截图和标签）
    res.json(getBookmarkById(bookmarkId));
  } catch (err) {
    console.error('[收藏错误]', err);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/bookmarks —— 列表查询
app.get('/api/bookmarks', (req, res) => {
  const { search, tag, page } = req.query;
  const result = listBookmarks({
    search,
    tag,
    page: parseInt(page) || 1,
  });
  res.json(result);
});

// GET /api/save —— 通过 URL 参数收藏（小书签用，解决 HTTPS 页面跨域问题）
app.get('/api/save', async (req, res) => {
  const { url, title, description, text } = req.query;

  // 小书签从浏览器传来的页面文本（反爬网站的救星）
  const browserText = text || '';

  if (!url) return res.status(400).send('缺少 URL');

  const finalTitle = title || url;
  const bookmark = insertBookmark({
    url,
    title: finalTitle,
    description: description || '',
    full_text: browserText,
    screenshot: null,
    tags: [],
  });

  if (bookmark && bookmark.id) {
    const bookmarkId = bookmark.id;
    (async () => {
      let html = '';
      let scraped = { title: '', description: '', full_text: '' };
      try {
        const resp = await fetch(url, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
          },
          signal: AbortSignal.timeout(10000),
        });
        html = await resp.text();
        scraped = extractContent(html, url);
      } catch {}
      // 优先爬取结果，爬不到用小书签传来的浏览器文本
      const bestTitle = scraped.title || finalTitle;
      const bestDesc = scraped.description || description || '';
      const bestText = scraped.full_text || browserText;

      const [filename, tags, cnTitle, cnDesc] = await Promise.all([
        takeScreenshot(url).catch(() => null),
        autoTag(bestTitle, bestText).catch(() => []),
        translateToChinese(bestTitle).catch(() => bestTitle),
        translateToChinese(bestDesc).catch(() => bestDesc),
      ]);

      const finalTranslatedTitle = (cnTitle && cnTitle !== bestTitle) ? cnTitle : bestTitle;
      const finalTranslatedDesc = (cnDesc && cnDesc !== bestDesc) ? cnDesc : bestDesc;

      updateBookmark(bookmarkId, {
        title: finalTranslatedTitle,
        description: finalTranslatedDesc,
        full_text: bestText,
        screenshot: filename || null,
        tags: tags.length > 0 ? tags : [],
      });
    })();
  }

  res.send(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>已收藏</title>
<style>body{font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;background:#f8fafc}
.box{text-align:center;padding:40px;background:white;border-radius:12px;box-shadow:0 4px 20px rgba(0,0,0,0.1)}
h1{color:#4f46e5;margin-bottom:8px}p{color:#64748b}</style></head>
<body><div class="box"><h1>📚 已收藏</h1><p>${(finalTitle || '').substring(0, 100).replace(/</g,'&lt;').replace(/>/g,'&gt;')}</p></div>
<script>setTimeout(function(){window.close()},2000)</script></body></html>`);
});

// GET /api/bookmarks/:id —— 单条详情
app.get('/api/bookmarks/:id', (req, res) => {
  const bm = getBookmarkById(parseInt(req.params.id));
  if (!bm) return res.status(404).json({ error: '未找到' });
  res.json({ ...bm, tags: JSON.parse(bm.tags || '[]') });
});

// DELETE /api/bookmarks/:id —— 删除
app.delete('/api/bookmarks/:id', (req, res) => {
  const id = parseInt(req.params.id);
  const bm = getBookmarkById(id);
  if (!bm) return res.status(404).json({ error: '未找到' });

  // 同时删除截图文件
  if (bm.screenshot) {
    const filepath = path.join(__dirname, 'public', 'screenshots', bm.screenshot);
    fs.unlink(filepath, () => {});
  }
  deleteBookmark(id);
  res.json({ success: true });
});

// POST /api/bookmarks/:id/refresh —— 重新抓取
app.post('/api/bookmarks/:id/refresh', async (req, res) => {
  const bm = getBookmarkById(parseInt(req.params.id));
  if (!bm) return res.status(404).json({ error: '未找到' });

  // 立即返回，后台执行
  res.json({ ...bm, tags: JSON.parse(bm.tags || '[]'), refreshing: true });

  try {
    let html = '';
    try {
      const resp = await fetch(bm.url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
        },
        signal: AbortSignal.timeout(15000),
      });
      html = await resp.text();
    } catch (err) {
      console.warn(`[刷新抓取失败] ${bm.url}: ${err.message}`);
    }

    const { title, description, full_text } = extractContent(html, bm.url);
    const filename = await takeScreenshot(bm.url).catch(() => null);
    const tags = await autoTag(title || bm.title, full_text).catch(() => []);

    updateBookmark(bm.id, {
      title: title || bm.title,
      description: description || bm.description,
      full_text: full_text || bm.full_text,
      screenshot: filename || bm.screenshot,
      tags: tags.length > 0 ? tags : JSON.parse(bm.tags || '[]'),
    });
    console.log(`[刷新完成] ${title || bm.title}`);
  } catch (err) {
    console.error(`[刷新失败] ${bm.url}: ${err.message}`);
  }
});

// GET /api/tags —— 全部标签
app.get('/api/tags', (req, res) => {
  res.json(getAllTags());
});

// GET /api/screenshots/:filename —— 截图文件
app.get('/api/screenshots/:filename', (req, res) => {
  const filepath = path.join(__dirname, 'public', 'screenshots', req.params.filename);
  if (fs.existsSync(filepath)) {
    res.sendFile(filepath);
  } else {
    res.status(404).json({ error: '截图不存在' });
  }
});

// GET /api/bookmarklet —— 小书签代码（HTTPS 兼容 + 反爬免疫）
app.get('/api/bookmarklet', (req, res) => {
  res.type('text/javascript');
  res.send(`
    javascript:(function(){
      var d=document,s='http://localhost:${PORT}/api/save?url='+encodeURIComponent(d.location.href)+'&title='+encodeURIComponent(d.title);
      var desc=d.querySelector('meta[name="description"],meta[property="og:description"]');
      if(desc)s+='&description='+encodeURIComponent(desc.content||'');
      try{
        var t=d.body.innerText||d.body.textContent||'';
        s+='&text='+encodeURIComponent(t.substring(0,3000));
      }catch(e){}
      window.open(s,'_blank','width=400,height=300,left='+((screen.width-400)/2)+',top='+((screen.height-300)/2));
    })();
  `.trim());
});

// ---------- 启动 ----------
// 确保截图目录存在
const screenshotDir = path.join(__dirname, 'public', 'screenshots');
if (!fs.existsSync(screenshotDir)) {
  fs.mkdirSync(screenshotDir, { recursive: true });
}

// 初始化数据库（sql.js 异步加载 WASM）
const db = await getDb();

const server = app.listen(PORT, () => {
  console.log(`
╔═══════════════════════════════════════════╗
║   📚 轻量收藏夹 v1.0                      ║
║   服务地址: http://localhost:${PORT}          ║
║   管理界面: http://localhost:${PORT}          ║
║   小书签:   http://localhost:${PORT}/api/bookmarklet  ║
╚═══════════════════════════════════════════╝
  `);
});

// 优雅退出
process.on('SIGINT', () => {
  console.log('\n正在关闭...');
  closeDb();
  server.close(() => process.exit(0));
});
process.on('SIGTERM', () => {
  closeDb();
  server.close(() => process.exit(0));
});
