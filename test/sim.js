const { Table, best } = require('../poker');
// 족보 테스트
const t = (c, exp) => { const r = best(c.split(' ')).name; if (r !== exp) { console.log('FAIL', c, r, exp); process.exitCode = 1; } };
t('As Ks Qs Js Ts 2d 3c','로열 플러시'); t('Ah 2d 3c 4s 5h 9d Kc','스트레이트'); t('Ah Ad Ac Kh Kd 2c 3s','풀하우스');
t('2h 2d 3c 3s 4h 4d 9c','투페어'); t('9h 9d 9c 9s 4h 4d 2c','포카드'); t('2h 5h 9h Jh Kh Ad Ac','플러시');
t('2h 3h 4h 5h 6h 7h Ac','스트레이트 플러시'); t('2h 7d 9c Js Kh 3d 4c','하이카드');
const { cmp } = require('../poker');
if (cmp(best('Ah Kd 5c 5s 9h 2d 3c'.split(' ')).score, best('Qh Kd 5c 5s 9h 2d 3c'.split(' ')).score) <= 0) { console.log('FAIL kicker'); process.exitCode=1; }
if (cmp(best('Ah 2d 3c 4s 5h 9d 9c'.split(' ')).score, best('6h 2d 3c 4s 5h 9d 9c'.split(' ')).score) >= 0) { console.log('FAIL wheel'); process.exitCode=1; }

// 무작위 시뮬레이션: setTimeout 을 동기식으로 대체
let queue = [];
global.setTimeout = (fn) => { queue.push(fn); return queue.length; };
global.clearTimeout = () => {};
let hands = 0, errs = 0, leftChips = 0, goneBuy = 0;
for (let game = 0; game < 300; game++) {
  const n = 2 + (game % 8);
  const T = new Table({ sb: 5, bb: 10, startChips: 200 + (game % 5) * 137 });
  for (let i = 0; i < n; i++) T.addPlayer('p' + i, 'P' + i);
  leftChips = 0; goneBuy = 0;
  const totalIn = () => T.players.reduce((s, p) => s + p.buyins * T.settings.startChips, 0) + goneBuy;
  const totalNow = () => T.players.reduce((s, p) => s + p.chips, 0) + (T.hand && T.hand.stage !== 'done' ? T.hand.order.reduce((s, id) => s + T.hand.total[id], 0) : 0);
  T.start();
  let steps = 0;
  while (steps++ < 20000) {
    if (queue.length) { const f = queue.shift(); f(); continue; }
    const h = T.hand;
    if (!h || h.stage === 'done') {
      if (totalNow() + leftChips !== totalIn()) { console.log('CHIP MISMATCH', game, totalNow(), totalIn()); process.exit(1); }
      hands++;
      // 칩 0 인 사람 가끔 리바이
      for (const p of T.players) if (p.chips === 0 && Math.random() < 0.5) T.rebuy(p.id);
      if (T.eligible().length < 2 || hands % 40 === 0) break;
      T.maybeStart(); continue;
    }
    if (!h.toAct) { console.log('STUCK', game, h.stage); process.exit(1); }
    const id = h.toAct, L = T.legal(id), r = Math.random();
    try {
      if (r < 0.15) T.act(id, 'fold');
      else if (r < 0.55) T.act(id, L.canCheck ? 'check' : 'call');
      else if (r < 0.62) T.act(id, 'allin');
      else if (r < 0.66) { T.forceFold(id); }
      else if (L.canRaise) T.act(id, 'raise', L.minTo + Math.floor(Math.random() * (L.maxTo - L.minTo + 1)));
      else T.act(id, 'call');
    } catch (e) { errs++; if (errs < 5) console.log('err', e.message); }
    if (Math.random() < 0.003 && T.players.length > 2) { const v = T.players[Math.floor(Math.random()*T.players.length)]; goneBuy += v.buyins*T.settings.startChips; leftChips += v.chips; T.removePlayer(v.id); }
  }
}
console.log('hands', hands, 'errors', errs);
