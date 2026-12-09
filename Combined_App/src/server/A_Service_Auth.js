/**
 * A_Service_Auth.gs
 * Manajemen Login
 */
const AuthService = {
    getTeacherMeta: function (user) {
        const email = String(user.email_kantor || '').trim().toLowerCase();
        const nama = String(user.nama || '').trim().toLowerCase();
        const unit = String(user.unit || '').trim();
        const rules = [
            { keys: ['nurlaela', 'lela', 'karimah'], kelas_filter: 'Playgroup', nama_kelas_filter: 'KARIMAH', wali_name: 'Ms. Lela' },
            { keys: ['sahla', 'khair'], kelas_filter: 'TK A', nama_kelas_filter: 'KHAIR', wali_name: 'Ms. Sahla' },
            { keys: ['nurhikmah', 'hikmah', 'latif'], kelas_filter: 'TK A', nama_kelas_filter: 'LATIF', wali_name: 'Ms. Hikmah' },
            { keys: ['dian', 'amanah'], kelas_filter: 'TK B', nama_kelas_filter: 'AMANAH', wali_name: 'Ms. Dian' },
            { keys: ['muttiaghina', 'ghina', 'fatonah'], kelas_filter: 'TK B', nama_kelas_filter: 'FATONAH', wali_name: 'Ms. Ghina' },
            { keys: ['halizah', 'sidiq'], kelas_filter: 'TK B', nama_kelas_filter: 'SIDIQ', wali_name: 'Ms. Halizah' }
        ];
        for (let i = 0; i < rules.length; i++) {
            const r = rules[i];
            if (r.keys.some(k => email.includes(k) || nama.includes(k) || unit.toLowerCase().includes(k))) {
                return r;
            }
        }
        return {
            kelas_filter: String(user.kelas_filter || '').trim(),
            nama_kelas_filter: String(user.nama_kelas_filter || user.nama_kelas || '').trim(),
            wali_name: String(user.wali_name || user.nama || '').trim()
        };
    },

    filterStudentsByUser: function (siswas, u) {
        if (!Array.isArray(siswas)) return [];
        if (!u || !u.role) return siswas;
        if (u.role === 'Admin') return siswas;
        if (u.role === 'WALI') {
            const nis = String(u.nis || '').trim();
            return nis ? siswas.filter(s => String(s.nis || '').trim() === nis) : [];
        }
        if (u.role === 'Guru') {
            const meta = this.getTeacherMeta(u);
            const targetNamaKelas = String(u.nama_kelas_filter || meta.nama_kelas_filter || '').trim().toUpperCase();
            const targetKelas = String(u.kelas_filter || meta.kelas_filter || '').trim().toUpperCase();
            const targetWali = String(u.wali_name || meta.wali_name || '').trim().toLowerCase();
            const targetUnit = String(u.unit || '').trim().toUpperCase();

            return siswas.filter(s => {
                const sNamaKelas = String(s.Nama_Kelas || s.nama_kelas || '').trim().toUpperCase();
                const sKelas = String(s.kelas_id || '').trim().toUpperCase();
                const sWali = String(s.Nama_Wali_Kelas || s.nama_wali_kelas || s.wali_kelas || '').trim().toLowerCase();

                if (targetNamaKelas) {
                    if (sNamaKelas) return sNamaKelas === targetNamaKelas;
                    if (targetWali && sWali) return sWali.includes(targetWali) || targetWali.includes(sWali);
                }
                if (targetWali && sWali) {
                    return sWali.includes(targetWali) || targetWali.includes(sWali);
                }
                if (targetKelas) {
                    if (targetKelas === 'PLAYGROUP' || targetKelas === 'PG') return sKelas.includes('PLAYGROUP') || sKelas === 'PG';
                    return sKelas === targetKelas;
                }
                if (targetUnit && targetUnit !== 'TK' && targetUnit !== 'ALL') {
                    return targetUnit.includes(sNamaKelas || sKelas);
                }
                return false;
            });
        }
        return [];
    },

    login: function (identifier, password) {
        const id = String(identifier || "").trim();
        const pass = String(password || "").trim();
        const isEmail = id.toLowerCase().includes('@alimamischool.com');

        if (isEmail) {
            // LOGIN GURU / ADMIN
            const allGuru = AdminService.getAllGuru() || [];
            const user = allGuru.find(u =>
                String(u.email_kantor || "").trim().toLowerCase() === id.toLowerCase() &&
                String(u.password || "").trim() === pass
            );

            if (user) {
                const meta = String(user.role || '').trim() === 'Guru'
                    ? this.getTeacherMeta(user)
                    : { kelas_filter: '', nama_kelas_filter: '', wali_name: '' };
                return {
                    status: true,
                    loginType: 'GURU_STAFF',
                    username: user.email_kantor,
                    email_kantor: user.email_kantor,
                    nama: user.nama,
                    role: user.role, // 'Admin' / 'Guru'
                    unit: user.unit,
                    kelas_filter: meta.kelas_filter,
                    nama_kelas_filter: meta.nama_kelas_filter,
                    wali_name: meta.wali_name
                };
            }
        } else {
            // LOGIN WALI MURID (Identifier = NIS)
            const allSiswa = DB.getAllSiswa() || [];
            const student = allSiswa.find(s =>
                String(s.nis || "").trim() === id &&
                String(s.password_wali || "").trim() === pass
            );

            if (student) {
                return {
                    status: true,
                    loginType: 'WALI_MURID',
                    nis: student.nis,
                    nama: student.nama_lengkap,
                    role: 'WALI',
                    unit: student.kelas_id || 'TK'
                };
            }
        }

        return { status: false, message: "Kredensial atau Password salah (Cek Sheet DATA_Guru / DATA_Siswa)" };
    }
};
