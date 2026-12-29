// 讀 config.json，抓影片資料，寫入 videos.json。需要 Node 20 以上，不用安裝套件。
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { listVideos } from './tiktok-api.mjs';

const read = async f => JSON.parse(await readFile(f, 'utf8'));
const cfg = await read('config.json');
const old = await read('videos.json').catch(() => ({ videos: [] }));
const known = new Map(old.videos.map(v => [v.id, v]));
let failed = 0;

const get = async (url, retries = 2) => {
  const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (r.status === 429 && retries > 0) { // 對方要求放慢：照它說的時間等，最多 2 分鐘
    const wait = Math.min(Number(r.headers.get('retry-after')) || 45, 120);
    console.log(`被限流，${wait} 秒後重試`);
    await new Promise(ok => setTimeout(ok, wait * 1000));
    return get(url, retries - 1);
  }
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r;
};
const attempt = async (name, fn) => {
  try { await fn(); } catch (e) { failed++; console.error(`::warning::${name} 失敗：${e.message}`); }
};
const plain = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

// YouTube：公開 RSS 只有最新 15 支，舊影片靠 videos.json 累積保留。
for (const id of cfg.youtubeChannelIds ?? []) await attempt(`YouTube ${id}`, async () => {
  const xml = await (await get(`https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(id)}`)).text();
  for (const [, e] of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const pick = re => plain(e.match(re)?.[1] ?? '');
    const videoId = pick(/<yt:videoId>([\w-]+)</);
    if (!videoId) continue;
    const url = pick(/<link rel="alternate" href="([^"]+)"/);
    known.set(`yt-${videoId}`, {
      id: `yt-${videoId}`, videoId, platform: 'youtube', kind: url.includes('/shorts/') ? 'short' : 'long',
      title: pick(/<title>([\s\S]*?)<\/title>/), channel: pick(/<name>([\s\S]*?)<\/name>/),
      date: pick(/<published>([^<]+)</), url: url || `https://www.youtube.com/watch?v=${videoId}`,
      thumb: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    });
  }
});

// 從 TikTok 的長說明取出適合當標題的一句
const headline = desc => {
  const s = (desc.includes('▌') ? desc.split('▌')[1] : desc).split(/🎬|▸|https?:|#|\n/)[0].trim();
  if (!s) return 'TikTok 影片';
  if (s.length <= 60) return s;
  const cut = s.slice(0, 60).match(/^.*[。！？]/)?.[0];
  return cut || s.slice(0, 58) + '…';
};
const saveCover = async (videoId, url) => {
  await mkdir('thumbs', { recursive: true });
  const r = await get(url);
  const ext = { 'image/png': 'png', 'image/webp': 'webp' }[r.headers.get('content-type')] ?? 'jpg';
  const f = `thumbs/tt-${videoId}.${ext}`;
  await writeFile(f, Buffer.from(await r.arrayBuffer())); // 封面網址會過期，所以存成檔案
  return f;
};
const addTikTok = (videoId, user, title, channel) => known.set(`tt-${videoId}`, {
  id: `tt-${videoId}`, videoId, platform: 'tiktok', kind: 'short', title, channel,
  // 影片編號裡的時間是上傳時間，排程影片會差很多天，所以用第一次看到的時間當上架時間
  date: new Date().toISOString(), url: `https://www.tiktok.com/@${user}/video/${videoId}`, thumb: '',
});

// RSS（tiktok-rss 儲存庫每小時產生的 TikTok 帳號 feed）：上架時間準確，封面網址幾天就過期，所以一樣存檔。
const covered = new Set(); // RSS 已經讀到的帳號，不用再打擾 TikTok
for (const feed of cfg.rssFeeds ?? []) await attempt(`RSS ${feed}`, async () => {
  const xml = await (await get(feed)).text();
  const text = (part, tag) => {
    const raw = part.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`))?.[1] ?? '';
    const cdata = raw.match(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/)?.[1];
    return (cdata ?? plain(raw)).trim();
  };
  const feedName = text(xml, 'title').replace(/\s*(\(@[\w.]+\).*|\| TikTok)$/, '');
  const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(m => m[1]);
  if (!items.length) throw new Error('裡面沒有影片');
  for (const item of items) {
    const [, user, videoId] = text(item, 'link').match(/^https:\/\/www\.tiktok\.com\/@([\w.]+)\/video\/(\d+)/) ?? [];
    const date = new Date(text(item, 'pubDate'));
    if (!videoId || isNaN(date)) continue;
    covered.add(user);
    const cover = plain(item.match(/<media:content[^>]*\surl="([^"]+)"/)?.[1] ?? '');
    if (!cfg.includePhotos && cover.includes('photomode')) continue; // 圖文貼文
    const id = `tt-${videoId}`, before = known.get(id);
    if (!before && cfg.days && Date.now() - date > cfg.days * 864e5) continue;
    addTikTok(videoId, user, headline(text(item, 'title')), cfg.channelNames?.[user] ?? feedName);
    const k = Object.assign(known.get(id), { date: date.toISOString(), thumb: before?.thumb ?? '' });
    if (!k.thumb && cover) await attempt(`封面 ${videoId}`, async () => { k.thumb = await saveCover(videoId, cover); });
  }
});

// TikTok 官方 API：有授權就用它，上架時間也以它為準。只適用第一個帳號。
const owner = cfg.tiktokAccounts?.[0];
let official = false;
try {
  const list = owner ? await listVideos() : null;
  for (const v of list ?? []) {
    if (!cfg.includePhotos && !v.duration) continue; // 圖文貼文沒有長度
    const id = `tt-${v.id}`, date = new Date(v.create_time * 1000);
    const before = known.get(id);
    const recent = !cfg.days || Date.now() - date < cfg.days * 864e5;
    if (!before && !recent) continue;
    addTikTok(v.id, owner, headline(v.video_description || v.title || ''), before?.channel ?? cfg.title);
    const k = Object.assign(known.get(id), { date: date.toISOString(), thumb: before?.thumb ?? '' });
    if (!k.thumb && recent && v.cover_image_url) await attempt(`封面 ${v.id}`, async () => { k.thumb = await saveCover(v.id, v.cover_image_url); });
  }
  official = !!list;
  if (official) console.log(`TikTok 官方 API：讀到 ${list.length} 則`);
} catch (e) {
  if (process.env.TIKTOK_CODE) { console.error(`::error::授權沒有完成：${e.message}`); process.exit(1); }
  console.error(`::warning::TikTok 官方 API 失敗，改用公開嵌入頁：${e.message}`);
}

// TikTok 帳號（備援）：公開的嵌入頁會列出最新 10 支，由新到舊。
for (const user of (cfg.tiktokAccounts ?? []).filter(u => !covered.has(u) && !(official && u === owner))) await attempt(`TikTok @${user}`, async () => {
  const path = `/embed/@${user}`;
  const html = await (await get(`https://www.tiktok.com${path}`)).text();
  const json = html.match(/<script id="__FRONTITY_CONNECT_STATE__"[^>]*>([\s\S]*?)<\/script>/)?.[1];
  const page = json && JSON.parse(json).source?.data?.[path];
  if (!page?.videoList?.length) throw new Error('嵌入頁沒有影片清單');
  // 圖文貼文沒有播放網址；如果全部都沒有，就代表這個判斷失效，不過濾
  let list = page.videoList;
  if (!cfg.includePhotos && list.some(v => v.playAddr)) list = list.filter(v => v.playAddr);
  // 只有排在第一支已知影片前面的才是新片，後面的都是舊片
  const first = list.findIndex(v => known.has(`tt-${v.id}`));
  for (const v of first < 0 ? list : list.slice(0, first)) addTikTok(v.id, user, headline(v.desc ?? ''), page.userInfo?.nickname ?? user);
  for (const v of list) {
    const k = known.get(`tt-${v.id}`);
    if (k && !k.thumb && v.coverUrl) await attempt(`封面 ${v.id}`, async () => { k.thumb = await saveCover(v.id, v.coverUrl); });
  }
});

// 手動補的 TikTok 影片網址
for (const url of cfg.tiktokVideoUrls ?? []) await attempt(`TikTok ${url}`, async () => {
  const [, user, videoId] = url.match(/@([\w.]+)\/video\/(\d+)/) ?? [];
  if (!videoId) throw new Error('網址要像 https://www.tiktok.com/@帳號/video/數字');
  if (known.has(`tt-${videoId}`)) return;
  const d = await (await get(`https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`)).json();
  addTikTok(videoId, user, headline(d.title ?? ''), d.author_name ?? user);
  if (d.thumbnail_url) known.get(`tt-${videoId}`).thumb = await saveCover(videoId, d.thumbnail_url);
});

if (!known.size) { console.log('沒有抓到影片，保留原本的 videos.json'); process.exit(failed ? 1 : 0); }
const videos = [...known.values()].map(v => ({ ...v, pinned: (cfg.pinned ?? []).includes(v.videoId) }))
  .sort((a, b) => new Date(b.date) - new Date(a.date));
await writeFile('videos.json', JSON.stringify({ title: cfg.title, days: cfg.days, updated: failed && old.updated ? old.updated : new Date().toISOString(), videos }, null, 1));
console.log(`完成：${videos.length} 支影片，${failed} 個來源失敗`);
