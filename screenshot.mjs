import { chromium } from 'playwright';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCREENSHOT_DIR = path.join(__dirname, 'public', 'screenshots');

let browser = null;

async function getBrowser() {
  if (!browser || !browser.isConnected()) {
    browser = await chromium.launch({
      channel: 'msedge',
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-gpu',
        '--disable-dev-shm-usage',
        '--disable-blink-features=AutomationControlled',
        '--user-agent=Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
      ],
    });
  }
  return browser;
}

/**
 * 对 URL 截图，返回截图文件名
 * - 使用 JPEG 格式，质量 60%，文件大幅缩小
 * - viewport 缩小到 800x600，足够卡片展示
 * - 超时改为 15 秒，减少卡住时间
 */
export async function takeScreenshot(url) {
  let page = null;
  try {
    if (!fs.existsSync(SCREENSHOT_DIR)) {
      fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    }

    const browserInstance = await getBrowser();
    page = await browserInstance.newPage();

    // 隐藏自动化痕迹
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'webdriver', { get: () => false });
    });

    // 较小 viewport = 更小文件体积
    await page.setViewportSize({ width: 800, height: 600 });

    // 用 'load' 代替 'networkidle'，快很多，且不易超时
    await page.goto(url, { waitUntil: 'load', timeout: 15000 });

    // 等 0.5 秒让首屏渲染完
    await page.waitForTimeout(500);

    // JPEG 格式，质量 60%，比 PNG 小 5-10 倍
    const filename = `${Date.now()}_${sanitizeFilename(url)}.jpg`;
    const filepath = path.join(SCREENSHOT_DIR, filename);

    await page.screenshot({
      path: filepath,
      fullPage: false,
      type: 'jpeg',
      quality: 60,
    });

    return filename;
  } catch (err) {
    console.error(`[截图失败] ${url}:`, err.message);
    return null;
  } finally {
    if (page) await page.close().catch(() => {});
  }
}

function sanitizeFilename(url) {
  try {
    const u = new URL(url);
    return u.hostname.replace(/[^a-zA-Z0-9]/g, '_').substring(0, 40);
  } catch {
    return url.replace(/[^a-zA-Z0-9]/g, '_').substring(0, 40);
  }
}

export async function closeBrowser() {
  if (browser) {
    await browser.close().catch(() => {});
    browser = null;
  }
}
