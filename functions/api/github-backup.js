// Cloudflare Pages Function: /api/github-backup
// 100% Free Forever — Zero Vercel Dependency!
// Reads/merges/writes teacher rapor data into branch `data-backup` (backups/rapor-data.json)

const FILE_PATH = 'backups/rapor-data.json';

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type'
    }
  });
}

function ghHeaders(token) {
  const h = {
    'Accept': 'application/vnd.github+json',
    'User-Agent': 'app-rapor-pgtk-cf-pages',
    'X-GitHub-Api-Version': '2022-11-28'
  };
  if (token) h['Authorization'] = `Bearer ${token}`;
  return h;
}

function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function base64ToUtf8(b64) {
  const clean = String(b64 || '').replace(/\s+/g, '');
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function sanitizeValue(val) {
  if (typeof val === 'string') {
    if (val.includes('data:image/') && val.length > 80000) return '';
    return val;
  }
  if (Array.isArray(val)) {
    return val.map(item => {
      if (item && typeof item === 'object' && typeof item.foto_url === 'string' && item.foto_url.includes('data:image/') && item.foto_url.length > 80000) {
        return { ...item, foto_url: '' };
      }
      return item;
    });
  }
  return val;
}

async function readBackupFile(owner, repo, branch, token) {
  const url = `https://api.github.com/repos/${owner}/${repo}/contents/${FILE_PATH}?ref=${branch}`;
  const resp = await fetch(url, { headers: ghHeaders(token) });
  if (resp.status === 404) {
    return { sha: null, data: { updatedAt: 0, entries: {} } };
  }
  if (!resp.ok) {
    throw new Error(`Gagal membaca backup GitHub (HTTP ${resp.status})`);
  }
  const json = await resp.json();
  let parsed = { updatedAt: 0, entries: {} };
  try {
    // For files > 1MB, GitHub Contents API returns download_url with empty content
    if (!json.content && json.download_url) {
      const dl = await fetch(json.download_url, { headers: ghHeaders(token) });
      if (dl.ok) {
        const obj = await dl.json();
        if (obj && typeof obj === 'object' && obj.entries) parsed = obj;
      }
    } else {
      const obj = JSON.parse(base64ToUtf8(json.content || ''));
      if (obj && typeof obj === 'object' && obj.entries) parsed = obj;
    }
  } catch (e) {}
  return { sha: json.sha || null, data: parsed };
}

export async function onRequest(context) {
  const { request, env } = context;
  if (request.method === 'OPTIONS') return jsonResponse({ ok: true }, 200);

  const owner = env.GITHUB_BACKUP_OWNER || 'faikbajsair';
  const repo = env.GITHUB_BACKUP_REPO || 'app-rapor-pgtk';
  const branch = env.GITHUB_BACKUP_BRANCH || 'data-backup';
  const token = String(env.GITHUB_BACKUP_TOKEN || '').trim();

  if (request.method === 'GET') {
    try {
      const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${FILE_PATH}?t=${Date.now()}`;
      const r = await fetch(rawUrl, { cf: { cacheTtl: 0 } });
      if (r.ok) {
        const data = await r.json();
        return jsonResponse({ ok: true, configured: !!token, data });
      }
      if (token) {
        const { data } = await readBackupFile(owner, repo, branch, token);
        return jsonResponse({ ok: true, configured: true, data });
      }
      return jsonResponse({ ok: true, configured: false, data: { updatedAt: 0, entries: {} } });
    } catch (err) {
      return jsonResponse({ ok: false, configured: !!token, error: err.message });
    }
  }

  if (request.method === 'POST') {
    if (!token) {
      return jsonResponse({ ok: false, configured: false, error: 'GITHUB_BACKUP_TOKEN belum dipasang di Cloudflare Pages Environment Variables.' });
    }
    let body = {};
    try { body = await request.json(); } catch (e) {}
    const incomingEntries = (body && body.entries && typeof body.entries === 'object') ? body.entries : {};
    const keys = Object.keys(incomingEntries);
    if (keys.length === 0) return jsonResponse({ ok: true, configured: true, saved: 0 });

    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        const { sha, data } = await readBackupFile(owner, repo, branch, token);
        const merged = { ...(data.entries || {}) };
        const now = Date.now();
        let changed = 0;

        for (const k of keys) {
          const inc = incomingEntries[k];
          if (!inc || inc.value === undefined) continue;
          const incTs = Number(inc.updatedAt) || now;
          const cur = merged[k];
          const curTs = cur ? (Number(cur.updatedAt) || 0) : 0;
          if (!cur || incTs >= curTs) {
            merged[k] = {
              value: sanitizeValue(inc.value),
              updatedAt: incTs,
              by: String(inc.by || body.by || 'guru').slice(0, 60)
            };
            changed++;
          }
        }

        if (changed === 0) {
          return jsonResponse({ ok: true, configured: true, saved: 0, totalKeys: Object.keys(merged).length });
        }

        const nextDoc = {
          updatedAt: now,
          repo: `${owner}/${repo}`,
          branch,
          totalKeys: Object.keys(merged).length,
          entries: merged
        };

        const putUrl = `https://api.github.com/repos/${owner}/${repo}/contents/${FILE_PATH}`;
        const putBody = {
          message: `Auto-backup ${changed} data rapor (${String(body.by || 'guru').slice(0, 40)})`,
          content: utf8ToBase64(JSON.stringify(nextDoc)),
          branch
        };
        if (sha) putBody.sha = sha;

        const putResp = await fetch(putUrl, {
          method: 'PUT',
          headers: { ...ghHeaders(token), 'Content-Type': 'application/json' },
          body: JSON.stringify(putBody)
        });

        if (putResp.status === 409 && attempt < 2) continue;
        if (!putResp.ok) {
          const errTxt = await putResp.text().catch(() => '');
          return jsonResponse({ ok: false, configured: true, error: `GitHub PUT gagal (${putResp.status}): ${errTxt.slice(0, 180)}` }, 502);
        }

        return jsonResponse({ ok: true, configured: true, saved: changed, totalKeys: Object.keys(merged).length, updatedAt: now });
      }
      return jsonResponse({ ok: false, error: 'Konflik penyimpanan bersamaan, silakan coba lagi.' }, 409);
    } catch (err) {
      return jsonResponse({ ok: false, configured: true, error: err.message }, 500);
    }
  }

  return jsonResponse({ ok: false, error: 'Method not allowed' }, 405);
}
