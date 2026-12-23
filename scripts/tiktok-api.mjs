// TikTok 官方 API：換取憑證並列出帳號自己的公開影片。
// 儲存庫是公開的，所以 refresh token 用 Client secret 加密後才存成 tiktok-token.enc。
import { readFile, writeFile } from 'node:fs/promises';
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';

const FILE = 'tiktok-token.enc';
const { TIKTOK_CLIENT_KEY: key, TIKTOK_CLIENT_SECRET: secret, TIKTOK_REDIRECT_URI: redirect } = process.env;
const code = (process.env.TIKTOK_CODE ?? '').trim();

const seal = text => {
  const salt = randomBytes(16), iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', scryptSync(secret, salt, 32), iv);
  const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return Buffer.concat([salt, iv, c.getAuthTag(), body]).toString('base64');
};
const unseal = text => {
  const b = Buffer.from(text, 'base64');
  const d = createDecipheriv('aes-256-gcm', scryptSync(secret, b.subarray(0, 16), 32), b.subarray(16, 28));
  d.setAuthTag(b.subarray(28, 44));
  return Buffer.concat([d.update(b.subarray(44)), d.final()]).toString('utf8');
};

const token = async fields => {
  const r = await fetch('https://open.tiktokapis.com/v2/oauth/token/', {
    method: 'POST', signal: AbortSignal.timeout(20000),
    body: new URLSearchParams({ client_key: key, client_secret: secret, ...fields }),
  });
  const d = await r.json().catch(() => ({}));
  if (!d.access_token) throw new Error(`TikTok 拒絕授權：${d.error ?? `HTTP ${r.status}`} ${d.error_description ?? ''}`);
  return d;
};

// 還沒設定金鑰或還沒授權時回傳 null，由呼叫的程式改用備援方式。
export async function listVideos() {
  if (!key || !secret) {
    if (code) throw new Error('GitHub Secrets 裡找不到 TIKTOK_CLIENT_KEY 或 TIKTOK_CLIENT_SECRET');
    return null;
  }
  const saved = await readFile(FILE, 'utf8').catch(() => '');
  if (!code && !saved) return null;
  let refresh = '';
  if (!code) {
    try { refresh = unseal(saved); } catch { throw new Error('已存的授權無法解密，Client secret 可能換過，請重新授權'); }
  }
  const t = await token(code
    ? { grant_type: 'authorization_code', code, redirect_uri: redirect }
    : { grant_type: 'refresh_token', refresh_token: refresh });
  // 每次更新都可能換一組新的，換了就要存回去
  if (t.refresh_token && t.refresh_token !== refresh) await writeFile(FILE, seal(t.refresh_token) + '\n');

  const fields = 'id,title,video_description,create_time,cover_image_url,share_url,duration';
  const r = await fetch(`https://open.tiktokapis.com/v2/video/list/?fields=${fields}`, {
    method: 'POST', signal: AbortSignal.timeout(20000),
    headers: { Authorization: `Bearer ${t.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ max_count: 20 }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !Array.isArray(d.data?.videos)) throw new Error(`讀取影片失敗：${d.error?.code ?? `HTTP ${r.status}`}`);
  return d.data.videos;
}
