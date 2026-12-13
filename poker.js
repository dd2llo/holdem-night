// 텍사스 홀덤 (노리밋) 게임 엔진 — 외부 의존성 없음
'use strict';
const crypto = require('crypto');

const RANKS = '23456789TJQKA';
const SUITS = 'shdc';
const HAND_NAMES = ['하이카드', '원페어', '투페어', '트리플', '스트레이트', '플러시', '풀하우스', '포카드', '스트레이트 플러시'];

function newDeck() {
  const d = [];
  for (const r of RANKS) for (const s of SUITS) d.push(r + s);
  for (let i = d.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [d[i], d[j]] = [d[j], d[i]];
  }
  return d;
}

const val = c => RANKS.indexOf(c[0]) + 2;

// 5장 평가 → [족보, 타이브레이커...] (사전순 비교)
function eval5(cards) {
  const vs = cards.map(val).sort((a, b) => b - a);
  const flush = cards.every(c => c[1] === cards[0][1]);
  const uniq = [...new Set(vs)];
  let straightHigh = 0;
  if (uniq.length === 5) {
    if (vs[0] - vs[4] === 4) straightHigh = vs[0];
    else if (vs[0] === 14 && vs[1] === 5) straightHigh = 5; // A-2-3-4-5
  }
  if (straightHigh && flush) return [8, straightHigh];
  const cnt = {};
  for (const v of vs) cnt[v] = (cnt[v] || 0) + 1;
  const groups = Object.entries(cnt).map(([v, c]) => [c, +v]).sort((a, b) => b[0] - a[0] || b[1] - a[1]);
  const kick = groups.map(g => g[1]);
  if (groups[0][0] === 4) return [7, ...kick];
  if (groups[0][0] === 3 && groups[1][0] === 2) return [6, ...kick];
  if (flush) return [5, ...vs];
  if (straightHigh) return [4, straightHigh];
  if (groups[0][0] === 3) return [3, ...kick];
  if (groups[0][0] === 2 && groups[1][0] === 2) return [2, ...kick];
  if (groups[0][0] === 2) return [1, ...kick];
  return [0, ...vs];
}

function cmp(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] || 0) - (b[i] || 0);
    if (d) return d;
  }
  return 0;
}

function best(cards) {
  let top = null, topCards = null;
  const n = cards.length;
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++)
    for (let d = c + 1; d < n; d++) for (let e = d + 1; e < n; e++) {
      const five = [cards[a], cards[b], cards[c], cards[d], cards[e]];
      const s = eval5(five);
      if (!top || cmp(s, top) > 0) { top = s; topCards = five; }
    }
  return { score: top, cards: topCards, name: handName(top) };
}

function handName(score) {
  if (score[0] === 8 && score[1] === 14) return '로열 플러시';
  return HAND_NAMES[score[0]];
}

// ───────────────────────── 테이블 ─────────────────────────
class Table {
  constructor({ sb = 10, bb = 20, startChips = 1000, turnTime = 40 } = {}, onChange = () => {}) {
    this.settings = { sb, bb, startChips, turnTime };
    this.players = []; // 좌석 순서
    this.hand = null;
    this.handNo = 0;
    this.lastDealer = null;
    this.running = false;
    this.log = [];
    this.onChange = onChange;
    this.timers = new Set();
  }

  p(id) { return this.players.find(x => x.id === id); }
  addLog(msg) { this.log.push({ t: Date.now(), msg }); if (this.log.length > 80) this.log.shift(); }
  later(fn, ms) {
    const t = setTimeout(() => { this.timers.delete(t); fn(); this.onChange(); }, ms);
    this.timers.add(t);
  }
  destroy() { for (const t of this.timers) clearTimeout(t); this.timers.clear(); }

  addPlayer(id, name) {
    if (this.players.length >= 9) throw new Error('자리가 꽉 찼어요 (최대 9명)');
    const pl = { id, name, chips: this.settings.startChips, buyins: 1, sitOut: false, leaving: false };
    this.players.push(pl);
    this.addLog(`${name} 님이 입장했어요`);
    return pl;
  }

  removePlayer(id, reason = '퇴장했어요') {
    const pl = this.p(id);
    if (!pl) return;
    this.addLog(`${pl.name} 님이 ${reason}`);
    if (this.inHand(id)) {
      pl.leaving = true;
      this.forceFold(id);
    } else {
      this.players = this.players.filter(x => x.id !== id);
    }
  }

  inHand(id) {
    const h = this.hand;
    return !!(h && h.stage !== 'done' && h.order.includes(id));
  }

  rebuy(id) {
    const pl = this.p(id);
    if (!pl) throw new Error('플레이어 없음');
    if (pl.chips > 0) throw new Error('칩이 0일 때만 리바이할 수 있어요');
    if (this.inHand(id)) throw new Error('핸드가 끝난 뒤에 리바이하세요');
    pl.chips = this.settings.startChips;
    pl.buyins++;
    this.addLog(`${pl.name} 님이 리바이했어요 (+${this.settings.startChips})`);
    this.maybeStart();
  }

  setSitOut(id, v) {
    const pl = this.p(id);
    if (pl) pl.sitOut = !!v;
    if (!v) this.maybeStart();
  }

  eligible() { return this.players.filter(x => x.chips > 0 && !x.sitOut && !x.leaving); }

  start() { this.running = true; this.maybeStart(); }
  pause() { this.running = false; }

  maybeStart() {
    if (!this.running) return;
    if (this.hand && this.hand.stage !== 'done') return;
    if (this.pendingStart) return;
    if (this.eligible().length < 2) return;
    this.pendingStart = true;
    this.later(() => { this.pendingStart = false; if (this.running && this.eligible().length >= 2 && (!this.hand || this.hand.stage === 'done')) this.startHand(); else this.maybeStart(); }, this.hand ? 5000 : 800);
  }

  startHand() {
    // 지난 핸드에서 나간 사람 정리
    this.players = this.players.filter(x => !x.leaving);
    const elig = this.eligible();
    if (elig.length < 2) return;
    const order = this.players.filter(x => elig.includes(x)).map(x => x.id);

    // 딜러 버튼 이동
    let dIdx = 0;
    if (this.lastDealer) {
      const seatIds = this.players.map(x => x.id);
      let s = seatIds.indexOf(this.lastDealer);
      if (s < 0) s = 0; // 나간 경우 근처부터
      for (let k = 1; k <= seatIds.length; k++) {
        const cand = seatIds[(s + k) % seatIds.length];
        if (order.includes(cand)) { dIdx = order.indexOf(cand); break; }
      }
    }
    const n = order.length;
    const dealerId = order[dIdx];
    const sbId = n === 2 ? dealerId : order[(dIdx + 1) % n];
    const bbId = n === 2 ? order[(dIdx + 1) % n] : order[(dIdx + 2) % n];
    this.lastDealer = dealerId;

    const h = this.hand = {
      no: ++this.handNo, deck: newDeck(), board: [], stage: 'preflop', order,
      hole: {}, bet: {}, total: {}, folded: {}, allin: {}, acted: {},
      currentBet: 0, minRaise: this.settings.bb, toAct: null, deadline: 0,
      dealerId, sbId, bbId, startChips: {}, result: null, lastAction: {},
    };
    for (const id of order) {
      h.bet[id] = 0; h.total[id] = 0; h.startChips[id] = this.p(id).chips;
      h.hole[id] = [h.deck.pop(), h.deck.pop()];
    }
    this.put(sbId, Math.min(this.settings.sb, this.p(sbId).chips));
    this.put(bbId, Math.min(this.settings.bb, this.p(bbId).chips));
    h.lastAction[sbId] = `SB ${h.bet[sbId]}`;
    h.lastAction[bbId] = `BB ${h.bet[bbId]}`;
    h.currentBet = Math.max(this.settings.bb, h.bet[sbId], h.bet[bbId]);
    this.addLog(`── 핸드 #${h.no} 시작 (딜러: ${this.p(dealerId).name}) ──`);
    this.setNext(bbId);
  }

  put(id, amt) {
    const h = this.hand, pl = this.p(id);
    amt = Math.max(0, Math.min(amt, pl.chips));
    pl.chips -= amt;
    h.bet[id] += amt;
    h.total[id] += amt;
    if (pl.chips === 0) h.allin[id] = true;
  }

  needsAct(id) {
    const h = this.hand;
    return !h.folded[id] && !h.allin[id] && (!h.acted[id] || h.bet[id] < h.currentBet);
  }
  alive() { return this.hand.order.filter(id => !this.hand.folded[id]); }

  // fromId 다음 사람부터 행동할 사람 찾기
  setNext(fromId) {
    const h = this.hand;
    if (this.alive().length === 1) return this.finishFold();
    const i0 = h.order.indexOf(fromId);
    for (let k = 1; k <= h.order.length; k++) {
      const id = h.order[(i0 + k) % h.order.length];
      if (this.needsAct(id)) {
        h.toAct = id;
        h.deadline = Date.now() + this.settings.turnTime * 1000;
        return;
      }
    }
    this.endStreet();
  }

  legal(id) {
    const h = this.hand, pl = this.p(id);
    const toCall = Math.min(h.currentBet - h.bet[id], pl.chips);
    const maxTo = h.bet[id] + pl.chips;
    const minTo = Math.min(h.currentBet + h.minRaise, maxTo);
    // 이미 행동했는데 재오픈되지 않은 경우(짧은 올인) 레이즈 불가
    const canRaise = maxTo > h.currentBet && !(h.acted[id] && h.reopenBlocked && h.reopenBlocked[id]);
    return { toCall, canCheck: toCall === 0, minTo, maxTo, canRaise };
  }

  act(id, type, amount) {
    const h = this.hand;
    if (!h || h.stage === 'done' || h.stage === 'runout') throw new Error('진행 중인 핸드가 없어요');
    if (h.toAct !== id) throw new Error('내 차례가 아니에요');
    const pl = this.p(id);
    const L = this.legal(id);
    let label;
    if (type === 'fold') {
      h.folded[id] = true; label = '폴드';
    } else if (type === 'check') {
      if (!L.canCheck) throw new Error('체크할 수 없어요');
      label = '체크';
    } else if (type === 'call') {
      if (L.toCall === 0) { label = '체크'; }
      else { this.put(id, L.toCall); label = h.allin[id] ? `올인 ${h.bet[id]}` : `콜 ${h.bet[id]}`; }
    } else if (type === 'raise' || type === 'allin') {
      let to = type === 'allin' ? L.maxTo : Math.floor(Number(amount));
      if (!Number.isFinite(to)) throw new Error('금액이 잘못됐어요');
      if (to > L.maxTo) to = L.maxTo;
      if (to <= h.currentBet) {
        // 콜 금액 이하 올인 → 콜 처리
        if (type === 'allin' || to === L.maxTo) { this.put(id, L.toCall); label = `올인 ${h.bet[id]}`; }
        else throw new Error(`최소 ${L.minTo}까지 올려야 해요`);
      } else {
        if (!L.canRaise) throw new Error('지금은 레이즈할 수 없어요');
        if (to < L.minTo && to < L.maxTo) throw new Error(`최소 ${L.minTo}까지 올려야 해요`);
        const wasBet = h.currentBet === 0;
        const inc = to - h.currentBet;
        this.put(id, to - h.bet[id]);
        if (inc >= h.minRaise) {
          h.minRaise = inc;
          h.acted = {};
          h.reopenBlocked = {};
        } else {
          // 짧은 올인: 이미 행동한 사람에게는 레이즈 기회를 다시 주지 않음
          h.reopenBlocked = h.reopenBlocked || {};
          for (const k of Object.keys(h.acted)) h.reopenBlocked[k] = true;
        }
        h.currentBet = to;
        label = h.allin[id] ? `올인 ${to}` : (wasBet ? `벳 ${to}` : `레이즈 ${to}`);
      }
    } else throw new Error('알 수 없는 액션');
    h.acted[id] = true;
    h.lastAction[id] = label;
    this.addLog(`${pl.name}: ${label}`);
    this.setNext(id);
  }

  // 시간 초과/퇴장 시
  forceFold(id) {
    const h = this.hand;
    if (!this.inHand(id) || h.folded[id]) return;
    if (h.toAct === id) {
      const L = this.legal(id);
      this.act(id, L.canCheck && !this.p(id).leaving ? 'check' : 'fold');
    } else {
      h.folded[id] = true;
      h.lastAction[id] = '폴드';
      if (this.alive().length === 1 && h.stage !== 'runout') this.finishFold();
    }
  }

  tick() {
    const h = this.hand;
    if (h && h.toAct && h.stage !== 'done' && h.stage !== 'runout' && Date.now() > h.deadline) {
      const pl = this.p(h.toAct);
      this.addLog(`${pl.name} 님 시간 초과`);
      const L = this.legal(h.toAct);
      this.act(h.toAct, L.canCheck ? 'check' : 'fold');
      return true;
    }
    return false;
  }

  endStreet() {
    const h = this.hand;
    for (const id of h.order) h.bet[id] = 0;
    h.acted = {}; h.reopenBlocked = {};
    h.currentBet = 0; h.minRaise = this.settings.bb; h.toAct = null;
    for (const id of h.order) if (!h.folded[id] && !h.allin[id]) h.lastAction[id] = '';
    const canAct = this.alive().filter(id => !h.allin[id]).length;
    if (h.stage === 'river') return this.showdown();
    if (canAct <= 1) {
      // 더 이상 베팅 불가 → 남은 카드 천천히 공개
      h.stage = 'runout';
      const step = () => {
        if (h.board.length >= 5) return this.showdown();
        this.dealStreet();
        this.later(step, 1200);
      };
      this.later(step, 900);
      return;
    }
    this.dealStreet();
    this.setNext(h.dealerId);
  }

  dealStreet() {
    const h = this.hand;
    h.deck.pop(); // 번 카드
    if (h.board.length === 0) { h.board.push(h.deck.pop(), h.deck.pop(), h.deck.pop()); if (h.stage !== 'runout') h.stage = 'flop'; }
    else { h.board.push(h.deck.pop()); if (h.stage !== 'runout') h.stage = h.board.length === 4 ? 'turn' : 'river'; }
  }

  finishFold() {
    const h = this.hand;
    const w = this.alive()[0];
    const pot = h.order.reduce((s, id) => s + h.total[id], 0);
    this.p(w).chips += pot;
    h.result = { winners: [{ id: w, amount: pot, hand: null }], shown: {}, pots: [pot] };
    this.addLog(`${this.p(w).name} 님이 ${pot} 획득 (모두 폴드)`);
    this.finish();
  }

  showdown() {
    const h = this.hand;
    const alive = this.alive();
    const evals = {};
    for (const id of alive) evals[id] = best([...h.hole[id], ...h.board]);
    // 사이드팟 계산
    const levels = [...new Set(h.order.map(id => h.total[id]).filter(x => x > 0))].sort((a, b) => a - b);
    let prev = 0;
    const won = {};
    const pots = [];
    for (const lv of levels) {
      let amt = 0;
      for (const id of h.order) amt += Math.max(0, Math.min(h.total[id], lv) - prev);
      let elig = alive.filter(id => h.total[id] >= lv);
      prev = lv;
      if (!elig.length) { // 폴드한 사람만 낸 층 → 가장 많이 낸 생존자들에게
        const mx = Math.max(...alive.map(id => h.total[id]));
        elig = alive.filter(id => h.total[id] === mx);
      }
      let top = null, winners = [];
      for (const id of elig) {
        const c = top ? cmp(evals[id].score, top) : 1;
        if (c > 0) { top = evals[id].score; winners = [id]; }
        else if (c === 0) winners.push(id);
      }
      const share = Math.floor(amt / winners.length);
      let rem = amt - share * winners.length;
      // 나머지 칩은 딜러 왼쪽부터
      const di = h.order.indexOf(h.dealerId);
      const ordered = [...winners].sort((a, b) => ((h.order.indexOf(a) - di - 1 + 99 * h.order.length) % h.order.length) - ((h.order.indexOf(b) - di - 1 + 99 * h.order.length) % h.order.length));
      for (const id of ordered) { const x = share + (rem > 0 ? 1 : 0); if (rem > 0) rem--; won[id] = (won[id] || 0) + x; }
      pots.push(amt);
    }
    for (const id of Object.keys(won)) this.p(id).chips += won[id];
    const shown = {};
    for (const id of alive) shown[id] = { cards: h.hole[id], hand: evals[id].name, best: evals[id].cards };
    h.result = {
      winners: Object.entries(won).map(([id, amount]) => ({ id, amount, hand: evals[id].name })),
      shown, pots,
    };
    for (const wv of h.result.winners) this.addLog(`${this.p(wv.id).name} 님이 ${wv.amount} 획득 (${wv.hand})`);
    this.finish();
  }

  finish() {
    const h = this.hand;
    h.stage = 'done';
    h.toAct = null;
    for (const pl of this.players) if (pl.chips === 0 && !pl.leaving && h.order.includes(pl.id)) this.addLog(`${pl.name} 님 칩 소진 — 리바이 가능`);
    this.players = this.players.filter(x => !x.leaving);
    this.maybeStart();
  }

  // 특정 플레이어에게 보낼 화면 상태 (남의 패는 숨김)
  view(forId) {
    const h = this.hand;
    const pot = h ? h.order.reduce((s, id) => s + h.total[id], 0) : 0;
    const players = this.players.map(pl => {
      const inH = !!(h && h.order.includes(pl.id));
      let cards = null;
      if (inH) {
        if (pl.id === forId) cards = h.hole[pl.id];
        else if (h.stage === 'done' && h.result.shown[pl.id]) cards = h.hole[pl.id];
      }
      return {
        id: pl.id, name: pl.name, chips: pl.chips, buyins: pl.buyins, sitOut: pl.sitOut,
        inHand: inH, folded: inH && !!h.folded[pl.id], allin: inH && !!h.allin[pl.id],
        bet: inH ? h.bet[pl.id] : 0, cards, hasCards: inH && !h.folded[pl.id],
        action: inH ? h.lastAction[pl.id] || '' : '',
        dealer: !!(h && h.dealerId === pl.id), sb: !!(h && h.sbId === pl.id && h.order.length > 2), bb: !!(h && h.bbId === pl.id),
        handName: h && h.stage === 'done' && h.result.shown[pl.id] ? h.result.shown[pl.id].hand : null,
      };
    });
    let me = null;
    if (h && h.toAct === forId && h.stage !== 'done') me = this.legal(forId);
    let myHand = null;
    if (h && h.order.includes(forId) && h.board.length >= 3 && !h.folded[forId]) myHand = best([...h.hole[forId], ...h.board]).name;
    return {
      settings: this.settings, running: this.running, players,
      hand: h ? {
        no: h.no, stage: h.stage, board: h.board, pot, currentBet: h.currentBet,
        toAct: h.toAct, deadline: h.deadline, result: h.result ? {
          winners: h.result.winners,
          best: Object.fromEntries(Object.entries(h.result.shown).map(([k, v]) => [k, v.best])),
        } : null,
      } : null,
      legal: me, myHand, log: this.log.slice(-40),
    };
  }
}

module.exports = { Table, best, eval5, cmp, newDeck };
