const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

const DATA_DIR = path.join(__dirname, '..', 'data');
const DATA_FILE = path.join(DATA_DIR, 'car-game.json');
let savedPlayers = {};
try { savedPlayers = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch (_) {}
const players = new Map(Object.entries(savedPlayers));
const invitations = new Map();
function savePlayers() {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(DATA_FILE, JSON.stringify(Object.fromEntries(players), null, 2));
  } catch (e) { console.error('[NORA GAMES] Could not save player data:', e.message); }
}
const cars = [
  { id:'vios', brand:'Toyota', model:'Vios', type:'Sedan', price:680000, speed:62, accel:60, handling:68 },
  { id:'wigo', brand:'Toyota', model:'Wigo', type:'Hatchback', price:520000, speed:55, accel:58, handling:75 },
  { id:'corolla', brand:'Toyota', model:'Corolla Altis', type:'Sedan', price:1450000, speed:75, accel:72, handling:78 },
  { id:'hilux', brand:'Toyota', model:'Hilux', type:'Pickup', price:1650000, speed:72, accel:68, handling:65 },
  { id:'fortuner', brand:'Toyota', model:'Fortuner', type:'SUV', price:1850000, speed:76, accel:72, handling:68 },
  { id:'civic', brand:'Honda', model:'Civic RS', type:'Sedan', price:1790000, speed:86, accel:84, handling:88 },
  { id:'city', brand:'Honda', model:'City', type:'Sedan', price:980000, speed:68, accel:70, handling:76 },
  { id:'brv', brand:'Honda', model:'BR-V', type:'SUV', price:1250000, speed:68, accel:67, handling:70 },
  { id:'mirage', brand:'Mitsubishi', model:'Mirage G4', type:'Sedan', price:760000, speed:59, accel:58, handling:70 },
  { id:'xpander', brand:'Mitsubishi', model:'Xpander', type:'MPV', price:1150000, speed:65, accel:64, handling:68 },
  { id:'montero', brand:'Mitsubishi', model:'Montero Sport', type:'SUV', price:1850000, speed:78, accel:74, handling:72 },
  { id:'navara', brand:'Nissan', model:'Navara', type:'Pickup', price:1550000, speed:73, accel:70, handling:67 },
  { id:'terra', brand:'Nissan', model:'Terra', type:'SUV', price:1750000, speed:75, accel:72, handling:70 },
  { id:'ranger', brand:'Ford', model:'Ranger', type:'Pickup', price:1750000, speed:80, accel:76, handling:72 },
  { id:'everest', brand:'Ford', model:'Everest', type:'SUV', price:1950000, speed:79, accel:75, handling:72 },
  { id:'mazda3', brand:'Mazda', model:'Mazda 3', type:'Sedan', price:1650000, speed:82, accel:80, handling:87 },
  { id:'cx5', brand:'Mazda', model:'CX-5', type:'SUV', price:1850000, speed:78, accel:74, handling:82 },
  { id:'swift', brand:'Suzuki', model:'Swift', type:'Hatchback', price:850000, speed:68, accel:69, handling:80 },
  { id:'jimny', brand:'Suzuki', model:'Jimny', type:'4x4', price:1250000, speed:62, accel:60, handling:82 },
  { id:'brio', brand:'Honda', model:'Brio', type:'Hatchback', price:740000, speed:64, accel:65, handling:78 },
  { id:'bmw3', brand:'BMW', model:'3 Series', type:'Luxury Sedan', price:3200000, speed:91, accel:90, handling:92 },
  { id:'benzc', brand:'Mercedes-Benz', model:'C-Class', type:'Luxury Sedan', price:3600000, speed:90, accel:89, handling:90 },
  { id:'mustang', brand:'Ford', model:'Mustang', type:'Sports Car', price:4200000, speed:96, accel:95, handling:91 },
  { id:'supra', brand:'Toyota', model:'GR Supra', type:'Sports Car', price:5200000, speed:98, accel:97, handling:96 },
  { id:'yamaha-r15', brand:'Yamaha', model:'YZF-R15', type:'Motorcycle', price:165000, speed:84, accel:86, handling:90 },
  { id:'yamaha-mio', brand:'Yamaha', model:'Mio Gear', type:'Scooter', price:80000, speed:58, accel:62, handling:78 },
  { id:'yamaha-mt', brand:'Yamaha', model:'MT-15', type:'Motorcycle', price:175000, speed:86, accel:88, handling:91 },
  { id:'honda-click', brand:'Honda', model:'Click 160', type:'Scooter', price:125000, speed:70, accel:74, handling:83 },
  { id:'honda-cbr', brand:'Honda', model:'CBR150R', type:'Motorcycle', price:160000, speed:83, accel:84, handling:89 },
  { id:'kawasaki-ninja', brand:'Kawasaki', model:'Ninja 400', type:'Motorcycle', price:340000, speed:93, accel:92, handling:94 }
];

function player(uid) {
  const key = String(uid);
  if (!players.has(key)) { players.set(key, { balance: 2000000, garage: [], selected: null, wins: 0, losses: 0 }); savePlayers(); }
  return players.get(key);
}
function money(n) { return '₱' + Math.round(n).toLocaleString('en-PH'); }
function send(api, event, msg) { return api.sendMessage(String(msg), String(event.threadID)); }
function getMention(event) {
  const m = event.mentions || event.mentionedUsers || {};
  if (Array.isArray(m) && m.length) return { uid: String(m[0].id || m[0].userID || ''), tag: String(m[0].tag || m[0].name || 'friend') };
  const ids = Object.keys(m);
  if (ids.length) {
    const value = m[ids[0]];
    return { uid: String(value && typeof value === 'object' ? (value.id || value.userID || ids[0]) : ids[0]), tag: String(value && typeof value === 'object' ? (value.tag || value.name || 'friend') : (value || 'friend')) };
  }
  return null;
}
function sendRaceInvite(api, event, target, displayTag) {
  const tag = String(displayTag || '@friend').startsWith('@') ? String(displayTag || '@friend') : '@' + String(displayTag || 'friend');
  const body = '🏁 ' + tag + ' — NORA CAR RACING INVITATION!\nYour friend challenges you to a race.\nReply: car accept or car decline\nInvitation expires in 2 minutes.';
  const mention = { tag: tag, id: String(target), fromIndex: body.indexOf(tag) };
  return api.sendMessage({ body: body, mentions: [mention] }, String(event.threadID));
}
function carById(id) { return cars.find(c => c.id === String(id || '').toLowerCase() || c.model.toLowerCase() === String(id || '').toLowerCase()); }
function selected(p) { return p.garage.find(c => c.id === p.selected) || p.garage[0] || null; }
function stats(c) { return '⚡ Speed ' + c.speed + ' | 🚀 Accel ' + c.accel + ' | 🛞 Handling ' + c.handling; }
function makeCarPng(c) {
  const w = 640, h = 360;
  const pixels = Buffer.alloc(w * h * 4);
  const palette = [[239,35,60],[22,119,255],[244,162,97],[54,201,143],[155,93,229]];
  const color = palette[Math.abs(c.model.length) % palette.length];
  function px(x,y,r,g,b,a) {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const i = (y * w + x) * 4;
    pixels[i] = r; pixels[i+1] = g; pixels[i+2] = b; pixels[i+3] = a === undefined ? 255 : a;
  }
  for (let y=0; y<h; y++) for (let x=0; x<w; x++) {
    const t = y / h;
    px(x,y,Math.round(15-8*t),Math.round(31-18*t),Math.round(62-36*t));
  }
  function rect(x1,y1,x2,y2,col) {
    for(let y=y1;y<=y2;y++) for(let x=x1;x<=x2;x++) px(x,y,col[0],col[1],col[2]);
  }
  function ellipse(cx,cy,rx,ry,col) {
    for(let y=Math.max(0,cy-ry);y<=Math.min(h-1,cy+ry);y++) for(let x=Math.max(0,cx-rx);x<=Math.min(w-1,cx+rx);x++) {
      const dx=(x-cx)/rx, dy=(y-cy)/ry;
      if(dx*dx+dy*dy<=1) px(x,y,col[0],col[1],col[2]);
    }
  }
  function polygon(points,col) {
    let minY=h,maxY=0,minX=w,maxX=0;
    for(const p of points){minX=Math.min(minX,p[0]);maxX=Math.max(maxX,p[0]);minY=Math.min(minY,p[1]);maxY=Math.max(maxY,p[1]);}
    for(let y=Math.max(0,minY);y<=Math.min(h-1,maxY);y++) for(let x=Math.max(0,minX);x<=Math.min(w-1,maxX);x++){
      let inside=false;
      for(let i=0,j=points.length-1;i<points.length;j=i++){
        const xi=points[i][0],yi=points[i][1],xj=points[j][0],yj=points[j][1];
        if(((yi>y)!==(yj>y))&&(x<(xj-xi)*(y-yi)/(yj-yi+0.00001)+xi)) inside=!inside;
      }
      if(inside) px(x,y,col[0],col[1],col[2]);
    }
  }
  rect(0,265,w,360,[11,20,35]);
  for(let x=30;x<w;x+=120) rect(x,307,x+55,311,[65,92,124]);
  // Body and windows
  polygon([[70,245],[112,192],[190,155],[405,155],[485,198],[555,222],[575,258],[560,282],[72,282],[55,265]],[color[0],color[1],color[2]]);
  polygon([[175,190],[211,164],[388,164],[442,195]],[8,22,43]);
  rect(210,195,440,199,[153,205,255]);
  ellipse(175,275,49,49,[4,8,15]); ellipse(175,275,22,22,[180,196,215]);
  ellipse(465,275,49,49,[4,8,15]); ellipse(465,275,22,22,[180,196,215]);
  rect(76,238,122,247,[255,245,190]); rect(518,238,557,247,[255,55,65]);
  rect(0,0,w,8,[25,190,255]);
  // Tiny skyline lights
  for(let i=0;i<18;i++){const x=20+i*35;rect(x,70+(i%4)*17,x+8,72+(i%4)*17,[35,110,180]);}
  function crc32(buf) {
    let crc = 0xffffffff;
    for (const b of buf) {
      crc ^= b;
      for (let k=0;k<8;k++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }
  function chunk(type,data) {
    const name=Buffer.from(type), len=Buffer.alloc(4), crc=Buffer.alloc(4);
    len.writeUInt32BE(data.length,0);
    const payload=Buffer.concat([name,data]);
    crc.writeUInt32BE(crc32(payload),0);
    return Buffer.concat([len,payload,crc]);
  }
  const raw=Buffer.alloc((w*4+1)*h);
  for(let y=0;y<h;y++) {
    const row=y*(w*4+1); raw[row]=0;
    pixels.copy(raw,row+1,y*w*4,(y+1)*w*4);
  }
  const ihdr=Buffer.alloc(13);
  ihdr.writeUInt32BE(w,0); ihdr.writeUInt32BE(h,4);
  ihdr[8]=8; ihdr[9]=6; ihdr[10]=0; ihdr[11]=0; ihdr[12]=0;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),chunk('IDAT',zlib.deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
}
async function sendCarCard(api, event, c, p) {
  const file = path.join(os.tmpdir(), 'nora-car-' + String(event.senderID) + '-' + Date.now() + '.png');
  fs.writeFileSync(file, makeCarPng(c));
  try {
    await api.sendMessage({ body: '🚘 ' + c.brand + ' ' + c.model + '\n' + c.type + ' • Game value ' + money(c.price) + '\n' + stats(c) + '\nUpgrade level: ' + (c.level || 0), attachment: fs.createReadStream(file) }, String(event.threadID));
  } catch (e) {
    await send(api, event, '🚘 ' + c.brand + ' ' + c.model + '\n' + c.type + ' • ' + money(c.price) + '\n' + stats(c));
  }
  setTimeout(() => { try { fs.unlinkSync(file); } catch (_) {} }, 60000);
}
function mentionUid(event, args) {
  const m = getMention(event);
  if (m && m.uid) return m.uid;
  const maybe = String(args[0] || '');
  return /^\d{5,}$/.test(maybe) ? maybe : null;
}

module.exports = {
  config: { name: 'car', aliases: ['cars','game','games'], description: 'Car shop, garage, upgrades, racing and mini games', usage: 'car shop|list|buy|balance|check|upgrade|sell|race|accept|decline', category: 'Games' },
  async run({ api, event, args }) {
    const uid = String(event.senderID || '');
    const p = player(uid);
    const sub = String(args[0] || 'help').toLowerCase();

    if (sub === 'help') return send(api, event,
      '🏁 NORA CAR GAMES\ncar shop | car list [brand] | car balance\ncar buy <ID> | car garage | car check <ID>\ncar use <ID> | car upgrade speed|accel|handling\ncar sell <ID> <amount> | car race @friend\ncar accept | car decline\nMini games: game dice | game coin | game slots | game rps\nNew players start with ' + money(2000000));

    if (sub === 'balance' || sub === 'wallet') return send(api, event, '💰 CAR WALLET\nBalance: ' + money(p.balance) + '\n🏆 Wins: ' + p.wins + ' | Losses: ' + p.losses);

    if (sub === 'shop' || sub === 'list') {
      const filter = args.slice(1).join(' ').toLowerCase();
      const list = cars.filter(c => !filter || (c.brand + ' ' + c.model + ' ' + c.type).toLowerCase().includes(filter));
      if (!list.length) return send(api, event, 'No cars found for that brand/model.');
      return send(api, event, '🏬 NORA CAR SHOP / VEHICLE LIST\n' + list.map(c => c.id.toUpperCase() + ' — ' + c.brand + ' ' + c.model + ' (' + c.type + ') • ' + money(c.price)).join('\n') + '\n\nPrices are sample in-game values, not official dealer quotations.\nBuy: car buy <ID>');
    }

    if (sub === 'buy') {
      const c = carById(args[1]);
      if (!c) return send(api, event, 'Car ID not found. Type car list.');
      if (p.garage.some(x => x.id === c.id)) return send(api, event, 'You already own this vehicle.');
      if (p.balance < c.price) return send(api, event, 'Not enough balance. Need ' + money(c.price) + '.');
      p.balance -= c.price;
      p.garage.push({ ...c, level: 0 });
      p.selected = c.id;
      savePlayers();
      return send(api, event, '✅ Purchased ' + c.brand + ' ' + c.model + '!\nRemaining balance: ' + money(p.balance) + '\nUse car check ' + c.id + ' to view your car.');
    }

    if (sub === 'garage') return send(api, event, '🚘 YOUR GARAGE\n' + (p.garage.length ? p.garage.map(c => c.id.toUpperCase() + ' — ' + c.brand + ' ' + c.model + (c.id === p.selected ? ' ⭐ ACTIVE' : '')).join('\n') : 'No cars yet. Visit car shop!'));

    if (sub === 'check' || sub === 'view') {
      const c = args[1] ? p.garage.find(x => x.id === String(args[1]).toLowerCase()) || carById(args[1]) : selected(p);
      if (!c) return send(api, event, 'Car not found. Buy one with car buy <ID>.');
      return sendCarCard(api, event, c, p);
    }

    if (sub === 'use' || sub === 'select') {
      const c = p.garage.find(x => x.id === String(args[1] || '').toLowerCase());
      if (!c) return send(api, event, 'That car is not in your garage.');
      p.selected = c.id;
      return send(api, event, '⭐ Active car: ' + c.brand + ' ' + c.model);
    }

    if (sub === 'upgrade') {
      const c = selected(p);
      if (!c) return send(api, event, 'Buy a car first.');
      const stat = String(args[1] || '').toLowerCase();
      if (!['speed','accel','handling'].includes(stat)) return send(api, event, 'Usage: car upgrade speed|accel|handling');
      const cost = 50000 + (c.level || 0) * 25000;
      if (p.balance < cost) return send(api, event, 'Upgrade costs ' + money(cost) + '. Your balance: ' + money(p.balance));
      if (c[stat] >= 100) return send(api, event, 'That stat is already maxed.');
      p.balance -= cost;
      c[stat] = Math.min(100, c[stat] + 5);
      c.level = (c.level || 0) + 1;
      savePlayers();
      return send(api, event, '🔧 Upgrade complete!\n' + c.brand + ' ' + c.model + '\n' + stats(c) + '\nCost: ' + money(cost) + '\nBalance: ' + money(p.balance));
    }

    if (sub === 'sell') {
      const c = p.garage.find(x => x.id === String(args[1] || '').toLowerCase());
      const amount = Number(String(args[2] || '').replace(/[₱,]/g, ''));
      if (!c) return send(api, event, 'Usage: car sell <ID> <amount>. Car must be in your garage.');
      if (!Number.isSafeInteger(amount) || amount <= 0 || amount > c.price) return send(api, event, 'Enter a valid amount from ₱1 up to ' + money(c.price) + '.');
      p.garage = p.garage.filter(x => x.id !== c.id);
      if (p.selected === c.id) p.selected = p.garage[0]?.id || null;
      p.balance += amount;
      savePlayers();
      return send(api, event, '💸 Sold ' + c.brand + ' ' + c.model + ' for ' + money(amount) + '\nNew balance: ' + money(p.balance));
    }

    if (sub === 'race') {
      const target = mentionUid(event, args);
      if (!target || target === uid) return send(api, event, 'Tag a friend to invite: car race @friend');
      if (!selected(p)) return send(api, event, 'Buy a car first before racing.');
      const other = player(target);
      if (!selected(other)) return send(api, event, 'Your friend needs to buy a car before accepting.');
      const key = String(event.threadID) + ':' + target;
      invitations.set(key, { from: uid, to: target, threadID: String(event.threadID), createdAt: Date.now() });
      const friend = getMention(event);
      return sendRaceInvite(api, event, target, friend && friend.tag);
    }

    if (sub === 'accept' || sub === 'decline') {
      const key = String(event.threadID) + ':' + uid;
      const invite = invitations.get(key);
      if (!invite || Date.now() - invite.createdAt > 120000) {
        invitations.delete(key);
        return send(api, event, 'No active race invitation found for you.');
      }
      invitations.delete(key);
      if (sub === 'decline') return send(api, event, '❌ Race invitation declined.');
      const a = player(invite.from), b = player(uid);
      const ca = selected(a), cb = selected(b);
      if (!ca || !cb) return send(api, event, 'Both racers need an active car.');
      const scoreA = ca.speed + ca.accel + ca.handling + Math.random() * 30;
      const scoreB = cb.speed + cb.accel + cb.handling + Math.random() * 30;
      const winner = scoreA >= scoreB ? invite.from : uid;
      const reward = 25000;
      player(winner).balance += reward;
      if (winner === invite.from) { a.wins++; b.losses++; } else { b.wins++; a.losses++; }
      savePlayers();
      return send(api, event, '🏎️ RACE FINISHED!\n' + ca.brand + ' ' + ca.model + ' vs ' + cb.brand + ' ' + cb.model + '\n🏆 Winner UID: ' + winner + '\nReward: ' + money(reward) + '\nYour balance: ' + money(p.balance));
    }

    if (sub === 'dice' || sub === 'coin' || sub === 'slots' || sub === 'rps') {
      const game = sub;
      if (game === 'dice') {
        const roll = 1 + Math.floor(Math.random() * 6);
        return send(api, event, '🎲 You rolled ' + roll + '!');
      }
      if (game === 'coin') return send(api, event, '🪙 Coin toss: ' + (Math.random() < 0.5 ? 'HEADS' : 'TAILS'));
      if (game === 'slots') {
        const symbols = ['🍒','🍋','🔔','⭐','7️⃣'];
        const result = [0,0,0].map(() => symbols[Math.floor(Math.random() * symbols.length)]);
        const win = result.every(x => x === result[0]);
        if (win) p.balance += 10000;
        savePlayers();
        return send(api, event, '🎰 ' + result.join(' | ') + (win ? '\nJACKPOT! +₱10,000' : '\nTry again!') + '\nBalance: ' + money(p.balance));
      }
      const choices = ['rock','paper','scissors'];
      const choice = String(args[1] || '').toLowerCase();
      if (!choices.includes(choice)) return send(api, event, 'Usage: game rps rock|paper|scissors');
      const bot = choices[Math.floor(Math.random() * 3)];
      const result = choice === bot ? 'DRAW' : ((choice === 'rock' && bot === 'scissors') || (choice === 'paper' && bot === 'rock') || (choice === 'scissors' && bot === 'paper')) ? 'YOU WIN' : 'YOU LOSE';
      if (result === 'YOU WIN') p.balance += 5000;
      if (result === 'YOU LOSE') p.balance = Math.max(0, p.balance - 1000);
      savePlayers();
      return send(api, event, '✊ You: ' + choice + '\n🤖 NORA: ' + bot + '\n' + result + '\nBalance: ' + money(p.balance));
    }

    return send(api, event, 'Unknown game command. Type car help or game dice|coin|slots|rps.');
  }
};
