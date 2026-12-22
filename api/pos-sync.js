function setNoStore(res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQ && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQ = !inQ;
      }
    } else if (ch === ',' && !inQ) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function parseIdr(v) {
  if (!v) return 0;
  const s = String(v).trim();
  if (!s || s === '-' || s.includes('#')) return 0;
  const n = Number(s.replace(/\./g, '').replace(/,/g, '.').replace(/[^0-9.-]/g, ''));
  return Number.isFinite(n) ? n : 0;
}

function fmtRp(n) {
  return 'Rp ' + Math.round(n).toLocaleString('id-ID');
}

function monthIndex(str) {
  const s = String(str || '').toLowerCase();
  const months = [
    'januari', 'februari', 'maret', 'april', 'mei', 'juni',
    'juli', 'agustus', 'september', 'oktober', 'november', 'desember'
  ];
  const mIdx = months.findIndex(m => s.includes(m));
  const yMatch = s.match(/20\d\d/);
  if (mIdx < 0 || !yMatch) return -1;
  return Number(yMatch[0]) * 12 + mIdx;
}

function normName(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

export default async function handler(req, res) {
  setNoStore(res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  const csvUrl = String(req.query?.url || process.env.POS_SHEET_CSV_URL || '').trim();
  if (!csvUrl) {
    return res.status(200).json({
      ok: false,
      configured: false,
      error: 'POS_SHEET_CSV_URL belum dipasang di server Vercel.'
    });
  }

  // Batas lunas SPP default: Desember 2026 (dapat diubah via env POS_TARGET_SPP_YM="2026-12")
  const targetYm = String(process.env.POS_TARGET_SPP_YM || '2026-12').split('-');
  const targetYear = Number(targetYm[0]) || 2026;
  const targetMonth = (Number(targetYm[1]) || 12) - 1; // 0-indexed (11 = Desember)
  const targetSppIdx = targetYear * 12 + targetMonth;

  try {
    const sep = csvUrl.includes('?') ? '&' : '?';
    const resp = await fetch(`${csvUrl}${sep}t=${Date.now()}`, {
      cache: 'no-store',
      redirect: 'follow'
    });
    if (!resp.ok) {
      return res.status(502).json({ ok: false, error: `Gagal mengambil CSV POS AI IS (HTTP ${resp.status})` });
    }
    const text = await resp.text();
    const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim());
    if (lines.length < 2) {
      return res.status(502).json({ ok: false, error: 'Isi CSV kosong atau tidak valid.' });
    }

    const headers = parseCsvLine(lines[0]).map(h => h.trim());
    const idx = (name) => headers.findIndex(h => h.toLowerCase() === name.toLowerCase());
    const iNis = idx('NISN') >= 0 ? idx('NISN') : idx('NIS');
    const iNama = idx('Nama');
    const iJen = idx('Jenjang');
    const iSisaUp = idx('Sisa_UP');
    const iSisaDu = idx('Sisa_DU');
    const iSpp = idx('SPP_Terakhir_Dibayar');

    if (iNis < 0 || iNama < 0) {
      return res.status(400).json({ ok: false, error: 'Format CSV POS AI IS tidak sesuai (kolom NISN/Nama tidak ditemukan).' });
    }

    const rows = [];
    for (let r = 1; r < lines.length; r++) {
      const cols = parseCsvLine(lines[r]);
      const jenjang = iJen >= 0 ? String(cols[iJen] || '').trim().toUpperCase() : 'PG-TK';
      if (iJen >= 0 && jenjang !== 'PG-TK') continue;

      const nis = String(cols[iNis] || '').trim();
      const nama = String(cols[iNama] || '').trim();
      if (!nis && !nama) continue;

      const sisaUp = iSisaUp >= 0 ? parseIdr(cols[iSisaUp]) : 0;
      const sisaDu = iSisaDu >= 0 ? parseIdr(cols[iSisaDu]) : 0;
      const sppStr = iSpp >= 0 ? String(cols[iSpp] || '').trim() : '';
      const sppIdx = monthIndex(sppStr);

      const sppTunggak = sppIdx < targetSppIdx;
      const upTunggak = sisaUp > 0;
      const duTunggak = sisaDu > 0;

      const notes = [];
      if (sppTunggak) notes.push(`SPP terakhir: ${sppStr || '-'}`);
      if (upTunggak) notes.push(`Sisa UP: ${fmtRp(sisaUp)}`);
      if (duTunggak) notes.push(`Sisa DU: ${fmtRp(sisaDu)}`);

      const totalNonSpp = (upTunggak ? sisaUp : 0) + (duTunggak ? sisaDu : 0);
      rows.push({
        nis,
        nama,
        nama_norm: normName(nama),
        spp: sppTunggak ? 'tunggakan' : 'lunas',
        du: duTunggak ? 'tunggakan' : 'lunas',
        up: upTunggak ? 'tunggakan' : 'lunas',
        spp_terakhir: sppStr,
        sisa_up: sisaUp,
        sisa_du: sisaDu,
        nominal_tunggakan: totalNonSpp > 0 ? fmtRp(totalNonSpp) + (sppTunggak ? ' + SPP' : '') : (sppTunggak ? 'Tunggakan SPP' : ''),
        catatan: notes.join(' | ')
      });
    }

    return res.status(200).json({
      ok: true,
      configured: true,
      updatedAt: Date.now(),
      count: rows.length,
      rows
    });
  } catch (err) {
    console.error('[api/pos-sync] error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Gagal sinkronisasi POS AI IS' });
  }
}
