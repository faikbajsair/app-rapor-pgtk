import { put, list } from '@vercel/blob';

function setNoStore(res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function sanitizeKey(rawKey) {
  const s = String(rawKey || '').trim();
  if (!s || !s.startsWith('alimam_')) return null;
  const clean = s.replace(/[^a-zA-Z0-9_-]/g, '_');
  if (clean.length > 120) return null;
  return clean;
}

async function fetchBlobJson(url) {
  const sep = url.includes('?') ? '&' : '?';
  const resp = await fetch(`${url}${sep}t=${Date.now()}`, { cache: 'no-store' });
  if (!resp.ok) return null;
  return await resp.json();
}

function mergeArrayById(existingArr, incomingArr, deletedIds = []) {
  const deletedSet = new Set((deletedIds || []).map(String));
  const map = new Map();

  if (Array.isArray(existingArr)) {
    for (const item of existingArr) {
      if (!item || typeof item !== 'object') continue;
      const id = String(item.id || '');
      if (id && deletedSet.has(id)) continue;
      if (id) map.set(id, item);
    }
  }

  if (Array.isArray(incomingArr)) {
    for (const item of incomingArr) {
      if (!item || typeof item !== 'object') continue;
      const id = String(item.id || '');
      if (id && deletedSet.has(id)) continue;
      if (id) {
        map.set(id, item);
      }
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    const ta = new Date(a.tanggal || a.updatedAt || 0).getTime() || Number(a.id) || 0;
    const tb = new Date(b.tanggal || b.updatedAt || 0).getTime() || Number(b.id) || 0;
    return tb - ta;
  });
}

async function saveSingleKey(entry, existingMap) {
  const safeKey = sanitizeKey(entry.key);
  if (!safeKey) {
    return { key: entry.key, ok: false, error: 'Key tidak valid' };
  }

  let finalData = entry.data;
  const pathname = `db/${safeKey}.json`;

  if (entry.mergeMode === 'merge_by_id' && Array.isArray(entry.data)) {
    const existingBlob = existingMap.get(pathname);
    let existingData = [];
    if (existingBlob) {
      try {
        const parsed = await fetchBlobJson(existingBlob.url);
        if (parsed && Array.isArray(parsed.data)) existingData = parsed.data;
      } catch (e) {}
    }
    finalData = mergeArrayById(existingData, entry.data, entry.deletedIds);
  }

  const payload = {
    key: safeKey,
    data: finalData,
    updatedAt: Date.now()
  };

  await put(pathname, JSON.stringify(payload), {
    access: 'public',
    contentType: 'application/json',
    addRandomSuffix: false,
    allowOverwrite: true,
    cacheControlMaxAge: 0
  });

  return { key: safeKey, ok: true, updatedAt: payload.updatedAt };
}

export default async function handler(req, res) {
  setNoStore(res);
  if (req.method === 'OPTIONS') return res.status(200).end();

  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return res.status(500).json({ ok: false, error: 'BLOB_READ_WRITE_TOKEN belum terkonfigurasi di server.' });
  }

  try {
    if (req.method === 'GET') {
      const requestedKey = req.query?.key ? sanitizeKey(req.query.key) : null;
      const prefix = requestedKey ? `db/${requestedKey}.json` : 'db/';
      const { blobs } = await list({ prefix, limit: 1000 });

      if (requestedKey) {
        const target = blobs.find(b => b.pathname === `db/${requestedKey}.json`);
        if (!target) {
          return res.status(200).json({ ok: true, key: requestedKey, data: null, updatedAt: 0 });
        }
        const parsed = await fetchBlobJson(target.url);
        return res.status(200).json({
          ok: true,
          key: requestedKey,
          data: parsed ? parsed.data : null,
          updatedAt: parsed?.updatedAt || new Date(target.uploadedAt).getTime()
        });
      }

      const items = {};
      await Promise.all(
        blobs
          .filter(b => b.pathname.startsWith('db/') && b.pathname.endsWith('.json'))
          .map(async (b) => {
            const key = b.pathname.slice(3, -5);
            try {
              const parsed = await fetchBlobJson(b.url);
              if (parsed && parsed.data !== undefined) {
                items[key] = {
                  data: parsed.data,
                  updatedAt: parsed.updatedAt || new Date(b.uploadedAt).getTime()
                };
              }
            } catch (e) {}
          })
      );

      return res.status(200).json({
        ok: true,
        serverTime: Date.now(),
        count: Object.keys(items).length,
        items
      });
    }

    if (req.method === 'POST') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
      const entries = Array.isArray(body.batch) ? body.batch : [body];

      const needsExisting = entries.some(e => e && e.mergeMode === 'merge_by_id');
      const existingMap = new Map();
      if (needsExisting) {
        const { blobs } = await list({ prefix: 'db/', limit: 1000 });
        for (const b of blobs) existingMap.set(b.pathname, b);
      }

      const results = [];
      for (const entry of entries) {
        if (!entry || !entry.key) continue;
        results.push(await saveSingleKey(entry, existingMap));
      }

      return res.status(200).json({
        ok: true,
        serverTime: Date.now(),
        results
      });
    }

    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  } catch (err) {
    console.error('[api/sync] error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Sinkronisasi cloud gagal' });
  }
}
