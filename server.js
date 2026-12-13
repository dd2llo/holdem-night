// 친구들과 하는 홀덤 — 서버 (Node.js 18+, 외부 패키지 없음)
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Table } = require('./poker');

const PORT = process.env.PORT || 3000;
const rooms = new Map();
const INDEX = path.join(__dirname, 'public', 'index.html');

const rid = n => crypto.randomBytes(n).toString('hex');
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newCode() {
  for (;;) {
    let c = '';
    for (let i = 0; i < 5; i++) c += CODE_CHARS[crypto.randomInt(CODE_CHARS.length)];
    if (!rooms.has(c)) return c;
  }
}
const clean = (s, n) => String(s || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n);
const int = (v, lo, hi, d) => { const x = Math.floor(Number(v)); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d; };

function createRoom(settings) {
  const code = newCode();
  const room = { code, members: new Map(), clients: new Set(), hostId: null, chat: [], lastActive: Date.now() };
  room.table = new Table(settings, () => broadcast(room));
  rooms.set(code, room);
  return room;
}

function stateFor(room, pid) {
  const v = room.table.view(pid);
  v.room = room.code;
  v.you = pid;
  v.hostId = room.hostId;
  v.chat = room.chat.slice(-50);
  v.online = [...new Set([...room.clients].map(c => c.pid))];
  v.now = Date.now();
  return v;
}

function broadcast(room) {
  room.lastActive = Date.now();
  for (const c of room.clients) {
    try { c.res.write(`data: ${JSON.stringify(stateFor(room, c.pid))}\n\n`); } catch {}
  }
}

function auth(body) {
  const room = rooms.get(String(body.room || '').toUpperCase());
  if (!room) throw new Error('방을 찾을 수 없어요');
  const m = room.members.get(body.pid);
  if (!m || m.token !== body.token) throw new Error('인증 실패 — 다시 입장해 주세요');
  return { room, pid: body.pid };
}

function ensureHost(room) {
  if (room.hostId && room.table.p(room.hostId)) return;
  room.hostId = room.table.players[0] ? room.table.players[0].id : null;
}

const api = {
  create(b) {
    const name = clean(b.name, 12);
    if (!name) throw new Error('닉네임을 입력하세요');
    const bb = int(b.bb, 2, 100000, 20);
    const room = createRoom({
      bb, sb: Math.max(1, Math.floor(bb / 2)),
      startChips: int(b.startChips, bb * 10, 10000000, 1000),
      turnTime: int(b.turnTime, 10, 300, 40),
    });
    const pid = rid(8), token = rid(16);
    room.members.set(pid, { token, name });
    room.table.addPlayer(pid, name);
    room.hostId = pid;
    return { room: room.code, pid, token };
  },
  join(b) {
    const room = rooms.get(String(b.room || '').toUpperCase().trim());
    if (!room) throw new Error('방 코드를 확인해 주세요');
    const name = clean(b.name, 12);
    if (!name) throw new Error('닉네임을 입력하세요');
    if (room.table.players.some(p => p.name === name)) throw new Error('이미 같은 닉네임이 있어요');
    const pid = rid(8), token = rid(16);
    room.table.addPlayer(pid, name);
    room.members.set(pid, { token, name });
    ensureHost(room);
    broadcast(room);
    return { room: room.code, pid, token };
  },
  action(b) {
    const { room, pid } = auth(b);
    room.table.act(pid, String(b.type), b.amount);
    broadcast(room);
    return {};
  },
  start(b) {
    const { room, pid } = auth(b);
    if (pid !== room.hostId) throw new Error('방장만 시작할 수 있어요');
    if (room.table.eligible().length < 2) throw new Error('칩이 있는 플레이어가 2명 이상 필요해요');
    room.table.start();
    room.table.addLog('게임 시작!');
    broadcast(room);
    return {};
  },
  pause(b) {
    const { room, pid } = auth(b);
    if (pid !== room.hostId) throw new Error('방장만 할 수 있어요');
    room.table.pause();
    room.table.addLog('이번 핸드가 끝나면 일시정지해요');
    broadcast(room);
    return {};
  },
  settings(b) {
    const { room, pid } = auth(b);
    if (pid !== room.hostId) throw new Error('방장만 할 수 있어요');
    const s = room.table.settings;
    const bb = int(b.bb, 2, 100000, s.bb);
    s.bb = bb; s.sb = Math.max(1, Math.floor(bb / 2));
    s.turnTime = int(b.turnTime, 10, 300, s.turnTime);
    room.table.addLog(`블라인드 ${s.sb}/${s.bb}, 제한시간 ${s.turnTime}초 (다음 핸드부터)`);
    broadcast(room);
    return {};
  },
  rebuy(b) {
    const { room, pid } = auth(b);
    room.table.rebuy(pid);
    broadcast(room);
    return {};
  },
  sitout(b) {
    const { room, pid } = auth(b);
    room.table.setSitOut(pid, !!b.value);
    broadcast(room);
    return {};
  },
  kick(b) {
    const { room, pid } = auth(b);
    if (pid !== room.hostId) throw new Error('방장만 할 수 있어요');
    if (b.target === pid) throw new Error('자기 자신은 내보낼 수 없어요');
    room.table.removePlayer(b.target, '방장에 의해 나갔어요');
    room.members.delete(b.target);
    broadcast(room);
    return {};
  },
  leave(b) {
    const { room, pid } = auth(b);
    room.table.removePlayer(pid);
    room.members.delete(pid);
    if (room.hostId === pid) { room.hostId = null; ensureHost(room); }
    broadcast(room);
    return {};
  },
  chat(b) {
    const { room, pid } = auth(b);
    const text = clean(b.text, 200);
    if (!text) return {};
    room.chat.push({ t: Date.now(), name: room.members.get(pid).name, text });
    if (room.chat.length > 100) room.chat.shift();
    broadcast(room);
    return {};
  },
};

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', ch => { data += ch; if (data.length > 10000) { reject(new Error('too large')); req.destroy(); } });
    req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch { reject(new Error('bad json')); } });
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
      return fs.createReadStream(INDEX).pipe(res);
    }
    if (req.method === 'GET' && url.pathname === '/health') { res.writeHead(200); return res.end('ok'); }
    if (req.method === 'GET' && url.pathname === '/events') {
      const body = { room: url.searchParams.get('room'), pid: url.searchParams.get('pid'), token: url.searchParams.get('token') };
      let room, pid;
      try { ({ room, pid } = auth(body)); } catch (e) {
        res.writeHead(401, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end(e.message);
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      res.write('retry: 2000\n\n');
      const client = { res, pid };
      room.clients.add(client);
      broadcast(room);
      req.on('close', () => { room.clients.delete(client); broadcast(room); });
      return;
    }
    if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
      const fn = api[url.pathname.slice(5)];
      if (!fn) { res.writeHead(404); return res.end(); }
      const body = await readBody(req);
      const out = fn(body);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(out));
    }
    res.writeHead(404); res.end('Not found');
  } catch (e) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: e.message || '오류' }));
  }
});

// 시간 초과 처리 + 연결 유지 + 오래된 방 정리
setInterval(() => {
  for (const room of rooms.values()) {
    try { if (room.table.tick()) broadcast(room); } catch (e) { console.error(e); }
  }
}, 1000);
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    for (const c of room.clients) { try { c.res.write(': ping\n\n'); } catch {} }
    if (room.clients.size === 0 && now - room.lastActive > 3 * 3600 * 1000) { room.table.destroy(); rooms.delete(code); }
  }
}, 20000);

if (require.main === module) server.listen(PORT, () => console.log(`홀덤 서버 실행 중: http://localhost:${PORT}`));
module.exports = { server, rooms };
