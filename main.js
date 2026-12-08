const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const fs = require('fs');

let login;
try {
  // ws3-fca provides the Messenger MQTT listener and reconnect handling.
  const ws3 = require('ws3-fca');
  login = typeof ws3 === 'function' ? ws3 : (ws3.login || ws3.default || null);
  if (typeof login !== 'function') throw new Error('ws3-fca login export is unavailable');
  console.log('[INFO] FCA client: ws3-fca');
} catch (e) {
  login = null;
  console.error('[ERROR] Failed to load ws3-fca:', e.message);
}

const {
  log, loadCommands, loadEvents, saveAndLoadCommand, saveAndLoadEvent,
  addSession, removeSession, updateSession, getSessions,
  generateSessionId, parseAppState, getUniqueCommands
} = require('./utils');

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const PORT = 5000;
const VERSION = '4.8';

app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));

let commands = loadCommands();
let events = loadEvents();
const botStartTime = Date.now();

const liveCommands = new Map();
const liveEvents = new Map();
const sessionAppStates = new Map();
const botApis = new Map();
const sessionThreads = new Map(); // sessionId -> Set of threadIDs

// AI usage limit: userID -> { count, date }
const aiUsage = new Map();
const AI_DAILY_LIMIT = 5;
let aiCooldownMs = 53000;
const aiLastRequest = new Map();
const sessionAdminConfig = new Map(); // sessionId -> { admins:Set, adminOnly:boolean }

function getSessionAdminConfig(sessionId, ownerUID) {
  if (!sessionAdminConfig.has(sessionId)) sessionAdminConfig.set(sessionId, { admins: new Set([String(ownerUID)]), adminOnly: false });
  return sessionAdminConfig.get(sessionId);
}
function isSessionAdmin(config, uid) {
  return config.admins.has(String(uid || ''));
}
function sendText(api, event, message) {
  return api.sendMessage(String(message), String(event.threadID));
}
function getMentionedUID(event) {
  const mentions = event.mentions || event.mentionedUsers || {};
  if (Array.isArray(mentions)) {
    const item = mentions[0];
    return item?.id || item?.userID || item?.uid || null;
  }
  const keys = Object.keys(mentions);
  return keys.length ? keys[0] : null;
}
function handleBuiltInCommand({ api, event, args, sessionId, ownerUID }) {
  const cfg = getSessionAdminConfig(sessionId, ownerUID);
  const sub = String(args[0] || '').toLowerCase();
  const actor = String(event.senderID || '');
  const isOwner = actor === String(ownerUID);
  if (sub === 'help' || sub === '/help') {
    return sendText(api, event,
      '🤖 NORA AI — COMMANDS & HELP\n━━━━━━━━━━━━━━━━━━━\n' +
      'ai <question> — Ask NORA AI a question\n' +
      'help — Show this command list\n' +
      'admin add <UID|@tag> — Add an administrator\n' +
      'admin remove <UID|@tag> — Remove an administrator\n' +
      'admin only on/off — Enable or disable admin-only AI mode\n' +
      'admin set <seconds>s — Set the AI cooldown\n' +
      'admin status — View administrator settings\n' +
      'car shop | car list — Browse available vehicles\n' +
      'car balance — View your game wallet\n' +
      'car buy <ID> — Buy a vehicle\n' +
      'car garage — View vehicles you own\n' +
      'car check <ID> — View a vehicle preview\n' +
      'car upgrade <speed|accel|handling> — Upgrade your vehicle\n' +
      'car sell <ID> <amount> — Sell a vehicle\n' +
      'car race @friend — Challenge a friend to a race\n' +
      'car accept | car decline — Respond to a race invitation\n' +
      'game dice | game coin | game slots | game rps <choice> — Play mini-games\n' +
      '━━━━━━━━━━━━━━━━━━━\nAI cooldown: 53 seconds by default.\n' +
      'ACCOUNT SAFETY: If Meta shows an automated-behavior warning, stop the automation, review connected tools and active sessions, change your password, enable two-factor authentication, and use official Meta-approved integrations. Never share your password or session cookies.');
  }
  if (sub !== 'admin') return false;
  if (!isOwner) return sendText(api, event, '⛔ Owner admin lang ang puwedeng magbago ng admin settings.');
  const action = String(args[1] || '').toLowerCase();
  if (action === 'add' || action === 'remove') {
    const target = getMentionedUID(event) || String(args[2] || '').replace(/^@/, '');
    if (!target || !/^\d+$/.test(target)) return sendText(api, event, `Usage: admin ${action} <Facebook UID o @tag>`);
    if (target === String(ownerUID)) return sendText(api, event, 'Hindi maaaring alisin o idagdag muli ang owner admin.');
    if (action === 'add') cfg.admins.add(target); else cfg.admins.delete(target);
    return sendText(api, event, action === 'add' ? `✅ Admin added: ${target}` : `✅ Admin removed: ${target}`);
  }
  if (action === 'only') {
    const value = String(args[2] || '').toLowerCase();
    if (!['on','off'].includes(value)) return sendText(api, event, 'Usage: admin only on  |  admin only off');
    cfg.adminOnly = value === 'on';
    return sendText(api, event, `✅ Admin-only AI mode: ${cfg.adminOnly ? 'ON' : 'OFF'}`);
  }
  if (action === 'set') {
    const raw = String(args[2] || '').toLowerCase();
    const seconds = Number(raw.replace(/s$/, ''));
    if (!Number.isInteger(seconds) || seconds < 5 || seconds > 3600) return sendText(api, event, 'Usage: admin set 45s (minimum 5s, maximum 3600s).');
    aiCooldownMs = seconds * 1000;
    return sendText(api, event, `✅ AI cooldown updated to ${seconds} seconds.`);
  }
  if (action === 'status') {
    return sendText(api, event, `⚙️ NORA AI SETTINGS\nCooldown: ${aiCooldownMs / 1000}s\nAdmin-only: ${cfg.adminOnly ? 'ON' : 'OFF'}\nAdmins: ${cfg.admins.size}`);
  }
  return sendText(api, event, 'Unknown admin command. Type help to see commands.');
}
const processedMessageIds = new Set();
const threadAiWindow = new Map();
const THREAD_AI_LIMIT = 10;
const THREAD_AI_WINDOW_MS = 10 * 60 * 1000;

function getPhilippinesDateKey() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

function checkAiLimit(uid) {
  const today = getPhilippinesDateKey();
  const rec = aiUsage.get(uid) || { count: 0, date: today };
  if (rec.date !== today) { rec.count = 0; rec.date = today; }
  if (rec.count >= AI_DAILY_LIMIT) return false;
  rec.count++;
  aiUsage.set(uid, rec);
  return true;
}

function getAiUsage(uid) {
  const today = getPhilippinesDateKey();
  const rec = aiUsage.get(uid) || { count: 0, date: today };
  if (rec.date !== today) return 0;
  return rec.count;
}

function syncLiveMaps() {
  liveCommands.clear();
  commands.forEach((v, k) => liveCommands.set(k, v));
  liveCommands._nameMap = commands._nameMap; // Preserve for dedup
  liveEvents.clear();
  events.forEach((v, k) => liveEvents.set(k, v));
}
syncLiveMaps();

const uniqueCount = getUniqueCommands(liveCommands).length;
log('info', `Loaded ${uniqueCount} unique commands, ${events.size} events`);

app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.get('/api/sessions', (req, res) => res.json({ sessions: getSessions() }));
app.get('/api/version', (req, res) => res.json({ version: VERSION }));

app.get('/api/ai-usage', (req, res) => {
  const { uid } = req.query;
  res.json({ used: getAiUsage(uid || 'web'), limit: AI_DAILY_LIMIT, remaining: Math.max(0, AI_DAILY_LIMIT - getAiUsage(uid || 'web')) });
});

app.get('/api/commands', (req, res) => {
  res.json({ commands: getCommandList() });
});
app.get('/api/events', (req, res) => {
  res.json({ events: getEventList() });
});

function getCommandList() {
  const list = [], seen = new Set();
  const source = commands._nameMap || commands;
  for (const [, cmd] of source) {
    if (!seen.has(cmd.config.name)) {
      seen.add(cmd.config.name);
      list.push({ name: cmd.config.name, description: cmd.config.description, category: cmd.config.category, usage: cmd.config.usage });
    }
  }
  return list;
}
function getEventList() {
  return [...events.values()].map(e => ({ name: e.config.name, description: e.config.description, eventType: e.config.eventType }));
}

app.post('/api/add-command', (req, res) => {
  return res.status(410).json({ error: 'Custom commands are disabled. NORA AI 4.8 is the only active command.' });
});

app.post('/api/add-event', (req, res) => {
  const { code } = req.body;
  if (!code) return res.status(400).json({ error: 'No code provided.' });
  try {
    const result = saveAndLoadEvent(code);
    events = loadEvents();
    syncLiveMaps();
    io.emit('events-updated', { events: getEventList() });
    log('success', `Dynamic event added & auto-synced: ${result.name}`);
    res.json({ success: true, name: result.name });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post('/api/simple-ai', (req, res) => {
  if (process.env.NORA_AI_ENABLED === 'false') return res.status(503).json({ reply: 'NORA AI is temporarily disabled by the administrator.' });
  const { message, prefix, uid } = req.body;
  const p = ''; 
  if (!message) return res.json({ reply: 'Please type a message.' });
  const body = message.trim();
  if (p && !body.startsWith(p)) return res.json({ reply: 'Use: ai your question (no prefix).' });
  const args = body.slice(p.length).trim().split(/\s+/);
  const cmdName = args.shift().toLowerCase();
  // AI limit check for 'ai' command
  if (cmdName === 'ai') {
    const webUid = uid || 'web_user';
    if (!checkAiLimit(webUid)) {
      return res.json({ reply: `❌ 𝗔𝗜 𝗟𝗶𝗺𝗶𝘁 𝗥𝗲𝗮𝗰𝗵𝗲𝗱!\n━━━━━━━━━━━━━━━━━━━\n📊 Daily limit: ${AI_DAILY_LIMIT} requests/day\n🕐 Resets at midnight (PHT)\n━━━━━━━━━━━━━━━━━━━\n✨ 𝗣𝗼𝘄𝗲𝗿𝗲𝗱 𝗯𝘆 𝗡𝗼𝗿𝗮 𝗩𝟰.𝟴`, aiUsage: { used: AI_DAILY_LIMIT, limit: AI_DAILY_LIMIT } });
    }
  }
  const cmd = liveCommands.get(cmdName);
  if (!cmd) return res.json({ reply: `❌ Command "${cmdName}" not found.\n\nType ${p}help to see all commands.` });
  const replies = [];
  const fakeApi = {
    sendMessage: (msg, tid, cb) => { replies.push(typeof msg === 'object' ? (msg.body || '[attachment]') : String(msg)); if (typeof cb === 'function') cb(null, { messageID: 'fake_' + Date.now() }); },
    unsendMessage: () => {}
  };
  const fakeEvent = { threadID: 'web', messageID: 'web_msg', senderID: 'web_user', body };
  try {
    const result = cmd.run({ api: fakeApi, event: fakeEvent, args, commands: liveCommands, prefix: p, adminUID: 'web', botStartTime });
    if (result && typeof result.then === 'function') {
      result.then(() => res.json({ reply: replies.join('\n\n') || '✅ Done!', aiUsage: { used: getAiUsage(uid || 'web_user'), limit: AI_DAILY_LIMIT } })).catch(e => res.json({ reply: `❌ Error: ${e.message}` }));
    } else {
      setTimeout(() => res.json({ reply: replies.join('\n\n') || '✅ Done!', aiUsage: { used: getAiUsage(uid || 'web_user'), limit: AI_DAILY_LIMIT } }), 400);
    }
  } catch (e) {
    res.json({ reply: `❌ Error: ${e.message}` });
  }
});

// ===== TIMECHECK: PH Time auto messages =====
let { MESSAGES: timeMsgs } = require('./events/timecheck');
let lastTimeSent = {};

function getPHTime() {
  const now = new Date();
  const ph = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Manila' }));
  return { hour: ph.getHours(), min: ph.getMinutes(), dateStr: ph.toDateString() };
}

function runTimeCheck() {
  const { hour, min, dateStr } = getPHTime();
  for (const msg of timeMsgs) {
    const key = `${msg.hour}:${msg.min}:${dateStr}`;
    if (msg.hour === hour && msg.min === min && !lastTimeSent[key]) {
      lastTimeSent[key] = true;
      // Send to all active threads across all sessions
      for (const [sessionId, threads] of sessionThreads) {
        const api = botApis.get(sessionId);
        if (!api) continue;
        for (const tid of threads) {
          try { api.sendMessage(msg.text, tid); } catch(e) {}
        }
      }
      log('info', `TimeCheck sent: ${hour}:${String(min).padStart(2,'0')} PHT`);
    }
  }
  // Clean old keys
  const today = new Date().toDateString();
  Object.keys(lastTimeSent).forEach(k => { if (!k.endsWith(today)) delete lastTimeSent[k]; });
}
setInterval(runTimeCheck, 60000);

function startBotSession(sessionId, parsedAppState, prefix, adminUID, selectedCommands, selectedEvents, isRestart) {
  if (!login) { io.emit('bot-error', { sessionId, error: 'Facebook login library not available.' }); return; }
  sessionAppStates.set(sessionId, { parsedAppState, prefix, adminUID, selectedCommands, selectedEvents });
  sessionThreads.set(sessionId, new Set());

  login({ appState: parsedAppState }, (err, api) => {
    if (err) {
      log('error', `Bot login failed [${sessionId}]: ${err.message}`);
      io.emit('bot-error', { sessionId, error: err.message });
      return;
    }
    api.setOptions({ listenEvents: true, selfListen: false, logLevel: 'silent' });
    const botUID = api.getCurrentUserID();
    botApis.set(sessionId, api);

    if (!isRestart) {
      addSession(sessionId, { botName: 'NORA V5', prefix: '', adminUID, uid: botUID, selectedCommands, selectedEvents });
    } else {
      updateSession(sessionId, { status: 'active', uid: botUID });
    }
    io.emit('bot-started', { sessionId, botName: 'NORA V5', prefix: '', adminUID, uid: botUID, isRestart });
    log('success', `Bot ${isRestart ? 'restarted' : 'online'} [${sessionId}]`);

    api.listenMqtt((err, event) => {
      if (err) { log('error', `Listen [${sessionId}]: ${err?.message || (typeof err === 'string' ? err : JSON.stringify(err)) || 'Unknown MQTT listener error'}`); return; }
      if (!event || typeof event !== 'object') return;
      updateSession(sessionId, { lastActivity: Date.now() });

      // Track active threads for time-check
      if (event.threadID) sessionThreads.get(sessionId)?.add(event.threadID);

      if (event.type === 'message' || event.type === 'message_reply') {
        // Only respond to explicit user-initiated "ai ..." messages. Ignore duplicate MQTT deliveries.
        if (event.messageID) {
          const messageKey = String(event.messageID);
          if (processedMessageIds.has(messageKey)) return;
          processedMessageIds.add(messageKey);
          if (processedMessageIds.size > 10000) processedMessageIds.clear();
        }
        const body = event.body || '';
        if (!prefix || body.startsWith(prefix)) {
          const args = body.slice(prefix.length).trim().split(/\s+/);
          const cmdName = args.shift().toLowerCase();
          if (cmdName === 'confirm' || cmdName === 'decline' || cmdName === 'accept') {
            const carCommand = liveCommands.get('car');
            if (carCommand) {
              carCommand.run({ api, event, args: [cmdName === 'decline' ? 'decline' : 'accept'], commands: liveCommands, prefix, adminUID, botStartTime });
              return;
            }
          }
          if (cmdName === 'help' || cmdName === '/help' || cmdName === 'admin') {
            handleBuiltInCommand({ api, event, args: [cmdName, ...args], sessionId, ownerUID: adminUID });
            return;
          }
          const cmd = liveCommands.get(cmdName);
          if (cmd) {
            // AI limit check in FB chat too
            if (cmdName === 'ai') {
              const adminCfg = getSessionAdminConfig(sessionId, adminUID);
              if (adminCfg.adminOnly && !isSessionAdmin(adminCfg, event.senderID)) {
                api.sendMessage('⛔ NORA AI is currently for admins only.', String(event.threadID));
                return;
              }
              if (process.env.NORA_AI_ENABLED === 'false') {
                log('warn', 'NORA AI is disabled by NORA_AI_ENABLED=false');
                return;
              }
              // Per-thread burst guard to prevent accidental group-chat flooding.
              const threadKey = String(event.threadID || 'unknown');
              const threadNow = Date.now();
              const threadRec = threadAiWindow.get(threadKey) || { count: 0, startedAt: threadNow };
              if (threadNow - threadRec.startedAt >= THREAD_AI_WINDOW_MS) {
                threadRec.count = 0;
                threadRec.startedAt = threadNow;
              }
              if (threadRec.count >= THREAD_AI_LIMIT) {
                log('warn', `NORA AI thread safety limit reached [${threadKey}]`);
                return;
              }
              threadRec.count++;
              threadAiWindow.set(threadKey, threadRec);
              const aiUser = String(event.senderID || 'unknown');
              const aiNow = Date.now();
              const aiLast = aiLastRequest.get(aiUser) || 0;
              if (aiNow - aiLast < aiCooldownMs) {
                const wait = Math.ceil((aiCooldownMs - (aiNow - aiLast)) / 1000);
                api.sendMessage(`Please wait ${wait}s before sending another AI request.`, String(event.threadID)).catch(e => log('error', `Reply send failed [${sessionId}]: ${e.message}`));
                return;
              }
              aiLastRequest.set(aiUser, aiNow);
              if (aiLastRequest.size > 5000) {
                for (const [key, time] of aiLastRequest) if (aiNow - time > 3600000) aiLastRequest.delete(key);
              }
              if (!checkAiLimit(event.senderID)) {
                api.sendMessage(`❌ 𝗔𝗜 𝗟𝗶𝗺𝗶𝘁 𝗥𝗲𝗮𝗰𝗵𝗲𝗱!\n━━━━━━━━━━━━━━━━━━━\n📊 Daily limit: ${AI_DAILY_LIMIT} requests/day\n🕐 Resets at midnight (PHT)\n✨ 𝗡𝗢𝗥𝗔 𝗔𝗜 𝗩𝟰.𝟴`, String(event.threadID));
                return;
              }
            }
            try {
              cmd.run({ api, event, args, commands: liveCommands, prefix, adminUID, botStartTime });
              const sess = getSessions().find(s => s.id === sessionId);
              updateSession(sessionId, { messageCount: (sess?.messageCount || 0) + 1 });
              io.emit('bot-message', { sessionId, type: 'command', command: cmdName, from: event.senderID, time: Date.now() });
            } catch(e) { log('error', `Cmd error ${cmdName}: ${e.message}`); }
          }
        }
      } else {
        for (const [, evt] of liveEvents) {
          if (evt.config.eventType && evt.config.eventType.includes(event.type)) {
            try { evt.run({ api, event, adminUID }); } catch(e) {}
          }
        }
      }
      io.emit('session-update', { sessions: getSessions() });
    });
  });
}

app.post('/api/start-bot', async (req, res) => {
  if (!login) return res.status(500).json({ error: 'Facebook login library not available.' });
  const { appState, adminUID, selectedCommands, selectedEvents } = req.body;
  const prefix = '';
  if (!appState) return res.status(400).json({ error: 'AppState is required.' });
  
  if (!adminUID) return res.status(400).json({ error: 'Admin UID is required.' });
  let parsedAppState;
  try { parsedAppState = parseAppState(appState); } catch (e) { return res.status(400).json({ error: e.message }); }
  const sessionId = generateSessionId();
  res.json({ success: true, sessionId, message: 'Bot is starting...' });
  setTimeout(() => startBotSession(sessionId, parsedAppState, prefix, adminUID, selectedCommands, selectedEvents, false), 500);
});

app.post('/api/restart-bot', (req, res) => {
  const { sessionId } = req.body;
  if (!sessionId) return res.status(400).json({ error: 'Session ID required.' });
  const stored = sessionAppStates.get(sessionId);
  if (!stored) return res.status(404).json({ error: 'Session not found or expired.' });
  updateSession(sessionId, { status: 'restarting' });
  io.emit('bot-restarting', { sessionId });
  res.json({ success: true, message: 'Restarting bot...' });
  setTimeout(() => startBotSession(sessionId, stored.parsedAppState, stored.prefix, stored.adminUID, stored.selectedCommands, stored.selectedEvents, true), 800);
});

app.post('/api/stop-bot', (req, res) => {
  const { sessionId } = req.body;
  if (!sessionId) return res.status(400).json({ error: 'Session ID required.' });
  removeSession(sessionId);
  sessionAppStates.delete(sessionId);
  sessionAdminConfig.delete(sessionId);
  botApis.delete(sessionId);
  sessionThreads.delete(sessionId);
  io.emit('bot-stopped', { sessionId });
  res.json({ success: true });
});

io.on('connection', (socket) => {
  socket.emit('session-update', { sessions: getSessions() });
  socket.emit('commands-updated', { commands: getCommandList() });
  socket.emit('events-updated', { events: getEventList() });
  socket.emit('version', { version: VERSION });
});

setInterval(() => { io.emit('session-update', { sessions: getSessions() }); }, 5000);

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    log('error', `Port ${PORT} in use, retrying in 3s...`);
    setTimeout(() => server.listen(PORT, '0.0.0.0'), 3000);
  }
});

server.listen(PORT, '0.0.0.0', () => {
  log('success', `NORA AI 4.8 Dashboard → http://0.0.0.0:${PORT}`);
});
