import 'dotenv/config';

/**
 * 根据标题和正文自动生成标签
 * 优先使用 OpenAI API，其次 Ollama，都没有则返回空数组
 * @param {string} title
 * @param {string} full_text
 * @returns {Promise<string[]>}
 */
export async function autoTag(title, full_text) {
  const content = `${title}\n\n${(full_text || '').substring(0, 3000)}`;

  // 方案 1：OpenAI API
  if (process.env.OPENAI_API_KEY) {
    try {
      return await tagWithOpenAI(content);
    } catch (err) {
      console.error('[OpenAI 标签失败]:', err.message);
    }
  }

  // 方案 2：本地 Ollama
  if (process.env.OLLAMA_BASE_URL) {
    try {
      return await tagWithOllama(content);
    } catch (err) {
      console.error('[Ollama 标签失败]:', err.message);
    }
  }

  // 都不可用，返回空
  return [];
}

async function tagWithOpenAI(content) {
  const { default: OpenAI } = await import('openai');
  const baseURL = process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1';
  const model = process.env.OPENAI_MODEL || 'gpt-4o-mini';

  const client = new OpenAI({
    apiKey: process.env.OPENAI_API_KEY,
    baseURL: baseURL,
  });

  const resp = await client.chat.completions.create({
    model: model,
    messages: [
      {
        role: 'system',
        content:
          '你是一个内容分类助手。根据用户提供的网页内容，生成 3-5 个中文标签。标签应简洁（2-4个字），能准确概括内容主题。只返回标签的 JSON 数组，不要其他文字。示例输出：["编程","前端","React"]',
      },
      { role: 'user', content },
    ],
    temperature: 0.3,
    max_tokens: 100,
  });

  const text = resp.choices[0]?.message?.content || '[]';
  return parseTags(text);
}

async function tagWithOllama(content) {
  const baseUrl = process.env.OLLAMA_BASE_URL || 'http://localhost:11434';
  const model = process.env.OLLAMA_MODEL || 'qwen3:4b';

  const resp = await fetch(`${baseUrl}/api/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      prompt: `根据以下网页内容，生成 3-5 个中文标签。标签应简洁（2-4个字），能准确概括内容主题。只返回 JSON 数组，不要其他文字。\n\n示例输出：["编程","前端","React"]\n\n内容：\n${content}`,
      stream: false,
    }),
  });

  const data = await resp.json();
  return parseTags(data.response || '[]');
}

/**
 * 检测文本是否主要为英文（中文占比低于 20%）
 */
function isMainlyEnglish(text) {
  if (!text || text.length < 4) return false;
  // 检测是否包含英文字母（排除纯数字/符号/URL）
  const hasEnglish = /[a-zA-Z]{2,}/.test(text);
  if (!hasEnglish) return false;
  const chineseChars = (text.match(/[一-鿿]/g) || []).length;
  return chineseChars / text.length < 0.3;
}

/**
 * 将英文文本翻译为中文
 * @param {string} text - 要翻译的文本
 * @returns {Promise<string>} 翻译结果，失败返回原文
 */
export async function translateToChinese(text) {
  if (!text || text.length < 10 || !isMainlyEnglish(text)) return text;

  // 用 AI 翻译（标签时顺便翻）
  if (process.env.OPENAI_API_KEY) {
    try {
      return await translateWithAI(text);
    } catch (err) {
      console.error('[翻译失败]:', err.message);
    }
  }
  return text;
}

async function translateWithAI(text) {
  const { default: OpenAI } = await import('openai');
  const baseURL = process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1';
  const model = process.env.OPENAI_MODEL || 'gpt-4o-mini';

  const client = new OpenAI({
    apiKey: process.env.OPENAI_API_KEY,
    baseURL: baseURL,
  });

  const resp = await client.chat.completions.create({
    model: model,
    messages: [
      {
        role: 'system',
        content: '你是一个翻译助手。将用户输入的英文翻译成简洁的中文。只返回翻译结果，不要任何解释。保留技术术语原文（如React, Python等），其他翻译成中文。',
      },
      { role: 'user', content: text.substring(0, 500) },
    ],
    temperature: 0.1,
    max_tokens: 200,
  });

  return (resp.choices[0]?.message?.content || text).trim();
}

function parseTags(text) {
  try {
    // 尝试直接解析 JSON
    const cleaned = text.trim().replace(/```json\n?/g, '').replace(/```/g, '');
    const arr = JSON.parse(cleaned);
    if (Array.isArray(arr)) return arr.filter(t => typeof t === 'string').slice(0, 5);
  } catch {
    // 降级：尝试提取方括号内容
    const match = text.match(/\[([^\]]+)\]/);
    if (match) {
      return match[1]
        .split(',')
        .map(s => s.replace(/["']/g, '').trim())
        .filter(Boolean)
        .slice(0, 5);
    }
  }
  return [];
}
