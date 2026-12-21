import { put } from '@vercel/blob';

function setNoStore(res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

export default async function handler(req, res) {
  setNoStore(res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  try {
    if (!process.env.BLOB_READ_WRITE_TOKEN) {
      return res.status(500).json({ ok: false, error: 'BLOB_READ_WRITE_TOKEN belum terkonfigurasi di server.' });
    }

    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const { dataUrl, folder = 'portofolio' } = body;

    if (!dataUrl || typeof dataUrl !== 'string') {
      return res.status(400).json({ ok: false, error: 'dataUrl wajib diisi' });
    }

    // If already an HTTPS URL (already uploaded to Blob), just return it
    if (dataUrl.startsWith('https://') || dataUrl.startsWith('http://')) {
      return res.status(200).json({ ok: true, url: dataUrl, reused: true });
    }

    const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (!match) {
      return res.status(400).json({ ok: false, error: 'Format gambar tidak valid (harus base64 data:image/...)' });
    }

    const contentType = match[1];
    const base64Data = match[2];
    const buffer = Buffer.from(base64Data, 'base64');

    if (buffer.length > 4.5 * 1024 * 1024) {
      return res.status(413).json({ ok: false, error: 'Ukuran gambar melebihi batas 4.5MB' });
    }

    const extMap = {
      'image/jpeg': 'jpg',
      'image/jpg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp',
      'image/gif': 'gif'
    };
    const ext = extMap[contentType.toLowerCase()] || 'jpg';
    const safeFolder = String(folder).replace(/[^a-zA-Z0-9_-]/g, '') || 'portofolio';
    const rand = Math.random().toString(36).slice(2, 8);
    const pathname = `media/${safeFolder}/${Date.now()}-${rand}.${ext}`;

    const blob = await put(pathname, buffer, {
      access: 'public',
      contentType,
      addRandomSuffix: true
    });

    return res.status(200).json({ ok: true, url: blob.url, size: buffer.length });
  } catch (err) {
    console.error('[api/upload] error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Upload gagal' });
  }
}
