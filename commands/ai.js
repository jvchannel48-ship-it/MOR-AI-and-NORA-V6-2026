const axios = require('axios');

const API_URL = 'https://betadash-api-swordslush-production.up.railway.app/opera';
const MAX_TEXT = 1000;

async function send(api, message, event) {
  try {
    // ws3-fca 3.5.x: send without reply metadata.
    await api.sendMessage(String(message), String(event.threadID));
  } catch (err) {
    console.error('[NORA AI] Messenger send failed:', err?.message || err);
  }
}

module.exports = {
  config: {
    name: 'ai',
    aliases: [],
    description: 'NORA AI — powered by BetaDash Opera API',
    usage: 'ai <question>',
    category: 'AI',
    cooldown: 8
  },

  async run({ api, event, args }) {
    const { threadID, senderID } = event;
    const question = args.join(' ').trim().slice(0, MAX_TEXT);
    if (!question) {
      return send(api, '🤖 NORA AI\nPlease type your question after the ai command. Example: ai who are you', event);
    }

    try {
      const response = await axios.get(API_URL, {
        params: { ask: question },
        timeout: 30000,
        maxContentLength: 1024 * 1024
      });

      const data = response.data;
      const answer = typeof data === 'string'
        ? data.trim()
        : String(data?.message || data?.answer || data?.response || '').trim();

      if (data?.success === false || !answer) {
        return send(api, '🤖 NORA AI\nThe AI service returned no answer. Please try again later.', event);
      }

      return send(api, `🤖 NORA AI\n━━━━━━━━━━━━━━━━━━━\n${answer.slice(0, 3000)}`, event);
    } catch (err) {
      const status = err.response?.status;
      let message = 'The AI service is temporarily unavailable. Please try again later.';
      if (status === 429) message = 'The AI service is busy. Please try again shortly.';
      else if (status >= 400 && status < 500) message = `The AI request failed (HTTP ${status}).`;
      console.error('[NORA AI] BetaDash API request failed:', status || err?.message || err);
      return send(api, `🤖 NORA AI\n❌ ${message}`, event);
    }
  }
};
