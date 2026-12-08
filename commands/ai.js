const axios = require('axios');

const API_KEY = process.env.NORA_AI_API_KEY;
const API_URL = process.env.NORA_AI_API_URL || 'https://openrouter.ai/api/v1/chat/completions';
const MODEL = process.env.NORA_AI_MODEL || 'google/gemini-2.5-flash';
const MAX_TEXT = 6000;
const MAX_IMAGES = 3;
const USER_COOLDOWN_MS = 8000;
const lastRequestByUser = new Map();

function imageUrl(attachment) {
  if (!attachment || typeof attachment !== 'object') return null;
  const type = String(attachment.type || attachment.mimeType || attachment.mime_type || '').toLowerCase();
  const candidate = attachment.url || attachment.largePreviewUrl || attachment.previewUrl ||
    attachment.preview_url || attachment.payload?.url || attachment.uri;
  if (typeof candidate !== 'string' || !/^https:\/\//i.test(candidate)) return null;
  if (type && !/(photo|image|image\/)/i.test(type)) return null;
  return candidate;
}

function getImageUrls(event) {
  const attachments = Array.isArray(event.attachments) ? event.attachments : [];
  return [...new Set(attachments.map(imageUrl).filter(Boolean))].slice(0, MAX_IMAGES);
}

function safeError(err) {
  const status = err.response?.status;
  if (status === 401 || status === 403) return 'AI provider authentication failed. Check NORA_AI_API_KEY.';
  if (status === 413) return 'The image or message is too large. Please send a smaller image.';
  if (status === 429) return 'AI service is busy or rate-limited. Please try again later.';
  if (status >= 500) return 'AI provider is temporarily unavailable. Please try again later.';
  return 'Unable to process this request. Please try again.';
}

async function send(api, message, event) {
  try {
    // ws3-fca 3.5.x treats the third argument as replyToMessage, not callback.
    // Send without reply metadata for a compatible GC/DM delivery path.
    await api.sendMessage(String(message), String(event.threadID));
  } catch (err) {
    console.error('[NORA AI] Messenger send failed:', err?.message || err);
  }
}

module.exports = {
  config: {
    name: 'ai',
    aliases: ['ask', 'nora', 'chat', 'gpt'],
    description: 'NORA AI 4.8 — text chat and image understanding',
    usage: 'ai <question> (attach up to 3 images)',
    category: 'AI',
    cooldown: 8
  },
  async run({ api, event, args }) {
    const { threadID, senderID } = event;
    const userKey = String(senderID || threadID || 'unknown');
    const now = Date.now();
    const last = lastRequestByUser.get(userKey) || 0;
    if (now - last < USER_COOLDOWN_MS) {
      const wait = Math.ceil((USER_COOLDOWN_MS - (now - last)) / 1000);
      return send(api, `⏳ Please wait ${wait}s before asking NORA AI again.`, event);
    }
    lastRequestByUser.set(userKey, now);
    if (lastRequestByUser.size > 5000) {
      for (const [key, time] of lastRequestByUser) if (now - time > 3600000) lastRequestByUser.delete(key);
    }

    const question = args.join(' ').trim().slice(0, MAX_TEXT);
    const images = getImageUrls(event);
    if (!question && !images.length) {
      return send(api, '🤖 NORA AI 4.8\nAsk a question, or attach up to 3 photos with your question.', event);
    }
    if (!API_KEY) {
      return send(api, 'NORA AI is not configured. Add NORA_AI_API_KEY to your hosting environment.', event);
    }

    await send(api, '🤖 NORA AI 4.8 is analyzing your message...', event);
    try {
      const content = [{
        type: 'text',
        text: question || 'Describe the attached image(s). Answer based only on visible details and mention uncertainty.'
      }];
      for (const url of images) content.push({ type: 'image_url', image_url: { url } });

      const response = await axios.post(API_URL, {
        model: MODEL,
        messages: [
          {
            role: 'system',
            content: 'You are NORA AI 4.8, a helpful assistant. Answer clearly and accurately. You can understand user-attached images; describe visible details only and state uncertainty. Do not infer a real person’s identity. Refuse harassment, threats, fraud, credential theft, privacy invasion, spam, unsolicited mass messaging, or requests to evade platform enforcement. Never automate unsolicited outreach or bypass Meta safeguards. Only respond to messages explicitly sent to you.'
          },
          { role: 'user', content }
        ],
        max_tokens: 1000,
        temperature: 0.4
      }, {
        headers: {
          Authorization: `Bearer ${API_KEY}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': process.env.PUBLIC_APP_URL || 'https://github.com/jvchannel48-ship-it/MOR-AI-and-NORA-V6-2026',
          'X-Title': 'NORA AI 4.8'
        },
        timeout: 45000,
        maxContentLength: 2 * 1024 * 1024,
        maxBodyLength: 2 * 1024 * 1024
      });

      const reply = response.data?.choices?.[0]?.message?.content;
      const answer = (typeof reply === 'string' ? reply : Array.isArray(reply) ? reply.map(part => part.text || '').join('\n') : '').trim();
      const output = `🤖 NORA AI 4.8\n━━━━━━━━━━━━━━━━━━━\n${answer || 'No response generated.'}\n━━━━━━━━━━━━━━━━━━━\nImage analysis: ${images.length ? `processed ${images.length} image(s)` : 'no image attached'}`;
      return send(api, output.slice(0, 9500), event);
    } catch (err) {
      return send(api, `🤖 NORA AI 4.8\n❌ ${safeError(err)}`, event);
    }
  }
};
