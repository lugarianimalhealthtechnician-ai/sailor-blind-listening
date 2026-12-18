/* 值班水手英语盲听速通 PWA Service Worker V1.0
 * - 壳资源 + 12 张高清图：联网优先，断网秒回退离线缓存
 * - 音频资源（含 iOS Safari 必需的 HTTP Range 206 支持）：离线缓存优先，零流量秒播
 */
const SHELL_CACHE = 'sailor-blind-shell-v1.3.0';
const MEDIA_CACHE = 'sailor-blind-media-v1';

const CORE_ASSETS = [
  './',
  './index.html',
  './style.css?v=1.3.0',
  './app.js?v=1.3.0',
  './data.js?v=1.3.0',
  './manifest.webmanifest',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './images/P01_putting_on_lifejacket.jpg',
  './images/P02_sounding_fire_alarm.jpg',
  './images/P03_lowering_rescue_boat.jpg',
  './images/P04_checking_life_rafts.jpg',
  './images/P05_fire_fighting_drill.jpg',
  './images/P06_boarding_lifeboat.jpg',
  './images/P07_vessel_on_fire.jpg',
  './images/P08_hatch_cover.jpg',
  './images/P09_muster_station.jpg',
  './images/P10_boat_drill.jpg',
  './images/P11_lowering_lifeboat.jpg',
  './images/P12_man_overboard.jpg',
  './audio/samples/ryan.mp3',
  './audio/samples/guy.mp3',
  './audio/samples/liam.mp3',
  './audio/samples/jenny.mp3',
  './audio/samples/sonia.mp3',
  './audio/cues/question_ryan.mp3',
  './audio/cues/question_guy.mp3',
  './audio/cues/question_liam.mp3',
  './audio/cues/question_jenny.mp3',
  './audio/cues/question_sonia.mp3',
];

function isAudioPath(pathname) {
  return pathname.includes('/audio/');
}

function buildRangeResponse(fullResponse, rangeHeader) {
  return fullResponse.arrayBuffer().then((buf) => {
    const total = buf.byteLength;
    const match = /bytes=(\d*)-(\d*)/i.exec(rangeHeader || '');
    if (!match) {
      return new Response(buf, {
        status: 200,
        headers: {
          'Content-Type': fullResponse.headers.get('Content-Type') || 'audio/mpeg',
          'Content-Length': String(total),
          'Accept-Ranges': 'bytes',
        },
      });
    }
    let start = match[1] ? parseInt(match[1], 10) : 0;
    let end = match[2] ? parseInt(match[2], 10) : total - 1;
    if (Number.isNaN(start) || start < 0) start = 0;
    if (Number.isNaN(end) || end >= total) end = total - 1;
    if (start > end || start >= total) {
      return new Response(null, {
        status: 416,
        headers: { 'Content-Range': `bytes */${total}` },
      });
    }
    const sliced = buf.slice(start, end + 1);
    return new Response(sliced, {
      status: 206,
      statusText: 'Partial Content',
      headers: {
        'Content-Type': fullResponse.headers.get('Content-Type') || 'audio/mpeg',
        'Content-Range': `bytes ${start}-${end}/${total}`,
        'Content-Length': String(sliced.byteLength),
        'Accept-Ranges': 'bytes',
      },
    });
  });
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(CORE_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== SHELL_CACHE && k !== MEDIA_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // 1. 音频文件：Cache-First + 完整支持 iOS Safari Range 206
  if (isAudioPath(url.pathname)) {
    const rangeHeader = req.headers.get('range');
    const cleanReq = new Request(url.href, { method: 'GET' });
    event.respondWith(
      caches.open(MEDIA_CACHE).then((cache) =>
        cache.match(cleanReq).then((cached) => {
          if (cached) {
            return rangeHeader ? buildRangeResponse(cached, rangeHeader) : cached;
          }
          // 首次请求音频：拉取完整 200 并缓存（避免只缓存 206 片段导致离线播放截断）
          return fetch(cleanReq)
            .then((resp) => {
              if (resp && resp.status === 200) {
                cache.put(cleanReq, resp.clone()).catch(() => {});
                return rangeHeader ? buildRangeResponse(resp, rangeHeader) : resp;
              }
              return resp;
            })
            .catch(() => fetch(req));
        })
      )
    );
    return;
  }

  // 2. 网页壳、题库与高清图：Network-First（联网即时同步更新，断网回退离线缓存）
  event.respondWith(
    fetch(req)
      .then((resp) => {
        if (resp && resp.status === 200) {
          const copy = resp.clone();
          caches.open(SHELL_CACHE).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return resp;
      })
      .catch(() =>
        caches.open(SHELL_CACHE).then((cache) =>
          cache.match(req).then((cached) => {
            if (cached) return cached;
            if (req.mode === 'navigate') return cache.match('./index.html');
            return undefined;
          })
        )
      )
  );
});
