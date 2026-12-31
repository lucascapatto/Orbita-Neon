// Órbita Neon — Módulo de autenticação Firebase Auth (E-mail/Senha), perfil Firestore
// (players/{uid}), seletor de piloto (M/F) e acesso por PIN validado no servidor (v23).

import { FIREBASE_CONFIG, FIRESTORE_DATABASE_ID } from './firebase-config.js';

const FIREBASE_SDK_BASE = 'https://www.gstatic.com/firebasejs/11.6.1';
const SDK_LOAD_TIMEOUT_MS = 4500;
const MAX_SCORE = 999999;
const MAX_MATCH_TIME = 3600;
const EMAIL_RE = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

const OperationType = Object.freeze({
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
});

function loadWithTimeout(promise, ms) {
  let timer = 0;
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('Tempo esgotado ao carregar o SDK do Firebase.')), ms);
    }),
  ]);
}

function mapAuthError(err) {
  const code = err && typeof err.code === 'string' ? err.code : '';
  switch (code) {
    case 'auth/invalid-email':
      return 'E-mail inválido. Confira o endereço digitado.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'E-mail ou senha incorretos.';
    case 'auth/email-already-in-use':
      return 'Este e-mail já possui conta. Use a aba Entrar.';
    case 'auth/weak-password':
      return 'A senha precisa ter pelo menos 6 caracteres.';
    case 'auth/too-many-requests':
      return 'Muitas tentativas. Aguarde um instante ou use o modo convidado.';
    case 'auth/network-request-failed':
      return 'Sem conexão com o servidor. Use o Acesso por PIN.';
    case 'auth/operation-not-allowed':
      return 'Login por e-mail ainda não está liberado no servidor.';
    case 'auth/user-disabled':
      return 'Esta conta está desativada.';
    default:
      return 'Não foi possível concluir a autenticação. Tente novamente ou entre como convidado.';
  }
}

function readLocalBest() {
  let bestScore = 0;
  let bestTime = 0;
  try { bestScore = parseInt(localStorage.getItem('horizonte_best') || '0', 10) || 0; } catch (e) {}
  try { bestTime = parseInt(localStorage.getItem('horizonte_best_time') || '0', 10) || 0; } catch (e) {}
  return {
    bestScore: Math.max(0, Math.min(MAX_SCORE, bestScore)),
    bestTime: Math.max(0, Math.min(MAX_MATCH_TIME, bestTime)),
  };
}

function saveLocalBest(score, timeSec) {
  const cur = readLocalBest();
  const nextScore = Math.max(cur.bestScore, Math.min(MAX_SCORE, Math.round(score || 0)));
  const nextTime = Math.max(cur.bestTime, Math.min(MAX_MATCH_TIME, Math.round(timeSec || 0)));
  if (nextScore > cur.bestScore) {
    try { localStorage.setItem('horizonte_best', String(nextScore)); } catch (e) {}
  }
  if (nextTime > cur.bestTime) {
    try { localStorage.setItem('horizonte_best_time', String(nextTime)); } catch (e) {}
  }
  return { bestScore: nextScore, bestTime: nextTime };
}

function deriveNameFromEmail(email) {
  const raw = String(email || '').split('@')[0].replace(/[^a-zA-Z0-9 _.-]/g, '').trim();
  if (raw.length >= 2) return raw.slice(0, 40);
  return 'PILOTO';
}

export function createAuthManager({ Sound, triggerUiFx, onSessionReady, onProfileSync, onSignOut }) {
  const gate = document.getElementById('authGate');
  const sheet = gate ? gate.querySelector('.auth-sheet') : null;
  const tabLogin = document.getElementById('authTabLogin');
  const tabRegister = document.getElementById('authTabRegister');
  const form = document.getElementById('authForm');
  const emailInput = document.getElementById('authEmail');
  const passInput = document.getElementById('authPass');
  const regFields = document.getElementById('authRegFields');
  const nameInput = document.getElementById('authName');
  const pilotBtnM = document.getElementById('pilotBtnM');
  const pilotBtnF = document.getElementById('pilotBtnF');
  const msgEl = document.getElementById('authMsg');
  const submitBtn = document.getElementById('authSubmitBtn');
  const guestToggleBtn = document.getElementById('authGuestToggleBtn');
  const guestBox = document.getElementById('authGuestBox');
  const pinInput = document.getElementById('authPinInput');
  const guestBtn = document.getElementById('authGuestBtn');

  let tab = 'login'; // 'login' | 'register'
  let gender = 'M';  // 'M' | 'F'
  let gateOpen = !!gate && !gate.classList.contains('hidden');
  let busy = false;
  let fadeTimer = 0;

  let sdkReady = false;
  let sdkError = null;
  let sdkLoadPromise = null;
  let fb = null; // { auth, db, authMod, fsMod }
  let profile = null;
  let pendingManualAuth = false;

  function playUiError() {
    if (Sound) {
      Sound.init();
      Sound.ui_cancel();
    }
    if (sheet) {
      sheet.classList.remove('auth-shake');
      void sheet.offsetWidth;
      sheet.classList.add('auth-shake');
    }
  }

  function clearFieldErrors() {
    [emailInput, passInput, nameInput, pinInput].forEach((el) => {
      if (el) el.classList.remove('is-error');
    });
  }

  function setMessage(text, isInfo = false) {
    if (!msgEl) return;
    msgEl.textContent = text || '';
    msgEl.classList.toggle('is-info', !!isInfo);
  }

  function setBusy(next) {
    busy = next;
    if (submitBtn) submitBtn.disabled = next;
    if (guestBtn) guestBtn.disabled = next;
    if (tabLogin) tabLogin.disabled = next;
    if (tabRegister) tabRegister.disabled = next;
  }

  function handleFirestoreError(error, operationType, path) {
    const u = fb && fb.auth ? fb.auth.currentUser : null;
    const errInfo = {
      error: error instanceof Error ? error.message : String(error),
      operationType,
      path: path || null,
      authInfo: {
        userId: u ? u.uid : null,
        email: u ? u.email : null,
        emailVerified: u ? u.emailVerified : null,
        isAnonymous: u ? u.isAnonymous : null,
        tenantId: u ? u.tenantId : null,
        providerInfo: u && Array.isArray(u.providerData)
          ? u.providerData.map((p) => ({ providerId: p.providerId, email: p.email }))
          : [],
      },
    };
    console.error('Firestore Error: ', JSON.stringify(errInfo));
    throw new Error(JSON.stringify(errInfo));
  }

  // Detecta avatares opcionais via /api/avatars sem gerar HTTP 404 no console
  function probeOptionalAvatars() {
    fetch('./api/avatars', { cache: 'no-cache' })
      .then((res) => (res && res.ok ? res.json() : null))
      .then((data) => {
        if (!data || typeof data !== 'object') return;
        const map = [
          { avail: !!data.M, btn: pilotBtnM },
          { avail: !!data.F, btn: pilotBtnF },
        ];
        for (const item of map) {
          if (!item.avail || !item.btn) continue;
          const img = item.btn.querySelector('.pilot-img');
          const svg = item.btn.querySelector('.pilot-svg');
          if (!img || !img.dataset.src) continue;
          img.addEventListener('load', () => {
            img.classList.remove('hidden');
            if (svg) svg.classList.add('hidden');
          }, { once: true });
          img.addEventListener('error', () => {
            img.classList.add('hidden');
            if (svg) svg.classList.remove('hidden');
          }, { once: true });
          img.src = img.dataset.src;
        }
      })
      .catch(() => { /* modo offline: mantém SVG holográfico */ });
  }

  function setTab(nextTab) {
    tab = nextTab === 'register' ? 'register' : 'login';
    const isReg = tab === 'register';
    if (tabLogin) tabLogin.setAttribute('aria-selected', String(!isReg));
    if (tabRegister) tabRegister.setAttribute('aria-selected', String(isReg));
    if (regFields) regFields.classList.toggle('hidden', !isReg);
    if (passInput) passInput.setAttribute('autocomplete', isReg ? 'new-password' : 'current-password');
    if (submitBtn) submitBtn.textContent = isReg ? 'Criar conta' : 'Entrar';
    clearFieldErrors();
    setMessage('');
  }

  function setGender(nextGender) {
    gender = nextGender === 'F' ? 'F' : 'M';
    const isM = gender === 'M';
    if (pilotBtnM) {
      pilotBtnM.classList.toggle('is-active', isM);
      pilotBtnM.setAttribute('aria-pressed', String(isM));
    }
    if (pilotBtnF) {
      pilotBtnF.classList.toggle('is-active', !isM);
      pilotBtnF.setAttribute('aria-pressed', String(!isM));
    }
  }

  function closeGateWithFade(triggerBtn) {
    gateOpen = false;
    clearTimeout(fadeTimer);
    if (triggerUiFx) triggerUiFx(triggerBtn || submitBtn, 'start');
    else if (Sound) { Sound.init(); Sound.ui_start(); }

    if (gate) {
      gate.classList.add('fading-out');
      fadeTimer = setTimeout(() => {
        if (!gateOpen) {
          gate.classList.add('hidden');
          gate.classList.remove('fading-out');
        }
      }, 390);
    }
  }

  function openGate() {
    clearTimeout(fadeTimer);
    gateOpen = true;
    clearFieldErrors();
    setMessage('');
    if (passInput) passInput.value = '';
    if (pinInput) pinInput.value = '';
    setTab('login');
    if (gate) {
      gate.classList.remove('hidden');
      gate.classList.remove('fading-out');
    }
    if (emailInput) {
      setTimeout(() => {
        if (gateOpen) emailInput.focus({ preventScroll: true });
      }, 60);
    }
  }

  async function ensureFirebaseSdk() {
    if (sdkReady && fb) return fb;
    if (sdkLoadPromise) return sdkLoadPromise;
    sdkLoadPromise = (async () => {
      try {
        const [appMod, authMod, fsMod] = await loadWithTimeout(
          Promise.all([
            import(`${FIREBASE_SDK_BASE}/firebase-app.js`),
            import(`${FIREBASE_SDK_BASE}/firebase-auth.js`),
            import(`${FIREBASE_SDK_BASE}/firebase-firestore.js`),
          ]),
          SDK_LOAD_TIMEOUT_MS
        );
        const app = appMod.getApps && appMod.getApps().length
          ? appMod.getApps()[0]
          : appMod.initializeApp(FIREBASE_CONFIG);
        const auth = authMod.getAuth(app);
        const db = fsMod.getFirestore(app, FIRESTORE_DATABASE_ID);
        fb = { auth, db, authMod, fsMod };
        sdkReady = true;
        sdkError = null;

        // Restaura sessão salva automaticamente quando o usuário já está autenticado
        authMod.onAuthStateChanged(auth, async (user) => {
          if (!user || pendingManualAuth) return;
          if (profile && profile.mode === 'firebase' && profile.uid === user.uid) return;
          try {
            const loaded = await loadOrCreatePlayerDoc(user, { isNew: false });
            profile = loaded;
            if (gateOpen) closeGateWithFade(null);
            if (onSessionReady) onSessionReady(profile);
          } catch (err) {
            setMessage('Sessão detectada, mas offline. Use Acesso por PIN.', true);
          }
        });
        return fb;
      } catch (err) {
        sdkError = err;
        sdkReady = false;
        sdkLoadPromise = null;
        return null;
      }
    })();
    return sdkLoadPromise;
  }

  async function loadOrCreatePlayerDoc(user, opts = {}) {
    const { db, fsMod } = fb;
    const path = `players/${user.uid}`;
    const ref = fsMod.doc(db, 'players', user.uid);
    const local = readLocalBest();
    const isNew = !!opts.isNew;

    if (isNew) {
      const cleanName = String(opts.displayName || user.displayName || deriveNameFromEmail(user.email))
        .trim()
        .slice(0, 40)
        .trim();
      const chosenGender = opts.gender === 'F' ? 'F' : 'M';
      const payload = {
        email: String(user.email || '').trim(),
        displayName: cleanName.length >= 2 ? cleanName : 'PILOTO',
        gender: chosenGender,
        bestScore: 0,
        bestTime: 0,
        createdAt: fsMod.serverTimestamp(),
        lastLoginAt: fsMod.serverTimestamp(),
      };
      try {
        await fsMod.setDoc(ref, payload);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, path);
      }
      return {
        mode: 'firebase',
        uid: user.uid,
        email: payload.email,
        displayName: payload.displayName,
        gender: payload.gender,
        bestScore: 0,
        bestTime: 0,
      };
    }

    let snap;
    try {
      snap = await fsMod.getDoc(ref);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, path);
    }

    if (snap && snap.exists()) {
      const data = snap.data() || {};
      const nextScore = Math.max(Number(data.bestScore) || 0, 0);
      const nextTime = Math.max(Number(data.bestTime) || 0, 0);
      try {
        await fsMod.updateDoc(ref, { lastLoginAt: fsMod.serverTimestamp() });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
      return {
        mode: 'firebase',
        uid: user.uid,
        email: String(data.email || user.email || ''),
        displayName: String(data.displayName || user.displayName || deriveNameFromEmail(user.email)).slice(0, 40),
        gender: data.gender === 'F' ? 'F' : 'M',
        bestScore: Math.min(MAX_SCORE, nextScore),
        bestTime: Math.min(MAX_MATCH_TIME, nextTime),
      };
    }

    // Caso a conta exista no Auth mas ainda não tenha documento em players/{uid}
    const fallbackName = String(user.displayName || deriveNameFromEmail(user.email)).trim().slice(0, 40).trim();
    const payload = {
      email: String(user.email || '').trim(),
      displayName: fallbackName.length >= 2 ? fallbackName : 'PILOTO',
      gender: gender === 'F' ? 'F' : 'M',
      bestScore: 0,
      bestTime: 0,
      createdAt: fsMod.serverTimestamp(),
      lastLoginAt: fsMod.serverTimestamp(),
    };
    try {
      await fsMod.setDoc(ref, payload);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
    return {
      mode: 'firebase',
      uid: user.uid,
      email: payload.email,
      displayName: payload.displayName,
      gender: payload.gender,
      bestScore: Math.max(0, local.bestScore * 0),
      bestTime: 0,
    };
  }

  async function handleFormSubmit(e) {
    e.preventDefault();
    if (busy) return;
    clearFieldErrors();
    setMessage('');

    const email = emailInput ? emailInput.value.trim() : '';
    const password = passInput ? passInput.value : '';
    const displayName = nameInput ? nameInput.value.trim() : '';
    const isReg = tab === 'register';

    if (!email || !EMAIL_RE.test(email) || email.length > 254) {
      if (emailInput) emailInput.classList.add('is-error');
      setMessage('Informe um e-mail válido.');
      playUiError();
      return;
    }
    if (!password || password.length < 6) {
      if (passInput) passInput.classList.add('is-error');
      setMessage('A senha deve ter pelo menos 6 caracteres.');
      playUiError();
      return;
    }
    if (isReg && (displayName.length < 2 || displayName.length > 40)) {
      if (nameInput) nameInput.classList.add('is-error');
      setMessage('Informe um apelido de piloto (2 a 40 caracteres).');
      playUiError();
      return;
    }

    setBusy(true);
    setMessage(isReg ? 'Criando perfil orbital...' : 'Autenticando piloto...', true);
    pendingManualAuth = true;

    try {
      const ready = await ensureFirebaseSdk();
      if (!ready) {
        if (guestBox) guestBox.classList.remove('hidden');
        setMessage('Servidor de login indisponível offline. Use Acesso por PIN.');
        playUiError();
        return;
      }

      const { auth, authMod } = ready;
      let cred;
      if (isReg) {
        cred = await authMod.createUserWithEmailAndPassword(auth, email, password);
        try {
          await authMod.updateProfile(cred.user, { displayName });
        } catch (err) { /* apelido também é salvo no Firestore */ }
        profile = await loadOrCreatePlayerDoc(cred.user, { isNew: true, displayName, gender });
      } else {
        cred = await authMod.signInWithEmailAndPassword(auth, email, password);
        profile = await loadOrCreatePlayerDoc(cred.user, { isNew: false });
      }

      setMessage('');
      closeGateWithFade(submitBtn);
      if (onSessionReady) onSessionReady(profile);
    } catch (err) {
      const errMsg = err && err.code
        ? mapAuthError(err)
        : 'Não foi possível sincronizar o perfil. Tente novamente ou use convidado.';
      if (emailInput) emailInput.classList.add('is-error');
      if (passInput) passInput.classList.add('is-error');
      setMessage(errMsg);
      playUiError();
    } finally {
      pendingManualAuth = false;
      setBusy(false);
    }
  }

  async function enterGuest(rawPin) {
    if (busy) return false;
    clearFieldErrors();
    setMessage('');
    const pin = String(rawPin !== undefined ? rawPin : (pinInput ? pinInput.value : '')).trim();
    if (!pin) {
      if (guestBox) guestBox.classList.remove('hidden');
      if (pinInput) pinInput.classList.add('is-error');
      setMessage('PIN inválido');
      playUiError();
      return false;
    }

    setBusy(true);
    try {
      const res = await fetch('./api/pin-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || data.ok !== true) {
        if (guestBox) guestBox.classList.remove('hidden');
        if (pinInput) pinInput.classList.add('is-error');
        setMessage('PIN inválido');
        playUiError();
        return false;
      }

      if (pinInput) pinInput.value = '';
      const local = readLocalBest();
      profile = {
        mode: 'guest',
        uid: null,
        email: '',
        displayName: String(data.label || 'PILOTO CONVIDADO'),
        sessionTag: String(data.sessionTag || ''),
        gender,
        bestScore: local.bestScore,
        bestTime: local.bestTime,
      };
      closeGateWithFade(guestBtn);
      if (onSessionReady) onSessionReady(profile);
      return true;
    } catch (err) {
      if (guestBox) guestBox.classList.remove('hidden');
      if (pinInput) pinInput.classList.add('is-error');
      setMessage('PIN inválido');
      playUiError();
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function recordMatchResult({ score, timeSec, isTutorial }) {
    if (isTutorial) return { updated: false };
    const cleanScore = Math.max(0, Math.min(MAX_SCORE, Math.round(score || 0)));
    const cleanTime = Math.max(0, Math.min(MAX_MATCH_TIME, Math.round(timeSec || 0)));

    if (!profile || profile.mode !== 'firebase' || !profile.uid || !fb) {
      const prev = readLocalBest();
      const saved = saveLocalBest(cleanScore, cleanTime);
      if (profile) {
        profile.bestScore = saved.bestScore;
        profile.bestTime = saved.bestTime;
        if (onProfileSync) onProfileSync(profile);
      }
      return { updated: saved.bestScore > prev.bestScore || saved.bestTime > prev.bestTime, ...saved };
    }

    const nextScore = Math.max(profile.bestScore || 0, cleanScore);
    const nextTime = Math.max(profile.bestTime || 0, cleanTime);
    const improved = nextScore > (profile.bestScore || 0) || nextTime > (profile.bestTime || 0);
    if (!improved) return { updated: false, bestScore: profile.bestScore, bestTime: profile.bestTime };

    profile.bestScore = nextScore;
    profile.bestTime = nextTime;
    if (onProfileSync) onProfileSync(profile);

    const path = `players/${profile.uid}`;
    const ref = fb.fsMod.doc(fb.db, 'players', profile.uid);
    try {
      await fb.fsMod.updateDoc(ref, {
        bestScore: nextScore,
        bestTime: nextTime,
        lastLoginAt: fb.fsMod.serverTimestamp(),
      });
      return { updated: true, bestScore: nextScore, bestTime: nextTime };
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, path);
      } catch (loggedErr) {
        return { updated: false, error: loggedErr };
      }
      return { updated: false };
    }
  }

  async function signOutSession() {
    if (fb && fb.auth && fb.auth.currentUser) {
      try {
        await fb.authMod.signOut(fb.auth);
      } catch (err) { /* segue para encerramento local */ }
    }
    profile = null;
    openGate();
    if (onSignOut) onSignOut();
  }

  // Ligação de eventos do #authGate
  if (tabLogin) tabLogin.addEventListener('click', () => setTab('login'));
  if (tabRegister) tabRegister.addEventListener('click', () => setTab('register'));
  if (pilotBtnM) pilotBtnM.addEventListener('click', () => setGender('M'));
  if (pilotBtnF) pilotBtnF.addEventListener('click', () => setGender('F'));
  if (form) form.addEventListener('submit', handleFormSubmit);
  if (guestToggleBtn) {
    guestToggleBtn.addEventListener('click', () => {
      if (!guestBox) return;
      const open = guestBox.classList.toggle('hidden') === false;
      guestToggleBtn.setAttribute('aria-expanded', String(open));
      if (open && pinInput) pinInput.focus({ preventScroll: true });
    });
  }
  if (guestBtn) guestBtn.addEventListener('click', () => enterGuest());
  if (pinInput) {
    pinInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        enterGuest();
      }
    });
  }

  // Inicialização leve em segundo plano (nunca bloqueia renderização da cena 3D)
  setTab('login');
  setGender('M');
  probeOptionalAvatars();
  ensureFirebaseSdk().then((ready) => {
    if (!ready && gateOpen && !profile && msgEl && !msgEl.textContent) {
      if (guestBox) guestBox.classList.remove('hidden');
      setMessage('Modo offline detectado. Use Acesso por PIN.', true);
    }
  });

  return {
    isOpen: () => gateOpen,
    getProfile: () => (profile ? { ...profile } : null),
    setTab,
    setGender,
    enterGuest,
    recordMatchResult,
    signOutSession,
    getStatus: () => ({
      gateOpen,
      tab,
      gender,
      sdkReady,
      hasSdkError: !!sdkError,
      mode: profile ? profile.mode : null,
    }),
  };
}
