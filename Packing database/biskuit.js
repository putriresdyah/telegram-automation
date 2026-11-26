// =============================================================
// biskuit.js — status mesin Biskuit (L5, L2a, L2b)
// =============================================================
// Dipasang dari server.js dengan 1 baris:
//   require('./biskuit')({ bot, chatId: CHAT_ID, topics: TOPICS });
//
// Dua tabel yang dipakai:
//   t_packing_machine       -> status & durasi tiap mesin
//   t_packing_line_counter  -> total counter tiap line
// =============================================================

const koneksiDb = require('../db');

// Schema di database bernama "1118" (pakai tanda kutip karena diawali angka)
const namaSchema = '1118';

// Kolom counter yang ditampilkan.
// LINE_5 memakai cntr_carton (cntr_bandet selalu 0).
const kolomCounter = 'cntr_carton';

// Hasil query dipakai ulang maksimal 10 detik.
// Data mesin masuk tiap ±1 menit, jadi 10 detik masih aman.
const lamaCache = 10000;

// Tempat menyimpan hasil sementara: nama command -> { waktu, selesai, janji }
const simpananHasil = new Map();

// -------------------------------------------------------------
// Daftar command milik Biskuit
// -------------------------------------------------------------
// "pola" adalah aturan regex untuk database (Postgres).
// Contoh ^Line5_E[0-9]+$ artinya:
//   diawali "Line5_E", diakhiri angka, huruf besar/kecil dibedakan.
const daftarCommand = [
    {
        name: 'status_mesin_L5',
        topic: 'biskuit',
        judul: 'STATUS MESIN BISCUIT LINE 5',
        pola: '^Line5_E[0-9]+$',
        counter: 'LINE_5',
        labelCounter: 'Counter L5',
    },
    {
        name: 'status_mesin_L2a',
        topic: 'biskuit',
        judul: 'STATUS MESIN PACKING L2A',
        subjudul: '⚙️ Mesin Bungkus',
        pola: '^Line2a_B[0-9]+$',
        counters: ['LINE_2A_RENCENG', 'LINE_2A_TRAY'],
        judulCounter: 'DATA COUNTER L2A',
        gaya: 'renceng_tray',
    },
    {
        name: 'status_mesin_L2b',
        topic: 'biskuit',
        judul: 'STATUS MESIN PACKING L2B',
        subjudul: '⚙️ Mesin Bungkus / MALCOK',
        pola: '^Line2b_B[0-9]+$',
        counters: ['LINE_2B_RENCENG', 'LINE_2B_TRAY'],
        judulCounter: 'DATA COUNTER L2B',
        gaya: 'l2b',
    },
];

// Buat pola pencocokan pesan Telegram.
// Tanpa tanda "i" -> huruf besar/kecil harus persis.
// \s* di depan/belakang -> spasi tambahan tidak menyebabkan gagal.
// Sengaja TIDAK pakai "/?" supaya "/status_mesin_L5" TIDAK dijawab.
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
    console.log('biskuit aktif · ' + daftarCommand.length + ' perintah terdaftar');
};

// =============================================================
// HANDLER — dijalankan kalau pesan cocok
// =============================================================
async function jalankan(bot, chatId, topics, perintah, pesan) {
    const topicTujuan = Number(topics[perintah.topic] && topics[perintah.topic].id);
    const topicAsal = Number(pesan.message_thread_id);

    // Hanya jalan di topic miliknya (biskuit = 62).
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
// CACHE + ANTI-BENTROK
// 10 pesan masuk bersamaan -> cukup 1 query ke database.
// =============================================================
function ambilTeksDenganCache(perintah) {
    const dataLama = simpananHasil.get(perintah.name);

    // Query masih berjalan -> ikut menunggu hasil yang sama.
    if (dataLama && !dataLama.selesai) {
        return dataLama.janji.then((teks) => ({ teks, sumber: 'tunggu', umur: 0 }));
    }

    // Hasil masih segar -> pakai ulang.
    if (dataLama && Date.now() - dataLama.waktu < lamaCache) {
        const umur = Math.round((Date.now() - dataLama.waktu) / 1000);
        return dataLama.janji.then((teks) => ({ teks, sumber: 'cache', umur }));
    }

    // Belum ada / sudah kedaluwarsa -> query baru.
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

// Pilih fungsi pembuat laporan berdasarkan "gaya" di daftarCommand.
function pilihFungsiStatus(perintah) {
    if (perintah.gaya === 'renceng_tray') return statusL2a(perintah);
    if (perintah.gaya === 'l2b') return statusL2b(perintah);
    return statusL5(perintah);
}

// =============================================================
// STATUS LINE 5
// =============================================================
async function statusL5(perintah) {
    // Ambil baris PALING BARU untuk tiap sensorcode (tanpa batas waktu).
    const sqlDataMesin = `
    SELECT DISTINCT ON (sensorcode)
           sensorcode, datetime, status, jam
      FROM "${namaSchema}".t_packing_machine
     WHERE sensorcode ~ $1
     ORDER BY sensorcode, datetime DESC`;

    // Baris counter paling baru.
    const sqlDataCounter = `
    SELECT ${kolomCounter} AS nilai
      FROM "${namaSchema}".t_packing_line_counter
     WHERE sensorcode = $1
     ORDER BY datetime DESC
     LIMIT 1`;

    // Dua query dijalankan bersamaan supaya lebih cepat.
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

// =============================================================
// STATUS L2A — dua counter: Renceng + Tray
// =============================================================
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

    // Ubah hasil query jadi peta:
    // { LINE_2A_RENCENG: 12, LINE_2A_TRAY: 34 }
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

// =============================================================
// STATUS L2B — format MALCOK (tanpa baris total)
// =============================================================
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
        `• Total Renceng Leg A&amp;B: ${formatAngka(nilaiRenceng)}`,
        `🔢 Counter Tray: ${formatAngka(nilaiTray)}`,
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

// "Line5_E10" -> "E10" (ambil bagian setelah underscore terakhir)
function ambilKodeMesin(sensorcode) {
    const teks = String(sensorcode);
    const posisi = teks.lastIndexOf('_');
    return posisi >= 0 ? teks.slice(posisi + 1) : teks;
}

// Urut E1, E2, ... E10 (bukan E1, E10, E2)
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
    ambilTeksDenganCache,
};
