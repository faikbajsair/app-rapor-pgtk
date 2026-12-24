// Ultra-hemat GitHub Backup & Cloud Sync API for App Rapor PG-TK Al-Imam
// Stores merged teacher data in branch `data-backup` (backups/rapor-data.json)
// so it NEVER triggers main branch rebuilds and remains readable on GitHub Pages even if Vercel is paused.

const OWNER = process.env.GITHUB_BACKUP_OWNER || 'faikbajsair';
const REPO = process.env.GITHUB_BACKUP_REPO || 'app-rapor-pgtk';
const BRANCH = process.env.GITHUB_BACKUP_BRANCH || 'data-backup';
const FILE_PATH = 'backups/rapor-data.json';

function setHeaders(res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function ghHeaders(token) {
  const h = {
    'Accept': 'application/vnd.github+json',
    'User-Agent': 'app-rapor-pgtk-backup',
    'X-GitHub-Api-Version': '2022-11-28'
  };
  if (token) h['Authorization'] = `Bearer ${token}`;
  return h;
}

async function ensureBackupBranch(token) {
  const refUrl = `https://api.github.com/repos/${OWNER}/${REPO}/git/ref/heads/${BRANCH}`;
  const check = await fetch(refUrl, { headers: ghHeaders(token) });
  if (check.ok) return true;

  // Create `data-backup` branch from `main` HEAD if it doesn't exist yet
  const mainRef = await fetch(`https://api.github.com/repos/${OWNER}/${REPO}/git/ref/heads/main`, {
    headers: ghHeaders(token)
  });
  if (!mainRef.ok) throw new Error(`Gagal membaca branch main (HTTP ${mainRef.status})`);
  const mainJson = await mainRef.json();
  const sha = mainJson?.object?.sha;
  if (!sha) throw new Error('SHA branch main tidak ditemukan');

  const createRes = await fetch(`https://api.github.com/repos/${OWNER}/${REPO}/git/refs`, {
    method: 'POST',
    headers: { ...ghHeaders(token), 'Content-Type': 'application/json' },
    body: JSON.stringify({ ref: `refs/heads/${BRANCH}`, sha })
  });
  if (!createRes.ok && createRes.status !== 422) {
    throw new Error(`Gagal membuat branch ${BRANCH} (HTTP ${createRes.status})`);
  }
  return true;
}

async function readBackupFile(token) {
  const url = `https://api.github.com/repos/${OWNER}/${REPO}/contents/${FILE_PATH}?ref=${BRANCH}`;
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
    const raw = Buffer.from(json.content || '', 'base64').toString('utf8');
    const obj = JSON.parse(raw);
    if (obj && typeof obj === 'object' && obj.entries) parsed = obj;
  } catch (e) {}
  return { sha: json.sha || null, data: parsed };
}

function sanitizeValue(val) {
  // Keep JSON compact: strip raw base64 images > 80KB (they stay safe in IndexedDB)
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

export default async function handler(req, res) {
  setHeaders(res);
  if (req.method === 'OPTIONS') return res.status(200).end();

  const token = String(process.env.GITHUB_BACKUP_TOKEN || '').trim();

  if (req.method === 'GET') {
    try {
      if (!token) {
        // Fallback: public raw read if repo is public
        const rawUrl = `https://raw.githubusercontent.com/${OWNER}/${REPO}/${BRANCH}/${FILE_PATH}?t=${Date.now()}`;
        const r = await fetch(rawUrl, { cache: 'no-store' });
        if (r.ok) {
          const data = await r.json();
          return res.status(200).json({ ok: true, configured: false, readOnly: true, data });
        }
        return res.status(200).json({ ok: true, configured: false, data: { updatedAt: 0, entries: {} } });
      }
      const { data } = await readBackupFile(token);
      return res.status(200).json({ ok: true, configured: true, data });
    } catch (err) {
      return res.status(200).json({ ok: false, configured: !!token, error: err.message });
    }
  }

  if (req.method === 'POST') {
    if (!token) {
      return res.status(200).json({
        ok: false,
        configured: false,
        error: 'GITHUB_BACKUP_TOKEN belum dipasang di Environment Variables Vercel.'
      });
    }

    let body = req.body;
    if (typeof body === 'string') {
      try { body = JSON.parse(body); } catch (e) { body = {}; }
    }
    const incomingEntries = (body && body.entries && typeof body.entries === 'object') ? body.entries : {};
    const keys = Object.keys(incomingEntries);
    if (keys.length === 0) {
      return res.status(200).json({ ok: true, configured: true, saved: 0 });
    }

    try {
      await ensureBackupBranch(token);

      // Retry up to 3 times on 409 SHA conflict (if 2 teachers save at the exact same second)
      for (let attempt = 0; attempt < 3; attempt++) {
        const { sha, data } = await readBackupFile(token);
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
          return res.status(200).json({ ok: true, configured: true, saved: 0, totalKeys: Object.keys(merged).length });
        }

        const nextDoc = {
          updatedAt: now,
          repo: `${OWNER}/${REPO}`,
          branch: BRANCH,
          totalKeys: Object.keys(merged).length,
          entries: merged
        };

        const putUrl = `https://api.github.com/repos/${OWNER}/${REPO}/contents/${FILE_PATH}`;
        const putBody = {
          message: `Auto-backup ${changed} data rapor (${String(body.by || 'guru').slice(0, 40)})`,
          content: Buffer.from(JSON.stringify(nextDoc, null, 2), 'utf8').toString('base64'),
          branch: BRANCH
        };
        if (sha) putBody.sha = sha;

        const putResp = await fetch(putUrl, {
          method: 'PUT',
          headers: { ...ghHeaders(token), 'Content-Type': 'application/json' },
          body: JSON.stringify(putBody)
        });

        if (putResp.status === 409 && attempt < 2) {
          continue;
        }
        if (!putResp.ok) {
          const errTxt = await putResp.text().catch(() => '');
          return res.status(502).json({ ok: false, configured: true, error: `GitHub PUT gagal (${putResp.status}): ${errTxt.slice(0, 180)}` });
        }

        return res.status(200).json({
          ok: true,
          configured: true,
          saved: changed,
          totalKeys: Object.keys(merged).length,
          updatedAt: now
        });
      }
      return res.status(409).json({ ok: false, error: 'Konflik penyimpanan bersamaan, silakan coba lagi.' });
    } catch (err) {
      return res.status(500).json({ ok: false, configured: true, error: err.message });
    }
  }

  return res.status(405).json({ ok: false, error: 'Method not allowed' });
}
