// 진행 시뮬 (기획 103번): 게임 함수와 실제 값으로 처음부터 산의 심장, 그 뒤 강화까지 날마다 진행해 보며 속도와 막힘을 잼
// 사용: node tools/sim-run.js [날 수=160] [판 수=3]
// 하는 일: 화면을 누르는 대신 게임 안 함수(spend, sleep, newDay, restoreObj, smelt, finishForge, edgeUp, townFix, craft, upgradeHome, unitPrice, questEvent)를 그대로 부름.
//   걷기와 캐기는 실제 값으로 셈: 바위 세기(rockHP, 곡괭이 파워), 광석 표(ZONES, TOWNS, caveOre), 2배 확률, 광맥 등급, 길 바위 파워, 바로 가기 기력(travelCost).
//   땅속 지도는 무작위라 걸음 수는 어림값(아래 WALK)을 씀. 낚시, 요리, 토벌 같은 곁가지 퀘스트는 어림 기력을 쓰고 넘김(결과에 「어림」으로 표시).
// 결과: 판마다 퀘스트를 깬 날, 막(마을)마다 걸린 날, 성장(곡괭이, 날, 강화, 복구, 새 마을)이 없던 가장 긴 구간, 돈 흐름, 막힘(같은 퀘스트에 오래 머묾), 이상한 상태.
//   막힘이나 이상한 상태가 있으면 종료 코드 1.
const { chromium } = require('playwright');
const path = require('path');
const url = 'file://' + path.join(__dirname, '..', 'index.html');
const DAYS = +process.argv[2] || 160, RUNS = +process.argv[3] || 3;

// 페이지 안에서 도는 플레이어 (한 번 부를 때 하루)
function brain() {
  const W = window.SIMW = window.SIMW || { log: [], forced: {}, plantDay: 0, gemTrips: 0, places: {} };
  const WALK = { ore: 1, fill: .6, floor: 3, home: 2, forestItem: 1.2, cave: 4 };   // 걸음 어림 (광석 하나 걸음, 덤으로 깨는 바위 비율, 층 하나 찾기, 마을 안 걷기, 숲 채집 하나, 동굴 한 층)
  const R = Math.random;
  const q = () => questNow();
  const rnd = (a, b) => a + R() * (b - a);
  const hasE = n => S.energy > n + 2;
  const use = n => { n = Math.max(0, Math.ceil(n)); if (!n) return true; if (!hasE(n)) return false; return spend(n); };
  const log = m => W.log.push(`${S.day}일 ${m}`);
  const force = (id, cost) => { const Q = q(); if (!Q || Q.id !== id) return false; if (!use(cost)) return false; W.forced[id] = (W.forced[id] || 0) + 1; S.quest++; S.qn = 0; if (Q.reward) S.gold += Q.reward; questEvent(); return true; };
  // 바위 세기와 광석 (실제 식)
  const hp = (L, town) => (27 + 6 * (Math.max(0, L - 1) + (town ? TOWN_ROCK[town] || 0 : 0)));
  const hitsAt = (L, town) => Math.max(1, Math.ceil(hp(L, town) / Math.max(1, pickPower())));
  const oreAt = (p) => {
    if (p.kind === 'fcave') return R() < .6 ? 'copper' : 'coal';
    if (p.kind === 'gcave') { const g = Math.min(.6, (p.rich || .2) + .08 * (p.floor || 0)); const r = R(); return r < g ? TOWN_GEM[p.k] : r < g + (1 - g) * .55 ? 'crystal' : 'amethyst'; }
    const a = R() * Math.PI * 2, d = rnd(3, 30), x = Math.round(Math.cos(a) * d), y = Math.round(Math.sin(a) * d);
    if (p.kind === 'town') { const z = Math.min(4, Math.floor(Math.hypot(x, y) / 26 + (p.L - 1) * .9) + TOWNS[p.k].off); return pickFrom(TOWNS[p.k].ores[z], R()); }
    const D = S.deep, L0 = D.L, t0 = D.town; D.L = p.L; D.town = null; const z = zoneAt(p.L, x, y); D.L = L0; D.town = t0; return pickFrom(ZONES[z].ores, R());
  };
  const digOne = p => {   // 광석 하나: 그 광석 칠 횟수 + 덤으로 깨는 바위 + 걸음
    const L = p.kind === 'home' || p.kind === 'town' ? p.L : 0, town = p.kind === 'town' || p.kind === 'gcave' ? p.k : null;
    const h = hitsAt(L, town), cost = h * (1 + WALK.fill) + WALK.ore;
    if (!use(cost)) return false;
    const o = oreAt(p), metal = o === 'iron' || o === 'silver' || o === 'gold';
    let n = 1 + accEff('extra') + (o === 'coal' ? accEff('coal') : 0);
    if (R() < doubleChance(metal) + COMBO_BONUS[3]) n *= 2;
    if (p.kind === 'home') { const D = S.deep, L0 = D.L, t0 = D.town; D.L = p.L; D.town = null; const ex = veinExtra(); D.L = L0; D.town = t0; n += Math.floor(ex) + (R() < ex % 1 ? 1 : 0); }
    addItem(o, n); W.places[p.kind] = (W.places[p.kind] || 0) + 1; return true;
  };
  // 쓸 물건: 지금과 다음 몇 퀘스트, 다음 곡괭이, 날 세우기에 드는 것은 남기고 나머지를 팖
  const BAR_ORE = { copperBar: 'copper', ironBar: 'iron', silverBar: 'silver', goldBar: 'gold', moonBar: 'moon' };
  const GEM_RAW = { rubyGem: 'ruby', diamondGem: 'diamond', emeraldGem: 'emerald', sapphireGem: 'sapphire', crystalGem: 'crystal', amethystGem: 'amethyst' };
  const needOf = Q => {
    if (!Q) return null; const id = Q.id;
    if (RESTORE[id]) return { need: RESTORE[id].need || {}, gold: RESTORE[id].gold };
    if (id === 'home') return { need: HOMES[1].need, gold: HOMES[1].gold };
    if (id.startsWith('pick')) { const P = PICKS[S.pick + 1]; return P ? { need: P.need, gold: P.gold } : null; }
    if (id.startsWith('fix')) { const F = TOWN_FIX[id.slice(3)]; return F ? { need: F.need, gold: F.gold } : null; }
    if (id === 'cart' || id === 'sickle') { const r = CRAFTS.find(c => c.id === id); return { need: r.need, gold: r.gold }; }
    if (id === 'rail') return { need: RAIL.need, gold: RAIL.gold };
    if (id === 'path') return PATH_COST('rubyGem', ['star', 'leaf']);
    if (id === 'gold') return { need: {}, gold: 500 };
    if (typeof TOWN_REQ !== 'undefined' && TOWN_REQ[id]) return { need: TOWN_REQ[id].need, gold: 0 };
    return null;
  };
  const wants = (cur) => {   // 모자란 날감(원료)과 돈 (cur면 지금 퀘스트만)
    const tot = {}; let gold = 0; const add = (k, n) => { tot[k] = (tot[k] || 0) + n; };
    const list = (cur ? [q()] : [q(), QUESTS[S.quest + 1], QUESTS[S.quest + 2]]).map(needOf).filter(Boolean);
    if (cur) { list.forEach(N => { gold += N.gold || 0; Object.entries(N.need || {}).forEach(([k, n]) => add(k, n)); }); return { tot, gold }; }
    if (edgeOn() && !edgeFull()) { const c = edgeCost(); list.unshift({ need: Object.fromEntries(Object.entries(c.need).map(([k, n]) => [k, n * (EDGE_N - (S.edge || 0))])), gold: c.gold * (EDGE_N - (S.edge || 0)) }); }
    if (S.path) { const u = upCost(); list.push(u); }
    list.forEach(N => { gold += N.gold || 0; Object.entries(N.need || {}).forEach(([k, n]) => add(k, n)); });
    return { tot, gold };
  };
  const rawNeed = (cur) => {   // 주괴와 보석을 날감으로 풀어 모자란 만큼
    const { tot, gold } = wants(cur), raw = {};
    Object.entries(tot).forEach(([k, n]) => { const lack = Math.max(0, n - have(k)); if (!lack) return; if (BAR_ORE[k]) { raw[BAR_ORE[k]] = (raw[BAR_ORE[k]] || 0) + lack * SMELT_N; raw.coal = (raw.coal || 0) + lack; } else if (GEM_RAW[k]) raw[GEM_RAW[k]] = (raw[GEM_RAW[k]] || 0) + Math.ceil(lack / 1.5); else raw[k] = (raw[k] || 0) + lack; });
    return { raw, gold };
  };
  const keep = () => { const { tot } = wants(), k = {}; Object.entries(tot).forEach(([o, n]) => { k[o] = n; if (BAR_ORE[o]) { k[BAR_ORE[o]] = (k[BAR_ORE[o]] || 0) + n * SMELT_N; k.coal = (k.coal || 0) + n; } if (GEM_RAW[o]) k[GEM_RAW[o]] = (k[GEM_RAW[o]] || 0) + n; }); return k; };
  const sellSpare = () => {
    const kp = keep(); let g = 0;
    ORE_ORDER.forEach(o => { const n = have(o) - (kp[o] || 0); if (n <= 0 || o.endsWith('Seed')) return; if (S.restored.includes('market')) { g += sellValue('t', o, n); take(o, n); S.market.sold[o] = (S.market.sold[o] || 0) + n; questEvent('trade'); } else { g += ORES[o].price * n; take(o, n); if (MINED.includes(o)) questEvent('sell'); } });
    S.gold += g; return g;
  };
  const smeltNeeded = () => {
    if (!S.restored.includes('smithy') || FUR()) return;
    const { tot } = wants(), cur = (needOf(q()) || {}).need || {};   // 지금 퀘스트에 드는 주괴부터
    const order = Object.keys(BAR_ORE).filter(b => (tot[b] || 0) > have(b) && smeltN(BAR_ORE[b]) > 0).sort((a, b) => ((cur[b] || 0) > have(b)) - ((cur[a] || 0) > have(a)));
    if (order.length) smelt(BAR_ORE[order[0]]);
  };
  const cutNeeded = () => { if (!S.restored.includes('jewel')) return; const { tot } = wants(); Object.entries(GEM_RAW).forEach(([g, raw]) => { while ((tot[g] || 0) > have(g) && have(raw) > 0 && S.gold >= CUT_GOLD) { take(raw, 1); S.gold -= CUT_GOLD; give(g, R() < .5 ? 2 : 1); S.cutN = (S.cutN || 0) + 1; questEvent('cut'); } }); };
  const farmFood = () => { if (!S.restored.includes('field')) return; W.farm = W.farm || 0; if (S.day - W.farm >= 4) { W.farm = S.day; S.gold -= Math.min(S.gold, 150); give('potato', 6); give('berry', 4); } };   // 밭 어림: 나흘마다 감자와 딸기 (씨앗 값)
  const tryProgress = () => {   // 할 수 있는 성장은 다 함
    let did = true, guard = 0;
    while (did && guard++ < 40) {
      did = false; const Q = q(); if (!Q) break; const id = Q.id;
      // 날 세우기와 곡괭이
      if (edgeOn() && !edgeFull()) { const c = edgeCost(); if (hasAll(c.need) && S.gold >= c.gold + 50) { edgeUp(); did = true; continue; } }
      if (PICKS[S.pick + 1] && (!edgeOn() || edgeFull()) && (id.startsWith('pick') || S.pick < 4)) { const P = PICKS[S.pick + 1]; if (S.restored.includes('smithy') && hasAll(P.need) && S.gold >= P.gold) { forgeSel = { mode: 'next' }; finishForge(1); did = true; continue; } }
      if (S.path && edgeFull()) { const u = upCost(); if (hasAll(u.need) && S.gold >= u.gold) { forgeSel = { mode: 'up', path: S.path, subs: S.subs }; finishForge(1); did = true; continue; } }
      // 복구
      if (RESTORE[id] && canRestore(id)) { const r = RESTORE[id]; if (hasAll(r.need || {}) && S.gold >= r.gold) { restoreObj(id); did = true; continue; } }
      if (id === 'home') { upgradeHome(); did = S.home > 0; if (did) continue; }
      if ((id === 'cart' || id === 'sickle') && S.restored.includes('smithy')) { craft(id); if (S[id]) { did = true; continue; } }
      if (id === 'rail') { buildRail(); if (S.rail) { did = true; continue; } }
      if (id.startsWith('fix')) { const k = id.slice(3), F = TOWN_FIX[k]; if (hasAll(F.need) && S.gold >= F.gold && use(travelCost(k) * 2)) { S.loc = k; townFix(); S.loc = 'home'; did = townFixed(k); if (did) { log(`${TOWNS[k].short} 사건 해결`); continue; } } }
      if (typeof TOWN_REQ !== 'undefined' && TOWN_REQ[id]) { const Rq = TOWN_REQ[id]; if (hasAll(Rq.need) && use(travelCost(Rq.town) * 2)) { S.loc = Rq.town; townReq(); S.loc = 'home'; did = reqDone(id); if (did) { log(`의뢰 ${id}`); continue; } } }
      if (id === 'path' && edgeFull() && townFixed('volcano')) { const C = PATH_COST('rubyGem', ['star', 'leaf']); if (hasAll(C.need) && S.gold >= C.gold) { forgeSel = { mode: 'up', path: 'fire', subs: ['star', 'leaf'] }; finishForge(1); did = !!S.path; if (did) { log('전직 (불꽃)'); continue; } } }
    }
  };
  // 곳 고르기
  const bestHome = () => ({ kind: 'home', L: Math.max(1, Math.min(maxFloor(), S.deepest + 1)) });
  const goMine = p => {   // 하루 캐기
    let trip = 0;
    if (p.kind === 'home') {
      if (!S.restored.includes('mine')) return 0; trip = WALK.home + Math.min(Math.min(p.L, S.deepest) * WALK.floor * .5, 15);   // 깊은 곳은 야영지에서 이어 감 if (!use(trip)) return 0;
      // 새 층: 구멍을 찾아 한 층씩 (층마다 걸음과 바위 몇 개), 깊이 퀘스트면 기력이 되는 만큼 여러 층
      const goal = p.L <= S.deepest ? p.L : (q() || {}).id && q().id.startsWith('deep') ? Math.min(maxFloor(), q().need || p.L) : p.L;   // 캐러 온 층이 이미 가 본 곳이면 더 안 내려감
      while (S.deepest < goal && S.deepest < maxFloor() && hasE(WALK.floor + 3 * hitsAt(S.deepest + 1) + 20)) { use(WALK.floor + 3 * hitsAt(S.deepest + 1)); S.deepest += 1; questEvent(); }
      p = { kind: 'home', L: Math.min(p.L, S.deepest) };
    }
    else if (p.kind === 'town') { trip = travelCost(p.k) + p.L * WALK.floor; if (!use(trip)) return 0; }
    else if (p.kind === 'fcave') { if (!use(3)) return 0; }
    let n = 0; const back = p.kind === 'town' ? travelCost(p.k) : p.kind === 'home' ? Math.min(p.L * 2, 12) : 1;   // 깊은 곳에선 귀환서나 야영을 쓰니 돌아오는 비용에 상한
    while (hasE(back + 8) && n < 400) { if (!digOne(p)) break; n++; }
    use(Math.min(back, S.energy - 1)); return n;
  };
  const value = o => ORES[o] ? ORES[o].price : 0;
  const placeValue = p => { let v = 0; for (let i = 0; i < 40; i++) v += value(oreAt(p)); const L = p.kind === 'home' || p.kind === 'town' ? p.L : 0; return v / 40 / (hitsAt(L, p.kind === 'town' ? p.k : null) * (1 + WALK.fill) + WALK.ore); };
  const placesOpen = () => { const a = []; if (S.restored.includes('mine')) a.push(bestHome()); ['mtn', 'volcano', 'port'].forEach(k => { if ((S.visited || {})[k] && townFixed(k)) a.push({ kind: 'town', k, L: 1 + Math.min(3, Math.floor((S.day % 7) / 2)) }); }); return a; };
  const gatherForest = n => { const c = n * WALK.forestItem + 2; if (!use(c)) return false; for (let i = 0; i < n; i++) { const r = R(); const it = r < .29 ? 'wood' : r < .58 ? 'fiber' : r < .82 ? 'herb' : 'mush'; give(it, 1); S.gatherN = (S.gatherN || 0) + 1; } questEvent('gather'); return true; };
  const visitTown = k => {   // 처음 가는 길: 걸어서 + 길 바위
    if ((S.visited || {})[k]) return true; if (pickPower() < ROAD_NEED[k]) return false;
    if (!use(14 + 3)) return false; S.roadOpen = S.roadOpen || {}; S.roadOpen[k] = 1; S.visited = S.visited || {}; S.visited[k] = 1; if (k === 'port') S.quake = S.day; questEvent(k); log(`${TOWNS[k].n} 도착`); return true;
  };
  const caveTrip = k => {   // 보석 동굴: 맨 아래층까지 내려가며 보석 캐기, 맨 아래에서 심장 조각
    if (k === 'forest') { if (pickPower() < F_ZONES[3].need) return false; if (!use(12)) return false; }
    else { if (!(S.visited || {})[k]) return false; if (!use(travelCost(k))) return false; }
    S.townDeep = S.townDeep || {}; const D0 = S.deep; townDeepFor(k); const TD = S.townDeep[k] || S.deep; if (S.deepMain) restoreHomeDeep(); else S.deep = D0;
    const floors = TD.caveN || 1, rich = TD.caveRich || .2, den = TD.caveDen || .1; S.gemCave = 1; questEvent();
    // 층마다 광석 수 (바위 칸 약 320 × 촘촘함), 다 캐면 사흘마다 30%쯤 다시 참 (regrowOre 어림)
    W.cave = W.cave || {}; const C = W.cave[k] = W.cave[k] || [];
    for (let f = 0; f < floors && hasE(10); f++) { use(WALK.cave); const full = Math.round(320 * den); const c = C[f] = C[f] || { left: full, day: S.day }; const re = Math.floor((S.day - c.day) / 3); if (re > 0) { c.left = Math.min(full, c.left + Math.round(full * .3 * re)); c.day += re * 3; }
      while (c.left > 0 && hasE(10 + (k === 'forest' ? 0 : travelCost(k)))) { if (!digOne({ kind: 'gcave', k, rich, floor: f })) break; c.left--; } if (f === floors - 1) { S.shards = S.shards || {}; if (!S.shards[k]) { S.shards[k] = S.day; log(`심장 조각 (${k})`); questEvent(); } } }
    W.gemTrips++; if (k !== 'forest') use(Math.min(travelCost(k), S.energy - 1)); return true;
  };
  // 마을 토벌 (기획 106번): 단계마다 몬스터 체력 합 ÷ 공격만큼 휘두름 (한 번에 기력 1), 맞는 몫 30%, 걷기 6. 너무 길면(기력 70 넘게) 아직 못 함
  const huntStage = (k, n) => { const st = STAGES[k].list[n]; const hpSum = st.mons.reduce((a, m) => a + MONS[m].hp * (MONS[m].base === 'king' ? 1.4 : 1), 0), cost = Math.ceil(hpSum / Math.max(1, power()) * 1.3) + 6; if (cost > 70 || !hasE(cost + travelCost(k) * 2 + 5)) return false; if (!use(travelCost(k) * 2 + cost)) return false;
    S.huntClear = S.huntClear || {}; const C = S.huntClear[k] || (S.huntClear[k] = {}); if (!C[n]) { C[n] = 1; S.gold += st.reward.gold || 0; Object.entries(st.reward.items || {}).forEach(([o, v]) => give(o, v)); if (st.perk) { S.perks = S.perks || {}; S.perks[st.perk] = S.day; log(`혜택 ${st.perk}`); } } questEvent(); return true; };
  const townDeeper = (k, need) => { S.townDeepest = S.townDeepest || {}; let L = S.townDeepest[k] || 0; if (!use(travelCost(k) * 2)) return false; while (L < need && hasE(WALK.floor + 3 * hitsAt(L + 1, k) + 6)) { use(WALK.floor + 3 * hitsAt(L + 1, k)); L++; } S.townDeepest[k] = L; questEvent(); return true; };
  // 곁가지 퀘스트 어림
  const SIDE = { chief: 0, cave: 1, enter: 1, chest: 6, fish: 6, cook: 3, request: 3, board: 4, hunt: 6, stage3: 30, night: 2, donate: 3, acc: 0, king: 15, cut: 0 };
  const day = () => {
    const d0 = S.day; let guard = 0;
    hideSheet && hideSheet();
    while (S.day === d0 && guard++ < 60) {
      tryProgress(); smeltNeeded(); cutNeeded(); farmFood();
      const Q = q(); const id = Q && Q.id;
      if (!Q) break;
      if (id === 'sleep') { break; }
      if (id === 'ore') { if (!goMine({ kind: 'fcave' })) break; continue; }
      if (id === 'sell') { sellSpare(); if (q().id === 'sell') { questEvent('sell'); force('sell', 0); } continue; }
      if (id === 'trade') { sellSpare(); if (q() && q().id === 'trade') force('trade', 0); continue; }
      if (id === 'gather') { if (!gatherForest(6)) break; continue; }
      if (id === 'harvest') { if (!W.plantDay) { W.plantDay = S.day; S.gold -= Math.min(S.gold, 60); } if (S.day - W.plantDay >= 4) { if (!force('harvest', 3)) break; continue; } }
      else if (id === 'lore') { if (S.deepest >= 12) { if (!force('lore', 8)) break; continue; } }
      else if (id === 'mtn' || id === 'volcano' || id === 'port') { if (visitTown(id)) continue; }
      else if (id === 'gemcave') { if (caveTrip('mtn')) continue; }
      else if ({ mcave: 1, vcave: 1, pcave: 1, fshard: 1 }[id]) { const k = { mcave: 'mtn', vcave: 'volcano', pcave: 'port', fshard: 'forest' }[id]; if (hasE(40) && caveTrip(k)) continue; }
      else if (id === 'shards') { const k = SHARD_AT.find(k => !(S.shards || {})[k] && (k === 'forest' ? pickPower() >= F_ZONES[3].need : (S.visited || {})[k])); if (k && hasE(40)) { if (caveTrip(k)) continue; } }
      else if (id === 'heart') { if (S.deepest >= HEART_L) { if (!force('heart', 6)) break; continue; } }
      else if (id === 'calm') { if (shardN() >= 4 && S.deepest >= HEART_L) { S.heartCalm = S.day; questEvent('calm'); log('산의 심장 달램'); continue; } }
      else if ({ mhunt: 1, mboss: 1, vhunt: 1, vboss: 1, phunt: 1, pboss: 1 }[id]) { const k = { m: 'mtn', v: 'volcano', p: 'port' }[id[0]], last = id.endsWith('boss') ? 3 : 1; const n = [0, 1, 2, 3].find(i => i <= last && !((S.huntClear || {})[k] || {})[i]); if (n !== undefined && huntStage(k, n)) continue; }
      else if ({ mdeep: 1, vdeep: 1, pdeep: 1 }[id]) { const k = { m: 'mtn', v: 'volcano', p: 'port' }[id[0]]; if (hasE(30) && townDeeper(k, Q.need)) continue; }
      else if (id === 'donate20') { if (!force('donate20', 6)) break; continue; }
      else if (id === 'mtrade' || id === 'ptrade' || id === 'vtrade') { const k = { mtrade: 'mtn', vtrade: 'volcano', ptrade: 'port' }[id]; if (hasE(travelCost(k) + 30)) { const n0 = goMine({ kind: 'town', k, L: 1 }); S.loc = k; const kp = keep(); let g = 0; ORE_ORDER.forEach(o => { const n = have(o) - (kp[o] || 0); if (n > 0 && !o.endsWith('Seed')) { g += townPrice(o) * n; take(o, n); } }); S.loc = 'home'; S.gold += g; S.townSoldBy = S.townSoldBy || {}; S.townSoldBy[k] = (S.townSoldBy[k] || 0) + g; questEvent(); if (n0) continue; } }
      else if (SIDE[id] !== undefined) { if (!force(id, SIDE[id])) break; continue; }
      // 일: 모자란 것을 캐거나 돈 벌기
      let { raw, gold } = rawNeed(true); if (!Object.keys(raw).length) raw = rawNeed().raw;   // 지금 퀘스트 재료가 먼저
      const lack = Object.keys(raw).filter(k => raw[k] > 0);
      let p = null;
      const wantGem = lack.find(k => ['ruby', 'diamond', 'emerald', 'sapphire'].includes(k));
      if (wantGem) {
        const k = Object.keys(TOWN_GEM).find(t => TOWN_GEM[t] === wantGem), sk = k === 'forest' ? 'home' : k;
        // 돈이 넉넉하면 그 마을 시장에서 보석 원석을 삼 (기획 104번, 하루 두 개, 그 날 값)
        if (typeof GEM_SHOP !== 'undefined' && W.gemDay !== S.day + sk && (sk === 'home' || (S.visited || {})[sk])) {
          const g = gemPrice(sk); let got = 0;
          if (S.gold > g * 2 + 4000 && gemOpen(sk) && (sk === 'home' || use(travelCost(sk) * 2))) { while (gemLeft(sk) > 0 && S.gold > g + 4000) { S.gold -= g; S.gemBuy = S.gemBuy || {}; const c = S.gemBuy[sk] && S.gemBuy[sk].d === S.day ? S.gemBuy[sk] : (S.gemBuy[sk] = { d: S.day, n: 0 }); c.n++; give(wantGem, 1); got++; } W.bought = (W.bought || 0) + got; }
          W.gemDay = S.day + sk; if (got) { cutNeeded(); tryProgress(); continue; }
        }
        if (hasE(40) && caveTrip(k)) { tryProgress(); continue; }
      }
      if (lack.includes('meat') && hasE(20)) { use(15); give('meat', 4); continue; }   // 성 밖 들판 사냥 어림 (멧돼지 고기)
      if (lack.some(k => ['potato', 'berry'].includes(k))) { farmFood(); }
      if (lack.some(k => ['wood', 'fiber', 'oldwood', 'herb', 'mush'].includes(k)) && hasE(15)) { gatherForest(10); if (lack.includes('oldwood')) give('oldwood', 3); continue; }
      const opens = placesOpen(); if (!opens.length) { if (!goMine({ kind: 'fcave' })) break; sellSpare(); continue; }
      // 모자란 광석이 가장 잘 나오는 곳 (마을 광산이나 집 광산의 알맞은 깊이)
      const ORE_K = ['copper', 'coal', 'iron', 'silver', 'gold', 'pearl', 'crystal', 'amethyst'], need = lack.find(k => ORE_K.includes(k));
      if (need) {
        const cands = [...opens.filter(o => o.kind === 'town')];
        if (S.restored.includes('mine')) for (let L = 1; L <= Math.min(maxFloor(), S.deepest + 1, 40); L++) cands.push({ kind: 'home', L });
        let bs = 0; cands.forEach(o => { let c = 0; for (let i = 0; i < 60; i++) if (oreAt(o) === need) c++; const L = o.L || 1, sc = c / 60 / (hitsAt(L, o.kind === 'town' ? o.k : null) * (1 + WALK.fill) + WALK.ore + (o.kind === 'town' ? travelCost(o.k) / 30 : L * .1)); if (sc > bs) { bs = sc; p = o; } });
      }
      if (!p) { let bv = -1; opens.forEach(o => { const v = placeValue(o) - (o.kind === 'town' ? travelCost(o.k) * .4 : 0); if (v > bv) { bv = v; p = o; } }); }
      // 깊이 퀘스트면 집 광산으로 한 층 더 (모자란 광석이 없을 때)
      if (id && id.startsWith('deep') && (!need || S.day % 2) && !(S.heartCalm && S.gold < gold && S.day % 3)) p = bestHome();   // 심장 뒤 깊이 기록은 돈이 모자라면 덜 감
      if (W.dbg) W.dbgL.push(`${S.day} ${id} need=${need} lack=${lack.join('/')} p=${JSON.stringify(p)} e=${S.energy}`);
      const n = goMine(p); sellSpare(); tryProgress(); smeltNeeded(); cutNeeded();
      if (!n) break;
    }
    sellSpare(); smeltNeeded();
    // 집으로 와서 잠
    if (S.day === d0) { S.loc = 'home'; restoreHomeDeep(); sleep(); }
    hideSheet && hideSheet(); closeSheet && closeSheet();
    return { day: S.day, gold: S.gold, q: S.quest, qid: (q() || {}).id || 'end', pick: S.pick, edge: S.edge || 0, plus: S.plus || 0, deep: S.deepest, max: S.max, restored: S.restored.length, towns: Object.keys(S.visited || {}).length, shards: shardN(), path: S.path || '', calm: !!S.heartCalm, e: S.energy };
  };
  return day();
}

(async () => {
  const browser = await chromium.launch();
  let bad = 0;
  for (let run = 1; run <= RUNS; run++) {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message.split('\n')[0]));
    await page.goto(url);
    await page.waitForFunction(() => window.MinerDiary && window.MinerDiary.ready, null, { timeout: 20000 });
    await page.evaluate(() => { localStorage.clear(); window.MinerDiary.quietEvents(); window.MinerDiary.autoConfirm(true); S.introSeen = true; scene = 'village'; });
    const rows = [], firstDay = {}, growth = [];
    let prev = null;
    for (let d = 0; d < DAYS; d++) {
      const r = await page.evaluate(`(${brain.toString()})()`);
      rows.push(r);
      for (let i = prev ? prev.q : 0; i < r.q; i++) firstDay[i] = r.day;
      if (prev && (r.pick !== prev.pick || r.edge !== prev.edge || r.plus !== prev.plus || r.restored !== prev.restored || r.towns !== prev.towns || r.shards !== prev.shards || r.max !== prev.max || r.q !== prev.q)) growth.push(r.day);
      prev = r;
    }
    const info = await page.evaluate(() => ({ bought: window.SIMW.bought, quests: QUESTS.map(q => q.id), texts: QUESTS.map(q => q.text), forced: window.SIMW.forced, log: window.SIMW.log, places: window.SIMW.places, gem: window.SIMW.gemTrips,
      odd: [Number.isFinite(S.gold) && S.gold >= 0 ? '' : '돈 이상', Number.isFinite(S.energy) ? '' : '기력 이상', Object.entries({ ...S.inv, ...S.carry }).some(([, n]) => !(n >= 0)) ? '물건 수 이상' : ''].filter(Boolean) }));
    // 막(마을)마다
    const at = id => { const i = info.quests.indexOf(id); return i >= 0 && firstDay[i] ? firstDay[i] : null; };
    const acts = [['1막 우리 마을 (산마을 가기 전)', at('stage3')], ['2막 산마을 (설원 우두머리까지)', at('mboss')], ['3막 화산 (용암 우두머리까지)', at('vboss')], ['4막 항구 (해안 우두머리까지)', at('pboss')], ['5막 산의 심장', at('calm')]];
    let gap = 0, gapAt = 0; for (let i = 1; i < growth.length; i++) { const g2 = growth[i] - growth[i - 1]; if (g2 > gap) { gap = g2; gapAt = growth[i - 1]; } }
    // 막힘: 같은 퀘스트에 15일 넘게
    const stuck = []; let st = rows[0].qid, from = rows[0].day; rows.forEach(r => { if (r.qid !== st) { st = r.qid; from = r.day; } else if (r.day - from === 15 && r.qid !== 'end' && !(r.calm && r.qid.startsWith('deep'))) stuck.push(`${r.qid}(${from}일부터)`); });   // 심장 뒤 깊이 기록은 끝없는 선택 목표라 뺌
    // 강화가 15일 넘게 안 오르면 막힘 (심장 뒤)
    let lastUp = null; rows.forEach(r => { if (!r.calm) return; if (!lastUp || r.plus !== lastUp.plus) lastUp = r; else if (r.day - lastUp.day === 15) stuck.push(`강화 +${r.plus + 4}(${lastUp.day}일부터)`); });
    const last = rows[rows.length - 1];
    console.log(`판 ${run}: ${last.day}일, 돈 ${last.gold}, 곡괭이 ${last.pick}단계 ${last.path ? `${last.path} +${last.plus + 4}` : `날 ${last.edge}/5`}, 깊이 ${last.deep}, 최대 기력 ${last.max}, 퀘스트 ${last.q}/${info.quests.length} (${last.qid}), 심장 ${last.calm ? '달램' : '아직'}`);
    console.log('  막마다 (그 일이 끝난 날): ' + acts.map(([n, d]) => `${n.trim()} ${d || '못 함'}`).join(', '));
    console.log(`  성장 없던 가장 긴 구간: ${gap}일 (${gapAt}일부터), 날마다 돈: ` + rows.filter((r, i) => i % 10 === 9).map(r => `${r.day}:${r.gold}`).join(' '));
    const plusAt = {}; rows.forEach(r => { if (r.path && plusAt[r.plus] === undefined) plusAt[r.plus] = r.day; });
    if (Object.keys(plusAt).length) console.log('  강화 (단계:날): ' + Object.entries(plusAt).map(([p, d]) => `+${+p + 4}:${d}`).join(' '));
    console.log(`  어림으로 넘긴 퀘스트: ${Object.keys(info.forced).join(', ') || '없음'}, 캔 곳: ${JSON.stringify(info.places)}, 보석 동굴 ${info.gem}번, 산 보석 원석 ${info.bought || 0}개`);
    console.log('  사건: ' + info.log.slice(0, 14).join(' / '));
    const qd = info.quests.map((id, i) => firstDay[i] ? `${i + 1}.${info.texts[i]} ${firstDay[i]}` : null).filter(Boolean);
    console.log('  퀘스트 깬 날: ' + qd.join(', '));
    const probs = [...stuck.map(s => '막힘 ' + s), ...info.odd, ...errors.slice(0, 5).map(e => '페이지 오류 ' + e)];
    console.log(probs.length ? '  문제: ' + probs.join(' / ') : '  문제 없음');
    if (probs.length) bad++;
    await page.close();
  }
  await browser.close();
  console.log(bad ? `문제 있는 판 ${bad}` : `모든 판 문제 없음 (${RUNS}판)`);
  process.exit(bad ? 1 : 0);
})();
