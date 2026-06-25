import * as cheerio from 'cheerio';
import { Readability } from '@mozilla/readability';
import { JSDOM } from 'jsdom';

/**
 * 抓取网页元数据和正文
 * @param {string} html - 网页 HTML 原文
 * @param {string} url - 网页 URL
 * @returns {{ title, description, full_text, image }}
 */
export function extractContent(html, url) {
  const $ = cheerio.load(html);

  // 1. 元数据提取
  const title =
    $('meta[property="og:title"]').attr('content') ||
    $('meta[name="twitter:title"]').attr('content') ||
    $('title').text() ||
    '';

  const description =
    $('meta[property="og:description"]').attr('content') ||
    $('meta[name="description"]').attr('content') ||
    $('meta[name="twitter:description"]').attr('content') ||
    '';

  const image =
    $('meta[property="og:image"]').attr('content') ||
    $('meta[name="twitter:image"]').attr('content') ||
    '';

  // 2. 正文提取（使用 Mozilla Readability）
  let full_text = '';
  try {
    const doc = new JSDOM(html, { url });
    const reader = new Readability(doc.window.document);
    const article = reader.parse();
    if (article) {
      // 去除多余空白，限制长度（避免超长文章撑爆数据库）
      full_text = article.textContent.replace(/\s+/g, ' ').trim().substring(0, 50000);
    }
  } catch {
    // Readability 解析失败时，退化为 body 纯文本
    full_text = $('body').text().replace(/\s+/g, ' ').trim().substring(0, 50000);
  }

  return {
    title: cleanText(title),
    description: cleanText(description),
    full_text: full_text,
    image: image,
  };
}

function cleanText(text) {
  return text.replace(/\s+/g, ' ').trim().substring(0, 2000);
}
