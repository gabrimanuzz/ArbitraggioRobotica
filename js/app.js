/**
 * RCJ RESCUE MAZE 2026 — ARBITRAGGIO
 *
 * ══ LOGICA PUNTEGGIO COMPLETA ══
 *
 * NAVIGAZIONE (score.nav) — contatori illimitati (più piastrelle dello stesso tipo):
 *   Checkpoint  → +10 pt, +1 SSN (checkpoint counter)
 *   Dosso       → +5  pt
 *   Rampa       → +10 pt, +1 SRN
 *   Scala       → +10 pt, +1 SSN
 *   LoP         → +1 LoP soltanto; NON tocca score.nav
 *   Misidentif. → +5 score.penalty
 *
 * PIASTRELLE BLU — per singola piastrella:
 *   "Nuova Blu": crea una piastrella. Prima visita = +30. +1 SBV.
 *   "Revisita Blu": scegli quale piastrella rivisitare dal modal.
 *     Ogni revisita riduce il valore di QUELLA piastrella di 10 (min 0 per piastrella).
 *     Il delta aggiunto a score.nav = nuovo_valore - vecchio_valore (può essere 0 se già a 0).
 *     SBV non cambia nelle revisioni.
 *
 * VITTIME (score.victim + score.kit):
 *   Lettera lineare   → SVI +5
 *   Lettera floating  → SVI +15
 *   Cognitivo lineare → SVI +10
 *   Cognitivo float.  → SVI +30
 *
 *   STATO vittima (lettera: da simbolo fisico; cognitivo: da calcolatore):
 *     Φ/Ferita  (somma=2): max 2 kit → 1 kit=+10, 2 kit=+30
 *     Ψ/Stabile (somma=1): max 1 kit → 1 kit=+10
 *     Ω/Ilesa   (somma=0): 0 kit
 *     Falso target: 0 pt, non registrabile
 *
 *   Kit assegnati solo se la vittima è stata identificata con successo (già gestito).
 *   Limite totale kit: 8.
 *
 * RELIABILITY BONUS:
 *   raw    = SVI×10 + SRD×10 + SBV×10 − LoP×15
 *   result = max(0, raw)   ← MAI negativo
 *   SBV = numero di piastrelle blu uniche create (tasto "Nuova Blu")
 *
 * EXIT BONUS (solo se checkbox attiva):
 *   SVI×10 + SBV×10 + SSN×5 + SRN×5
 *
 * TOTALE FINALE:
 *   max(0, nav + victim + kit + reliability + exit − penalty)
 */

'use strict';

// ─── STATE ────────────────────────────────────────────────────────────────────
function freshState() {
  return {
    timer: { remaining: 8 * 60, running: false, interval: null },
    score: { nav: 0, victim: 0, kit: 0, penalty: 0 },
    counters: {
      LoP: 0, SVI: 0, SRD: 0, SBV: 0,
      SSN: 0, SRN: 0,
    },
    // Ogni elemento: { id, label, visits, currentPts }
    // currentPts = max(0, 30 - 10*(visits-1))
    blueTiles: [],
    victims: [],
    log: [],
  };
}

let state = freshState();
let reliabilityOpen = false;
let blueTileCounter = 0; // per label incrementale

// ─── COLORS ───────────────────────────────────────────────────────────────────
const RING_COLORS = [
  { label: 'Nero',   value: -2, hex: '#111111' },
  { label: 'Rosso',  value: -1, hex: '#c0392b' },
  { label: 'Giallo', value:  0, hex: '#d4ac0d'  },
  { label: 'Verde',  value:  1, hex: '#27ae60'  },
  { label: 'Blu',    value:  2, hex: '#2980b9'  },
];

// ─── INIT ─────────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  buildRingSelectors();
  updateVictimForm();
  renderAll();
  renderVictims();
  renderBlueTiles();
});

// ─── TABS ─────────────────────────────────────────────────────────────────────
function switchTab(name, btn) {
  document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
  document.getElementById('tab-' + name).classList.add('active');
  btn.classList.add('active');
}

// ─── TIMER ────────────────────────────────────────────────────────────────────
function startTimer() {
  if (state.timer.running) return;
  state.timer.running = true;
  document.getElementById('btnStart').disabled = true;
  document.getElementById('btnPause').disabled = false;
  state.timer.interval = setInterval(() => {
    state.timer.remaining--;
    renderTimer();
    if (state.timer.remaining <= 0) {
      state.timer.remaining = 0;
      _stopTimer(false);
      addLog('TEMPO SCADUTO', '', 'neu');
    }
  }, 1000);
}

function pauseTimer() { if (state.timer.running) _stopTimer(true); }

function _stopTimer(paused) {
  clearInterval(state.timer.interval);
  state.timer.interval = null;
  state.timer.running  = false;
  document.getElementById('btnPause').disabled = true;
  document.getElementById('btnStart').disabled = !paused;
}

function resetTimer() {
  _stopTimer(true);
  state.timer.remaining = 8 * 60;
  document.getElementById('btnStart').disabled = false;
  document.getElementById('btnPause').disabled = true;
  renderTimer();
}

function renderTimer() {
  const m  = Math.floor(state.timer.remaining / 60);
  const s  = state.timer.remaining % 60;
  const el = document.getElementById('timerDisplay');
  el.textContent = `${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
  el.className = 'timer' +
    (state.timer.remaining <= 60  ? ' danger' :
     state.timer.remaining <= 120 ? ' warn'   : '');
}

// ─── NAVIGATION ───────────────────────────────────────────────────────────────
function addNav(type) {
  const map = {
    checkpoint: { pts: 10, label: 'Checkpoint' },
    speedbump:  { pts:  5, label: 'Dosso'       },
    ramp:       { pts: 10, label: 'Rampa',  key: 'SRN' },
    stair:      { pts: 10, label: 'Scala',  key: 'SSN' },
  };
  const { pts, label, key } = map[type];
  state.score.nav += pts;
  if (key) state.counters[key]++;
  addLog(label, `+${pts}`, 'pos');
  recalculate();
}

// ─── BLUE TILES ───────────────────────────────────────────────────────────────
// Ogni piastrella ha un valore proprio che scala con le revisioni.
// currentPts di una piastrella = max(0, 30 - 10*(visits-1))
// La prima visita (visits=1) vale 30.
// Revisione (visits=2) vale 20, (visits=3) vale 10, (visits≥4) vale 0.
// Al click "Nuova Blu": crea piastrella, visits=1, aggiunge 30 al nav, SBV++.
// Al click "Revisita Blu": apre modal, scegli piastrella.
//   - calcola nuovo valore: max(0, 30 - 10*visits) [visits già incrementato]
//   - delta = nuovo_valore - vecchio_valore (≤ 0)
//   - aggiunge il delta al nav (può essere 0 se piastrella già a 0)
//   - SBV NON cambia

function addNewBlueTile() {
  blueTileCounter++;
  const tile = {
    id:         blueTileCounter,
    label:      `Blu #${blueTileCounter}`,
    visits:     1,
    currentPts: 30, // prima visita = 30
  };
  state.blueTiles.push(tile);
  state.score.nav += 30;
  state.counters.SBV++;
  addLog(`Piastrella ${tile.label} (nuova)`, '+30', 'pos');
  recalculate();
  renderBlueTiles();
}

function showRevisitModal() {
  if (state.blueTiles.length === 0) {
    alert('Nessuna piastrella blu registrata. Usa prima "Nuova Blu".');
    return;
  }
  const list = document.getElementById('modalBlueTiles');
  list.innerHTML = '';

  state.blueTiles.forEach(tile => {
    const nextPts = Math.max(0, 30 - 10 * tile.visits); // valore dopo la prossima revisita
    const delta   = nextPts - tile.currentPts;           // sempre ≤ 0

    const btn = document.createElement('button');
    btn.className = 'modal-tile-btn' + (delta === 0 && tile.currentPts === 0 ? ' zero' : '');

    const deltaStr = delta < 0 ? `${delta}` : '0';
    btn.innerHTML = `
      <div>
        <div class="mtb-name">${tile.label}</div>
        <div class="mtb-info">${tile.visits} visita/e — valore attuale: ${tile.currentPts}pt</div>
      </div>
      <div class="mtb-pts">${deltaStr} pt</div>
    `;

    btn.onclick = () => {
      revisitBlueTile(tile.id);
      closeRevisitModal();
    };
    list.appendChild(btn);
  });

  document.getElementById('revisitModal').style.display = 'flex';
}

function revisitBlueTile(tileId) {
  const tile = state.blueTiles.find(t => t.id === tileId);
  if (!tile) return;

  const oldPts  = tile.currentPts;
  tile.visits++;
  tile.currentPts = Math.max(0, 30 - 10 * (tile.visits - 1));
  const delta   = tile.currentPts - oldPts; // ≤ 0

  state.score.nav += delta;

  const deltaStr = delta < 0 ? `${delta}` : '±0';
  addLog(`${tile.label} revisita (visita ${tile.visits})`, deltaStr, delta < 0 ? 'neg' : 'neu');
  recalculate();
  renderBlueTiles();
}

function closeRevisitModal(e) {
  if (e && e.target !== document.getElementById('revisitModal')) return;
  document.getElementById('revisitModal').style.display = 'none';
}

function renderBlueTiles() {
  const panel = document.getElementById('blueTilePanel');
  const list  = document.getElementById('blueTileList');

  if (state.blueTiles.length === 0) {
    panel.style.display = 'none';
    return;
  }
  panel.style.display = 'block';
  list.innerHTML = '';

  state.blueTiles.forEach(tile => {
    const row = document.createElement('div');
    row.className = 'blue-tile-row';
    row.innerHTML = `
      <span class="bt-name">${tile.label}</span>
      <span class="bt-visits">${tile.visits} vis.</span>
      <span class="bt-pts">${tile.currentPts}pt</span>
    `;
    list.appendChild(row);
  });

  // Aggiorna label tasto revisita
  document.getElementById('bluePtsLabel').textContent =
    state.blueTiles.every(t => t.currentPts === 0) ? '±0' : '−10';
}

// ─── LoP + PENALITÀ ───────────────────────────────────────────────────────────
function addLoP() {
  state.counters.LoP++;
  // NON modifica score.nav — impatta solo reliability
  addLog('Lack of Progress', 'LoP', 'neg');
  recalculate();
}

function addMisidentification() {
  state.score.penalty += 5;
  addLog('Misidentificazione', '−5', 'neg');
  recalculate();
}

// ─── VICTIM BUILDER (card-based) ─────────────────────────────────────────────
// State held in data attributes on card buttons, not radio inputs.
// vbState mirrors the current selections.
const vbState = { tileType: 'linear', victimType: 'letter', letterStatus: 'harmed', kitCount: 0 };

function selectVbCard(btn) {
  const group = btn.dataset.group;
  const value = btn.dataset.value;

  // Deactivate siblings in same group
  btn.closest('.vb-cards').querySelectorAll('.vb-card').forEach(c => c.classList.remove('active'));
  btn.classList.add('active');

  vbState[group] = value;
  updateVictimForm();
}

function getVictimStatus() {
  if (vbState.victimType === 'letter') return vbState.letterStatus;
  return interpretCogSum(computeCogSum()).status;
}

function updateVictimForm() {
  const isLetter = vbState.victimType === 'letter';

  // Step 3: show letter status OR cognitive hint
  document.getElementById('letterStatusStep').style.display    = isLetter ? 'flex' : 'none';
  document.getElementById('cognitiveStatusStep').style.display = isLetter ? 'none' : 'flex';

  if (!isLetter) {
    const ttype = vbState.tileType;
    const sum   = computeCogSum();
    const { status, label } = interpretCogSum(sum);
    const sviPts = ttype === 'linear' ? 10 : 30;
    const hint   = document.getElementById('cogHint');
    if (status === 'falso') {
      hint.textContent = `Somma = ${sum} → Falso Target — 0 pt`;
      hint.style.color = 'var(--dim)';
    } else {
      hint.textContent = `Somma = ${sum} → ${label}  |  SVI +${sviPts}pt`;
      hint.style.color = '';
    }
  }

  updateKitCards();
  updatePtsPreview();
}

function updateKitCards() {
  const kitStep = document.getElementById('kitStep');
  const kitCards = document.getElementById('kitCards');
  kitCards.innerHTML = '';

  const status = getVictimStatus();
  const noKit  = status === 'unharmed' || status === 'ilesa' || status === 'falso';

  if (noKit) { kitStep.style.display = 'none'; vbState.kitCount = 0; return; }

  kitStep.style.display = 'flex';
  const maxKits = (status === 'harmed' || status === 'ferita') ? 2 : 1;

  // Clamp current selection
  if (vbState.kitCount > maxKits) vbState.kitCount = maxKits;

  const kitPtsMap = { 0: 0, 1: 10, 2: 30 };
  for (let k = 0; k <= maxKits; k++) {
    const btn = document.createElement('button');
    btn.className = 'vb-card vb-card-kit' + (k === vbState.kitCount ? ' active' : '');
    btn.dataset.group = 'kitCount';
    btn.dataset.value = String(k);
    const ptsLabel = k === 0 ? '—' : `+${kitPtsMap[k]}`;
    btn.innerHTML = `<span class="vbc-icon" style="font-size:18px">${k === 0 ? '✕' : '🟦'.repeat(k)}</span><span class="vbc-name">${k} kit</span><span class="vbc-note">${ptsLabel}</span>`;
    btn.onclick = () => {
      kitCards.querySelectorAll('.vb-card').forEach(c => c.classList.remove('active'));
      btn.classList.add('active');
      vbState.kitCount = k;
      updatePtsPreview();
    };
    kitCards.appendChild(btn);
  }
}

function updatePtsPreview() {
  const prev   = document.getElementById('ptsPreview');
  const status = getVictimStatus();

  if (status === 'falso') { prev.textContent = 'Falso target — 0 pt'; return; }

  const sviPts = (() => {
    if (vbState.victimType === 'letter') return vbState.tileType === 'linear' ? 5  : 15;
    return vbState.tileType === 'linear' ? 10 : 30;
  })();

  const kitPts = computeKitPts(status, vbState.kitCount);
  const tot    = sviPts + kitPts;
  prev.textContent = `SVI +${sviPts}  Kit +${kitPts}  →  Totale +${tot}`;
}

function computeKitPts(status, kits) {
  const isHarmed = status === 'harmed' || status === 'ferita';
  const isStable = status === 'stable' || status === 'stabile';
  if (isHarmed) return kits === 2 ? 30 : kits === 1 ? 10 : 0;
  if (isStable) return kits === 1 ? 10 : 0;
  return 0;
}

function addVictim() {
  const ttype  = vbState.tileType;
  const vtype  = vbState.victimType;
  const status = getVictimStatus();

  if (status === 'falso') {
    addLog('Cognitivo — Falso Target', '0', 'neu');
    return;
  }

  const sviPts = vtype === 'letter'
    ? (ttype === 'linear' ? 5  : 15)
    : (ttype === 'linear' ? 10 : 30);

  const kitsReleased = vbState.kitCount;

  if (state.counters.SRD + kitsReleased > 8) {
    alert(`Limite 8 kit superato! Disponibili: ${Math.max(0, 8 - state.counters.SRD)}`);
    return;
  }

  const kitPts = computeKitPts(status, kitsReleased);

  const statusLabel = {
    harmed: 'Φ Ferita', stable: 'Ψ Stabile', unharmed: 'Ω Ilesa',
    ferita: 'Φ Ferita', stabile: 'Ψ Stabile', ilesa: 'Ω Ilesa',
  }[status] || '';
  const label = `${vtype === 'letter' ? 'Lettera' : 'Cognitivo'} ${statusLabel} ${ttype === 'linear' ? '[Lin]' : '[Float]'}`;

  state.counters.SVI++;
  state.counters.SRD  += kitsReleased;
  state.score.victim  += sviPts;
  state.score.kit     += kitPts;

  const v = { id: Date.now(), label, ttype, vtype, status, sviPts, kitPts, kitsReleased, total: sviPts + kitPts };
  state.victims.push(v);

  addLog(label, `+${v.total}`, 'pos');
  recalculate();
  renderVictims();
}

function removeVictim(id) {
  const i = state.victims.findIndex(v => v.id === id);
  if (i === -1) return;
  const v = state.victims[i];
  state.counters.SVI--;
  state.counters.SRD  -= v.kitsReleased;
  state.score.victim  -= v.sviPts;
  state.score.kit     -= v.kitPts;
  state.victims.splice(i, 1);
  addLog(`Rimossa: ${v.label}`, `−${v.total}`, 'neg');
  recalculate();
  renderVictims();
}

// ─── BONUSES ─────────────────────────────────────────────────────────────────
function computeReliability() {
  if (!document.getElementById('reliabilityOn').checked) return 0;
  const { SVI, SRD, SBV, LoP } = state.counters;
  return Math.max(0, SVI * 10 + SRD * 10 + SBV * 10 - LoP * 15);
}

function computeExit() {
  if (!document.getElementById('exitBonus').checked) return 0;
  const { SVI, SBV, SSN, SRN } = state.counters;
  return SVI * 10 + SBV * 10 + SSN * 5 + SRN * 5;
}

function computeTotal() {
  const { nav, victim, kit, penalty } = state.score;
  return Math.max(0, nav + victim + kit + computeReliability() + computeExit() - penalty);
}

// ─── RELIABILITY DETAIL EXPAND ────────────────────────────────────────────────
function toggleReliabilityDetail() {
  reliabilityOpen = !reliabilityOpen;
  document.getElementById('relDetail').style.display = reliabilityOpen ? 'block' : 'none';
  document.getElementById('relToggleBtn').classList.toggle('open', reliabilityOpen);
  document.getElementById('relToggleBtn').textContent = reliabilityOpen ? 'formula ▾' : 'formula ▸';
  if (reliabilityOpen) renderReliabilityDetail();
}

function renderReliabilityDetail() {
  const { SVI, SRD, SBV, LoP } = state.counters;
  const raw = SVI * 10 + SRD * 10 + SBV * 10 - LoP * 15;
  const res = Math.max(0, raw);
  document.getElementById('relVars').innerHTML = `
    <div class="rel-var-row"><span>SVI × 10</span><b>${SVI} × 10 = +${SVI*10}</b></div>
    <div class="rel-var-row"><span>SRD × 10</span><b>${SRD} × 10 = +${SRD*10}</b></div>
    <div class="rel-var-row"><span>SBV × 10</span><b>${SBV} × 10 = +${SBV*10}</b></div>
    <div class="rel-var-row"><span>LoP × 15</span><b>${LoP} × 15 = −${LoP*15}</b></div>
    <div class="rel-var-row" style="border-top:1px solid var(--border);padding-top:4px;margin-top:2px">
      <span>Grezzo</span><b>${raw}</b>
    </div>
    <div class="rel-var-row">
      <span>max(0, grezzo)</span><b style="color:var(--green)">${res}</b>
    </div>
  `;
}

// ─── COGNITIVE ────────────────────────────────────────────────────────────────
function computeCogSum() {
  let sum = 0;
  document.querySelectorAll('.ring-sel').forEach(sel => {
    const c = RING_COLORS.find(r => r.label === sel.value);
    if (c) sum += c.value;
  });
  return sum;
}

function interpretCogSum(sum) {
  switch (sum) {
    case  2: return { status: 'ferita',  label: 'Ferita Φ'     };
    case  1: return { status: 'stabile', label: 'Stabile Ψ'    };
    case  0: return { status: 'ilesa',   label: 'Ilesa Ω'      };
    default: return { status: 'falso',   label: 'Falso Target'  };
  }
}

function onCogChange() {
  updateCogResult();
  updateRingsVisual();
  if (vbState.victimType === 'cognitive') {
    updateVictimForm();
  }
}

function updateCogResult() {
  const sum = computeCogSum();
  const { status, label } = interpretCogSum(sum);
  document.getElementById('cogSum').textContent = sum;
  const el = document.getElementById('cogStatus');
  el.textContent = label;
  el.className   = 'cog-status ' + status;
}

function buildRingSelectors() {
  const container = document.getElementById('ringSelectors');
  container.innerHTML = '';
  ['Anello est. 1','Anello 2','Anello 3','Anello 4','Centro'].forEach((lbl, i) => {
    const row  = document.createElement('div');
    row.className = 'ring-row';
    const span = document.createElement('span');
    span.className = 'ring-label';
    span.textContent = lbl;
    const sel  = document.createElement('select');
    sel.className = 'ring-sel';
    sel.id = `ringS-${i}`;
    RING_COLORS.forEach(c => {
      const opt = document.createElement('option');
      opt.value = c.label;
      opt.textContent = `${c.label} (${c.value >= 0 ? '+' : ''}${c.value})`;
      if (c.label === 'Giallo') opt.selected = true;
      sel.appendChild(opt);
    });
    sel.addEventListener('change', onCogChange);
    row.appendChild(span);
    row.appendChild(sel);
    container.appendChild(row);
  });
  buildRingsVisual();
  updateCogResult();
}

function buildRingsVisual() {
  const container = document.getElementById('ringsVisual');
  container.innerHTML = '';
  const ns  = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 180 180');
  [88,70,52,34,16].forEach((r, i) => {
    const c = document.createElementNS(ns, 'circle');
    c.setAttribute('cx', '90'); c.setAttribute('cy', '90'); c.setAttribute('r', String(r));
    c.setAttribute('fill', RING_COLORS[2].hex);
    c.setAttribute('stroke', '#f5f5f4'); c.setAttribute('stroke-width', '2');
    c.setAttribute('id', `ring-c-${i}`);
    svg.appendChild(c);
  });
  container.appendChild(svg);
  updateRingsVisual();
}

function updateRingsVisual() {
  document.querySelectorAll('.ring-sel').forEach((sel, i) => {
    const c  = RING_COLORS.find(r => r.label === sel.value);
    const el = document.getElementById(`ring-c-${i}`);
    if (c && el) el.setAttribute('fill', c.hex);
  });
}

// ─── RENDER ───────────────────────────────────────────────────────────────────
function recalculate() { renderAll(); if (reliabilityOpen) renderReliabilityDetail(); }

function renderAll() {
  renderTimer();
  document.getElementById('totalScore').textContent       = computeTotal();
  document.getElementById('scoreNav').textContent         = state.score.nav;
  document.getElementById('scoreVictim').textContent      = state.score.victim;
  document.getElementById('scoreKit').textContent         = state.score.kit;
  document.getElementById('scoreReliability').textContent = computeReliability();
  document.getElementById('scoreExit').textContent        = computeExit();
  document.getElementById('scorePenalty').textContent     = state.score.penalty;
  document.getElementById('statLoP').textContent  = state.counters.LoP;
  document.getElementById('statSVI').textContent  = state.counters.SVI;
  document.getElementById('statSRD').textContent  = state.counters.SRD;
  document.getElementById('statSBV').textContent  = state.counters.SBV;
  document.getElementById('statSSN').textContent  = state.counters.SSN;
  document.getElementById('statSRN').textContent  = state.counters.SRN;
}

function renderVictims() {
  const el = document.getElementById('victimsList');
  document.getElementById('victimCount').textContent = state.victims.length;
  if (state.victims.length === 0) { el.innerHTML = '<p class="empty">Nessuna vittima</p>'; return; }
  el.innerHTML = '';
  state.victims.forEach((v, idx) => {
    const d = document.createElement('div');
    d.className = 'victim-item';
    const kitStr = v.kitsReleased > 0 ? ` +${v.kitsReleased}k` : '';
    d.innerHTML = `
      <span class="v-num">${idx+1}</span>
      <span class="v-tag ${v.ttype}">${v.ttype === 'linear' ? 'LIN' : 'FLT'}</span>
      <span class="v-desc">${v.label.replace(/\[.*?\]/g,'').trim()}${kitStr}</span>
      <span class="v-pts">+${v.total}</span>
      <button class="v-del" onclick="removeVictim(${v.id})">✕</button>
    `;
    el.appendChild(d);
  });
}

// ─── LOG ─────────────────────────────────────────────────────────────────────
function addLog(text, pts, type) {
  const now = new Date();
  const t   = `${String(now.getMinutes()).padStart(2,'0')}:${String(now.getSeconds()).padStart(2,'0')}`;
  state.log.unshift({ t, text, pts, type });
  if (state.log.length > 120) state.log.pop();
  renderLog();
}

function renderLog() {
  const el = document.getElementById('logList');
  el.innerHTML = '';
  state.log.forEach(e => {
    const d = document.createElement('div');
    d.className = 'log-entry';
    d.innerHTML = `<span class="le-time">${e.t}</span><span class="le-text">${e.text}</span><span class="le-pts ${e.type}">${e.pts}</span>`;
    el.appendChild(d);
  });
}

function clearLog() { state.log = []; renderLog(); }

// ─── EXPORT TXT ───────────────────────────────────────────────────────────────
function exportTxt() {
  const team  = (document.getElementById('teamName').value || 'senza_nome').trim();
  const round = document.getElementById('roundNumber').value || '?';
  const now   = new Date();
  const date  = `${now.toLocaleDateString('it-IT')} ${now.toLocaleTimeString('it-IT')}`;
  const { SVI, SRD, SBV, LoP, SSN, SRN } = state.counters;
  const rel    = computeReliability();
  const exit   = computeExit();
  const tot    = computeTotal();
  const rawRel = SVI*10 + SRD*10 + SBV*10 - LoP*15;

  const L = [];
  L.push('='.repeat(54));
  L.push('RCJ RESCUE MAZE 2026 — RISULTATO');
  L.push('='.repeat(54));
  L.push(`Squadra  : ${team}`);
  L.push(`Round    : ${round}`);
  L.push(`Data/Ora : ${date}`);
  L.push('');
  L.push('── PUNTEGGIO ───────────────────────────────────────');
  L.push(`Navigazione            : ${state.score.nav}`);
  L.push(`Vittime SVI            : ${state.score.victim}`);
  L.push(`Kit SRD                : ${state.score.kit}`);
  L.push(`Reliability Bonus      : ${rel}  (raw=${rawRel} → max(0,raw)=${rel})`);
  L.push(`Exit Bonus             : ${exit}`);
  L.push(`Penalità               : −${state.score.penalty}`);
  L.push('─'.repeat(36));
  L.push(`TOTALE                 : ${tot}`);
  L.push('');
  L.push('── CONTATORI ───────────────────────────────────────');
  L.push(`LoP                    : ${LoP}`);
  L.push(`SVI (vittime id.)      : ${SVI}`);
  L.push(`SRD (kit tot.)         : ${SRD}`);
  L.push(`SBV (pias. blu uniche) : ${SBV}`);
  L.push(`SSN (scale)            : ${SSN}`);
  L.push(`SRN (rampe)            : ${SRN}`);
  L.push('');
  L.push('── FORMULA RELIABILITY ─────────────────────────────');
  L.push(`SVI×10 + SRD×10 + SBV×10 − LoP×15`);
  L.push(`${SVI}×10 + ${SRD}×10 + ${SBV}×10 − ${LoP}×15 = ${rawRel} → ${rel}`);

  if (state.blueTiles.length > 0) {
    L.push('');
    L.push('── PIASTRELLE BLU ──────────────────────────────────');
    state.blueTiles.forEach(t => {
      L.push(`  ${t.label.padEnd(10)} visite: ${t.visits}  valore finale: ${t.currentPts}pt`);
    });
  }

  if (state.victims.length > 0) {
    L.push('');
    L.push('── VITTIME ─────────────────────────────────────────');
    state.victims.forEach((v, i) => {
      L.push(`${String(i+1).padStart(2,'0')}. ${v.label.padEnd(30)} SVI:+${v.sviPts}  Kit:+${v.kitPts}  Tot:+${v.total}`);
    });
  }

  L.push('');
  L.push('── LOG EVENTI ──────────────────────────────────────');
  [...state.log].reverse().forEach(e => {
    L.push(`[${e.t}] ${e.text.padEnd(34)} ${e.pts}`);
  });
  L.push('');
  L.push('='.repeat(54));

  const content  = L.join('\n');
  const safeTeam = team.replace(/[^a-zA-Z0-9_àèìòùÀÈÌÒÙ-]/g, '_');
  const filename = `${safeTeam}_round${round}.txt`;

  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click();
  document.body.removeChild(a); URL.revokeObjectURL(url);
  addLog(`Salvato: ${filename}`, '', 'neu');
}

// ─── RESET ────────────────────────────────────────────────────────────────────
function confirmReset() {
  if (confirm('Nuova sessione: tutti i dati verranno azzerati. Continuare?')) fullReset();
}

function fullReset() {
  if (state.timer.interval) clearInterval(state.timer.interval);
  state = freshState();
  blueTileCounter = 0;
  reliabilityOpen = false;

  // Reset vbState
  vbState.tileType = 'linear';
  vbState.victimType = 'letter';
  vbState.letterStatus = 'harmed';
  vbState.kitCount = 0;

  // Reset card selections visually
  document.querySelectorAll('[data-group="tileType"]').forEach(c =>
    c.classList.toggle('active', c.dataset.value === 'linear'));
  document.querySelectorAll('[data-group="victimType"]').forEach(c =>
    c.classList.toggle('active', c.dataset.value === 'letter'));
  document.querySelectorAll('[data-group="letterStatus"]').forEach(c =>
    c.classList.toggle('active', c.dataset.value === 'harmed'));

  document.getElementById('btnStart').disabled = false;
  document.getElementById('btnPause').disabled = true;
  document.getElementById('reliabilityOn').checked = true;
  document.getElementById('exitBonus').checked = false;
  document.getElementById('teamName').value    = '';
  document.getElementById('roundNumber').value = '';
  document.getElementById('relDetail').style.display  = 'none';
  document.getElementById('relToggleBtn').classList.remove('open');
  document.getElementById('relToggleBtn').textContent = 'formula ▸';
  document.getElementById('bluePtsLabel').textContent = '—';

  document.querySelectorAll('.ring-sel').forEach(s => s.value = 'Giallo');

  updateCogResult();
  updateRingsVisual();
  updateVictimForm();

  renderAll();
  renderVictims();
  renderBlueTiles();
  renderLog();
  addLog('Nuova sessione', '', 'neu');
}
