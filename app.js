"use strict";
(() => {
const $ = s => document.querySelector(s);
const room = () => window.WMSX && WMSX.room;
let ready = false;

/* ---------- armazenamento (IndexedDB) ---------- */
const dbp = new Promise((ok, fail) => {
  const r = indexedDB.open('mg2', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error);
});
async function db(mode, fn) {
  const d = await dbp;
  return new Promise((ok, fail) => {
    const t = d.transaction('kv', mode), req = fn(t.objectStore('kv'));
    t.oncomplete = () => ok(req.result); t.onerror = t.onabort = () => fail(t.error);
  });
}
const get = k => db('readonly', s => s.get(k));
const put = (k, v) => db('readwrite', s => s.put(v, k));

let toastTimer;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 1800);
}

/* ---------- invencibilidade ----------
   0xCA52 = vida máxima, 0xCA53 = vida atual (rotinas do próprio jogo). */
let god = false;
try { god = localStorage.mg2god === '1'; } catch (e) {}
function keepAlive() {
  const bus = room().machine.bus, max = bus.read(0xCA52), cur = bus.read(0xCA53);
  if (max >= 16 && max <= 128 && cur < max) bus.write(0xCA53, max);
}
function showGod() {
  $('#btGod').setAttribute('aria-pressed', god);
  $('#btGod').textContent = 'Invencível: ' + (god ? 'sim' : 'não');
}
$('#btGod').onclick = () => {
  god = !god; showGod();
  try { localStorage.mg2god = god ? '1' : '0'; } catch (e) {}
  toast(god ? 'Invencibilidade ligada' : 'Invencibilidade desligada');
};
showGod();

/* ---------- sem alarme ----------
   Os guardas veem e lutam normalmente, mas nada dispara o alarme.
   Altera o código do jogo só na memória (o arquivo .rom não muda).
   [posição na ROM, bytes originais, bytes novos] */
const NO_ALARM = [
  [0x92f4, [0x3a, 0xa0], [0xaf, 0xc9]],               // disparo do alarme: retorna sem fazer nada
  [0x92ed, [0x36, 0x02], [0x00, 0x00]],               // passagem para o nível 2
  [0x9262, [0x36, 0x03], [0x00, 0x00]],               // passagem para o nível 3
  [0x1d20b, [0x32], [0xc9]],                          // alarme vindo de eventos
  [0x1d40e, [0x32, 0x5f, 0xca, 0xcd, 0x14, 0x98], [0, 0, 0, 0, 0, 0]],   // alarme de sensores
];
let blind = true;
try { blind = localStorage.mg2blind !== '0'; } catch (e) {}
function guards() {
  const m = room().machine, cart = m.bus.getSlot(1), rom = cart && cart.bytes;
  if (!rom) return;
  for (const [at, orig, patch] of NO_ALARM) {
    const from = blind ? orig : patch, to = blind ? patch : orig;
    if (from.every((b, i) => rom[at + i] === b)) to.forEach((b, i) => { rom[at + i] = b; });
  }
  // alarme que já estava tocando (ex.: jogo salvo durante o alerta): encerra
  if (!blind) return;
  const level = m.bus.read(0xCA5F);
  if (level === 1) {                                  // fase de fuga: zera a contagem
    if (m.bus.read(0xD42B) > 1 || m.bus.read(0xD42C)) { m.bus.write(0xD42B, 1); m.bus.write(0xD42C, 0); }
  } else if (level === 2 || level === 3) {            // alerta: passa para a fuga, já zerada
    m.bus.write(0xCA5F, 1); m.bus.write(0xD42B, 1); m.bus.write(0xD42C, 0);
  }
}
function showBlind() {
  $('#btBlind').setAttribute('aria-pressed', blind);
  $('#btBlind').textContent = 'Alarme: ' + (blind ? 'desligado' : 'ligado');
}
$('#btBlind').onclick = () => {
  blind = !blind; showBlind();
  try { localStorage.mg2blind = blind ? '1' : '0'; } catch (e) {}
  if (ready) guards();
  toast(blind ? 'O alarme não vai disparar' : 'Alarme voltou ao normal');
};
showBlind();

/* ---------- controles ---------- */
const held = {};                       // tecla -> quantos botões a seguram
function key(k, down) {
  if (!ready) return;
  const n = held[k] || 0;
  held[k] = Math.max(0, n + (down ? 1 : -1));
  if ((n > 0) !== (held[k] > 0)) room().keyboard.processMSXKey(k, held[k] > 0);
}
const releasers = [];
let played = false;                    // o jogador já andou nesta sessão?
const releaseAll = () => releasers.forEach(f => f());

function bindButton(el) {
  const keys = el.dataset.k.split('+');
  let pid = null, since = 0, timer = 0;
  const up = () => {
    if (pid === null) return;
    pid = null;
    const let_go = () => { el.classList.remove('on'); keys.forEach(k => key(k, false)); timer = 0; };
    const rest = 90 - (performance.now() - since);      // toques curtos duram alguns quadros
    if (rest > 0) timer = setTimeout(let_go, rest); else let_go();
  };
  el.addEventListener('pointerdown', e => {
    e.preventDefault();
    if (pid !== null) return;
    if (timer) { clearTimeout(timer); timer = 0; keys.forEach(k => key(k, false)); }
    pid = e.pointerId; since = performance.now();
    try { el.setPointerCapture(pid); } catch (x) {}
    el.classList.add('on'); keys.forEach(k => key(k, true));
  });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(t => el.addEventListener(t, up));
  releasers.push(up);
}
document.querySelectorAll('[data-k]').forEach(bindButton);

(() => {                               // direcional: 4 direções (o jogo não anda na diagonal)
  const pad = $('#dpad'), arrows = { UP: '.u', DOWN: '.d', LEFT: '.l', RIGHT: '.r' };
  let pid = null, dir = null;
  const set = d => {
    if (d === dir) return;
    if (dir) { key(dir, false); pad.querySelector(arrows[dir]).classList.remove('on'); }
    dir = d;
    if (dir) { played = true; key(dir, true); pad.querySelector(arrows[dir]).classList.add('on'); }
  };
  const track = e => {
    const r = pad.getBoundingClientRect();
    const x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2;
    if (Math.hypot(x, y) < r.width * .1) return set(null);
    set(Math.abs(x) > Math.abs(y) ? (x > 0 ? 'RIGHT' : 'LEFT') : (y > 0 ? 'DOWN' : 'UP'));
  };
  const up = e => { if (e && e.pointerId !== pid) return; pid = null; set(null); };
  pad.addEventListener('pointerdown', e => { e.preventDefault(); pid = e.pointerId; try { pad.setPointerCapture(pid); } catch (x) {} track(e); });
  pad.addEventListener('pointermove', e => { if (e.pointerId === pid) track(e); });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(t => pad.addEventListener(t, up));
  releasers.push(() => up());
})();

window.addEventListener('blur', releaseAll);
document.addEventListener('contextmenu', e => e.preventDefault());

/* o som só começa depois de um toque */
['touchend', 'pointerup', 'keydown'].forEach(t => document.addEventListener(t, e => {
  if (ready && e.isTrusted) WMSX.screenElement.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
}, true));

/* ---------- salvar / carregar ---------- */
const SLOTS = [['auto', 'Automático'], ['1', 'Slot 1'], ['2', 'Slot 2'], ['3', 'Slot 3']];

function thumbnail() {
  const src = $('#wmsx-screen-canvas'), c = document.createElement('canvas');
  c.width = 192; c.height = 149;
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', .7);
}
function snapshot() {
  releaseAll();
  return { time: Date.now(), thumb: thumbnail(), state: JSON.stringify(room().machine.saveState()) };
}
async function save(slot, quiet) {
  try { await put('slot-' + slot, snapshot()); if (!quiet) toast('Jogo salvo'); }
  catch (e) { console.error(e); toast('Não foi possível salvar'); }
}
function restore(data) {
  releaseAll();
  room().machine.loadState(JSON.parse(data.state));
  room().keyboard.releaseControllers();
  toast('Jogo carregado');
}

const dlg = $('#slots');
let pausedByMenu = false;
async function openSlots(saving) {
  if (!ready || dlg.open) return;
  releaseAll();
  pausedByMenu = !room().machine.systemPause(true);
  $('#slotsTitle').textContent = saving ? 'Salvar em qual slot?' : 'Carregar qual jogo?';
  const list = $('#slotList'); list.textContent = '';
  for (const [id, name] of SLOTS) {
    if (saving && id === 'auto') continue;
    const data = await get('slot-' + id);
    const li = document.createElement('li'), b = document.createElement('button');
    const pic = document.createElement(data ? 'img' : 'span');
    if (data) pic.src = data.thumb; else pic.className = 'empty';
    const label = document.createElement('span');
    label.textContent = name + ' · ' + (data ? new Date(data.time).toLocaleString('pt-BR') : 'vazio');
    b.append(pic, label); b.disabled = !saving && !data;
    b.onclick = async () => {
      if (saving) {
        if (data && !confirm('Substituir o jogo salvo no ' + name + '?')) return;
        await save(id);
      } else restore(data);
      dlg.close();
    };
    li.append(b); list.append(li);
  }
  dlg.showModal();
}
dlg.addEventListener('close', () => { if (pausedByMenu) room().machine.systemPause(false); pausedByMenu = false; });
$('#btSave').onclick = () => openSlots(true);
$('#btLoad').onclick = () => openSlots(false);
$('#btClose').onclick = () => dlg.close();

$('#btExport').onclick = async () => {
  const all = {};
  for (const [id] of SLOTS) { const d = await get('slot-' + id); if (d) all[id] = d; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(all)], { type: 'application/json' }));
  a.download = 'metal-gear-2-saves.json'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
};
$('#inImport').onchange = async e => {
  try {
    const all = JSON.parse(await e.target.files[0].text());
    let n = 0;
    for (const [id] of SLOTS) if (all[id] && all[id].state) { await put('slot-' + id, all[id]); n++; }
    dlg.close(); toast(n + ' saves importados');
  } catch (x) { toast('Arquivo de saves inválido'); }
  e.target.value = '';
};

/* salvamento automático: a cada 20 s e ao sair do app.
   Só vale depois que o jogo começou (vida máxima definida). */
function autosave() {
  if (!ready || !played || dlg.open) return;   // não sobrescreve com a abertura/demonstração
  const max = room().machine.bus.read(0xCA52), cur = room().machine.bus.read(0xCA53);
  if (max >= 16 && max <= 128 && cur > 0) save('auto', true);
}
setInterval(() => { if (!document.hidden) autosave(); }, 20000);
document.addEventListener('visibilitychange', () => { if (document.hidden) autosave(); });
window.addEventListener('pagehide', autosave);

$('#btFull').onclick = () => {
  const d = document, el = d.documentElement;
  if (d.fullscreenElement) d.exitFullscreen();
  else if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
  else toast('No iPhone: instale pela opção "Tela de Início"');
};

/* ---------- inicialização ---------- */
function boot(bytes) {
  Object.assign(WMSX, {
    MACHINE: 'MSX2A', CARTRIDGE1_URL: URL.createObjectURL(new Blob([bytes])), CARTRIDGE1_FORMAT: 'KonamiSCC',
    ALLOW_URL_PARAMETERS: false, AUTO_POWER_ON_DELAY: 0, TOUCH_MODE: -1, MOBILE_MODE: -1,
    SCREEN_FULLSCREEN_MODE: -2, SCREEN_RESIZE_DISABLED: true
  });
  WMSX.start(true);
  const wait = setInterval(() => {
    if (!room() || !room().machine.powerIsOn || room().isLoading) return;
    clearInterval(wait);
    const m = room().machine, frame = m.videoClockPulse;
    m.videoClockPulse = function () { if (god) keepAlive(); guards(); return frame.apply(this, arguments); };
    ready = true;
    get('slot-auto').then(d => { if (d) openSlots(false); });   // oferece continuar de onde parou
  }, 100);
}

async function main() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.warn);
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
  let rom = await get('rom').catch(() => null);
  if (!rom) try { const r = await fetch('jogo.rom'); if (r.ok) rom = await r.arrayBuffer(); } catch (e) {}
  if (rom) return boot(rom);
  $('#pick').hidden = false;
  $('#inRom').onchange = async e => {
    const buf = await e.target.files[0].arrayBuffer();
    if (buf.byteLength !== 524288) return toast('Esperado um arquivo .rom de 512 KB');
    await put('rom', buf).catch(console.warn);
    $('#pick').hidden = true; boot(buf);
  };
}
WMSX.AUTO_START = false;
main();
})();
