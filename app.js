(function () {
  'use strict';

  const DATA = window.SAILOR_DATA;
  if (!DATA || !Array.isArray(DATA.questions)) {
    document.getElementById('cardStage').innerHTML =
      '<div class="empty-state"><h3>题库尚未加载</h3><p>请先运行 scripts/build_assets.py 生成音频与 data.js。</p></div>';
    return;
  }

  const STORAGE_KEY = 'sailorBlindListening_v1';
  const MEDIA_CACHE_NAME = 'sailor-blind-media-v1';
  const QUESTION_BY_ID = Object.fromEntries(DATA.questions.map((q) => [q.id, q]));
  const VOICE_BY_SLUG = Object.fromEntries(DATA.voices.map((v) => [v.slug, v]));
  const IS_HTTP = location.protocol === 'http:' || location.protocol === 'https:';

  // 20ms 静音 WAV（用于 iOS Safari 首次点击同步解锁 <audio> 播放权限）
  const SILENT_WAV_URI =
    'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

  const SUB_FILTERS = {
    must: [
      { key: 'all', label: '全部必过' },
      { key: '必过·瞭望舵令航向', label: '瞭望舵令航向' },
      { key: '必过·锚泊靠离泊应急', label: '锚泊应急' },
      { key: '必过·职位寻人登轮', label: '职位寻人' },
      { key: '必过·来访官员', label: '来访官员' },
    ],
    extra: [
      { key: 'all', label: '全部拓展' },
      { key: '拓展·锚链起锚系解缆', label: '锚链起锚系解缆' },
      { key: '拓展·船名日期问路日常', label: '船名问路日常' },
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

  // 运行态
  let queue = [];
  let cursor = 0;
  let revealStage = 0;      // 0=盲听隐藏, 1=显示触发词+邪修口诀, 2=展开完整对话+答案
  let autoplayLoop = false; // 网页自动连播模式
  let activeGuideTab = 'rules';

  // 音频控制
  const mainAudio = document.getElementById('mainAudio');
  const sampleAudio = document.getElementById('sampleAudio');
  let audioCtx = null;
  let audioUnlocked = false;
  let playToken = 0;
  let playTimer = null;
  let countdownInterval = null;
  let isPlaying = false;
  let activeSpeaker = null; // 's1' | 's2' | 'q' | 'a' | null

  // iOS Safari 无缝单轨合成 WAV 缓存（解决移动端切音断顿与 setTimeout 被挂起）
  const decodedCache = new Map();  // url -> Float32Array (24kHz mono)
  const stitchedCache = new Map(); // cacheKey -> { url, timeline, totalSec }
  const STITCH_SR = 24000;

  // DOM 缓存
  const elProgFill = document.getElementById('progFill');
  const elProgMastered = document.getElementById('progMastered');
  const elProgWrong = document.getElementById('progWrong');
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
    toastTimer = setTimeout(() => elToast.classList.remove('show'), 2200);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function highlightTrigger(questionText, trigger) {
    const safeQ = escapeHtml(questionText);
    if (!trigger) return safeQ;
    const parts = trigger
      .split('/')
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);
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
      const words = trigger
        .split(/[\s/]+/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 2);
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

  function applyPlaybackRate(audioEl) {
    audioEl.playbackRate = state.speed;
    if ('preservesPitch' in audioEl) audioEl.preservesPitch = true;
    if ('webkitPreservesPitch' in audioEl) audioEl.webkitPreservesPitch = true;
  }

  mainAudio.addEventListener('loadedmetadata', () => applyPlaybackRate(mainAudio));
  mainAudio.addEventListener('play', () => applyPlaybackRate(mainAudio));

  // iOS Safari 首次手势同步解锁 AudioContext 与 <audio>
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

  // 将任意采样率 AudioBuffer 重采样到 24kHz 单声道 Float32Array
  function resampleToMono(audioBuffer, targetSr) {
    const ch0 = audioBuffer.getChannelData(0);
    if (audioBuffer.sampleRate === targetSr) {
      return new Float32Array(ch0);
    }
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
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, 1, true); // mono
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

  // 把一道题的 S1→停顿→S2→停顿→Q（或连播模式下的 +3秒静音+提示音+标准答案）拼成一条单轨 WAV Blob
  async function getStitchedTrack(q, includeLoopAnswer) {
    if (!IS_HTTP || !(window.AudioContext || window.webkitAudioContext)) return null;
    const key = stitchKey(q, includeLoopAnswer);
    if (stitchedCache.has(key)) return stitchedCache.get(key);

    const segDefs = [];
    if (q.clips.s1) segDefs.push({ role: 's1', url: clipUrl(state.voices.s1, q.clips.s1), gapAfter: 0.45 });
    if (q.clips.s2) segDefs.push({ role: 's2', url: clipUrl(state.voices.s2, q.clips.s2), gapAfter: 0.75 });
    if (q.clips.q) segDefs.push({ role: 'q', url: clipUrl(state.voices.q, q.clips.q), gapAfter: 0 });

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

  // 后台静默预热当前题与下一题的合并音轨，确保点击「播放全题」0 毫秒同步响起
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
      if (nextQ) {
        getStitchedTrack(nextQ, autoplayLoop).catch(() => {});
      }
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
        mainBtn.innerHTML = '⏹ 停止播放';
      } else {
        mainBtn.innerHTML = hasDlg ? '▶ 播放全题（S1→S2→Q）' : '▶ 播放考官提问 Q';
      }
    }
    document.querySelectorAll('.spk-pill').forEach((pill) => {
      const role = pill.dataset.role;
      pill.classList.toggle('speaking', isPlaying && activeSpeaker === role);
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

    // 若非单句直播且尚未有现成合并缓存，同步用静音 WAV 解锁 iOS <audio> 上下文
    if (mode === 'full' && !cachedStitch) {
      unlockIosAudioSync();
    } else {
      ensureAudioContext();
    }

    try {
      // 优先走单轨无缝合并 WAV（iOS Safari 100% 不断音、支持息屏与毫秒级角色高亮）
      if (mode === 'full' && IS_HTTP && (window.AudioContext || window.webkitAudioContext)) {
        let track = cachedStitch;
        if (!track) {
          track = await getStitchedTrack(q, isLoopMode);
        }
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

      // 单句重播（s1 / s2 / q / a）或本地 file:// 降级顺序播放
      const steps = [];
      if (mode === 'full') {
        if (q.clips.s1) steps.push({ role: 's1', url: clipUrl(state.voices.s1, q.clips.s1), pauseAfter: 450 });
        if (q.clips.s2) steps.push({ role: 's2', url: clipUrl(state.voices.s2, q.clips.s2), pauseAfter: 750 });
        if (q.clips.q) steps.push({ role: 'q', url: clipUrl(state.voices.q, q.clips.q), pauseAfter: 0 });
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
    if (sub && sub !== 'all') {
      list = list.filter((q) => q.section === sub);
    }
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
      showToast(`❌ ${q.id} 已加入错题池，2 题后插队重考`);
    } else {
      showToast(`❌ ${q.id} 已加入错题池`);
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
      showToast(`✓ ${q.id} 已移出错题池！`);
      renderAll();
      if (queue.length > 0 && state.autoPlayOnNext) {
        playSequence('full');
      }
      return;
    }

    showToast(wasWrong ? `✓ ${q.id} 错题清零！` : `✓ ${q.id} 秒杀！`);
    renderHeaderAndTabs();
    stepCard(1, true);
  }

  // ==================== 渲染函数 ====================

  function renderHeaderAndTabs() {
    const total = DATA.questions.length;
    const masteredCnt = DATA.questions.filter((q) => state.mastered[q.id]).length;
    const wrongCnt = Object.keys(state.wrongPool).filter((id) => QUESTION_BY_ID[id]).length;

    elProgFill.style.width = `${Math.round((masteredCnt / total) * 100)}%`;
    elProgMastered.textContent = `已秒杀 ${masteredCnt}/${total}`;
    elProgWrong.textContent = `错题 ${wrongCnt}`;

    const s1v = VOICE_BY_SLUG[state.voices.s1];
    const s2v = VOICE_BY_SLUG[state.voices.s2];
    const qv = VOICE_BY_SLUG[state.voices.q];
    elHeaderVoiceTag.textContent = `${s1v.name}/${s2v.name}/${qv.name}`;

    document.getElementById('cntMust').textContent = DATA.meta.counts.must;
    document.getElementById('cntExtra').textContent = DATA.meta.counts.extra;
    document.getElementById('cntPicture').textContent = DATA.meta.counts.picture;
    document.getElementById('cntWrong').textContent = wrongCnt;

    document.querySelectorAll('#moduleTabs .mod-tab').forEach((btn) => {
      const mod = btn.dataset.module;
      btn.classList.toggle('active', mod === state.module);
      if (mod === 'wrong') {
        btn.classList.toggle('has-items', wrongCnt > 0);
      }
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
    orderBtn.textContent = state.shuffle ? '🔀 随机' : '顺序';
    orderBtn.classList.toggle('on', state.shuffle);

    const loopBtn = document.getElementById('btnAutoplay');
    loopBtn.textContent = autoplayLoop ? '⏸ 停止连播' : '🔁 连播';
    loopBtn.classList.toggle('on', autoplayLoop);
  }

  function renderCard() {
    const entry = getCurrentEntry();
    const q = entry ? QUESTION_BY_ID[entry.id] : null;

    if (!q) {
      if (state.module === 'wrong') {
        elCardStage.innerHTML = `
          <div class="empty-state">
            <div class="em-icon">🎉</div>
            <h3>错题池已清空！</h3>
            <p>目前没有标记“不会”的题目。去「必过题」盲听刷一轮，遇到卡壳超过 2 秒的直接丢进错题池死磕。</p>
            <button type="button" class="empty-cta" id="btnGoMust">去刷必过题（57题）</button>
          </div>`;
        document.getElementById('btnGoMust').onclick = () => {
          state.module = 'must';
          saveState();
          rebuildQueue(true);
        };
      } else {
        elCardStage.innerHTML = '<div class="empty-state"><h3>当前筛选暂无题目</h3></div>';
      }
      return;
    }

    const hasDlg = Boolean(q.clips.s1 || q.clips.s2);
    const s1v = VOICE_BY_SLUG[state.voices.s1];
    const s2v = VOICE_BY_SLUG[state.voices.s2];
    const qv = VOICE_BY_SLUG[state.voices.q];
    const isMastered = Boolean(state.mastered[q.id]);
    const wrongInfo = state.wrongPool[q.id];

    let imgHtml = '';
    if (q.image) {
      imgHtml = `
        <div class="pic-box">
          <img src="./${escapeHtml(q.image)}" alt="${escapeHtml(q.category)}" id="cardImg" loading="eager">
          <span class="pic-zoom-tag">🔍 点图放大</span>
        </div>`;
    }

    const speakerTrackHtml = hasDlg
      ? `
        <div class="speaker-track">
          <span class="spk-pill" data-role="s1"><i class="dot"></i>S1 · ${escapeHtml(s1v.name)}</span>
          <span class="spk-arrow">→</span>
          <span class="spk-pill" data-role="s2"><i class="dot"></i>S2 · ${escapeHtml(s2v.name)}</span>
          <span class="spk-arrow">→</span>
          <span class="spk-pill is-q" data-role="q"><i class="dot"></i>考官Q · ${escapeHtml(qv.name)}</span>
        </div>`
      : `
        <div class="speaker-track">
          <span class="spk-pill"><i class="dot"></i>🖼️ 看图辨识</span>
          <span class="spk-arrow">→</span>
          <span class="spk-pill is-q" data-role="q"><i class="dot"></i>考官Q · ${escapeHtml(qv.name)}</span>
        </div>`;

    const audioBtnsHtml = hasDlg
      ? `
        <div class="audio-btn-row">
          <button type="button" class="btn-play-main" id="btnPlayFull">▶ 播放全题（S1→S2→Q）</button>
          <button type="button" class="btn-play-q" id="btnPlayQ">🎯 只听问句 Q</button>
        </div>`
      : `
        <div class="audio-btn-row single">
          <button type="button" class="btn-play-main" id="btnPlayFull">▶ 播放考官提问 Q</button>
        </div>`;

    let revealHtml = '';
    if (revealStage === 0) {
      revealHtml = `
        <button type="button" class="blind-cover" id="btnCardFlip">
          <div class="big-icon">🎧</div>
          <div class="cover-title">盲听模式 · 英文已隐藏</div>
          <div class="cover-sub">听完问句 2 秒内抢答 · 轻点此处亮出「触发词 + 邪修口诀」</div>
        </button>`;
    } else {
      const baodiHtml = (q.baodi || [])
        .map((b) => `<span class="baodi-pill">✓ ${escapeHtml(b)}也满分</span>`)
        .join('');
      const hintBlock = `
        <div class="hint-card">
          <div class="hint-badges">
            <span class="rule-pill">⚡ 法则 ${escapeHtml(q.rule)}</span>
            <span class="trigger-pill">触发词：${escapeHtml(q.trigger)}</span>
            ${baodiHtml}
          </div>
          <div class="xiexiu-text">${escapeHtml(q.xiexiu)}</div>
        </div>`;

      if (revealStage === 1) {
        revealHtml = `
          ${hintBlock}
          <button type="button" class="tap-for-answer" id="btnCardFlip">
            👀 再点一下：展开完整对话、标准答案与避坑备注 ▾
          </button>`;
      } else {
        const lines = [];
        if (q.s1) {
          lines.push(`
            <div class="line-row">
              <span class="line-tag s1">S1</span>
              <div class="line-text">${escapeHtml(q.s1)}</div>
              <button type="button" class="line-mini-play" data-play="s1" title="单听 S1">🔊</button>
            </div>`);
        }
        if (q.s2) {
          lines.push(`
            <div class="line-row">
              <span class="line-tag s2">S2</span>
              <div class="line-text">${escapeHtml(q.s2)}</div>
              <button type="button" class="line-mini-play" data-play="s2" title="单听 S2">🔊</button>
            </div>`);
        }
        if (!q.s1 && !q.s2 && q.scene) {
          lines.push(`
            <div class="line-row">
              <span class="line-tag s2">场景</span>
              <div class="line-text">${escapeHtml(q.scene)}</div>
            </div>`);
        }
        lines.push(`
          <div class="line-row">
            <span class="line-tag q">Q</span>
            <div class="line-text q-line">${highlightTrigger(q.question, q.trigger)}</div>
            <button type="button" class="line-mini-play" data-play="q" title="单听问句 Q">🔊</button>
          </div>`);

        const suppNote = q.supplemented
          ? '<div class="supp-note">※ 原 PDF 未印对话原文，已按常见机考问法补全 S1/S2 音频对话。</div>'
          : '';

        const tipHtml = q.tip ? `<div class="tip-box">💡 ${escapeHtml(q.tip)}</div>` : '';

        revealHtml = `
          ${hintBlock}
          <div class="dialogue-box">
            ${lines.join('')}
            ${suppNote}
          </div>
          <div class="answer-box">
            <div class="answer-main">
              <div class="answer-en">${escapeHtml(q.answer)}</div>
              <div class="answer-cn">${escapeHtml(q.answer_cn)}</div>
            </div>
            <button type="button" class="btn-play-ans" id="btnPlayAns">🔊 听答案</button>
          </div>
          ${tipHtml}`;
      }
    }

    elCardStage.innerHTML = `
      <article class="quiz-card">
        <div class="card-meta">
          <span class="q-id">${escapeHtml(q.id)}</span>
          <span class="q-cat">${escapeHtml(q.category)}</span>
          ${q.module === 'must' ? '<span class="q-badge-must">零容错必过</span>' : ''}
          ${entry.requeued ? '<span class="q-badge-requeue">🔁 错题回炉</span>' : ''}
          ${wrongInfo && !entry.requeued ? `<span class="q-badge-requeue">错 ${wrongInfo.count} 次</span>` : ''}
          ${isMastered ? '<span class="q-status-dot ok">✓ 已秒杀</span>' : ''}
          <span class="q-index">${cursor + 1} / ${queue.length}</span>
        </div>
        ${imgHtml}
        <div class="audio-stage">
          ${speakerTrackHtml}
          ${audioBtnsHtml}
          <div class="countdown-box hidden" id="countdownBox">
            <div class="countdown-head">
              <span>⚡ 3 秒抢答时间（马上开口说答案！）</span>
              <span id="countdownNum">3.0s</span>
            </div>
            <div class="countdown-track"><div class="countdown-fill" id="countdownFill"></div></div>
          </div>
        </div>
        <div class="reveal-zone">${revealHtml}</div>
      </article>`;

    const btnPlayFull = document.getElementById('btnPlayFull');
    if (btnPlayFull) {
      btnPlayFull.onclick = () => {
        if (isPlaying && activeSpeaker !== 'a') {
          stopAudio(false);
        } else {
          playSequence('full');
        }
      };
    }
    const btnPlayQ = document.getElementById('btnPlayQ');
    if (btnPlayQ) btnPlayQ.onclick = () => playSequence('q');
    const btnPlayAns = document.getElementById('btnPlayAns');
    if (btnPlayAns) btnPlayAns.onclick = () => playSequence('a');
    const btnCardFlip = document.getElementById('btnCardFlip');
    if (btnCardFlip) btnCardFlip.onclick = () => advanceReveal();
    elCardStage.querySelectorAll('.line-mini-play').forEach((btn) => {
      btn.onclick = () => playSequence(btn.dataset.play);
    });
    const cardImg = document.getElementById('cardImg');
    if (cardImg) cardImg.onclick = () => openLightbox(`./${q.image}`);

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
            <button type="button" class="dock-btn flip-hint" id="dockFlip">⚡ 亮出触发词 + 邪修口诀</button>
            <button type="button" class="dock-btn nav-arrow" id="dockNext" aria-label="下一题">›</button>
          </div>
        </div>`;
      document.getElementById('dockFlip').onclick = advanceReveal;
    } else if (revealStage === 1) {
      elBottomDock.innerHTML = `
        <div class="dock-inner">
          <div class="dock-row single-nav">
            <button type="button" class="dock-btn nav-arrow" id="dockPrev" aria-label="上一题">‹</button>
            <button type="button" class="dock-btn flip-ans" id="dockFlip">👀 展开对话与标准答案</button>
            <button type="button" class="dock-btn nav-arrow" id="dockNext" aria-label="下一题">›</button>
          </div>
        </div>`;
      document.getElementById('dockFlip').onclick = advanceReveal;
    } else {
      elBottomDock.innerHTML = `
        <div class="dock-inner">
          <div class="dock-row triple">
            <button type="button" class="dock-btn nav-arrow" id="dockPrev" aria-label="上一题">‹</button>
            <button type="button" class="dock-btn mark-wrong" id="dockWrong">❌ 不会·回炉</button>
            <button type="button" class="dock-btn mark-ok" id="dockOk">✓ 秒杀·下一题</button>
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
        statusEl.textContent = `✓ 当前音色组合已全部离线缓存（${hit}/${urls.length} 条），飞行模式也能秒播！`;
        btn.textContent = '✓ 已离线就绪（点此重新校验）';
      } else {
        statusEl.textContent = `已缓存 ${hit}/${urls.length} 条语音。Wi-Fi 下点下方按钮存进手机，断网也能顺畅盲听。`;
        btn.textContent = `📥 缓存当前音色组合（剩余 ${urls.length - hit} 条）`;
      }
    } catch (_) {
      statusEl.textContent = 'Wi-Fi 下点击下方按钮缓存当前音色语音以支持离线使用。';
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

    // 6 路并发缓存，约 3~5 秒完成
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
    if (failed === 0) {
      showToast('✓ 离线语音缓存完成，断网也能刷！');
    } else {
      showToast(`缓存完成，${failed} 条待重试`);
    }
    refreshOfflineCacheStatus();
  }

  // ==================== 音色设置弹窗 ====================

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
        showToast(`已切换组合：${p.name}`);
      };
    });

    const roleDefs = [
      { key: 's1', title: 'S1 第一人', sub: '发令/提问者' },
      { key: 's2', title: 'S2 第二人', sub: '复诵/来访者' },
      { key: 'q', title: '考官 Q & A', sub: '提问与答案' },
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
            <button type="button" class="btn-audition" data-audition="${r.key}">🔊 试听</button>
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
        statusEl.textContent = `▶ 正在试听：${v.label}（${v.desc}）...`;
        sampleAudio.src = `./${v.sample}`;
        applyPlaybackRate(sampleAudio);
        sampleAudio.onended = () => {
          statusEl.textContent = `✓ 试听完成：${v.label} — "${DATA.meta.sampleText}"`;
        };
        sampleAudio.onerror = () => {
          statusEl.textContent = `⚠️ 试听样本加载失败：${v.sample}`;
        };
        sampleAudio.play().catch(() => {
          statusEl.textContent = `⚠️ 浏览器阻止了播放，请再点一次试听。`;
        });
      };
    });

    const dupWarn = document.getElementById('voiceDupWarn');
    dupWarn.classList.toggle('hidden', state.voices.s1 !== state.voices.s2);
    document.getElementById('chkAutoPlayOnNext').checked = state.autoPlayOnNext;
    refreshOfflineCacheStatus();
  }

  // ==================== 锁屏磨耳朵合集弹窗 ====================

  function renderPlaylistsModal() {
    const box = document.getElementById('playlistList');
    box.innerHTML = DATA.playlists
      .map(
        (pl) => `
          <div class="pl-card">
            <div class="pl-top">
              <div>
                <div class="pl-title">${escapeHtml(pl.title)}</div>
                <div class="pl-meta">${escapeHtml(pl.subtitle)} · ⏱ ${escapeHtml(pl.duration)} · ${pl.sizeMB} MB</div>
              </div>
              <a class="pl-dl" href="./${escapeHtml(pl.file)}" download="${escapeHtml(pl.downloadName || '')}">⬇ 存手机</a>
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

  // ==================== 邪修口诀速查弹窗 ====================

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
                <div class="rule-trig">问句触发：${escapeHtml(r.trigger)}</div>
                <div class="rule-rhyme">${escapeHtml(r.rhyme)}</div>
              </div>
            </div>`
        )
        .join('');
      const baodiHtml = DATA.baodi
        .map(
          (b) => `
            <div class="baodi-card">
              <b>🎯 满分保底技：${escapeHtml(b.name)}</b>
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
        <div class="setting-title">最易听混词组红黑榜（千万别答反）</div>
        <table class="conf-table">
          <thead><tr><th>易混词 A</th><th>易混词 B</th></tr></thead>
          <tbody>${confRows}</tbody>
        </table>
        <div class="setting-title">航向数字逐位读法（禁止读百位数）</div>
        <table class="conf-table">
          <thead><tr><th>航向</th><th>标准逐位读法</th><th>高频原题</th></tr></thead>
          <tbody>${headRows}</tbody>
        </table>`;
    }
  }

  // ==================== 题目列表弹窗 ====================

  function renderListModal() {
    const curQ = getCurrentQuestion();
    const listEl = document.getElementById('questionList');
    const subEl = document.getElementById('listModalSub');
    subEl.textContent = `当前范围共 ${queue.length} 题，点击直接跳题盲听`;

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
              <div class="ql-sub">⚡ ${escapeHtml(q.xiexiu)}</div>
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

  // ==================== 通用弹窗 & 灯箱 ====================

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

  // ==================== iOS Safari 桌面安装引导 & Service Worker ====================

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

  document.querySelectorAll('#moduleTabs .mod-tab').forEach((btn) => {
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
      showToast(`已切到 ${state.speed.toFixed(1)}x 倍速`);
    };
  });

  document.getElementById('btnOrder').onclick = () => {
    state.shuffle = !state.shuffle;
    saveState();
    rebuildQueue(false);
    showToast(state.shuffle ? '🔀 已切换为随机出题' : '已切换为顺序刷题');
  };

  document.getElementById('btnAutoplay').onclick = () => {
    if (!queue.length) {
      showToast('当前范围暂无题目');
      return;
    }
    if (autoplayLoop) {
      stopAudio(false);
      showToast('已停止自动连播');
    } else {
      autoplayLoop = true;
      revealStage = 0;
      syncControlBar();
      renderCard();
      renderDock();
      showToast('🔁 开启网页磨耳朵连播（含 3 秒抢答）');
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

  document.getElementById('btnCacheOffline').onclick = () => {
    cacheActiveVoiceOffline();
  };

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

  document.getElementById('btnExport').onclick = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    const day = new Date().toISOString().slice(0, 10);
    a.href = URL.createObjectURL(blob);
    a.download = `值班水手盲听进度_${day}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    showToast('已导出本地进度备份');
  };

  document.getElementById('btnImport').onclick = () => {
    document.getElementById('importFile').click();
  };

  document.getElementById('importFile').onchange = (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}'));
        if (typeof parsed !== 'object' || !parsed) throw new Error('格式无效');
        localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed));
        state = loadState();
        clearStitchedCache();
        renderVoiceModal();
        rebuildQueue(true);
        showToast('✓ 学习进度导入成功');
      } catch (_) {
        showToast('⚠️ 进度文件格式有误');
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
    showToast('已重置刷题进度');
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

  // 初始化启动
  initIosBannerAndPwa();
  rebuildQueue(true);
})();
