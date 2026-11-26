// =============================================================
// wafer.js — status mesin Wafer (L1, L2, L6, L7)
// =============================================================
// Dipasang dari server.js dengan 1 baris:
//   require('./wafer')({ bot, chatId: CHAT_ID, topics: TOPICS });
//
// Dua tabel yang dipakai:
//   t_packing_machine       -> status, durasi, counter per mesin
//   t_packing_line_counter  -> total counter per line
// =============================================================

const koneksiDb = require('../db');

const namaSchema = '1118';
const kolomCounter = 'cntr_carton';

// Hasil query dipakai ulang maksimal 10 detik.
const lamaCache = 10000;

// Tempat menyimpan hasil sementara.
const simpananHasil = new Map();

// -------------------------------------------------------------
// Daftar command milik Wafer
// -------------------------------------------------------------
const daftarCommand = [
    {
        name: 'status_mesin_L1',
        topic: 'wafer',
        judul: 'STATUS MESIN WAFER L1',
        subjudul: '⚙️ Line 1 — Packing',
        daftar: ['wfr_A1', 'wfr_A2', 'wfr_A5'],
        counter: 'LINE_1',
        judulCounter: 'COUNTER LINE 1 — A2',
        gaya: 'wafer_l1',
    },
    {
        name: 'status_mesin_L2',
        topic: 'wafer',
        judul: 'STATUS MESIN WAFER L2',
        subjudul: '⚙️ Line 2 — Packing',
        pola: '^wfr_(B[1-4]|A4)$',
        daftar: ['wfr_B1', 'wfr_B2', 'wfr_B3', 'wfr_B4', 'wfr_A4'],
        counter: 'LINE_2',
        judulCounter: 'COUNTER WAFER L2 — B1',
        gaya: 'wafer_l2',
    },
    {
        name: 'status_mesin_L6',
        topic: 'wafer',
        judul: 'STATUS MESIN WAFER L6',
        subjudul: '⚙️ Line 6 — Packing',
        daftar: ['tcw6_F1', 'tcw6_F2', 'tcw6_F3', 'tcw6_F4', 'tcw6_F5', 'tcw6_F6', 'tcw6_F7', 'tcw6_F8', 'tcw6_F9', 'tcw6_F10'],
        counter: 'LINE_6',
        labelCounter: 'COUNTER LINE 6',
        gaya: 'wafer_l6',
    },
    {
        name: 'status_mesin_L7',
        topic: 'wafer',
        judul: 'STATUS MESIN WAFER L7',
        subjudul: '⚙️ Line 7 — Packing',
        daftar: ['tcw7_A3', 'tcw7_B5', 'tcw7_G1', 'tcw7_G2', 'tcw7_G3', 'tcw7_G4', 'tcw7_G5', 'tcw7_G6', 'tcw7_G7', 'tcw7_G8'],
        counter: 'LINE_7',
        labelCounter: 'COUNTER LINE 7',
        gaya: 'wafer_l7',
    },
];

// Buat pola pencocokan pesan.
// Tanpa tanda "i" -> huruf besar/kecil harus persis.
// Sengaja TIDAK pakai "/?" supaya "/status_mesin_L1" TIDAK dijawab.
for (const perintah of daftarCommand) {
    const namaCommand = perintah.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    perintah.polaCocok = new RegExp('^\\s*' + namaCommand + '\\s*$');
}

// =============================================================
// DIPANGGIL DARI server.js
// =============================================================
module.exports = function pasangCommand({ bot, chatId, topics }) {
    for (const perintah of daftarCommand) {
        bot.onText(perintah.polaCocok, (pesan) => jalankan(bot, chatId, topics, perintah, pesan));
    }
    console.log('wafer aktif · ' + daftarCommand.length + ' perintah terdaftar');
};

// =============================================================
// HANDLER — dijalankan kalau pesan cocok
// =============================================================
async function jalankan(bot, chatId, topics, perintah, pesan) {
    const topicTujuan = Number(topics[perintah.topic] && topics[perintah.topic].id);
    const topicAsal = Number(pesan.message_thread_id);

    // Hanya jalan di topic wafer (185).
    if (Number(pesan.chat.id) !== Number(chatId) || topicAsal !== topicTujuan) {
        console.log(`${perintah.name} diabaikan · topic tidak sesuai`);
        return;
    }

    let isiPesan;

    try {
        const hasilAmbil = await ambilTeksDenganCache(perintah);
        isiPesan = hasilAmbil.teks;

        if (hasilAmbil.sumber === 'db') {
            console.log(`${perintah.name}: query database selesai`);
        } else if (hasilAmbil.sumber === 'cache') {
            console.log(`${perintah.name}: menggunakan cache ${hasilAmbil.umur} detik lalu`);
        } else {
            console.log(`${perintah.name}: ikut menunggu query`);
        }
    } catch (err) {
        console.error(`gagal memuat ${perintah.name}:`, err.message);
        isiPesan = `⚠️ <b>Gagal ambil data ${perintah.name}</b>\n<code>${htmlAman(err.message)}</code>`;
    }

    try {
        const pesanTerkirim = await bot.sendMessage(chatId, isiPesan, {
            parse_mode: 'HTML',
            message_thread_id: topicTujuan,
        });
        console.log(`send berhasil · topic ${topicTujuan} · id ${pesanTerkirim.message_id}`);
    } catch (err) {
        console.error(`send gagal · ${perintah.name}:`, err.code || '', '|', err.message);
    }
}

// =============================================================
// CACHE + ANTI-BENTROK (10 detik)
// =============================================================
function ambilTeksDenganCache(perintah) {
    const dataLama = simpananHasil.get(perintah.name);

    if (dataLama && !dataLama.selesai) {
        return dataLama.janji.then((teks) => ({ teks, sumber: 'tunggu', umur: 0 }));
    }

    if (dataLama && Date.now() - dataLama.waktu < lamaCache) {
        const umur = Math.round((Date.now() - dataLama.waktu) / 1000);
        return dataLama.janji.then((teks) => ({ teks, sumber: 'cache', umur }));
    }

    const janjiQuery = pilihFungsiStatus(perintah).catch((err) => {
        simpananHasil.delete(perintah.name);
        throw err;
    });
    simpananHasil.set(perintah.name, { waktu: Date.now(), selesai: false, janji: janjiQuery });

    return janjiQuery.then((teks) => {
        simpananHasil.set(perintah.name, {
            waktu: Date.now(),
            selesai: true,
            janji: Promise.resolve(teks),
        });
        return { teks, sumber: 'db', umur: 0 };
    });
}

// Pilih fungsi pembuat laporan berdasarkan "gaya".
function pilihFungsiStatus(perintah) {
    if (perintah.gaya === 'renceng_tray') return statusL2a(perintah);
    if (perintah.gaya === 'l2b') return statusL2b(perintah);
    if (perintah.gaya === 'wafer_l1') return statusL1(perintah);
    if (perintah.gaya === 'wafer_l2') return statusL2(perintah);
    if (perintah.gaya === 'wafer_l6') return statusL6(perintah);
    if (perintah.gaya === 'wafer_l7') return statusL7(perintah);
    return statusL5(perintah);
}

// =============================================================
// FUNGSI LAMA (masih disimpan, walaupun tidak dipakai wafer)
// =============================================================
async function statusL5(perintah) {
    const sqlDataMesin = `
    SELECT DISTINCT ON (sensorcode)
           sensorcode, datetime, status, jam
      FROM "${namaSchema}".t_packing_machine
     WHERE sensorcode ~ $1
     ORDER BY sensorcode, datetime DESC`;

    const sqlDataCounter = `
    SELECT ${kolomCounter} AS nilai
      FROM "${namaSchema}".t_packing_line_counter
     WHERE sensorcode = $1
     ORDER BY datetime DESC
     LIMIT 1`;

    const [hasilMesin, hasilCounter] = await Promise.all([
        koneksiDb.query(sqlDataMesin, [perintah.pola]),
        koneksiDb.query(sqlDataCounter, [perintah.counter]),
    ]);

    const daftarBaris = hasilMesin.rows.sort((a, b) => urutAngka(a.sensorcode, b.sensorcode));

    if (!daftarBaris.length) {
        return [
            '🏭 MAYORA | MONITORING MESIN',
            '',
            `📊 ${perintah.judul}`,
            '',
            'Data mesin tidak ditemukan.',
        ].join('\n');
    }

    const blokTeksMesin = daftarBaris.map((baris) => {
        const label = statusKeLabel(baris.status);
        return `⚙️ Mesin ${ambilKodeMesin(baris.sensorcode)} — ${label.ikon} ${label.teks}\n⏱️ Durasi: ${formatJam(baris.jam)} jam`;
    });

    const nilaiCounter = hasilCounter.rows.length ? formatAngka(hasilCounter.rows[0].nilai) : '-';

    return [
        '🏭 MAYORA | MONITORING MESIN',
        '',
        `📊 ${perintah.judul}`,
        '━━━━━━━━━━━━━━',
        '',
        blokTeksMesin.join('\n\n'),
        '━━━━━━━━━━━━━━',
        `🔢 ${perintah.labelCounter}: <b>${nilaiCounter}</b>`,
    ].join('\n');
}

async function statusL2a(perintah) {
    const sqlDataMesin = `
    SELECT DISTINCT ON (sensorcode)
           sensorcode, datetime, status, jam
      FROM "${namaSchema}".t_packing_machine
     WHERE sensorcode ~ $1
     ORDER BY sensorcode, datetime DESC`;

    const sqlDataCounter = `
    SELECT DISTINCT ON (sensorcode)
           sensorcode, ${kolomCounter} AS nilai
      FROM "${namaSchema}".t_packing_line_counter
     WHERE sensorcode = ANY($1::text[])
     ORDER BY sensorcode, datetime DESC`;

    const [hasilMesin, hasilCounter] = await Promise.all([
        koneksiDb.query(sqlDataMesin, [perintah.pola]),
        koneksiDb.query(sqlDataCounter, [perintah.counters]),
    ]);

    const daftarBaris = hasilMesin.rows.sort((a, b) => urutAngka(a.sensorcode, b.sensorcode));

    const petaNilai = {};
    for (const baris of hasilCounter.rows) {
        petaNilai[baris.sensorcode] = Number(baris.nilai) || 0;
    }

    const [sensorRenceng, sensorTray] = perintah.counters;
    const nilaiRenceng = petaNilai[sensorRenceng] || 0;
    const nilaiTray = petaNilai[sensorTray] || 0;

    const blokTeksMesin = daftarBaris.map((baris) => {
        const label = statusKeLabel(baris.status);
        return `⚙️ Mesin ${ambilKodeMesin(baris.sensorcode)} — ${label.ikon} ${label.teks}\n⏱️ Durasi: ${formatJam(baris.jam)} jam`;
    });

    return [
        '🏭 MAYORA | MONITORING MESIN',
        '━━━━━━━━━━━━━━',
        '',
        `📊 ${perintah.judul}`,
        perintah.subjudul,
        '━━━━━━━━━━━━━━',
        '',
        blokTeksMesin.length ? blokTeksMesin.join('\n\n') : 'Data mesin tidak ditemukan.',
        '',
        '━━━━━━━━━━━━━━',
        `📦 ${perintah.judulCounter}`,
        `• Renceng: ${formatAngka(nilaiRenceng)}`,
        `• Tray: ${formatAngka(nilaiTray)}`,
        `🔢 Total Renceng&amp;Tray: <b>${formatAngka(nilaiRenceng + nilaiTray)}</b>`,
    ].join('\n');
}

async function statusL2b(perintah) {
    const sqlDataMesin = `
    SELECT DISTINCT ON (sensorcode)
           sensorcode, datetime, status, jam
      FROM "${namaSchema}".t_packing_machine
     WHERE sensorcode ~ $1
     ORDER BY sensorcode, datetime DESC`;

    const sqlDataCounter = `
    SELECT DISTINCT ON (sensorcode)
           sensorcode, ${kolomCounter} AS nilai
      FROM "${namaSchema}".t_packing_line_counter
     WHERE sensorcode = ANY($1::text[])
     ORDER BY sensorcode, datetime DESC`;

    const [hasilMesin, hasilCounter] = await Promise.all([
        koneksiDb.query(sqlDataMesin, [perintah.pola]),
        koneksiDb.query(sqlDataCounter, [perintah.counters]),
    ]);

    const daftarBaris = hasilMesin.rows.sort((a, b) => urutAngka(a.sensorcode, b.sensorcode));

    const petaNilai = {};
    for (const baris of hasilCounter.rows) {
        petaNilai[baris.sensorcode] = Number(baris.nilai) || 0;
    }

    const [sensorRenceng, sensorTray] = perintah.counters;
    const nilaiRenceng = petaNilai[sensorRenceng] || 0;
    const nilaiTray = petaNilai[sensorTray] || 0;

    const blokTeksMesin = daftarBaris.map((baris) => {
        const label = statusKeLabel(baris.status);
        return `⚙️ Mesin ${ambilKodeMesin(baris.sensorcode)} — ${label.ikon} ${label.teks}\n⏱️ Durasi: ${formatJam(baris.jam)} jam`;
    });

    return [
        '🏭 MAYORA | MONITORING MESIN',
        '━━━━━━━━━━━━━━',
        '',
        `📊 ${perintah.judul}`,
        perintah.subjudul,
        '━━━━━━━━━━━━━━',
        '',
        blokTeksMesin.length ? blokTeksMesin.join('\n\n') : 'Data mesin tidak ditemukan.',
        '',
        '━━━━━━━━━━━━━━',
        `📦 ${perintah.judulCounter}`,
        `🔢 Counter Tray: ${formatAngka(nilaiTray)}`,
    ].join('\n');
}

// =============================================================
// WAFER L1 & L2 — pakai satu fungsi bersama
// =============================================================
async function statusWaferLine(perintah) {
    // Query memakai regex (cadangan kalau "daftar" tidak diisi).
    const sqlDataMesinRegex = `
    SELECT DISTINCT ON (sensorcode)
           sensorcode, datetime, status, jam, counter
      FROM "${namaSchema}".t_packing_machine
     WHERE sensorcode ~ $1
     ORDER BY sensorcode, datetime DESC`;

    // Query counter paling baru untuk line ini.
    const sqlDataCounter = `
    SELECT ${kolomCounter} AS nilai
      FROM "${namaSchema}".t_packing_line_counter
     WHERE sensorcode = $1
     ORDER BY datetime DESC
     LIMIT 1`;

    // Query memakai daftar sensor eksplisit (ini yang dipakai sekarang).
    // Cara ini membuat index database terpakai, jadi lebih cepat.
    const sqlDataMesinDaftar = `
    SELECT DISTINCT ON (sensorcode)
           sensorcode, datetime, status, jam, counter
      FROM "${namaSchema}".t_packing_machine
     WHERE sensorcode = ANY($1::text[])
     ORDER BY sensorcode, datetime DESC`;

    const pakaiDaftar = Array.isArray(perintah.daftar) && perintah.daftar.length > 0;

    const [hasilMesin, hasilCounter] = await Promise.all([
        koneksiDb.query(
            pakaiDaftar ? sqlDataMesinDaftar : sqlDataMesinRegex,
            [pakaiDaftar ? perintah.daftar : perintah.pola]
        ),
        koneksiDb.query(sqlDataCounter, [perintah.counter]),
    ]);

    let daftarBaris;

    if (pakaiDaftar) {
        // Susun peta: sensorcode -> baris datanya.
        const petaMesin = new Map(hasilMesin.rows.map((baris) => [baris.sensorcode, baris]));

        // Ikuti urutan daftar. Kalau sensor tidak ada di DB, isi dengan 0 / MATI.
        daftarBaris = perintah.daftar.map((sensor) => petaMesin.get(sensor) || {
            sensorcode: sensor,
            status: 'STOP',
            jam: 0,
            counter: 0,
        });
    } else {
        daftarBaris = hasilMesin.rows.sort((a, b) => urutAngka(a.sensorcode, b.sensorcode));
    }

    const blokTeksMesin = daftarBaris.map((baris) => {
        const label = statusKeLabel(baris.status);
        return [
            `⚙️ Mesin ${ambilKodeMesin(baris.sensorcode)} — ${label.ikon} ${label.teks}`,
            `⏱️ Durasi: ${formatJam(baris.jam)} jam`,
            `🔢 Counter: ${formatAngka(baris.counter)}`,
        ].join('\n');
    });

    const nilaiCarton = hasilCounter.rows.length ? formatAngka(hasilCounter.rows[0].nilai) : '-';

    return [
        '🏭 MAYORA | MONITORING MESIN',
        '━━━━━━━━━━━━━━',
        '',
        `📊 ${perintah.judul}`,
        perintah.subjudul,
        '━━━━━━━━━━━━━━',
        '',
        blokTeksMesin.length ? blokTeksMesin.join('\n\n') : 'Data mesin tidak ditemukan.',
        '',
        '━━━━━━━━━━━━━━',
        `📦 ${perintah.judulCounter}`,
        `• Carton: ${nilaiCarton}`,
    ].join('\n');
}

// Nama fungsi mengikuti line, isinya tetap memanggil fungsi bersama.
function statusL1(perintah) {
    return statusWaferLine(perintah);
}

function statusL2(perintah) {
    return statusWaferLine(perintah);
}

// =============================================================
// WAFER L6 — tanpa counter per mesin
// =============================================================
async function statusL6(perintah) {
    // 1. Ambil data F1..F10 (baris paling baru per sensorcode).
    const hasilMesin = await koneksiDb.query(`
        SELECT DISTINCT ON (sensorcode)
               sensorcode, status, jam
          FROM "${namaSchema}".t_packing_machine
         WHERE sensorcode = ANY($1::text[])
         ORDER BY sensorcode, datetime DESC
    `, [perintah.daftar]);

    // 2. Ambil counter LINE_6 (baris paling baru).
    const hasilCounter = await koneksiDb.query(`
        SELECT ${kolomCounter} AS nilai
          FROM "${namaSchema}".t_packing_line_counter
         WHERE sensorcode = $1
         ORDER BY datetime DESC
         LIMIT 1
    `, [perintah.counter]);

    // 3. Urutkan F1, F2, ... F10.
    const daftarBaris = hasilMesin.rows.sort((a, b) => urutAngka(a.sensorcode, b.sensorcode));

    // 4. Susun blok tiap mesin: cukup status + durasi.
    let isiMesin = '';
    for (const baris of daftarBaris) {
        const label = statusKeLabel(baris.status);
        isiMesin += `⚙️ Mesin ${ambilKodeMesin(baris.sensorcode)} — ${label.ikon} ${label.teks}\n`;
        isiMesin += `⏱️ Durasi: ${formatJam(baris.jam)} jam\n\n`;
    }

    const nilaiCounter = hasilCounter.rows.length ? formatAngka(hasilCounter.rows[0].nilai) : '-';

    // 5. Gabungkan jadi satu pesan.
    return [
        '🏭 MAYORA | MONITORING MESIN',
        '━━━━━━━━━━━━━━',
        '',
        `📊 ${perintah.judul}`,
        perintah.subjudul,
        '━━━━━━━━━━━━━━',
        '',
        isiMesin ? isiMesin.trimEnd() : 'Data mesin tidak ditemukan.',
        '',
        '━━━━━━━━━━━━━━',
        `🔢 ${perintah.labelCounter}: ${nilaiCounter}`,
    ].join('\n');
}

// =============================================================
// WAFER L7 — urutan A3, B5, G1..G8 (ikut perintah.daftar)
// =============================================================
async function statusL7(perintah) {
    // 1. Ambil data mesin tcw7_* (baris paling baru per sensorcode).
    const hasilMesin = await koneksiDb.query(`
        SELECT DISTINCT ON (sensorcode)
               sensorcode, status, jam
          FROM "${namaSchema}".t_packing_machine
         WHERE sensorcode = ANY($1::text[])
         ORDER BY sensorcode, datetime DESC
    `, [perintah.daftar]);

    // 2. Ambil counter LINE_7 (baris paling baru).
    const hasilCounter = await koneksiDb.query(`
        SELECT ${kolomCounter} AS nilai
          FROM "${namaSchema}".t_packing_line_counter
         WHERE sensorcode = $1
         ORDER BY datetime DESC
         LIMIT 1
    `, [perintah.counter]);

    // 3. Susun peta sensorcode -> baris datanya.
    const petaMesin = new Map(hasilMesin.rows.map((baris) => [baris.sensorcode, baris]));

    // 4. Tampilkan mengikuti urutan daftar, bukan diurutkan ulang.
    let isiMesin = '';
    for (const sensor of perintah.daftar) {
        const baris = petaMesin.get(sensor) || { sensorcode: sensor, status: 'STOP', jam: 0 };
        const label = statusKeLabel(baris.status);
        isiMesin += `⚙️ Mesin ${ambilKodeMesin(baris.sensorcode)} — ${label.ikon} ${label.teks}\n`;
        isiMesin += `⏱️ Durasi: ${formatJam(baris.jam)} jam\n\n`;
    }

    const nilaiCounter = hasilCounter.rows.length ? formatAngka(hasilCounter.rows[0].nilai) : '-';

    // 5. Gabungkan jadi satu pesan.
    return [
        '🏭 MAYORA | MONITORING MESIN',
        '━━━━━━━━━━━━━━',
        '',
        `📊 ${perintah.judul}`,
        perintah.subjudul,
        '━━━━━━━━━━━━━━',
        '',
        isiMesin.trimEnd(),
        '',
        '━━━━━━━━━━━━━━',
        `🔢 ${perintah.labelCounter}: ${nilaiCounter}`,
    ].join('\n');
}

// =============================================================
// FUNGSI PEMBANTU
// =============================================================

// RUNNING / NYALA -> hijau. STOP / MATI -> merah.
function statusKeLabel(status) {
    const bersih = String(status || '').trim().toUpperCase();
    if (bersih === 'RUNNING' || bersih === 'NYALA') return { ikon: '🟢', teks: 'Nyala' };
    if (bersih === 'STOP' || bersih === 'MATI') return { ikon: '🔴', teks: 'Mati' };
    return { ikon: '⚪', teks: status ? htmlAman(status) : '-' };
}

// "tcw7_G1" -> "G1"
function ambilKodeMesin(sensorcode) {
    const teks = String(sensorcode);
    const posisi = teks.lastIndexOf('_');
    return posisi >= 0 ? teks.slice(posisi + 1) : teks;
}

// Urut F1, F2, ... F10 (bukan F1, F10, F2)
function urutAngka(a, b) {
    const nomorA = Number((String(a).match(/(\d+)$/) || [0, 0])[1]);
    const nomorB = Number((String(b).match(/(\d+)$/) || [0, 0])[1]);
    return nomorA - nomorB || String(a).localeCompare(String(b));
}

// 2.85 -> "2.85", null -> "0.00"
function formatJam(nilai) {
    const angka = Number(nilai);
    return (Number.isFinite(angka) ? angka : 0).toFixed(2);
}

// 2210 -> "2.210"
function formatAngka(nilai) {
    if (nilai === null || nilai === undefined) return '-';
    const angka = Number(nilai);
    return Number.isFinite(angka) ? angka.toLocaleString('id-ID') : String(nilai);
}

function htmlAman(teks) {
    return String(teks).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// Dipakai untuk tes dari terminal
module.exports._internal = {
    daftarCommand,
    statusL5,
    statusL2a,
    statusL2b,
    statusWaferLine,
    statusL1,
    statusL2,
    statusL6,
    statusL7,
    ambilTeksDenganCache,
};
