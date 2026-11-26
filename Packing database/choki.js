// =============================================================
// choki.js — laporan counter Choki
// =============================================================
// Data yang dipakai HANYA dari tabel t_packing_line_counter.
// Tidak memakai t_packing_machine sama sekali.
//
// Dipasang dari server.js dengan 1 baris:
//   require('./choki')({ bot, chatId: CHAT_ID, topics: TOPICS });
// =============================================================

// Ambil koneksi database yang sudah dibuat di db.js
const koneksiDb = require('../db');

// Nama schema di database. Angka 1118 harus pakai tanda kutip
// karena dia diawali angka.
const namaSchema = '1118';

// Kolom yang berisi angka counter
const kolomCounter = 'cntr_carton';

// Hasil query dipakai ulang maksimal 10 detik.
const lamaCache = 10000;

// Tempat menyimpan hasil query sementara.
// Bentuknya: nama command -> { waktu, selesai, janji }
const simpananHasil = new Map();

// -------------------------------------------------------------
// Daftar command milik file ini
// -------------------------------------------------------------
const daftarCommand = [
    {
        name: 'laporan_counter_choki',   // harus sama dengan help choki di server.js
        topic: 'choki',
        judul: 'LAPORAN COUNTER CHOKI',
        counter: 'LINE_1_CHOKI',         // sensorcode di t_packing_line_counter
        gaya: 'counter_choki',
    },
];

// Buat pola pencocokan pesan untuk tiap command.
// Tanpa tanda "i", jadi huruf besar/kecil harus persis.
// spasi di depan/belakang dibolehkan oleh \s*
// Sengaja TIDAK pakai "/?" supaya "/laporan_counter_choki" TIDAK dijawab.
for (const perintah of daftarCommand) {
    const namaCommand = perintah.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    perintah.polaCocok = new RegExp('^\\s*' + namaCommand + '\\s*$');
}

// =============================================================
// DIPANGGIL DARI server.js
// =============================================================
// Nama di dalam kurung (bot, chatId, topics) tetap karena
// server.js mengirim tiga hal itu.
module.exports = function pasangCommand({ bot, chatId, topics }) {
    for (const perintah of daftarCommand) {
        bot.onText(perintah.polaCocok, (pesan) => jalankan(bot, chatId, topics, perintah, pesan));
    }
    console.log('choki aktif · ' + daftarCommand.length + ' perintah terdaftar');
};

// =============================================================
// HANDLER — dijalankan kalau pesan cocok
// =============================================================
async function jalankan(bot, chatId, topics, perintah, pesan) {
    // Topic tujuan diambil dari pengaturan server.js (choki = 312).
    const topicTujuan = Number(topics[perintah.topic] && topics[perintah.topic].id);

    // Topic asal diambil dari pesan yang diketik orang.
    const topicAsal = Number(pesan.message_thread_id);

    // Hanya jalan di topic choki.
    // Topic lain -> diam, tidak query database, tidak kirim apa-apa.
    if (Number(pesan.chat.id) !== Number(chatId) || topicAsal !== topicTujuan) {
        console.log(`${perintah.name} diabaikan · topic tidak sesuai`);
        return;
    }

    let isiPesan;

    try {
        // Ambil teks laporan (bisa dari DB, bisa dari cache).
        const hasilAmbil = await ambilTeksDenganCache(perintah);
        isiPesan = hasilAmbil.teks;

        // Kasih tahu di terminal dari mana datanya.
        if (hasilAmbil.sumber === 'db') {
            console.log(`${perintah.name}: query database selesai`);
        } else if (hasilAmbil.sumber === 'cache') {
            console.log(`${perintah.name}: menggunakan cache ${hasilAmbil.umur} detik lalu`);
        } else {
            console.log(`${perintah.name}: ikut menunggu query`);
        }
    } catch (err) {
        // Kalau database error, tetap kirim pesan error ke Telegram.
        console.error(`gagal memuat ${perintah.name}:`, err.message);
        isiPesan = `⚠️ <b>Gagal ambil data ${perintah.name}</b>\n<code>${htmlAman(err.message)}</code>`;
    }

    try {
        // Kirim ke grup yang sama, ke topic tujuan.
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
// Kalau 5 orang mengetik command bersamaan,
// cukup 1 query database. Yang lain ikut menunggu hasilnya.
function ambilTeksDenganCache(perintah) {
    const dataLama = simpananHasil.get(perintah.name);

    // Kasus A: query masih berjalan -> ikut menunggu janji yang sama.
    if (dataLama && !dataLama.selesai) {
        return dataLama.janji.then((teks) => ({ teks, sumber: 'tunggu', umur: 0 }));
    }

    // Kasus B: hasil masih segar -> pakai ulang, jangan query lagi.
    if (dataLama && Date.now() - dataLama.waktu < lamaCache) {
        const umur = Math.round((Date.now() - dataLama.waktu) / 1000);
        return dataLama.janji.then((teks) => ({ teks, sumber: 'cache', umur }));
    }

    // Kasus C: belum ada / sudah kedaluwarsa -> buat query baru.
    const janjiQuery = pilihFungsiStatus(perintah).catch((err) => {
        // Kalau query gagal, hapus cache supaya tidak menyimpan error.
        simpananHasil.delete(perintah.name);
        throw err;
    });

    simpananHasil.set(perintah.name, {
        waktu: Date.now(),
        selesai: false,
        janji: janjiQuery,
    });

    return janjiQuery.then((teks) => {
        simpananHasil.set(perintah.name, {
            waktu: Date.now(),
            selesai: true,
            janji: Promise.resolve(teks),
        });
        return { teks, sumber: 'db', umur: 0 };
    });
}

// Cuma satu command, jadi router-nya satu baris.
function pilihFungsiStatus(perintah) {
    return laporanCounterChoki(perintah);
}

// =============================================================
// LAPORAN COUNTER CHOKI
// =============================================================
async function laporanCounterChoki(perintah) {
    // Ambil cntr_carton paling baru untuk sensorcode LINE_1_CHOKI.
    const hasilQueryCounter = await koneksiDb.query(`
        SELECT ${kolomCounter} AS nilai
          FROM "${namaSchema}".t_packing_line_counter
         WHERE sensorcode = $1
         ORDER BY datetime DESC
         LIMIT 1
    `, [perintah.counter]);

    // Kalau ada baris, tampilkan angkanya. Kalau tidak, pakai "-".
    const nilaiCounter = hasilQueryCounter.rows.length
        ? formatAngka(hasilQueryCounter.rows[0].nilai)
        : '-';

    // Susun pesan baris per baris, lalu satukan dengan enter.
    return [
        '🏭 MAYORA | MONITORING MESIN',
        `📊 ${perintah.judul}`,
        '━━━━━━━━━━━━━━',
        '',
        '• COUNTER MESIN CHOKI',
        `🔢 Total Counter: ${nilaiCounter}`,
    ].join('\n');
}

// 2210 -> "2.210"
function formatAngka(nilai) {
    if (nilai === null || nilai === undefined) return '-';
    const angka = Number(nilai);
    return Number.isFinite(angka) ? angka.toLocaleString('id-ID') : String(nilai);
}

// Amankan karakter HTML supaya tidak merusak pesan.
function htmlAman(teks) {
    return String(teks)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

// Dipakai untuk tes dari terminal
module.exports._internal = {
    daftarCommand,
    laporanCounterChoki,
    ambilTeksDenganCache,
};
