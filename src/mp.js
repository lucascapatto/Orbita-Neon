// Órbita Neon — Módulo cliente Multiplayer Arena PvP 2P (salas via WebSockets, v25)
// Zero alocações por frame durante o loop de partida; conexão sob demanda apenas no modo Arena 2P.

const T = window.THREE;
const TX_INTERVAL_MS = 55; // ~18 Hz
const CODE_RE = /^[A-Z0-9]{4}$/;
const ROOM_ALPHABET_RE = /[^A-Z0-9]/g;

export function createMultiplayerManager({
  Sound,
  triggerUiFx,
  getPlayerInfo,
  onMatchStart,
  onPeerEvent,
  onPeerLeft,
  onRematchStatus,
  onReturnMenu,
}) {
  const modal = document.getElementById('mpModal');
  const entryBox = document.getElementById('mpEntryBox');
  const lobbyBox = document.getElementById('mpLobbyBox');
  const createBtn = document.getElementById('mpCreateBtn');
  const codeInput = document.getElementById('mpCodeInput');
  const joinBtn = document.getElementById('mpJoinBtn');
  const codeBadge = document.getElementById('mpCodeBadge');
  const statusText = document.getElementById('mpStatusText');
  const slotP1 = document.getElementById('mpSlotP1');
  const slotP2 = document.getElementById('mpSlotP2');
  const startBtn = document.getElementById('mpStartBtn');
  const waitHostEl = document.getElementById('mpWaitHost');
  const leaveBtn = document.getElementById('mpLeaveBtn');
  const backBtn = document.getElementById('mpBackBtn');
  const msgEl = document.getElementById('mpMsg');
  const hudEl = document.getElementById('mpHud');

  let ws = null;
  let wsPromise = null;
  let modalOpen = false;
  let roomCode = '';
  let mySlot = '';
  let hostSlot = '';
  let inMatch = false;
  let matchEnded = false;
  let playersList = [];
  let lastTxMs = 0;
  let lastTxHull = -1;
  let lastHudKey = '';
  let busy = false;

  // Estruturas pré-alocadas para interpolação suave da nave inimiga remota (zero alocações por frame)
  const _curPos = new T.Vector3();
  const _tgtPos = new T.Vector3();
  const _curQuat = new T.Quaternion();
  const _tgtQuat = new T.Quaternion();
  const _peer = {
    active: false,
    hasSnap: false,
    slot: '',
    name: '',
    gender: 'M',
    hull: 100,
    vel: 0,
    nitro: 100,
    score: 0,
    firing: false,
    dead: false,
    lastRxMs: 0,
  };
  const _txMsg = {
    t: 'state',
    p: [0, 0, 0],
    q: [0, 0, 0, 1],
    v: 0,
    h: 100,
    n: 100,
    s: 0,
    f: 0,
  };

  function setMsg(text, isError) {
    if (!msgEl) return;
    msgEl.textContent = text || '';
    msgEl.classList.toggle('is-info', !isError && !!text);
  }

  function clearCodeError() {
    if (codeInput) codeInput.classList.remove('is-error');
  }

  function playError(el) {
    if (el) el.classList.add('is-error');
    if (Sound) {
      Sound.init();
      Sound.ui_cancel();
    }
  }

  function setBusy(next) {
    busy = next;
    if (createBtn) createBtn.disabled = next;
    if (joinBtn) joinBtn.disabled = next;
  }

  function resetPeer() {
    _peer.active = false;
    _peer.hasSnap = false;
    _peer.slot = '';
    _peer.name = '';
    _peer.hull = 100;
    _peer.vel = 0;
    _peer.nitro = 100;
    _peer.score = 0;
    _peer.firing = false;
    _peer.dead = false;
    _peer.lastRxMs = 0;
  }

  function syncHud(forceHidden) {
    if (!hudEl) return;
    if (forceHidden || !roomCode || (!inMatch && !matchEnded)) {
      if (lastHudKey !== 'hidden') {
        lastHudKey = 'hidden';
        hudEl.classList.add('hidden');
        hudEl.classList.remove('mp-pvp', 'mp-peer-blue');
      }
      return;
    }
    const count = _peer.active ? 2 : 1;
    const pSlot = _peer.slot || (mySlot === 'P1' ? 'P2' : 'P1');
    const hp = Math.max(0, Math.round(_peer.hull));
    const txt = _peer.active
      ? `SALA ${roomCode} · ${count}/2 · ${pSlot}: ${_peer.dead || hp <= 0 ? 'DESTRUÍDO' : hp + '% CASCO'}`
      : `SALA ${roomCode} · 1/2 · AGUARDANDO`;
    if (lastHudKey !== txt) {
      lastHudKey = txt;
      hudEl.textContent = txt;
      hudEl.classList.remove('hidden');
      hudEl.classList.add('mp-pvp');
      hudEl.classList.toggle('mp-peer-blue', pSlot === 'P1');
    }
  }

  function renderLobby() {
    const inRoom = !!roomCode;
    if (entryBox) entryBox.classList.toggle('hidden', inRoom);
    if (lobbyBox) lobbyBox.classList.toggle('hidden', !inRoom);
    if (!inRoom) {
      if (startBtn) startBtn.disabled = true;
      return;
    }
    if (codeBadge) codeBadge.textContent = roomCode;
    const p1 = playersList.find((p) => p.slot === 'P1') || null;
    const p2 = playersList.find((p) => p.slot === 'P2') || null;
    const count = playersList.length;
    const isHost = mySlot === hostSlot;

    if (slotP1) {
      slotP1.textContent = p1
        ? `P1 · ${p1.name}${p1.slot === mySlot ? ' (VOCÊ)' : ''}`
        : 'P1 · VAGA LIVRE';
      slotP1.classList.toggle('is-filled', !!p1);
    }
    if (slotP2) {
      slotP2.textContent = p2
        ? `P2 · ${p2.name}${p2.slot === mySlot ? ' (VOCÊ)' : ''}`
        : 'P2 · AGUARDANDO...';
      slotP2.classList.toggle('is-filled', !!p2);
    }
    if (statusText) {
      statusText.textContent = count >= 2
        ? 'Arena pronta (2/2)'
        : 'Aguardando 2º jogador (1/2)...';
    }
    if (startBtn) {
      startBtn.disabled = !(isHost && count >= 2);
      startBtn.classList.toggle('hidden', !isHost);
    }
    if (waitHostEl) {
      waitHostEl.classList.toggle('hidden', isHost || count < 2);
    }
  }

  function applyPeerList(list) {
    playersList = Array.isArray(list) ? list : [];
    const other = playersList.find((p) => p.slot !== mySlot) || null;
    if (other) {
      _peer.active = true;
      _peer.slot = other.slot;
      _peer.name = String(other.name || other.slot);
      _peer.gender = other.gender === 'F' ? 'F' : 'M';
    } else {
      resetPeer();
    }
  }

  function handleServerMessage(msg) {
    if (!msg || typeof msg !== 'object') return;
    switch (msg.t) {
      case 'room_created':
      case 'room_joined': {
        roomCode = String(msg.code || '');
        mySlot = String(msg.slot || 'P1');
        hostSlot = String(msg.hostSlot || 'P1');
        inMatch = false;
        matchEnded = false;
        lastTxHull = -1;
        applyPeerList(msg.players);
        clearCodeError();
        setMsg('');
        setBusy(false);
        renderLobby();
        if (Sound) {
          Sound.init();
          Sound.ui_click();
        }
        break;
      }
      case 'room_update': {
        if (msg.code !== roomCode) break;
        hostSlot = String(msg.hostSlot || hostSlot);
        applyPeerList(msg.players);
        renderLobby();
        syncHud();
        break;
      }
      case 'match_start': {
        if (msg.code !== roomCode) break;
        applyPeerList(msg.players);
        _peer.hasSnap = false;
        _peer.hull = 100;
        _peer.dead = false;
        _peer.score = 0;
        _peer.vel = 0;
        inMatch = true;
        matchEnded = false;
        modalOpen = false;
        lastTxMs = 0;
        lastTxHull = -1;
        if (modal) modal.classList.add('hidden');
        syncHud(false);
        if (triggerUiFx) triggerUiFx(startBtn, 'start');
        else if (Sound) { Sound.init(); Sound.ui_start(); }
        if (onMatchStart) {
          onMatchStart({
            code: roomCode,
            slot: mySlot,
            seed: msg.seed || 0,
            rematch: !!msg.rematch,
            players: playersList.slice(),
          });
        }
        break;
      }
      case 'rematch_status': {
        if (msg.code !== roomCode) break;
        if (onRematchStatus) onRematchStatus(msg);
        break;
      }
      case 'peer_state': {
        if (!inMatch || !Array.isArray(msg.p) || !Array.isArray(msg.q)) break;
        _peer.active = true;
        if (msg.from) _peer.slot = String(msg.from);
        _tgtPos.set(msg.p[0], msg.p[1], msg.p[2]);
        _tgtQuat.set(msg.q[0], msg.q[1], msg.q[2], msg.q[3]).normalize();
        if (!_peer.hasSnap) {
          _curPos.copy(_tgtPos);
          _curQuat.copy(_tgtQuat);
          _peer.hasSnap = true;
        }
        _peer.vel = Number(msg.v) || 0;
        if (Number.isFinite(msg.h)) {
          _peer.hull = Math.max(0, Math.min(100, msg.h));
          if (_peer.hull <= 0) _peer.dead = true;
        }
        _peer.nitro = Number.isFinite(msg.n) ? msg.n : _peer.nitro;
        _peer.score = Number.isFinite(msg.s) ? msg.s : _peer.score;
        _peer.firing = !!msg.f;
        _peer.lastRxMs = performance.now();
        syncHud(false);
        break;
      }
      case 'peer_event': {
        if (msg.ev === 'damage' && msg.d && Number.isFinite(msg.d.hull)) {
          _peer.hull = Math.max(0, Math.min(100, msg.d.hull));
          if (_peer.hull <= 0) _peer.dead = true;
          syncHud(false);
        }
        if (msg.ev === 'gameover') {
          _peer.hull = 0;
          _peer.dead = true;
          matchEnded = true;
          inMatch = false;
          syncHud(false);
        }
        if (onPeerEvent) onPeerEvent(msg);
        break;
      }
      case 'peer_left': {
        if (msg.code !== roomCode) break;
        hostSlot = String(msg.hostSlot || mySlot);
        inMatch = false;
        matchEnded = false;
        applyPeerList(msg.players);
        renderLobby();
        syncHud(true);
        setMsg('O adversário saiu da sala.', true);
        if (onPeerLeft) onPeerLeft(msg);
        break;
      }
      case 'error': {
        setBusy(false);
        const text = String(msg.msg || 'Erro na sala multiplayer.');
        setMsg(text, false);
        playError(msg.code === 'ROOM_FULL' || msg.code === 'NOT_FOUND' ? codeInput : null);
        break;
      }
      default:
        break;
    }
  }

  function closeSocket() {
    wsPromise = null;
    if (!ws) return;
    const old = ws;
    ws = null;
    try {
      old.onclose = null;
      old.onerror = null;
      old.onmessage = null;
      old.close();
    } catch (err) {}
  }

  function connectWs() {
    if (ws && ws.readyState === WebSocket.OPEN) return Promise.resolve(ws);
    if (wsPromise) return wsPromise;

    const proto = window.location.protocol === 'https:' ? 'wss://' : 'ws://';
    const url = `${proto}${window.location.host}/ws`;

    wsPromise = new Promise((resolve, reject) => {
      let sock;
      try {
        sock = new WebSocket(url);
      } catch (err) {
        wsPromise = null;
        reject(err);
        return;
      }
      ws = sock;
      const timer = setTimeout(() => {
        if (sock.readyState !== WebSocket.OPEN) {
          wsPromise = null;
          try { sock.close(); } catch (err) {}
          reject(new Error('Tempo esgotado na conexão'));
        }
      }, 6000);

      sock.onopen = () => {
        clearTimeout(timer);
        wsPromise = null;
        resolve(sock);
      };
      sock.onmessage = (ev) => {
        try {
          handleServerMessage(JSON.parse(ev.data));
        } catch (err) {}
      };
      sock.onerror = () => {
        clearTimeout(timer);
        wsPromise = null;
        if (sock.readyState !== WebSocket.OPEN) reject(new Error('Falha de conexão WebSocket'));
      };
      sock.onclose = () => {
        clearTimeout(timer);
        wsPromise = null;
        if (ws === sock) {
          ws = null;
          const wasRoom = !!roomCode;
          roomCode = '';
          mySlot = '';
          hostSlot = '';
          playersList = [];
          inMatch = false;
          matchEnded = false;
          resetPeer();
          setBusy(false);
          renderLobby();
          syncHud(true);
          if (wasRoom && modalOpen) setMsg('Conexão encerrada.', false);
          if (wasRoom && onPeerLeft) onPeerLeft({ disconnected: true });
        }
      };
    });
    return wsPromise;
  }

  function sendJson(obj) {
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    try {
      ws.send(JSON.stringify(obj));
      return true;
    } catch (err) {
      return false;
    }
  }

  async function createRoom() {
    if (busy) return false;
    clearCodeError();
    setMsg('Criando sala...', false);
    setBusy(true);
    try {
      await connectWs();
      const info = getPlayerInfo ? getPlayerInfo() : { name: 'PILOTO', gender: 'M' };
      return sendJson({ t: 'create', name: info.name, gender: info.gender });
    } catch (err) {
      setBusy(false);
      setMsg('Não foi possível conectar ao servidor de salas.', false);
      playError(null);
      return false;
    }
  }

  async function joinRoom(rawCode) {
    if (busy) return false;
    clearCodeError();
    const cleaned = String(rawCode !== undefined ? rawCode : (codeInput ? codeInput.value : ''))
      .toUpperCase()
      .replace(ROOM_ALPHABET_RE, '')
      .slice(0, 4);
    if (codeInput && rawCode === undefined) codeInput.value = cleaned;
    if (!CODE_RE.test(cleaned)) {
      setMsg('Informe o código de 4 caracteres.', false);
      playError(codeInput);
      return false;
    }
    setMsg('Entrando na sala...', false);
    setBusy(true);
    try {
      await connectWs();
      const info = getPlayerInfo ? getPlayerInfo() : { name: 'PILOTO', gender: 'M' };
      return sendJson({ t: 'join', code: cleaned, name: info.name, gender: info.gender });
    } catch (err) {
      setBusy(false);
      setMsg('Não foi possível conectar ao servidor de salas.', false);
      playError(null);
      return false;
    }
  }

  function startMatch() {
    if (!roomCode || mySlot !== hostSlot || playersList.length < 2) return false;
    return sendJson({ t: 'start' });
  }

  function requestRematch() {
    if (!roomCode || !ws || ws.readyState !== WebSocket.OPEN) return false;
    return sendJson({ t: 'rematch' });
  }

  function markMatchEnded() {
    inMatch = false;
    matchEnded = !!roomCode;
    syncHud(false);
  }

  function leaveRoom(silent) {
    if (ws && ws.readyState === WebSocket.OPEN && roomCode) {
      sendJson({ t: 'leave' });
    }
    roomCode = '';
    mySlot = '';
    hostSlot = '';
    playersList = [];
    inMatch = false;
    matchEnded = false;
    lastTxHull = -1;
    resetPeer();
    setBusy(false);
    closeSocket();
    renderLobby();
    syncHud(true);
    if (!silent) setMsg('');
  }

  function openModal() {
    modalOpen = true;
    clearCodeError();
    setMsg('');
    renderLobby();
    if (modal) modal.classList.remove('hidden');
    if (onReturnMenu) onReturnMenu(true);
  }

  function closeModal() {
    modalOpen = false;
    if (modal) modal.classList.add('hidden');
    if (onReturnMenu) onReturnMenu(false);
  }

  function sendEvent(ev, d) {
    if ((!inMatch && ev !== 'gameover') || !ws || ws.readyState !== WebSocket.OPEN) return false;
    return sendJson({ t: 'event', ev, d: d === undefined ? null : d });
  }

  function update(dt, nowMs, ref) {
    if (!inMatch || !ref || !ref.ship) {
      if (ref && ref.remoteShip && ref.remoteShip.visible && !matchEnded) ref.remoteShip.visible = false;
      syncHud(false);
      return;
    }

    const curHull = Math.max(0, Math.round(ref.hull || 0));
    const hullChanged = curHull !== lastTxHull;

    // Transmissão throttled (~18 Hz) ou imediata quando o casco muda (zero alocações)
    if ((hullChanged || nowMs - lastTxMs >= TX_INTERVAL_MS) && ws && ws.readyState === WebSocket.OPEN) {
      lastTxMs = nowMs;
      lastTxHull = curHull;
      const sp = ref.ship.position;
      const sq = ref.ship.quaternion;
      _txMsg.p[0] = Math.round(sp.x * 1000) / 1000;
      _txMsg.p[1] = Math.round(sp.y * 1000) / 1000;
      _txMsg.p[2] = Math.round(sp.z * 1000) / 1000;
      _txMsg.q[0] = Math.round(sq.x * 10000) / 10000;
      _txMsg.q[1] = Math.round(sq.y * 10000) / 10000;
      _txMsg.q[2] = Math.round(sq.z * 10000) / 10000;
      _txMsg.q[3] = Math.round(sq.w * 10000) / 10000;
      _txMsg.v = Math.round((ref.vel || 0) * 1000) / 1000;
      _txMsg.h = curHull;
      _txMsg.n = Math.max(0, Math.round(ref.nitro || 0));
      _txMsg.s = Math.max(0, Math.round(ref.score || 0));
      _txMsg.f = ref.firing ? 1 : 0;
      sendJson(_txMsg);
    }

    // Interpolação suave da nave inimiga remota
    const rs = ref.remoteShip;
    if (rs) {
      const show = _peer.active && _peer.hasSnap && !_peer.dead;
      rs.visible = show;
      if (show) {
        const alpha = 1 - Math.exp(-14 * Math.min(dt, 0.1));
        _curPos.lerp(_tgtPos, alpha);
        _curQuat.slerp(_tgtQuat, alpha);
        rs.position.copy(_curPos);
        rs.quaternion.copy(_curQuat);
        if (ref.drawS) rs.scale.setScalar(ref.drawS);
        if (ref.updatePlasmaExhaust) {
          ref.updatePlasmaExhaust(rs, ref.time || 0, Math.min(1.2, Math.max(0, _peer.vel)), _peer.nitro > 0 && _peer.vel > 0.9 ? 1 : 0, dt);
        }
      }
    }

    syncHud(false);
  }

  // Ligação de eventos do modal
  if (createBtn) createBtn.addEventListener('click', () => { createBtn.blur(); createRoom(); });
  if (joinBtn) joinBtn.addEventListener('click', () => { joinBtn.blur(); joinRoom(); });
  if (startBtn) startBtn.addEventListener('click', () => { startBtn.blur(); startMatch(); });
  if (leaveBtn) leaveBtn.addEventListener('click', () => { leaveBtn.blur(); leaveRoom(false); });
  if (backBtn) backBtn.addEventListener('click', () => { backBtn.blur(); closeModal(); });
  if (codeInput) {
    codeInput.addEventListener('input', () => {
      const clean = codeInput.value.toUpperCase().replace(ROOM_ALPHABET_RE, '').slice(0, 4);
      if (codeInput.value !== clean) codeInput.value = clean;
      clearCodeError();
    });
    codeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        joinRoom();
      }
    });
  }

  return {
    openModal,
    closeModal,
    leaveRoom,
    createRoom,
    joinRoom,
    startMatch,
    requestRematch,
    markMatchEnded,
    sendEvent,
    update,
    isModalOpen: () => modalOpen,
    isInMatch: () => inMatch,
    isMatchEnded: () => matchEnded,
    isInRoom: () => !!roomCode,
    getState: () => ({
      modalOpen,
      inMatch,
      matchEnded,
      roomCode,
      mySlot,
      hostSlot,
      playerCount: playersList.length,
      players: playersList.map((p) => ({ slot: p.slot, name: p.name, gender: p.gender })),
    }),
    getPeer: () => ({
      active: _peer.active,
      hasSnap: _peer.hasSnap,
      slot: _peer.slot,
      name: _peer.name,
      hull: _peer.hull,
      vel: _peer.vel,
      score: _peer.score,
      firing: _peer.firing,
      dead: _peer.dead,
      x: _curPos.x,
      y: _curPos.y,
      z: _curPos.z,
    }),
  };
}
