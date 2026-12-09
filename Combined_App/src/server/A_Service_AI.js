/**
 * A_Service_AI.gs
 * AI Narrative Generator for Student Reports
 */
const A_Service_AI = {
    generate: function (data) {
        // data: { nama, gender, elemen, list_iktp }
        // list_iktp: [ { indikator, nilai }, ... ]
        
        const apiKey = PropertiesService.getScriptProperties().getProperty("GEMINI_API_KEY") || '';
        
        if (apiKey) {
            try {
                const isDiknas = data && data.mode === 'diknas';
                const prompt = isDiknas
                    ? `Buatkan DESKRIPSI RAPOR DIKNAS KURIKULUM MERDEKA FASE FONDASI (PAUD/PG-TK) yang sangat komprehensif sebanyak 4-5 paragraf panjang (~380-450 kata agar memenuhi 1 halaman penuh A4) dalam bahasa Indonesia formal-hangat.
Nama Anak: ${data.nama}
Gender: ${data.gender === 'P' ? 'Perempuan' : 'Laki-laki'}
Elemen Kurikulum Merdeka: ${data.elemen}
Capaian Pembelajaran & Tujuan Pembelajaran Utama: ${data.cp || '-'}
Hasil Rincian Indikator Checklist Terpilih:
${(data.list_iktp || []).map(i => `- ${i.indikator}: ${i.nilai}`).join('\n')}

Aturan Wajib:
1. JANGAN menampilkan daftar indikator atau kode BB/MB/BSH/BSB mentah secara kaku — rangkailah hasil rincian indikator tersebut menjadi paragraf naratif mengalir yang utuh dan mendidik.
2. Paragraf 1: Penguasaan umum Tujuan Pembelajaran elemen ${data.elemen}.
3. Paragraf 2: Uraian rinci kompetensi yang menonjol/unggul (dari indikator BSB/E).
4. Paragraf 3: Uraian kompetensi yang berkembang sesuai harapan (dari indikator BSH/G).
5. Paragraf 4: Aspek yang masih perlu stimulasi lanjutan (dari indikator MB/BB/NI) beserta strategi sekolah & saran dukungan konkret bagi orang tua di rumah.
6. Paragraf 5: Penutup apresiatif kesiapan Ananda pada tahap berikutnya.`
                    : `Buatkan narasi laporan capaian perkembangan anak usia dini (PG-TK) dalam bahasa Indonesia sebanyak 1-2 paragraf.
Nama Anak: ${data.nama}
Gender: ${data.gender === 'P' ? 'Perempuan' : 'Laki-laki'}
Elemen Kurikulum: ${data.elemen}
Capaian Indikator Ceklis:
${(data.list_iktp || []).map(i => `- ${i.indikator}: ${i.nilai}`).join('\n')}

Gunakan panggilan 'Ananda ${data.nama}' atau kata ganti 'ia', 'dia', '-nya'. Buatlah kalimat yang memotivasi, hangat, ramah, dan profesional untuk orang tua murid. Deskripsikan apa saja perkembangan yang sudah dicapai dengan baik (skala BSB dan BSH) serta berikan saran perbaikan secara halus untuk indikator yang masih berada di skala BB atau MB.`;

                const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${apiKey}`;
                const payload = {
                    contents: [{
                        parts: [{
                            text: prompt
                        }]
                    }]
                };
                const options = {
                    method: "POST",
                    contentType: "application/json",
                    payload: JSON.stringify(payload),
                    muteHttpExceptions: true
                };
                
                const response = UrlFetchApp.fetch(url, options);
                const json = JSON.parse(response.getContentText());
                if (json.candidates && json.candidates[0].content.parts[0].text) {
                    return json.candidates[0].content.parts[0].text.trim();
                }
            } catch (e) {
                console.error("Gemini API Error, falling back to local generator: " + e.toString());
            }
        }
        
        // Local Fallback Generator
        return data && data.mode === 'diknas' ? this.localGenerateDiknas(data) : this.localGenerate(data);
    },

    localGenerateDiknas: function (data) {
        const name = data.nama || 'Ananda';
        const elemen = data.elemen || 'Perkembangan';
        const kelas = data.kelas || 'PG-TK';
        const sem = data.semester || '1';
        const wali = data.wali || 'Guru Kelas';
        const cp = (data.cp || '').trim().replace(/\.$/, '');
        const list = data.list_iktp || [];
        const clean = txt => {
            const s = String(txt || '').trim().replace(/^\d+[\.\)]\s*/, '').replace(/\.$/, '').trim();
            return s ? s.charAt(0).toLowerCase() + s.slice(1) : '';
        };
        const joinNat = arr => !arr.length ? '' : (arr.length === 1 ? arr[0] : (arr.length === 2 ? arr[0] + ' serta ' + arr[1] : arr.slice(0, -1).join(', ') + ', dan ' + arr[arr.length - 1]));
        const bsb = list.filter(i => i.nilai === 'BSB' || i.nilai === 'E').map(i => clean(i.indikator)).filter(Boolean);
        const bsh = list.filter(i => i.nilai === 'BSH' || i.nilai === 'G').map(i => clean(i.indikator)).filter(Boolean);
        const sup = list.filter(i => i.nilai === 'MB' || i.nilai === 'NI' || i.nilai === 'BB').map(i => clean(i.indikator)).filter(Boolean);

        const p1 = `Alhamdulillah, sepanjang Semester ${sem} Tahun Pelajaran 2026/2027 di kelas ${kelas} (Fase Fondasi), Ananda ${name} menunjukkan perkembangan capaian pembelajaran yang sangat menggembirakan pada elemen ${elemen}. ${cp ? 'Selaras dengan capaian pembelajaran yaitu ' + cp.charAt(0).toLowerCase() + cp.slice(1) + ', ' : ''}Ananda berpartisipasi aktif dalam kegiatan belajar, bermain bermakna, serta pembiasaan positif bersama teman sebaya di bawah bimbingan ${wali}.`;
        const p2 = bsb.length > 0
            ? `Pada tingkat capaian Berkembang Sangat Baik (BSB), Ananda ${name} tampil menonjol, konsisten, dan mandiri dalam menguasai kompetensi inti elemen ini. Teramati secara nyata di kelas bahwa Ananda mampu ${joinNat(bsb.slice(0, 5))}${bsb.length > 5 ? ', serta turut unggul saat ' + joinNat(bsb.slice(5, 9)) : ''}.`
            : `Dalam aktivitas harian di kelas, Ananda ${name} memperlihatkan ketekunan serta kemandirian yang stabil terutama saat ${joinNat(bsh.slice(0, 4)) || 'mengikuti kegiatan pembiasaan dan belajar bersama teman'}.`;
        const p3 = bsh.length > 0
            ? `Sementara itu, pada capaian Berkembang Sesuai Harapan (BSH), Ananda memperlihatkan kematangan sikap dan keterampilan yang selaras dengan usianya, khususnya dalam ${joinNat(bsh.slice(0, 5))}${bsh.length > 5 ? ', maupun ketika ' + joinNat(bsh.slice(5, 9)) : ''}.`
            : `Selama proses pembelajaran, Ananda menunjukkan interaksi yang kooperatif, komunikatif, serta antusias mengeksplorasi media pembelajaran di sentra dengan penuh rasa ingin tahu.`;
        const p4 = sup.length > 0
            ? `Adapun aspek yang saat ini masih berada dalam tahap pembiasaan dan memerlukan penguatan lanjutan meliputi kemampuan untuk ${joinNat(sup.slice(0, 5))}. Guru mendampingi secara bertahap melalui pembelajaran bermain yang ramah anak, sementara peran Ayah dan Bunda di rumah melalui pembiasaan rutin dan apresiasi positif akan mempercepat kemandirian Ananda.`
            : `Sebagai pengayaan lanjutan, sekolah dan orang tua dapat terus menstimulasi potensi Ananda melalui diskusi reflektif atas kegiatan harian, proyek kreatif sederhana di rumah, serta penguatan adab sehari-hari.`;
        const p5 = `Sebagai penutup elemen ${elemen}, seluruh tujuan pembelajaran Fase Fondasi pada Semester ${sem} telah diikuti oleh Ananda ${name} dengan sangat baik dan siap melangkah ke tahapan perkembangan selanjutnya.`;
        return [p1, p2, p3, p4, p5].join('\n\n');
    },
    
    localGenerate: function (data) {
        const name = data.nama;
        const elemen = data.elemen;
        const list = data.list_iktp || [];
        
        if (list.length === 0) {
            return `Alhamdulillah, Ananda ${name} menunjukkan perkembangan yang baik pada elemen ${elemen}. Selengkapnya akan dibahas saat sesi konsultasi orang tua.`;
        }
        
        const bsb = list.filter(i => i.nilai === 'BSB' || i.nilai === 'E');
        const bsh = list.filter(i => i.nilai === 'BSH' || i.nilai === 'G');
        const mb = list.filter(i => i.nilai === 'MB' || i.nilai === 'NI');
        const bb = list.filter(i => i.nilai === 'BB');
        
        let p1 = `Alhamdulillah, perkembangan Ananda ${name} pada elemen ${elemen} berjalan dengan sangat baik. `;
        if (bsb.length > 0) {
            p1 += `Ananda menunjukkan kemampuan yang sangat matang dalam ${bsb.slice(0, 3).map(i => i.indikator.toLowerCase().replace(/\.$/, '')).join(', ')}. `;
        }
        if (bsh.length > 0) {
            p1 += `Selain itu, ia juga berkembang sesuai harapan dalam hal ${bsh.slice(0, 3).map(i => i.indikator.toLowerCase().replace(/\.$/, '')).join(', ')}. `;
        }
        
        let p2 = "";
        if (mb.length > 0 || bb.length > 0) {
            p2 = `Di beberapa aspek seperti ${[...mb, ...bb].slice(0, 2).map(i => i.indikator.toLowerCase().replace(/\.$/, '')).join(', ')}, Ananda masih memerlukan stimulasi dan bimbingan lebih lanjut baik di sekolah maupun di rumah agar dapat terus berkembang secara optimal.`;
        } else {
            p2 = `Guru sangat mengapresiasi kemandirian dan antusiasme Ananda selama berkegiatan di kelas. Pertahankan prestasimu ya, Ananda!`;
        }
        
        return `${p1}\n\n${p2}`;
    }
};
