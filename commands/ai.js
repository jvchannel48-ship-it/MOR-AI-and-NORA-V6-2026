const axios = require('axios');

const API_KEY = process.env.NORA_AI_API_KEY;
const API_URL = process.env.NORA_AI_API_URL || 'https://openrouter.ai/api/v1/chat/completions';
const MODEL = process.env.NORA_AI_MODEL || 'google/gemini-2.0-flash-001';
const MAX_TEXT = 6000;
const MAX_IMAGES = 4;

function getImageUrls(event) {
  const attachments = Array.isArray(event.attachments) ? event.attachments : [];
  return attachments
    .filter(a => a && (a.type === 'photo' || a.type === 'image') && typeof a.url === 'string')
    .slice(0, MAX_IMAGES)
    .map(a => a.url)
    .filter(url => /^https:\/\//i.test(url));
}

function safeError(err) {
  const status = err.response?.status;
  if (status === 401 || status === 403) return 'AI provider authentication failed. Check NORA_AI_API_KEY.';
  if (status === 429) return 'AI service is busy or rate-limited. Please try again later.';
  if (status >= 500) return 'AI provider is temporarily unavailable. Please try again later.';
  return 'Unable to process this request. Please try again.';
}

module.exports = {
  config: {
    name: 'ai',
    aliases: ['ask', 'nora', 'chat', 'gpt'],
    description: 'NORA AI 4.8 — text and image understanding',
    usage: 'ai <question> (attach an image to ask about it)',
    category: 'AI',
    cooldown: 8
  },
  async run({ api, event, args }) {
    const { threadID, messageID } = event;
    const question = args.join(' ').trim().slice(0, MAX_TEXT);
    const images = getImageUrls(event);
    if (!question && !images.length) {
      return api.sendMessage(
        '🤖 NORA AI 4.8\nSend a question, or attach a photo with your question so I can analyze it.',
        threadID, messageID
      );
    }
    if (!API_KEY) {
      return api.sendMessage('NORA AI is not configured yet. Add NORA_AI_API_KEY in your hosting environment.', threadID, messageID);
    }

    api.sendMessage('🤖 NORA AI 4.8 is thinking...', threadID);
    try {
      const content = [];
      if (question) content.push({ type: 'text', text: question });
      else content.push({ type: 'text', text: 'Describe this image and answer helpfully. Mention uncertainty when details are unclear.' });
      for (const url of images) content.push({ type: 'image_url', image_url: { url } });

      const response = await axios.post(API_URL, {
        model: MODEL,
        messages: [
          {
            role: 'system',
            content: 'You are NORA AI 4.8, a helpful assistant. Be accurate and respectful. For image questions, describe only visible details and state uncertainty. Refuse requests involving harassment, threats, fraud, credential theft, privacy invasion, spam, or evading platform enforcement. Never automate unsolicited outreach or encourage bypassing Meta safeguards.'
          },
          { role: 'user', content }
        ],
        max_tokens: 900,
        temperature: 0.5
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
      const text = (typeof reply === 'string' ? reply : Array.isArray(reply) ? reply.map(p => p.text || '').join('\n') : '').trim();
      api.sendMessage(
        `🤖 NORA AI 4.8\n━━━━━━━━━━━━━━━━━━━\n${text || 'No response generated.'}\n━━━━━━━━━━━━━━━━━━━\nImage analysis: ${images.length ? 'enabled' : 'not attached'}`,
        threadID, messageID
      );
    } catch (err) {
      api.sendMessage(`🤖 NORA AI 4.8\n❌ ${safeError(err)}`, threadID, messageID);
    }
  }
};
