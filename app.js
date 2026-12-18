(function () {
  'use strict';

  const DATA = window.SAILOR_DATA;
  if (!DATA || !Array.isArray(DATA.questions)) {
    document.getElementById('cardStage').innerHTML =
      '<div class="empty-state"><h3>题库尚未加载</h3><p>请先运行 scripts/build_assets.py 生成音频与 data.js。</p></div>';
    return;
  }

  const STORAGE_KEY = 'sailorBlindListening_v1';
  const GIST_KEY = 'sailorBlindGist_v1';
  const MEDIA_CACHE_NAME = 'sailor-blind-media-v1';
  const QUESTION_BY_ID = Object.fromEntries(DATA.questions.map((q) => [q.id, q]));
  const VOICE_BY_SLUG = Object.fromEntries(DATA.voices.map((v) => [v.slug, v]));
  const IS_HTTP = location.protocol === 'http:' || location.protocol === 'https:';

  const SILENT_WAV_URI =
    'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

  const ICON_PLAY =
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>';
  const ICON_STOP =
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="5" width="14" height="14" rx="2.5"/></svg>';
  const ICON_VOL =
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>';
  const ICON_HEADSET =
    '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3z"/><path d="M3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/></svg>';

  const SUB_FILTERS = {
    must: [
      { key: 'all', label: '全部' },
      { key: '必过·瞭望舵令航向', label: '瞭望舵令' },
      { key: '必过·锚泊靠离泊应急', label: '锚泊应急' },
      { key: '必过·职位寻人登轮', label: '职位寻人' },
      { key: '必过·来访官员', label: '来访官员' },
    ],
    extra: [
      { key: 'all', label: '全部' },
      { key: '拓展·锚链起锚系解缆', label: '锚链起锚' },
      { key: '拓展·船名日期问路日常', label: '船名日常' },
    ],
  };

  function defaultState() {
    const dv = DATA.meta.defaultVoices || { s1: 'ryan', s2: 'guy', q: 'jenny' };
    return {
      module: 'must',
      subFilter: { must: 'all', extra: 'all' },
      speed: 1,
      shuffle: false,
      autoPlayOnNext: true,
      showTrans: true,
      iosTipDismissed: false,
      voices: { s1: dv.s1, s2: dv.s2, q: dv.q },
      mastered: {},
      wrongPool: {},
      lastIdByMod: {},
    };
  }

  function loadState() {
    const base = defaultState();
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      const v = raw.voices || {};
      return {
        ...base,
        ...raw,
        subFilter: { ...base.subFilter, ...(raw.subFilter || {}) },
        voices: {
          s1: VOICE_BY_SLUG[v.s1] ? v.s1 : base.voices.s1,
          s2: VOICE_BY_SLUG[v.s2] ? v.s2 : base.voices.s2,
          q: VOICE_BY_SLUG[v.q] ? v.q : base.voices.q,
        },
        speed: [0.8, 1, 1.2].includes(Number(raw.speed)) ? Number(raw.speed) : 1,
        mastered: raw.mastered && typeof raw.mastered === 'object' ? raw.mastered : {},
        wrongPool: raw.wrongPool && typeof raw.wrongPool === 'object' ? raw.wrongPool : {},
        lastIdByMod: raw.lastIdByMod && typeof raw.lastIdByMod === 'object' ? raw.lastIdByMod : {},
      };
    } catch (_) {
      return base;
    }
  }

  let state = loadState();
  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {}
  }

  let queue = [];
  let cursor = 0;
  let revealStage = 0;      // 0=盲听, 1=口诀提示, 2=全文与答案
  let autoplayLoop = false;
  let activeGuideTab = 'rules';

  const mainAudio = document.getElementById('mainAudio');
  const sampleAudio = document.getElementById('sampleAudio');
  let audioCtx = null;
  let audioUnlocked = false;
  let playToken = 0;
  let playTimer = null;
  let countdownInterval = null;
  let isPlaying = false;
  let activeSpeaker = null; // 's1' | 's2' | 'q' | 'a' | null

  const decodedCache = new Map();
  const stitchedCache = new Map();
  const STITCH_SR = 24000;

  const elProgFill = document.getElementById('progFill');
  const elProgPill = document.getElementById('progPill');
  const elHeaderVoiceTag = document.getElementById('headerVoiceTag');
  const elSubFilterBar = document.getElementById('subFilterBar');
  const elCardStage = document.getElementById('cardStage');
  const elBottomDock = document.getElementById('bottomDock');
  const elToast = document.getElementById('toast');
  let toastTimer = null;

  function showToast(msg) {
    elToast.textContent = msg;
    elToast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => elToast.classList.remove('show'), 2000);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderMarked(str, cls) {
    return escapeHtml(str).replace(/\[\[([^\]]+)\]\]/g, `<span class="${cls}">$1</span>`);
  }

  function markedToPlainBold(str) {
    return String(str || '').replace(/\[\[([^\]]+)\]\]/g, '**$1**');
  }

  function highlightTrigger(questionText, trigger) {
    const safeQ = escapeHtml(questionText);
    if (!trigger) return safeQ;
    const parts = trigger.split('/').map((s) => s.trim()).filter((s) => s.length >= 2);
    let out = safeQ;
    let matched = false;
    for (const p of parts) {
      const re = new RegExp(`(${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'ig');
      if (re.test(out)) {
        out = out.replace(re, '<span class="trig-hl">$1</span>');
        matched = true;
      }
    }
    if (!matched) {
      const words = trigger.split(/[\s/]+/).map((s) => s.trim()).filter((s) => s.length >= 2);
      for (const w of words) {
        const re = new RegExp(`\\b(${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})\\b`, 'ig');
        out = out.replace(re, '<span class="trig-hl">$1</span>');
      }
    }
    return out;
  }

  function clipUrl(voiceSlug, clipId) {
    return `./audio/clips/${voiceSlug}/${clipId}.mp3`;
  }

  function questionCueUrl(voiceSlug) {
    const v = VOICE_BY_SLUG[voiceSlug];
    return `./${(v && v.questionCue) || `audio/cues/question_${voiceSlug}.mp3`}`;
  }

  function applyPlaybackRate(audioEl) {
    audioEl.playbackRate = state.speed;
    if ('preservesPitch' in audioEl) audioEl.preservesPitch = true;
    if ('webkitPreservesPitch' in audioEl) audioEl.webkitPreservesPitch = true;
  }

  mainAudio.addEventListener('loadedmetadata', () => applyPlaybackRate(mainAudio));
  mainAudio.addEventListener('play', () => applyPlaybackRate(mainAudio));

  function ensureAudioContext() {
    if (!audioCtx && (window.AudioContext || window.webkitAudioContext)) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      try {
        audioCtx = new Ctx({ sampleRate: STITCH_SR });
      } catch (_) {
        audioCtx = new Ctx();
      }
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function unlockIosAudioSync() {
    ensureAudioContext();
    if (audioUnlocked) return;
    audioUnlocked = true;
    try {
      mainAudio.src = SILENT_WAV_URI;
      const p = mainAudio.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (_) {}
  }

  function resampleToMono(audioBuffer, targetSr) {
    const ch0 = audioBuffer.getChannelData(0);
    if (audioBuffer.sampleRate === targetSr) return new Float32Array(ch0);
    const ratio = audioBuffer.sampleRate / targetSr;
    const outLen = Math.max(1, Math.round(ch0.length / ratio));
    const out = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const pos = i * ratio;
      const idx = Math.floor(pos);
      const frac = pos - idx;
      const a = ch0[idx] || 0;
      const b = ch0[Math.min(idx + 1, ch0.length - 1)] || a;
      out[i] = a + (b - a) * frac;
    }
    return out;
  }

  async function loadClipPcm(url) {
    if (decodedCache.has(url)) return decodedCache.get(url);
    const ctx = ensureAudioContext();
    if (!ctx) throw new Error('No AudioContext');
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const arr = await resp.arrayBuffer();
    const audioBuf = await new Promise((resolve, reject) => {
      const p = ctx.decodeAudioData(arr.slice(0), resolve, reject);
      if (p && typeof p.then === 'function') p.then(resolve, reject);
    });
    const pcm = resampleToMono(audioBuf, STITCH_SR);
    if (decodedCache.size > 160) {
      const oldest = decodedCache.keys().next().value;
      decodedCache.delete(oldest);
    }
    decodedCache.set(url, pcm);
    return pcm;
  }

  function makeChimePcm(freq, durSec) {
    const n = Math.round(STITCH_SR * durSec);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / STITCH_SR;
      const attack = Math.min(1, t / 0.012);
      const decay = Math.exp(-t * 14);
      out[i] = 0.14 * attack * decay * Math.sin(2 * Math.PI * freq * t);
    }
    return out;
  }

  function encodeWavBlob(floatSamples, sampleRate) {
    const dataBytes = floatSamples.length * 2;
    const buf = new ArrayBuffer(44 + dataBytes);
    const view = new DataView(buf);
    const writeStr = (off, str) => {
      for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i));
    };
    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + dataBytes, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, dataBytes, true);
    let offset = 44;
    for (let i = 0; i < floatSamples.length; i++) {
      const s = Math.max(-1, Math.min(1, floatSamples[i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }
    return new Blob([buf], { type: 'audio/wav' });
  }

  function stitchKey(q, includeLoopAnswer) {
    return `${q.id}|${state.voices.s1}|${state.voices.s2}|${state.voices.q}|${includeLoopAnswer ? 'loop' : 'full'}`;
  }

  // 对话题单轨合成：S1 → 0.45s → S2 → 0.65s → "Question." → 0.35s → 考官Q（连播模式再接 3s静音+提示音+答案）
  async function getStitchedTrack(q, includeLoopAnswer) {
    if (!IS_HTTP || !(window.AudioContext || window.webkitAudioContext)) return null;
    const key = stitchKey(q, includeLoopAnswer);
    if (stitchedCache.has(key)) return stitchedCache.get(key);

    const hasDlg = Boolean(q.clips.s1 || q.clips.s2);
    const segDefs = [];
    if (q.clips.s1) segDefs.push({ role: 's1', url: clipUrl(state.voices.s1, q.clips.s1), gapAfter: 0.45 });
    if (q.clips.s2) segDefs.push({ role: 's2', url: clipUrl(state.voices.s2, q.clips.s2), gapAfter: 0.65 });
    if (q.clips.q) {
      if (hasDlg) {
        segDefs.push({ role: 'q', url: questionCueUrl(state.voices.q), gapAfter: 0.35 });
      }
      segDefs.push({ role: 'q', url: clipUrl(state.voices.q, q.clips.q), gapAfter: 0 });
    }

    const pcms = await Promise.all(segDefs.map((s) => loadClipPcm(s.url)));
    let ansPcm = null;
    if (includeLoopAnswer && q.clips.a) {
      ansPcm = await loadClipPcm(clipUrl(state.voices.q, q.clips.a));
    }

    const parts = [];
    const timeline = [];
    let sampleCursor = 0;

    for (let i = 0; i < segDefs.length; i++) {
      const pcm = pcms[i];
      const startSec = sampleCursor / STITCH_SR;
      parts.push(pcm);
      sampleCursor += pcm.length;
      const endSec = sampleCursor / STITCH_SR;
      timeline.push({ role: segDefs[i].role, start: startSec, end: endSec });
      if (segDefs[i].gapAfter > 0) {
        const sil = new Float32Array(Math.round(segDefs[i].gapAfter * STITCH_SR));
        parts.push(sil);
        sampleCursor += sil.length;
      }
    }

    if (includeLoopAnswer) {
      const cdStart = sampleCursor / STITCH_SR;
      const sil3s = new Float32Array(Math.round(3.0 * STITCH_SR));
      parts.push(sil3s);
      sampleCursor += sil3s.length;
      const cdEnd = sampleCursor / STITCH_SR;
      timeline.push({ role: 'countdown', start: cdStart, end: cdEnd });

      const chime = makeChimePcm(880, 0.16);
      parts.push(chime);
      sampleCursor += chime.length;
      const gapChime = new Float32Array(Math.round(0.2 * STITCH_SR));
      parts.push(gapChime);
      sampleCursor += gapChime.length;

      if (ansPcm) {
        const aStart = sampleCursor / STITCH_SR;
        parts.push(ansPcm);
        sampleCursor += ansPcm.length;
        const aEnd = sampleCursor / STITCH_SR;
        timeline.push({ role: 'a', start: aStart, end: aEnd });
      }
      const tail = new Float32Array(Math.round(1.1 * STITCH_SR));
      parts.push(tail);
      sampleCursor += tail.length;
    }

    const merged = new Float32Array(sampleCursor);
    let pos = 0;
    for (const p of parts) {
      merged.set(p, pos);
      pos += p.length;
    }

    const blob = encodeWavBlob(merged, STITCH_SR);
    const blobUrl = URL.createObjectURL(blob);
    const entry = { url: blobUrl, timeline, totalSec: sampleCursor / STITCH_SR };

    if (stitchedCache.size > 40) {
      const oldKey = stitchedCache.keys().next().value;
      const oldVal = stitchedCache.get(oldKey);
      if (oldVal && oldVal.url) URL.revokeObjectURL(oldVal.url);
      stitchedCache.delete(oldKey);
    }
    stitchedCache.set(key, entry);
    return entry;
  }

  function prewarmCurrentAndNext() {
    if (!IS_HTTP || !(window.AudioContext || window.webkitAudioContext)) return;
    const cur = getCurrentQuestion();
    if (cur) {
      getStitchedTrack(cur, false).catch(() => {});
      if (autoplayLoop) getStitchedTrack(cur, true).catch(() => {});
    }
    if (queue.length > 1) {
      const nextEntry = queue[(cursor + 1) % queue.length];
      const nextQ = nextEntry && QUESTION_BY_ID[nextEntry.id];
      if (nextQ) getStitchedTrack(nextQ, autoplayLoop).catch(() => {});
    }
  }

  function clearStitchedCache() {
    for (const val of stitchedCache.values()) {
      if (val && val.url) URL.revokeObjectURL(val.url);
    }
    stitchedCache.clear();
  }

  function stopAudio(keepLoopFlag) {
    playToken++;
    clearTimeout(playTimer);
    clearInterval(countdownInterval);
    playTimer = null;
    countdownInterval = null;
    mainAudio.onended = null;
    mainAudio.onerror = null;
    mainAudio.ontimeupdate = null;
    try {
      mainAudio.pause();
      mainAudio.currentTime = 0;
    } catch (_) {}
    isPlaying = false;
    activeSpeaker = null;
    if (!keepLoopFlag && autoplayLoop) {
      autoplayLoop = false;
      syncControlBar();
    }
    updatePlayingVisuals();
    hideCountdown();
  }

  function playSingleUrl(url, token) {
    return new Promise((resolve, reject) => {
      if (token !== playToken) return resolve('cancelled');
      const cleanup = () => {
        mainAudio.onended = null;
        mainAudio.onerror = null;
      };
      mainAudio.onended = () => {
        cleanup();
        resolve('ended');
      };
      mainAudio.onerror = () => {
        cleanup();
        reject(new Error('音频加载失败'));
      };
      mainAudio.src = url;
      applyPlaybackRate(mainAudio);
      const p = mainAudio.play();
      if (p && typeof p.then === 'function') {
        p.catch((err) => {
          cleanup();
          reject(err);
        });
      }
    });
  }

  function waitMs(ms, token) {
    return new Promise((resolve) => {
      if (token !== playToken) return resolve('cancelled');
      playTimer = setTimeout(() => resolve('ok'), ms);
    });
  }

  function updatePlayingVisuals() {
    const mainBtn = document.getElementById('btnPlayFull');
    if (mainBtn) {
      const q = getCurrentQuestion();
      const hasDlg = q && (q.clips.s1 || q.clips.s2);
      mainBtn.classList.toggle('playing', isPlaying && activeSpeaker !== 'a');
      if (isPlaying && activeSpeaker !== 'a') {
        mainBtn.innerHTML = `${ICON_STOP}<span>停止播放</span>`;
      } else {
        mainBtn.innerHTML = `${ICON_PLAY}<span>${hasDlg ? '播放全题' : '播放考官提问'}</span>`;
      }
    }
    document.querySelectorAll('.spk-step').forEach((pill) => {
      pill.classList.toggle('speaking', isPlaying && activeSpeaker === pill.dataset.role);
    });
  }

  function updateCountdownUi(leftSec, totalSec) {
    const box = document.getElementById('countdownBox');
    const fill = document.getElementById('countdownFill');
    const num = document.getElementById('countdownNum');
    if (box) box.classList.remove('hidden');
    const pct = Math.max(0, Math.min(100, (leftSec / totalSec) * 100));
    if (fill) fill.style.width = `${pct}%`;
    if (num) num.textContent = `${Math.max(0, leftSec).toFixed(1)}s`;
  }

  function showCountdownFallback(totalMs, token) {
    return new Promise((resolve) => {
      const start = Date.now();
      clearInterval(countdownInterval);
      countdownInterval = setInterval(() => {
        if (token !== playToken) {
          clearInterval(countdownInterval);
          hideCountdown();
          resolve('cancelled');
          return;
        }
        const leftMs = Math.max(0, totalMs - (Date.now() - start));
        updateCountdownUi(leftMs / 1000, totalMs / 1000);
        if (leftMs <= 0) {
          clearInterval(countdownInterval);
          hideCountdown();
          resolve('done');
        }
      }, 60);
    });
  }

  function hideCountdown() {
    const box = document.getElementById('countdownBox');
    if (box) box.classList.add('hidden');
  }

  function updateMediaSession(q) {
    if (!('mediaSession' in navigator) || !q) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: `${q.id} · ${q.category}`,
        artist: `${q.section} · ${VOICE_BY_SLUG[state.voices.s1].name}/${VOICE_BY_SLUG[state.voices.s2].name}/${VOICE_BY_SLUG[state.voices.q].name}`,
        album: '值班水手英语盲听速通',
        artwork: [
          { src: './icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: './icons/icon-512.png', sizes: '512x512', type: 'image/png' },
        ],
      });
      navigator.mediaSession.setActionHandler('play', () => playSequence('full'));
      navigator.mediaSession.setActionHandler('pause', () => stopAudio(false));
      navigator.mediaSession.setActionHandler('previoustrack', () => stepCard(-1, true));
      navigator.mediaSession.setActionHandler('nexttrack', () => stepCard(1, true));
    } catch (_) {}
  }

  async function playSequence(mode, keepLoop) {
    const q = getCurrentQuestion();
    if (!q) return;

    const isLoopMode = Boolean(autoplayLoop && mode === 'full');
    const cachedStitch = mode === 'full' ? stitchedCache.get(stitchKey(q, isLoopMode)) : null;

    stopAudio(Boolean(keepLoop));
    const token = ++playToken;
    isPlaying = true;
    updateMediaSession(q);

    if (mode === 'full' && !cachedStitch) {
      unlockIosAudioSync();
    } else {
      ensureAudioContext();
    }

    try {
      if (mode === 'full' && IS_HTTP && (window.AudioContext || window.webkitAudioContext)) {
        let track = cachedStitch;
        if (!track) track = await getStitchedTrack(q, isLoopMode);
        if (token !== playToken) return;

        if (track) {
          let revealedInLoop = false;
          const onTick = () => {
            if (token !== playToken) return;
            const t = mainAudio.currentTime || 0;
            let matchedRole = null;
            let cdSeg = null;
            for (const seg of track.timeline) {
              if (t >= seg.start && t <= seg.end) {
                matchedRole = seg.role;
                if (seg.role === 'countdown') cdSeg = seg;
                break;
              }
            }
            if (cdSeg) {
              activeSpeaker = null;
              updateCountdownUi(cdSeg.end - t, cdSeg.end - cdSeg.start);
            } else {
              hideCountdown();
              activeSpeaker = matchedRole;
              if (isLoopMode && matchedRole === 'a' && !revealedInLoop) {
                revealedInLoop = true;
                if (revealStage < 2) {
                  revealStage = 2;
                  renderCard();
                  renderDock();
                }
              }
            }
            updatePlayingVisuals();
          };

          mainAudio.ontimeupdate = onTick;
          activeSpeaker = track.timeline[0] ? track.timeline[0].role : null;
          updatePlayingVisuals();

          const res = await playSingleUrl(track.url, token);
          mainAudio.ontimeupdate = null;
          hideCountdown();
          if (res === 'cancelled' || token !== playToken) return;

          if (isLoopMode && autoplayLoop && queue.length > 0) {
            cursor = (cursor + 1) % queue.length;
            revealStage = 0;
            persistCurrentPosition();
            renderCard();
            renderDock();
            playSequence('full', true);
          }
          return;
        }
      }

      // 单句点播或本地 file:// 降级顺序播（同样带 Question. 隔断）
      const hasDlg = Boolean(q.clips.s1 || q.clips.s2);
      const steps = [];
      if (mode === 'full') {
        if (q.clips.s1) steps.push({ role: 's1', url: clipUrl(state.voices.s1, q.clips.s1), pauseAfter: 450 });
        if (q.clips.s2) steps.push({ role: 's2', url: clipUrl(state.voices.s2, q.clips.s2), pauseAfter: 650 });
        if (q.clips.q) {
          if (hasDlg) steps.push({ role: 'q', url: questionCueUrl(state.voices.q), pauseAfter: 350 });
          steps.push({ role: 'q', url: clipUrl(state.voices.q, q.clips.q), pauseAfter: 0 });
        }
      } else if (mode === 's1' && q.clips.s1) {
        steps.push({ role: 's1', url: clipUrl(state.voices.s1, q.clips.s1), pauseAfter: 0 });
      } else if (mode === 's2' && q.clips.s2) {
        steps.push({ role: 's2', url: clipUrl(state.voices.s2, q.clips.s2), pauseAfter: 0 });
      } else if (mode === 'q' && q.clips.q) {
        steps.push({ role: 'q', url: clipUrl(state.voices.q, q.clips.q), pauseAfter: 0 });
      } else if (mode === 'a' && q.clips.a) {
        steps.push({ role: 'a', url: clipUrl(state.voices.q, q.clips.a), pauseAfter: 0 });
      }

      for (const st of steps) {
        if (token !== playToken) return;
        activeSpeaker = st.role;
        updatePlayingVisuals();
        const res = await playSingleUrl(st.url, token);
        if (res === 'cancelled' || token !== playToken) return;
        if (st.pauseAfter > 0) {
          const w = await waitMs(Math.round(st.pauseAfter / state.speed), token);
          if (w === 'cancelled' || token !== playToken) return;
        }
      }

      if (isLoopMode && token === playToken) {
        activeSpeaker = null;
        updatePlayingVisuals();
        const cd = await showCountdownFallback(3000, token);
        if (cd === 'cancelled' || token !== playToken) return;
        if (revealStage < 2) {
          revealStage = 2;
          renderCard();
          renderDock();
        }
        if (q.clips.a) {
          activeSpeaker = 'a';
          updatePlayingVisuals();
          const ansRes = await playSingleUrl(clipUrl(state.voices.q, q.clips.a), token);
          if (ansRes === 'cancelled' || token !== playToken) return;
        }
        activeSpeaker = null;
        updatePlayingVisuals();
        const gap = await waitMs(1200, token);
        if (gap === 'cancelled' || token !== playToken || !autoplayLoop) return;
        if (queue.length > 0) {
          cursor = (cursor + 1) % queue.length;
          revealStage = 0;
          persistCurrentPosition();
          renderCard();
          renderDock();
          playSequence('full', true);
        }
      }
    } catch (err) {
      if (token === playToken) {
        if (err && err.name === 'NotAllowedError') {
          showToast('轻点「播放全题」开始盲听');
        } else {
          showToast('音频播放中断，请轻点重试');
        }
        autoplayLoop = false;
        syncControlBar();
      }
    } finally {
      if (token === playToken) {
        isPlaying = false;
        activeSpeaker = null;
        updatePlayingVisuals();
      }
    }
  }

  // ==================== 队列与刷题状态机 ====================

  function getFilteredIds() {
    if (state.module === 'wrong') {
      const ids = Object.keys(state.wrongPool).filter((id) => QUESTION_BY_ID[id]);
      ids.sort((a, b) => (state.wrongPool[b].ts || 0) - (state.wrongPool[a].ts || 0));
      return ids;
    }
    let list = DATA.questions.filter((q) => q.module === state.module);
    const sub = state.subFilter[state.module];
    if (sub && sub !== 'all') list = list.filter((q) => q.section === sub);
    return list.map((q) => q.id);
  }

  function shuffleArray(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function rebuildQueue(restoreLast) {
    stopAudio(false);
    let ids = getFilteredIds();
    if (state.shuffle) ids = shuffleArray(ids);
    queue = ids.map((id) => ({ id, requeued: false }));
    cursor = 0;
    if (restoreLast && !state.shuffle && queue.length > 0) {
      const lastId = state.lastIdByMod[state.module];
      const idx = queue.findIndex((item) => item.id === lastId);
      if (idx >= 0) cursor = idx;
    }
    revealStage = 0;
    renderAll();
  }

  function getCurrentEntry() {
    if (!queue.length) return null;
    if (cursor >= queue.length) cursor = 0;
    return queue[cursor];
  }

  function getCurrentQuestion() {
    const entry = getCurrentEntry();
    return entry ? QUESTION_BY_ID[entry.id] : null;
  }

  function persistCurrentPosition() {
    const q = getCurrentQuestion();
    if (q) {
      state.lastIdByMod[state.module] = q.id;
      saveState();
    }
  }

  function stepCard(delta, triggerPlay) {
    if (!queue.length) return;
    stopAudio(false);
    cursor = (cursor + delta + queue.length) % queue.length;
    revealStage = 0;
    persistCurrentPosition();
    renderCard();
    renderDock();
    if (triggerPlay && state.autoPlayOnNext) {
      playSequence('full');
    }
  }

  function markWrong() {
    const q = getCurrentQuestion();
    if (!q) return;
    const prev = state.wrongPool[q.id] || { count: 0 };
    state.wrongPool[q.id] = { count: prev.count + 1, ts: Date.now() };
    delete state.mastered[q.id];
    saveState();

    const insertPos = Math.min(queue.length, cursor + (queue.length >= 4 ? 3 : 2));
    const alreadySoon = queue
      .slice(cursor + 1, Math.min(queue.length, cursor + 5))
      .some((x) => x.id === q.id);
    if (!alreadySoon && queue.length > 1) {
      queue.splice(insertPos, 0, { id: q.id, requeued: true });
      showToast(`${q.id} 已入错题池，2 题后回炉重考`);
    } else {
      showToast(`${q.id} 已入错题池`);
    }

    renderHeaderAndTabs();
    stepCard(1, true);
  }

  function markMastered() {
    const q = getCurrentQuestion();
    if (!q) return;
    const wasWrong = Boolean(state.wrongPool[q.id]);
    state.mastered[q.id] = true;
    delete state.wrongPool[q.id];
    saveState();

    if (state.module === 'wrong') {
      queue.splice(cursor, 1);
      if (cursor >= queue.length) cursor = 0;
      revealStage = 0;
      showToast(`${q.id} 已移出错题池`);
      renderAll();
      if (queue.length > 0 && state.autoPlayOnNext) playSequence('full');
      return;
    }

    showToast(wasWrong ? `${q.id} 错题清零` : `${q.id} 已秒杀`);
    renderHeaderAndTabs();
    stepCard(1, true);
  }

  // ==================== 渲染函数 ====================

  function renderHeaderAndTabs() {
    const total = DATA.questions.length;
    const masteredCnt = DATA.questions.filter((q) => state.mastered[q.id]).length;
    const wrongCnt = Object.keys(state.wrongPool).filter((id) => QUESTION_BY_ID[id]).length;

    elProgFill.style.width = `${Math.round((masteredCnt / total) * 100)}%`;
    elProgPill.textContent = `${masteredCnt}/${total}`;
    elHeaderVoiceTag.textContent = '音色';

    document.getElementById('cntMust').textContent = DATA.meta.counts.must;
    document.getElementById('cntExtra').textContent = DATA.meta.counts.extra;
    document.getElementById('cntPicture').textContent = DATA.meta.counts.picture;
    document.getElementById('cntWrong').textContent = wrongCnt;

    document.querySelectorAll('#moduleTabs .seg-tab').forEach((btn) => {
      const mod = btn.dataset.module;
      btn.classList.toggle('active', mod === state.module);
      if (mod === 'wrong') btn.classList.toggle('has-items', wrongCnt > 0);
    });
  }

  function renderSubFilters() {
    const defs = SUB_FILTERS[state.module];
    if (!defs) {
      elSubFilterBar.classList.add('hidden');
      elSubFilterBar.innerHTML = '';
      return;
    }
    elSubFilterBar.classList.remove('hidden');
    const cur = state.subFilter[state.module] || 'all';
    elSubFilterBar.innerHTML = defs
      .map((d) => {
        const cnt =
          d.key === 'all'
            ? DATA.questions.filter((q) => q.module === state.module).length
            : DATA.questions.filter((q) => q.module === state.module && q.section === d.key).length;
        return `<button type="button" class="sub-chip ${cur === d.key ? 'active' : ''}" data-sub="${escapeHtml(d.key)}">${escapeHtml(d.label)} ${cnt}</button>`;
      })
      .join('');

    elSubFilterBar.querySelectorAll('.sub-chip').forEach((btn) => {
      btn.onclick = () => {
        state.subFilter[state.module] = btn.dataset.sub;
        saveState();
        rebuildQueue(false);
      };
    });
  }

  function syncControlBar() {
    document.querySelectorAll('.spd-btn').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.speed) === state.speed);
    });
    const orderBtn = document.getElementById('btnOrder');
    orderBtn.textContent = state.shuffle ? '随机' : '顺序';
    orderBtn.classList.toggle('on', state.shuffle);

    const loopBtn = document.getElementById('btnAutoplay');
    loopBtn.textContent = autoplayLoop ? '停连播' : '连播';
    loopBtn.classList.toggle('on', autoplayLoop);
  }

  function renderCard() {
    const entry = getCurrentEntry();
    const q = entry ? QUESTION_BY_ID[entry.id] : null;

    if (!q) {
      if (state.module === 'wrong') {
        elCardStage.innerHTML = `
          <div class="empty-state">
            <h3>错题池已清空</h3>
            <p>目前没有标记“不会”的题目，去必过题盲听刷一轮巩固条件反射吧。</p>
            <button type="button" class="empty-cta" id="btnGoMust">刷必过题（57题）</button>
          </div>`;
        document.getElementById('btnGoMust').onclick = () => {
          state.module = 'must';
          saveState();
          rebuildQueue(true);
        };
      } else {
        elCardStage.innerHTML = '<div class="empty-state"><h3>当前范围暂无题目</h3></div>';
      }
      return;
    }

    const hasDlg = Boolean(q.clips.s1 || q.clips.s2);
    const s1v = VOICE_BY_SLUG[state.voices.s1];
    const s2v = VOICE_BY_SLUG[state.voices.s2];
    const qv = VOICE_BY_SLUG[state.voices.q];
    const isMastered = Boolean(state.mastered[q.id]);
    const wrongInfo = state.wrongPool[q.id];

    const imgHtml = q.image
      ? `<div class="pic-box"><img src="./${escapeHtml(q.image)}" alt="${escapeHtml(q.category)}" id="cardImg" loading="eager"><span class="pic-zoom-tag">点图放大</span></div>`
      : '';

    const speakerBarHtml = hasDlg
      ? `<div class="speaker-bar">
          <span class="spk-step" data-role="s1"><i class="dot"></i>S1 ${escapeHtml(s1v.name)}</span>
          <span class="spk-sep">›</span>
          <span class="spk-step" data-role="s2"><i class="dot"></i>S2 ${escapeHtml(s2v.name)}</span>
          <span class="spk-sep">›</span>
          <span class="spk-step is-q" data-role="q"><i class="dot"></i>Q ${escapeHtml(qv.name)}</span>
        </div>`
      : `<div class="speaker-bar">
          <span class="spk-step"><i class="dot"></i>看图识场景</span>
          <span class="spk-sep">›</span>
          <span class="spk-step is-q" data-role="q"><i class="dot"></i>考官 ${escapeHtml(qv.name)}</span>
        </div>`;

    const audioRowHtml = hasDlg
      ? `<div class="audio-row">
          <button type="button" class="btn-play-main" id="btnPlayFull">${ICON_PLAY}<span>播放全题</span></button>
          <button type="button" class="btn-play-q" id="btnPlayQ">只听问句</button>
        </div>`
      : `<div class="audio-row single">
          <button type="button" class="btn-play-main" id="btnPlayFull">${ICON_PLAY}<span>播放考官提问</span></button>
        </div>`;

    let revealHtml = '';
    if (revealStage === 0) {
      revealHtml = `
        <button type="button" class="blind-cover" id="btnCardFlip">
          ${ICON_HEADSET}
          <div class="cover-title">盲听模式 · 英文已隐藏</div>
          <div class="cover-sub">听完 Question 后的问句 2 秒内抢答 · 轻点看口诀</div>
        </button>`;
    } else {
      const baodiHtml = (q.baodi || [])
        .map((b) => `<span class="baodi-tag">${escapeHtml(b)}也满分</span>`)
        .join('');
      const hintBlock = `
        <div class="hint-card">
          <div class="hint-meta">
            <span>法则 ${escapeHtml(q.rule)}</span>
            <span>·</span>
            <span>触发词：${escapeHtml(q.trigger)}</span>
            ${baodiHtml}
          </div>
          <div class="xiexiu-text">${escapeHtml(q.xiexiu)}</div>
        </div>`;

      if (revealStage === 1) {
        revealHtml = `
          ${hintBlock}
          <button type="button" class="tap-more" id="btnCardFlip">轻点展开对话、标准答案与备注 ▾</button>`;
      } else {
        const showCn = state.showTrans !== false;
        const lines = [];
        if (q.s1) {
          const cnHtml = showCn && q.s1_cn ? `<div class="line-cn">${renderMarked(q.s1_cn, 'kw-hl')}</div>` : '';
          lines.push(`
            <button type="button" class="line-btn" data-play="s1">
              <span class="line-tag s1">S1</span>
              <div class="line-body">
                <div class="line-text">${renderMarked(q.s1_hl || q.s1, 'kw-hl')}</div>
                ${cnHtml}
              </div>
              <span class="line-vol">${ICON_VOL}</span>
            </button>`);
        }
        if (q.s2) {
          const cnHtml = showCn && q.s2_cn ? `<div class="line-cn">${renderMarked(q.s2_cn, 'kw-hl')}</div>` : '';
          lines.push(`
            <button type="button" class="line-btn" data-play="s2">
              <span class="line-tag s2">S2</span>
              <div class="line-body">
                <div class="line-text">${renderMarked(q.s2_hl || q.s2, 'kw-hl')}</div>
                ${cnHtml}
              </div>
              <span class="line-vol">${ICON_VOL}</span>
            </button>`);
        }
        if (!q.s1 && !q.s2 && q.scene) {
          lines.push(`
            <div class="line-btn">
              <span class="line-tag s2">图</span>
              <div class="line-body"><div class="line-text">${escapeHtml(q.scene)}</div></div>
            </div>`);
        }
        const qCnHtml = showCn && q.q_cn ? `<div class="line-cn">${renderMarked(q.q_cn, 'trig-hl')}</div>` : '';
        lines.push(`
          <button type="button" class="line-btn" data-play="q">
            <span class="line-tag q">Q</span>
            <div class="line-body">
              <div class="line-text q-line">${highlightTrigger(q.question, q.trigger)}</div>
              ${qCnHtml}
            </div>
            <span class="line-vol">${ICON_VOL}</span>
          </button>`);

        const suppNote = q.supplemented
          ? '<div class="supp-note">※ 原手册未印对话原文，已补全自然口语对话。</div>'
          : '';
        const tipHtml = q.tip ? `<div class="tip-note">避坑提示：${escapeHtml(q.tip)}</div>` : '';

        revealHtml = `
          ${hintBlock}
          <div class="dialogue-list">
            <div class="dlg-head">
              <span class="dlg-head-lbl">对话全文（轻点任意句重听）</span>
              <button type="button" class="trans-toggle ${showCn ? '' : 'off'}" id="btnToggleTrans">${showCn ? '译文：开' : '译文：关'}</button>
            </div>
            ${lines.join('')}
            ${suppNote}
          </div>
          <div class="answer-card">
            <div class="answer-main">
              <div class="answer-en">${escapeHtml(q.answer)}</div>
              <div class="answer-cn">${escapeHtml(q.answer_cn)}</div>
            </div>
            <button type="button" class="btn-ans-audio" id="btnPlayAns" aria-label="播放标准答案">${ICON_VOL}</button>
          </div>
          ${tipHtml}`;
      }
    }

    let wrongBannerHtml = '';
    if (state.module === 'wrong') {
      const wItems = getWrongQuestionsSorted();
      const mustW = wItems.filter((x) => x.q.module === 'must').length;
      wrongBannerHtml = `
        <button type="button" class="wrong-ai-bar" id="btnOpenAiFromWrong">
          <div class="wrong-ai-bar-left">
            <strong>🤖 发给电脑 AI 针对性补查</strong>
            <span>当前 ${wItems.length} 道错题${mustW ? `（含 ${mustW} 道零容错必过）` : ''} · 一键复制诊断包</span>
          </div>
          <span class="wrong-ai-bar-cta">同步 ›</span>
        </button>`;
    }

    elCardStage.innerHTML = `
      ${wrongBannerHtml}
      <article class="quiz-card" id="quizCard">
        <div class="card-meta">
          <span class="q-id">${escapeHtml(q.id)}</span>
          <span class="q-cat">${escapeHtml(q.category)}</span>
          ${q.module === 'must' ? '<span class="q-dot-must">必过</span>' : ''}
          ${entry.requeued ? '<span class="q-dot-requeue">回炉</span>' : ''}
          ${wrongInfo && !entry.requeued ? `<span class="q-dot-requeue">错${wrongInfo.count}次</span>` : ''}
          ${isMastered ? '<span class="q-dot-tag">已秒杀</span>' : ''}
          <span class="q-index">${cursor + 1} / ${queue.length}</span>
        </div>
        ${imgHtml}
        ${speakerBarHtml}
        ${audioRowHtml}
        <div class="countdown-box hidden" id="countdownBox">
          <div class="countdown-head">
            <span>3 秒抢答倒计时</span>
            <span id="countdownNum">3.0s</span>
          </div>
          <div class="countdown-track"><div class="countdown-fill" id="countdownFill"></div></div>
        </div>
        ${revealHtml}
      </article>`;

    const btnPlayFull = document.getElementById('btnPlayFull');
    if (btnPlayFull) {
      btnPlayFull.onclick = () => {
        if (isPlaying && activeSpeaker !== 'a') stopAudio(false);
        else playSequence('full');
      };
    }
    const btnPlayQ = document.getElementById('btnPlayQ');
    if (btnPlayQ) btnPlayQ.onclick = () => playSequence('q');
    const btnPlayAns = document.getElementById('btnPlayAns');
    if (btnPlayAns) btnPlayAns.onclick = () => playSequence('a');
    const btnToggleTrans = document.getElementById('btnToggleTrans');
    if (btnToggleTrans) {
      btnToggleTrans.onclick = () => {
        state.showTrans = state.showTrans === false ? true : false;
        saveState();
        renderCard();
      };
    }
    const btnOpenAiFromWrong = document.getElementById('btnOpenAiFromWrong');
    if (btnOpenAiFromWrong) {
      btnOpenAiFromWrong.onclick = () => {
        renderAiSyncModal();
        openModal('aiSyncModal');
      };
    }
    const btnCardFlip = document.getElementById('btnCardFlip');
    if (btnCardFlip) btnCardFlip.onclick = () => advanceReveal();
    elCardStage.querySelectorAll('.line-btn[data-play]').forEach((btn) => {
      btn.onclick = () => playSequence(btn.dataset.play);
    });
    const cardImg = document.getElementById('cardImg');
    if (cardImg) cardImg.onclick = () => openLightbox(`./${q.image}`);

    // 左右轻滑切题（仅清晰水平滑动 > 65px 触发，不干扰上下滚动）
    const cardEl = document.getElementById('quizCard');
    if (cardEl) {
      let sx = 0;
      let sy = 0;
      cardEl.addEventListener(
        'touchstart',
        (e) => {
          if (e.touches.length === 1) {
            sx = e.touches[0].clientX;
            sy = e.touches[0].clientY;
          }
        },
        { passive: true }
      );
      cardEl.addEventListener(
        'touchend',
        (e) => {
          if (!sx || e.changedTouches.length !== 1) return;
          const dx = e.changedTouches[0].clientX - sx;
          const dy = e.changedTouches[0].clientY - sy;
          sx = 0;
          if (Math.abs(dx) > 65 && Math.abs(dx) > Math.abs(dy) * 1.6) {
            stepCard(dx < 0 ? 1 : -1, true);
          }
        },
        { passive: true }
      );
    }

    updatePlayingVisuals();
    prewarmCurrentAndNext();
  }

  function advanceReveal() {
    if (revealStage < 2) {
      revealStage++;
      renderCard();
      renderDock();
    }
  }

  function renderDock() {
    const q = getCurrentQuestion();
    if (!q) {
      elBottomDock.innerHTML = '';
      elBottomDock.classList.add('hidden');
      return;
    }
    elBottomDock.classList.remove('hidden');

    if (revealStage === 0) {
      elBottomDock.innerHTML = `
        <div class="dock-inner">
          <div class="dock-row single-nav">
            <button type="button" class="dock-btn nav-arrow" id="dockPrev" aria-label="上一题">‹</button>
            <button type="button" class="dock-btn flip-hint" id="dockFlip">查看邪修口诀</button>
            <button type="button" class="dock-btn nav-arrow" id="dockNext" aria-label="下一题">›</button>
          </div>
        </div>`;
      document.getElementById('dockFlip').onclick = advanceReveal;
    } else if (revealStage === 1) {
      elBottomDock.innerHTML = `
        <div class="dock-inner">
          <div class="dock-row single-nav">
            <button type="button" class="dock-btn nav-arrow" id="dockPrev" aria-label="上一题">‹</button>
            <button type="button" class="dock-btn flip-ans" id="dockFlip">核对完整答案</button>
            <button type="button" class="dock-btn nav-arrow" id="dockNext" aria-label="下一题">›</button>
          </div>
        </div>`;
      document.getElementById('dockFlip').onclick = advanceReveal;
    } else {
      elBottomDock.innerHTML = `
        <div class="dock-inner">
          <div class="dock-row triple">
            <button type="button" class="dock-btn nav-arrow" id="dockPrev" aria-label="上一题">‹</button>
            <button type="button" class="dock-btn mark-wrong" id="dockWrong">不会 · 回炉</button>
            <button type="button" class="dock-btn mark-ok" id="dockOk">✓ 秒杀</button>
            <button type="button" class="dock-btn nav-arrow" id="dockNext" aria-label="下一题">›</button>
          </div>
        </div>`;
      document.getElementById('dockWrong').onclick = markWrong;
      document.getElementById('dockOk').onclick = markMastered;
    }

    document.getElementById('dockPrev').onclick = () => stepCard(-1, true);
    document.getElementById('dockNext').onclick = () => stepCard(1, true);
  }

  function renderAll() {
    renderHeaderAndTabs();
    renderSubFilters();
    syncControlBar();
    renderCard();
    renderDock();
  }

  // ==================== iPhone 离线语音一键缓存 ====================

  function getActiveVoiceClipUrls() {
    const urls = new Set();
    urls.add(new URL(questionCueUrl(state.voices.q), location.href).href);
    for (const q of DATA.questions) {
      if (q.clips.s1) urls.add(new URL(clipUrl(state.voices.s1, q.clips.s1), location.href).href);
      if (q.clips.s2) urls.add(new URL(clipUrl(state.voices.s2, q.clips.s2), location.href).href);
      if (q.clips.q) urls.add(new URL(clipUrl(state.voices.q, q.clips.q), location.href).href);
      if (q.clips.a) urls.add(new URL(clipUrl(state.voices.q, q.clips.a), location.href).href);
    }
    return Array.from(urls);
  }

  async function refreshOfflineCacheStatus() {
    const block = document.getElementById('offlineCacheBlock');
    const statusEl = document.getElementById('offlineStatus');
    const btn = document.getElementById('btnCacheOffline');
    if (!IS_HTTP || !('caches' in window)) {
      block.classList.add('hidden');
      return;
    }
    block.classList.remove('hidden');
    const urls = getActiveVoiceClipUrls();
    try {
      const cache = await caches.open(MEDIA_CACHE_NAME);
      let hit = 0;
      for (const u of urls) {
        if (await cache.match(u)) hit++;
      }
      if (hit === urls.length) {
        statusEl.textContent = `当前音色已全部离线缓存（${hit}/${urls.length} 条），断网也可秒播。`;
        btn.textContent = '✓ 离线语音已就绪';
      } else {
        statusEl.textContent = `已缓存 ${hit}/${urls.length} 条。Wi-Fi 下点下方按钮存进手机。`;
        btn.textContent = `缓存当前音色（剩余 ${urls.length - hit} 条）`;
      }
    } catch (_) {
      statusEl.textContent = 'Wi-Fi 下点下方按钮缓存当前音色以支持离线使用。';
    }
  }

  async function cacheActiveVoiceOffline() {
    if (!IS_HTTP || !('caches' in window)) return;
    const btn = document.getElementById('btnCacheOffline');
    const statusEl = document.getElementById('offlineStatus');
    const progWrap = document.getElementById('offlineProg');
    const progFill = document.getElementById('offlineProgFill');
    const urls = getActiveVoiceClipUrls();

    btn.disabled = true;
    progWrap.classList.remove('hidden');
    progFill.style.width = '0%';

    let done = 0;
    let failed = 0;
    const cache = await caches.open(MEDIA_CACHE_NAME);
    let idx = 0;
    const worker = async () => {
      while (idx < urls.length) {
        const u = urls[idx++];
        try {
          const exists = await cache.match(u);
          if (!exists) {
            const resp = await fetch(u, { cache: 'no-cache' });
            if (resp.ok) await cache.put(u, resp);
            else failed++;
          }
        } catch (_) {
          failed++;
        }
        done++;
        const pct = Math.round((done / urls.length) * 100);
        progFill.style.width = `${pct}%`;
        statusEl.textContent = `正在缓存离线语音：${done}/${urls.length} (${pct}%)...`;
      }
    };

    await Promise.all(Array.from({ length: 6 }, worker));
    btn.disabled = false;
    showToast(failed === 0 ? '离线语音缓存完成' : `缓存完成，${failed} 条待重试`);
    refreshOfflineCacheStatus();
  }

  // ==================== 弹窗渲染 ====================

  function renderVoiceModal() {
    const presetGrid = document.getElementById('voicePresetGrid');
    presetGrid.innerHTML = DATA.voicePresets
      .map((p) => {
        const active =
          state.voices.s1 === p.s1 && state.voices.s2 === p.s2 && state.voices.q === p.q;
        return `
          <button type="button" class="preset-card ${active ? 'active' : ''}" data-preset="${p.id}">
            <b>${escapeHtml(p.name)}</b>
            <span>${escapeHtml(p.desc)}</span>
          </button>`;
      })
      .join('');

    presetGrid.querySelectorAll('.preset-card').forEach((btn) => {
      btn.onclick = () => {
        const p = DATA.voicePresets.find((x) => x.id === btn.dataset.preset);
        if (!p) return;
        state.voices = { s1: p.s1, s2: p.s2, q: p.q };
        saveState();
        clearStitchedCache();
        renderVoiceModal();
        renderHeaderAndTabs();
        renderCard();
        showToast(`已切换：${p.name}`);
      };
    });

    const roleDefs = [
      { key: 's1', title: 'S1 第一人', sub: '发令/提问' },
      { key: 's2', title: 'S2 第二人', sub: '复诵/访客' },
      { key: 'q', title: '考官 Q&A', sub: '提问与答案' },
    ];

    const optionsHtml = (selectedSlug) =>
      DATA.voices
        .map(
          (v) =>
            `<option value="${v.slug}" ${v.slug === selectedSlug ? 'selected' : ''}>${escapeHtml(v.label)}</option>`
        )
        .join('');

    const roleList = document.getElementById('roleVoiceList');
    roleList.innerHTML = roleDefs
      .map(
        (r) => `
          <div class="role-row">
            <div class="role-lbl">${r.title}<small>${r.sub}</small></div>
            <select class="role-select" data-role="${r.key}" aria-label="${r.title}音色">
              ${optionsHtml(state.voices[r.key])}
            </select>
            <button type="button" class="btn-audition" data-audition="${r.key}">试听</button>
          </div>`
      )
      .join('');

    roleList.querySelectorAll('.role-select').forEach((sel) => {
      sel.onchange = () => {
        state.voices[sel.dataset.role] = sel.value;
        saveState();
        clearStitchedCache();
        renderVoiceModal();
        renderHeaderAndTabs();
        renderCard();
      };
    });

    roleList.querySelectorAll('.btn-audition').forEach((btn) => {
      btn.onclick = () => {
        const slug = state.voices[btn.dataset.audition];
        const v = VOICE_BY_SLUG[slug];
        if (!v) return;
        stopAudio(false);
        const statusEl = document.getElementById('sampleStatus');
        statusEl.textContent = `正在试听：${v.label}...`;
        sampleAudio.src = `./${v.sample}`;
        applyPlaybackRate(sampleAudio);
        sampleAudio.onended = () => {
          statusEl.textContent = `试听完成：${v.label}`;
        };
        sampleAudio.onerror = () => {
          statusEl.textContent = `试听加载失败，请重试`;
        };
        sampleAudio.play().catch(() => {
          statusEl.textContent = `请再点一次试听`;
        });
      };
    });

    document.getElementById('voiceDupWarn').classList.toggle('hidden', state.voices.s1 !== state.voices.s2);
    document.getElementById('chkAutoPlayOnNext').checked = state.autoPlayOnNext;
    document.getElementById('chkShowTrans').checked = state.showTrans !== false;
    refreshOfflineCacheStatus();
  }

  // ==================== 错题 AI 针对性补查 & 跨设备同步 ====================

  function getWrongQuestionsSorted() {
    return Object.entries(state.wrongPool)
      .filter(([id]) => Boolean(QUESTION_BY_ID[id]))
      .map(([id, info]) => ({
        q: QUESTION_BY_ID[id],
        count: (info && info.count) || 1,
        ts: (info && info.ts) || 0,
      }))
      .sort((a, b) => {
        const mustDiff = (b.q.module === 'must' ? 1 : 0) - (a.q.module === 'must' ? 1 : 0);
        if (mustDiff !== 0) return mustDiff;
        if (b.count !== a.count) return b.count - a.count;
        return b.ts - a.ts;
      });
  }

  function encodeSyncCode() {
    const payload = {
      m: Object.keys(state.mastered).filter((id) => state.mastered[id] && QUESTION_BY_ID[id]),
      w: Object.fromEntries(
        Object.entries(state.wrongPool)
          .filter(([id]) => QUESTION_BY_ID[id])
          .map(([id, info]) => [id, (info && info.count) || 1])
      ),
      v: [state.voices.s1, state.voices.s2, state.voices.q],
    };
    const json = JSON.stringify(payload);
    const bytes = new TextEncoder().encode(json);
    let bin = '';
    bytes.forEach((b) => { bin += String.fromCharCode(b); });
    const b64 = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return 'SBL1:' + b64;
  }

  function decodeSyncCode(rawInput) {
    const str = String(rawInput || '').trim();
    const match = /SBL1:([A-Za-z0-9_-]+)/.exec(str);
    if (!match) return null;
    try {
      let b64 = match[1].replace(/-/g, '+').replace(/_/g, '/');
      while (b64.length % 4) b64 += '=';
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const obj = JSON.parse(new TextDecoder().decode(bytes));
      if (!obj || typeof obj !== 'object') return null;
      return obj;
    } catch (_) {
      return null;
    }
  }

  function applyDecodedSync(obj, mergeMode) {
    if (!mergeMode) {
      state.mastered = {};
      state.wrongPool = {};
    }
    if (Array.isArray(obj.m)) {
      obj.m.forEach((id) => {
        if (QUESTION_BY_ID[id]) state.mastered[id] = true;
      });
    }
    if (obj.w && typeof obj.w === 'object') {
      const now = Date.now();
      Object.entries(obj.w).forEach(([id, cnt]) => {
        if (QUESTION_BY_ID[id]) {
          state.wrongPool[id] = { count: Math.max(1, Number(cnt) || 1), ts: now };
          delete state.mastered[id];
        }
      });
    }
    if (Array.isArray(obj.v) && obj.v.length === 3) {
      if (VOICE_BY_SLUG[obj.v[0]]) state.voices.s1 = obj.v[0];
      if (VOICE_BY_SLUG[obj.v[1]]) state.voices.s2 = obj.v[1];
      if (VOICE_BY_SLUG[obj.v[2]]) state.voices.q = obj.v[2];
    }
    saveState();
    clearStitchedCache();
    rebuildQueue(true);
  }

  function buildAiReportMarkdown() {
    const today = new Date().toISOString().slice(0, 10);
    const total = DATA.questions.length;
    const masteredCnt = DATA.questions.filter((q) => state.mastered[q.id]).length;
    const mustTotal = DATA.meta.counts.must;
    const mustMastered = DATA.questions.filter((q) => q.module === 'must' && state.mastered[q.id]).length;
    const wrongItems = getWrongQuestionsSorted();
    const mustWrong = wrongItems.filter((x) => x.q.module === 'must');

    // 按法则统计薄弱分布
    const ruleCounter = {};
    wrongItems.forEach(({ q }) => {
      const key = `法则 ${q.rule}（${q.section}）`;
      ruleCounter[key] = (ruleCounter[key] || 0) + 1;
    });
    const weakLines = Object.entries(ruleCounter)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `- ${k}：${v} 题`);

    const lines = [
      `# 值班水手英语盲听 · 手机错题 AI 针对性补查包（${today}）`,
      '',
      '## 给电脑 AI 的补查任务指令',
      '请根据我手机端同步出的错题清单（**优先死磕标注【零容错必过】的题**），按以下 4 步带我彻底攻克：',
      '1. **找错因**：总结我这些错题暴露出的共性短板（如易混词、连读、first/second 混淆、航向逐位读数、还是法则切换陷阱）。',
      '2. **逐词扫盲**：把我错题里没吃透的核心海事英文关键词挑出来，配中文含义 + 易记谐音 + 易混对比。',
      '3. **针对性出题抽测**：围绕这几道错题，出一组 5~8 道「模拟考官快问快答 / 变形陷阱题」（比如只改数字、互换 port/starboard、互换 officer/engineer），一题一题考我直到全部秒答！',
      '4. **考前避坑清单**：给我整理一份 3 行以内的专属临考提醒。',
      '',
      '## 总体进度快照',
      `- 总进度：已秒杀 **${masteredCnt} / ${total}** 题`,
      `- 零容错必过题：已秒杀 **${mustMastered} / ${mustTotal}** 题`,
      `- 当前错题池：**${wrongItems.length}** 题（其中零容错必过 **${mustWrong.length}** 题）`,
    ];

    if (weakLines.length) {
      lines.push('', '## 薄弱规律分布', ...weakLines);
    }

    lines.push('', '## 错题明细（按「必过优先 + 错次降序」）');
    if (!wrongItems.length) {
      lines.push('（当前错题池为空！你可以基于我尚未秒杀的零容错必过题进行随机抽查。）');
      const unmasteredMust = DATA.questions.filter((q) => q.module === 'must' && !state.mastered[q.id]).slice(0, 10);
      if (unmasteredMust.length) {
        lines.push('', '### 尚未秒杀的前 10 道零容错必过题：');
        unmasteredMust.forEach((q) => {
          lines.push(`- **${q.id}（${q.category}）**：Q: ${q.question} → A: ${q.answer}（${q.answer_cn}）`);
        });
      }
    } else {
      wrongItems.forEach(({ q, count }, idx) => {
        const mustTag = q.module === 'must' ? '【零容错必过】' : '【高频拓展/看图】';
        lines.push(
          '',
          `### ${idx + 1}. ${q.id} ${mustTag} ${q.category}（错 ${count} 次 · ${q.section}）`
        );
        if (q.s1) lines.push(`- **S1**：${q.s1}（译：${markedToPlainBold(q.s1_cn)}）`);
        if (q.s2) lines.push(`- **S2**：${q.s2}（译：${markedToPlainBold(q.s2_cn)}）`);
        if (!q.s1 && !q.s2 && q.scene) lines.push(`- **画面场景**：${q.scene}`);
        lines.push(`- **Q（问句）**：${q.question}（译：${markedToPlainBold(q.q_cn)}）`);
        lines.push(`- **标准答案**：\`${q.answer}\`（${q.answer_cn}）`);
        lines.push(`- **邪修口诀**：法则 ${q.rule}｜触发词 \`${q.trigger}\`｜${q.xiexiu}`);
        if (q.tip) lines.push(`- **避坑备注**：${q.tip}`);
      });
    }

    lines.push('', '---', `跨设备同步码：\`${encodeSyncCode()}\``);
    return lines.join('\n');
  }

  async function copyTextSafe(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (_) {}
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (_) {}
    document.body.removeChild(ta);
    return ok;
  }

  function loadGistCfg() {
    try {
      return JSON.parse(localStorage.getItem(GIST_KEY) || '{}');
    } catch (_) {
      return {};
    }
  }

  function saveGistCfg(id, token) {
    try {
      localStorage.setItem(GIST_KEY, JSON.stringify({ id: id.trim(), token: token.trim() }));
    } catch (_) {}
  }

  function renderAiSyncModal() {
    const total = DATA.questions.length;
    const masteredCnt = DATA.questions.filter((q) => state.mastered[q.id]).length;
    const wrongItems = getWrongQuestionsSorted();
    const mustWrongCnt = wrongItems.filter((x) => x.q.module === 'must').length;

    const ruleCount = {};
    wrongItems.forEach(({ q }) => {
      const k = `法则 ${q.rule}`;
      ruleCount[k] = (ruleCount[k] || 0) + 1;
    });
    const topWeak = Object.entries(ruleCount)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([k, v]) => `${k}（${v}题）`)
      .join(' · ');

    const chipsHtml = wrongItems.length
      ? wrongItems
          .map(
            ({ q, count }) =>
              `<span class="ai-w-chip ${q.module === 'must' ? 'must' : ''}">${escapeHtml(q.id)} ${escapeHtml(q.category)} ×${count}</span>`
          )
          .join('')
      : '<span class="ai-w-chip">暂无错题（仍可导出未掌握必过题请 AI 抽查）</span>';

    document.getElementById('aiSummaryArea').innerHTML = `
      <div class="ai-diag-card">
        <div class="ai-stat-row">
          <div class="ai-stat"><b>${masteredCnt}/${total}</b><span>已秒杀</span></div>
          <div class="ai-stat"><b class="${wrongItems.length ? 'is-red' : ''}">${wrongItems.length}</b><span>当前错题</span></div>
          <div class="ai-stat"><b class="${mustWrongCnt ? 'is-red' : ''}">${mustWrongCnt}</b><span>必过错题</span></div>
        </div>
        ${topWeak ? `<div class="ai-weak-list">薄弱集中：<strong>${escapeHtml(topWeak)}</strong></div>` : ''}
        <div class="ai-wrong-chips">${chipsHtml}</div>
      </div>`;

    document.getElementById('aiReportPreview').value = buildAiReportMarkdown();

    const gcfg = loadGistCfg();
    document.getElementById('inputGistId').value = gcfg.id || '';
    document.getElementById('inputGistToken').value = gcfg.token || '';
  }

  async function gistSync(direction) {
    const gid = document.getElementById('inputGistId').value.trim();
    const tok = document.getElementById('inputGistToken').value.trim();
    const statusEl = document.getElementById('gistStatus');
    if (!gid || !tok) {
      statusEl.classList.remove('hidden');
      statusEl.textContent = '请先填写 Gist ID 与仅含 gist 权限的 Token。';
      return;
    }
    saveGistCfg(gid, tok);
    statusEl.classList.remove('hidden');
    statusEl.textContent = direction === 'push' ? '正在上传到私有 Gist...' : '正在从私有 Gist 拉取...';

    try {
      if (direction === 'push') {
        const resp = await fetch(`https://api.github.com/gists/${encodeURIComponent(gid)}`, {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${tok}`,
            Accept: 'application/vnd.github+json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            files: {
              'sailor-blind-progress.json': { content: JSON.stringify(state, null, 2) },
              'sailor-blind-ai-report.md': { content: buildAiReportMarkdown() },
            },
          }),
        });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        statusEl.textContent = `✓ 已上传成功（${new Date().toLocaleTimeString()}），电脑 AI 可直接读取最新错题！`;
        showToast('云端错题同步成功');
      } else {
        const resp = await fetch(`https://api.github.com/gists/${encodeURIComponent(gid)}`, {
          headers: {
            Authorization: `Bearer ${tok}`,
            Accept: 'application/vnd.github+json',
          },
        });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const data = await resp.json();
        const fileObj = data.files && data.files['sailor-blind-progress.json'];
        if (!fileObj || !fileObj.content) throw new Error('未找到进度文件');
        const parsed = JSON.parse(fileObj.content);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed));
        state = loadState();
        clearStitchedCache();
        rebuildQueue(true);
        renderAiSyncModal();
        statusEl.textContent = `✓ 已从云端拉取最新进度（${new Date().toLocaleTimeString()}）。`;
        showToast('云端进度拉取成功');
      }
    } catch (err) {
      statusEl.textContent = `同步失败：${err.message || '请检查 Gist ID / Token 或网络'}`;
    }
  }

  function checkUrlSyncOnLoad() {
    const hash = location.hash || '';
    if (!hash.includes('sync=SBL1:')) return;
    const decoded = decodeSyncCode(decodeURIComponent(hash));
    if (!decoded) return;
    const mCnt = Array.isArray(decoded.m) ? decoded.m.length : 0;
    const wCnt = decoded.w ? Object.keys(decoded.w).length : 0;
    if (confirm(`检测到跨设备同步数据（已秒杀 ${mCnt} 题、错题 ${wCnt} 题），是否立即导入？`)) {
      applyDecodedSync(decoded, false);
      showToast(`已同步：已秒杀 ${mCnt} 题，错题 ${wCnt} 题`);
    }
    try {
      history.replaceState(null, '', location.pathname + location.search);
    } catch (_) {}
  }

  function renderPlaylistsModal() {
    const box = document.getElementById('playlistList');
    box.innerHTML = DATA.playlists
      .map(
        (pl) => `
          <div class="pl-card">
            <div class="pl-top">
              <div>
                <div class="pl-title">${escapeHtml(pl.title)}</div>
                <div class="pl-meta">${escapeHtml(pl.subtitle)} · ${escapeHtml(pl.duration)} · ${pl.sizeMB} MB</div>
              </div>
              <a class="pl-dl" href="./${escapeHtml(pl.file)}" download="${escapeHtml(pl.downloadName || '')}">存手机</a>
            </div>
            <audio controls preload="none" playsinline src="./${escapeHtml(pl.file)}"></audio>
          </div>`
      )
      .join('');

    box.querySelectorAll('audio').forEach((au) => {
      au.addEventListener('play', () => {
        stopAudio(false);
        applyPlaybackRate(au);
        box.querySelectorAll('audio').forEach((other) => {
          if (other !== au) other.pause();
        });
      });
    });
  }

  function renderGuideModal() {
    document.querySelectorAll('#guideTabs .g-tab').forEach((b) => {
      b.classList.toggle('active', b.dataset.gtab === activeGuideTab);
    });
    const box = document.getElementById('guideContent');
    if (activeGuideTab === 'rules') {
      const rulesHtml = DATA.rules
        .map(
          (r) => `
            <div class="rule-row">
              <span class="rule-no">${escapeHtml(r.no)}</span>
              <div class="rule-main">
                <div class="rule-trig">触发：${escapeHtml(r.trigger)}</div>
                <div class="rule-rhyme">${escapeHtml(r.rhyme)}</div>
              </div>
            </div>`
        )
        .join('');
      const baodiHtml = DATA.baodi
        .map(
          (b) => `
            <div class="baodi-card">
              <b>满分保底技：${escapeHtml(b.name)}</b>
              <div>${escapeHtml(b.detail)}</div>
              <div style="margin-top:4px;opacity:.85">例：${b.examples.map(escapeHtml).join(' ｜ ')}</div>
            </div>`
        )
        .join('');
      box.innerHTML = rulesHtml + baodiHtml;
    } else {
      const confRows = DATA.confusables
        .map(
          (c) => `
            <tr>
              <td><strong>${escapeHtml(c.a)}</strong><small>${escapeHtml(c.a_sub)}</small></td>
              <td><strong>${escapeHtml(c.b)}</strong><small>${escapeHtml(c.b_sub)}</small></td>
            </tr>`
        )
        .join('');
      const headRows = DATA.headings
        .map(
          (h) => `
            <tr>
              <td><strong>${escapeHtml(h.num)}</strong></td>
              <td><strong>${escapeHtml(h.read)}</strong></td>
              <td>${escapeHtml(h.example)}</td>
            </tr>`
        )
        .join('');
      box.innerHTML = `
        <div class="setting-title">易混词组红黑榜</div>
        <table class="conf-table">
          <thead><tr><th>易混词 A</th><th>易混词 B</th></tr></thead>
          <tbody>${confRows}</tbody>
        </table>
        <div class="setting-title">航向数字逐位读法</div>
        <table class="conf-table">
          <thead><tr><th>航向</th><th>标准逐位读法</th><th>原题</th></tr></thead>
          <tbody>${headRows}</tbody>
        </table>`;
    }
  }

  function renderListModal() {
    const curQ = getCurrentQuestion();
    const listEl = document.getElementById('questionList');
    document.getElementById('listModalSub').textContent = `当前范围共 ${queue.length} 题，轻点跳题`;

    const seen = new Set();
    const uniqueEntries = [];
    queue.forEach((entry, idx) => {
      if (!seen.has(entry.id)) {
        seen.add(entry.id);
        uniqueEntries.push({ id: entry.id, idx });
      }
    });

    listEl.innerHTML = uniqueEntries
      .map(({ id, idx }) => {
        const q = QUESTION_BY_ID[id];
        const isCur = curQ && curQ.id === id;
        const isWrong = Boolean(state.wrongPool[id]);
        const isOk = Boolean(state.mastered[id]);
        const tag = isWrong
          ? '<span class="ql-tag wrong">错题</span>'
          : isOk
            ? '<span class="ql-tag ok">已秒杀</span>'
            : '';
        return `
          <button type="button" class="q-list-item ${isCur ? 'current' : ''}" data-idx="${idx}">
            <span class="ql-id">${escapeHtml(q.id)}</span>
            <div class="ql-mid">
              <div class="ql-q">${escapeHtml(q.category)} · ${escapeHtml(q.question)}</div>
              <div class="ql-sub">${escapeHtml(q.xiexiu)}</div>
            </div>
            ${tag}
          </button>`;
      })
      .join('');

    listEl.querySelectorAll('.q-list-item').forEach((btn) => {
      btn.onclick = () => {
        stopAudio(false);
        cursor = Number(btn.dataset.idx);
        revealStage = 0;
        persistCurrentPosition();
        closeModal('listModal');
        renderCard();
        renderDock();
        if (state.autoPlayOnNext) playSequence('full');
      };
    });
  }

  // ==================== 弹窗与灯箱 ====================

  function openModal(id) {
    const m = document.getElementById(id);
    if (!m) return;
    m.classList.add('open');
    m.setAttribute('aria-hidden', 'false');
  }

  function closeModal(id) {
    const m = document.getElementById(id);
    if (!m) return;
    m.classList.remove('open');
    m.setAttribute('aria-hidden', 'true');
    if (id === 'voiceModal') {
      try { sampleAudio.pause(); } catch (_) {}
    }
  }

  function openLightbox(src) {
    const lb = document.getElementById('imgLightbox');
    document.getElementById('lightboxImg').src = src;
    lb.classList.add('open');
    lb.setAttribute('aria-hidden', 'false');
  }

  document.getElementById('imgLightbox').onclick = () => {
    const lb = document.getElementById('imgLightbox');
    lb.classList.remove('open');
    lb.setAttribute('aria-hidden', 'true');
  };

  document.querySelectorAll('.modal-close').forEach((btn) => {
    btn.onclick = () => closeModal(btn.dataset.close);
  });

  document.querySelectorAll('.modal-mask').forEach((mask) => {
    mask.addEventListener('click', (e) => {
      if (e.target === mask) closeModal(mask.id);
    });
  });

  function initIosBannerAndPwa() {
    const ua = navigator.userAgent || '';
    const isIos = /iPhone|iPad|iPod/i.test(ua);
    const isStandalone = window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
    const banner = document.getElementById('iosInstallBanner');
    if (isIos && !isStandalone && !state.iosTipDismissed && banner) {
      banner.classList.remove('hidden');
    }
    const closeBtn = document.getElementById('btnCloseIosTip');
    if (closeBtn) {
      closeBtn.onclick = () => {
        state.iosTipDismissed = true;
        saveState();
        banner.classList.add('hidden');
      };
    }
    if (IS_HTTP && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  // ==================== 事件绑定 ====================

  document.querySelectorAll('#moduleTabs .seg-tab').forEach((btn) => {
    btn.onclick = () => {
      state.module = btn.dataset.module;
      saveState();
      rebuildQueue(true);
    };
  });

  document.querySelectorAll('.spd-btn').forEach((btn) => {
    btn.onclick = () => {
      state.speed = Number(btn.dataset.speed);
      saveState();
      applyPlaybackRate(mainAudio);
      syncControlBar();
      showToast(`${state.speed.toFixed(1)}x 倍速`);
    };
  });

  document.getElementById('btnOrder').onclick = () => {
    state.shuffle = !state.shuffle;
    saveState();
    rebuildQueue(false);
    showToast(state.shuffle ? '已切到随机出题' : '已切到顺序出题');
  };

  document.getElementById('btnAutoplay').onclick = () => {
    if (!queue.length) {
      showToast('当前范围暂无题目');
      return;
    }
    if (autoplayLoop) {
      stopAudio(false);
      showToast('已停止连播');
    } else {
      autoplayLoop = true;
      revealStage = 0;
      syncControlBar();
      renderCard();
      renderDock();
      showToast('开启磨耳朵连播（含 3 秒抢答）');
      playSequence('full', true);
    }
  };

  document.getElementById('btnOpenVoice').onclick = () => {
    renderVoiceModal();
    openModal('voiceModal');
  };

  document.getElementById('btnOpenPlaylists').onclick = () => {
    renderPlaylistsModal();
    openModal('playlistModal');
  };

  document.getElementById('btnOpenGuide').onclick = () => {
    renderGuideModal();
    openModal('guideModal');
  };

  document.getElementById('btnList').onclick = () => {
    renderListModal();
    openModal('listModal');
  };

  document.getElementById('btnCacheOffline').onclick = () => cacheActiveVoiceOffline();

  document.querySelectorAll('#guideTabs .g-tab').forEach((btn) => {
    btn.onclick = () => {
      activeGuideTab = btn.dataset.gtab;
      renderGuideModal();
    };
  });

  document.getElementById('chkAutoPlayOnNext').onchange = (e) => {
    state.autoPlayOnNext = Boolean(e.target.checked);
    saveState();
  };

  document.getElementById('chkShowTrans').onchange = (e) => {
    state.showTrans = Boolean(e.target.checked);
    saveState();
    renderCard();
  };

  document.getElementById('btnOpenAiFromSettings').onclick = () => {
    closeModal('voiceModal');
    renderAiSyncModal();
    openModal('aiSyncModal');
  };

  document.getElementById('btnCopyAiReport').onclick = async () => {
    const md = buildAiReportMarkdown();
    const ok = await copyTextSafe(md);
    showToast(ok ? '已复制 AI 补查包，发给电脑 AI 即可开练' : '复制受限，请展开下方预览手动全选复制');
  };

  document.getElementById('btnShareAiReport').onclick = async () => {
    const md = buildAiReportMarkdown();
    const day = new Date().toISOString().slice(0, 10);
    if (navigator.share) {
      try {
        await navigator.share({
          title: `值班水手英语错题AI补查包_${day}`,
          text: md,
        });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `值班水手错题AI补查_${day}.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    showToast('已下载 Markdown 补查报告');
  };

  document.getElementById('btnCopySyncLink').onclick = async () => {
    const base = `${location.origin}${location.pathname}`;
    const url = `${base}#sync=${encodeSyncCode()}`;
    const ok = await copyTextSafe(url);
    showToast(ok ? '已复制同步链接，发到电脑浏览器打开即可同步' : '复制失败，请重试');
  };

  document.getElementById('btnCopySyncCode').onclick = async () => {
    const ok = await copyTextSafe(encodeSyncCode());
    showToast(ok ? '已复制短同步码' : '复制失败，请重试');
  };

  document.getElementById('btnApplySyncCode').onclick = () => {
    const input = document.getElementById('inputSyncCode');
    const decoded = decodeSyncCode(input.value);
    if (!decoded) {
      showToast('未识别到有效的 SBL1 同步码');
      return;
    }
    applyDecodedSync(decoded, false);
    input.value = '';
    renderAiSyncModal();
    showToast('同步码导入成功！');
  };

  document.getElementById('btnGistPush').onclick = () => gistSync('push');
  document.getElementById('btnGistPull').onclick = () => gistSync('pull');

  document.getElementById('btnExport').onclick = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `值班水手盲听进度_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    showToast('已导出进度');
  };

  document.getElementById('btnImport').onclick = () => document.getElementById('importFile').click();

  document.getElementById('importFile').onchange = (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}'));
        if (typeof parsed !== 'object' || !parsed) throw new Error('bad');
        localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed));
        state = loadState();
        clearStitchedCache();
        renderVoiceModal();
        rebuildQueue(true);
        showToast('进度导入成功');
      } catch (_) {
        showToast('进度文件格式有误');
      }
      e.target.value = '';
    };
    reader.readAsText(file, 'utf-8');
  };

  document.getElementById('btnReset').onclick = () => {
    if (!confirm('确定清空全部“已秒杀”与“错题池”记录吗？（音色设置会保留）')) return;
    state.mastered = {};
    state.wrongPool = {};
    state.lastIdByMod = {};
    saveState();
    rebuildQueue(false);
    showToast('已重置进度');
  };

  document.addEventListener('keydown', (e) => {
    if (document.querySelector('.modal-mask.open') || e.target.tagName === 'SELECT' || e.target.tagName === 'INPUT') {
      return;
    }
    if (e.code === 'Space') {
      e.preventDefault();
      if (isPlaying) stopAudio(false);
      else playSequence('full');
    } else if (e.key === 'q' || e.key === 'Q') {
      playSequence('q');
    } else if (e.key === 'Enter' || e.key === 'f' || e.key === 'F') {
      e.preventDefault();
      advanceReveal();
    } else if (e.key === '1' && revealStage === 2) {
      markWrong();
    } else if (e.key === '2' && revealStage === 2) {
      markMastered();
    } else if (e.key === 'ArrowLeft') {
      stepCard(-1, true);
    } else if (e.key === 'ArrowRight') {
      stepCard(1, true);
    }
  });

  initIosBannerAndPwa();
  rebuildQueue(true);
  checkUrlSyncOnLoad();
})();
