// suhu dan kelembapan lewat mqtt
// datanya dikirim Node-RED ke broker, lalu dibaca bot ini
// bot cuma menyimpan pesan paling baru, bukan mengambil dari database

const mqtt = require('mqtt');

const alamatBroker = process.env.MQTT_URL;

// Alamat topik dibaca dari .env.
// Kuncinya sengaja sama dengan name di daftarCommand.
const daftarTopikMqtt = {
  mixer_vertikal: process.env.MQTT_TOPIK_SUHU_MIXER,
  malkist_line_2b: process.env.MQTT_TOPIK_SUHU_MALKIST2B,
  packing_tcw_line7: process.env.MQTT_TOPIK_SUHU_TCW,
  oven_panel_line5: process.env.MQTT_TOPIK_SUHU_OVEN,
};

const topikAktif = Object.values(daftarTopikMqtt).filter(Boolean);

// Daftar command.
// name  = kata yang diketik di Telegram
// topic = topic Telegram tujuannya
// judul = tulisan di dalam pesan
const daftarCommand = [
    {
        name: 'mixer_vertikal',
        topic: 'suhu',
        judul: 'MIXER VERTIKAL-MALKIST CK',
    },
    {
        name: 'malkist_line_2b',
        topic: 'suhu',
        judul: 'PACKING MALKIST LINE 2B',
    },
    {
        name: 'packing_tcw_line7',
        topic: 'suhu',
        judul: 'PACKING TCW LINE 7',
    },
    {
        name: 'oven_panel_line5',
        topic: 'suhu',
        judul: 'OVEN PANEL LINE 5',
    },
];

// Tempat menyimpan data paling baru.
// Nanti isinya seperti: { mixer_vertikal: { rh: ..., suhu: ... } }
let dataTerakhir = {};

// ==========================================================
// Fungsi kecil ditaruh dulu.
// Yang dipanggil ditulis lebih dulu, baru yang memanggil.
// ==========================================================

function formatAngka(nilai) {
  const angka = Number(nilai);
  return Number.isFinite(angka) ? angka.toFixed(2) : '-';
}

// Cari nama command dari topik MQTT yang masuk.
function cariKunci(topik) {
  for (const [kunci, alamat] of Object.entries(daftarTopikMqtt)) {
    if (alamat === topik) {
      return kunci;
    }
  }
  return null;
}

// Simpan data ke kotak milik command itu.
function simpanData(kunci, teks) {
  // Node-RED kirim "false" kalau sudah 10 menit tidak ada data.
  // Jangan dibaca sebagai angka.
  if (teks === 'false' || teks === '0') {
    const kotakLama = dataTerakhir[kunci];
    const sudahTidakAda = kotakLama != null && kotakLama.status === false;

    if (kotakLama == null) {
      dataTerakhir[kunci] = { rh: null, suhu: null, waktu: null };
    }
    dataTerakhir[kunci].status = false;

    if (sudahTidakAda === false) {
      console.log(kunci + ': tidak ada data selama 10 menit');
    }
    return;
  }

  // Oven kirim angka polos, misal "27.7".
  // Itu temperatur saja, bukan kelembapan.
  const angkaPolos = Number(teks);
  if (Number.isFinite(angkaPolos)) {
    const kotakMasihKosong = dataTerakhir[kunci] == null;

    dataTerakhir[kunci] = {
      rh: null,
      suhu: angkaPolos,
      status: true,
      waktu: Date.now(),
    };

    if (kotakMasihKosong === true) {
      console.log('data diterima · ' + kunci + ' · suhu ' + angkaPolos + ' °C (tanpa RH)');
    }
    return;
  }

  // Data lain berupa json, misal {"RH": 50, "TEMPERATURE": 30}.
  try {
    const data = JSON.parse(teks);
    const kotakMasihKosong = dataTerakhir[kunci] == null;

    dataTerakhir[kunci] = {
      rh: data.RH ?? data.rh ?? data.humidity,
      suhu: data.TEMPERATURE ?? data.temperature ?? data.temp,
      status: true,
      waktu: Date.now(),
    };

    if (kotakMasihKosong === true) {
      console.log(
        'data diterima · ' + kunci + ' · RH=' + dataTerakhir[kunci].rh +
        ' | SUHU=' + dataTerakhir[kunci].suhu
      );
    }
  } catch (err) {
    console.log('pesan suhu tidak valid: ' + teks);
  }
}

// Nyambung ke broker dan mendengarkan semua topik suhu.
// Fungsi ini ditulis sebelum dipanggil di bawah.
function hubungkanMqtt() {
  const klienMqtt = mqtt.connect(alamatBroker, {
    reconnectPeriod: 5000,
    connectTimeout: 10000,
  });

  klienMqtt.on('connect', () => {
    console.log('mqtt suhu terhubung');

    klienMqtt.subscribe(topikAktif, (err) => {
      if (err) {
        console.log('gagal berlangganan suhu: ' + err.message);
      } else {
        console.log('suhu mendengarkan: ' + topikAktif.join(', '));
      }
    });
  });

  klienMqtt.on('error', (err) => {
    console.log('mqtt suhu error: ' + err.message);
  });

  klienMqtt.on('message', (topik, isi) => {
    const kunci = cariKunci(topik);
    if (kunci == null) {
      return;
    }
    simpanData(kunci, isi.toString().trim());
  });
}

if (!alamatBroker || topikAktif.length === 0) {
  console.log('topik suhu belum diisi · perintah tetap aktif, data kosong');
} else {
  hubungkanMqtt();
}

// Susun pesan laporan dari data paling baru.
async function laporanMixer(perintah) {
    const dataDipilih = dataTerakhir[perintah.name];

    // Belum pernah ada pesan, jangan tampilkan angka 0.
    if (dataDipilih == null) {
      return [
        '🏭 MONITORING SUHU & KELEMBAPAN',
        `📊 ${perintah.judul}`,
        '━━━━━━━━━━━━━━',
        'Menunggu data dari MQTT...',
      ].join('\n');
    }

    // Node-RED bilang sudah > 10 menit tidak kirim data.
    if (dataDipilih.status === false) {
      return [
        '🏭 MONITORING SUHU & KELEMBAPAN',
        `📊 ${perintah.judul}`,
        '━━━━━━━━━━━━━━',
        '⚠️ Tidak ada data masuk > 10 menit',
        'Cek Node-RED / koneksi MQTT.',
      ].join('\n');
    }

    // Oven cuma kirim temperatur, jadi baris RH tidak ditampilkan.
    if (dataDipilih.rh == null && dataDipilih.suhu != null) {
      return [
        '🏭 MONITORING SUHU & KELEMBAPAN',
        `📊 ${perintah.judul}`,
        '━━━━━━━━━━━━━━',
        `🌡️ Temperatur: ${formatAngka(dataDipilih.suhu)} °C`,
      ].join('\n');
    }

    return [
        '🏭 MONITORING SUHU & KELEMBAPAN',
        `📊 ${perintah.judul}`,
        '━━━━━━━━━━━━━━',
        `💧 RH: ${formatAngka(dataDipilih.rh)} %`,
        `🌡️ Temperatur: ${formatAngka(dataDipilih.suhu)} °C`,
    ].join('\n');
}

// ==========================================================
// Pola pesan Telegram dan pengiriman.
// ==========================================================

// Pola pesan Telegram.
// Tanpa slash, dan huruf harus persis.
// /mixer_vertikal atau MIXER_VERTIKAL tidak dijawab.
for (const perintah of daftarCommand) {
    const namaAman = perintah.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    perintah.polaCocok = new RegExp('^\\s*' + namaAman + '\\s*$');
}

async function jalankan(bot, chatId, topics, perintah, pesan) {
    const topicTujuan = Number(topics[perintah.topic] && topics[perintah.topic].id);
    const topicAsal = Number(pesan.message_thread_id);

    // Pesan dari grup lain atau topic lain tidak dikirim.
    if (Number(pesan.chat.id) !== Number(chatId) || topicAsal !== topicTujuan) {
        console.log(perintah.name + ' diabaikan · topic tidak sesuai');
        return;
    }

    const isiPesan = await laporanMixer(perintah);

    try {
        const pesanTerkirim = await bot.sendMessage(chatId, isiPesan, {
            parse_mode: 'HTML',
            message_thread_id: topicTujuan,
        });
        console.log('send berhasil · topic ' + topicTujuan + ' · id ' + pesanTerkirim.message_id);
    } catch (err) {
        console.log('send gagal · ' + perintah.name + ' · ' + (err.code || '') + ' ' + err.message);
    }
}

// Dipanggil dari server.js saat bot start.
module.exports = function pasangCommand({ bot, chatId, topics }) {
    for (const perintah of daftarCommand) {
        bot.onText(perintah.polaCocok, (pesan) => jalankan(bot, chatId, topics, perintah, pesan));
    }
    console.log('suhu aktif · ' + daftarCommand.length + ' perintah terdaftar');
};

// Dipakai untuk tes dari terminal, bukan untuk bot.
module.exports._internal = {
    daftarCommand,
    laporanMixer,
    getDataTerakhir: () => dataTerakhir,
};
