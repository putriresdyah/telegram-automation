// suhu dan kelembapan lewat mqtt
// datanya dikirim Node-RED ke broker, lalu dibaca bot ini
// bot cuma menyimpan pesan paling baru, bukan mengambil dari database

// Ambil library MQTT dan alat bantu modul.
const mqtt = require('mqtt');
const { pasangModul } = require('../alatModul');

// Alamat broker MQTT diambil dari .env.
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
    labelTopik: 'suhu',
    judul: 'MIXER VERTIKAL-MALKIST CK',
  },
  {
    name: 'malkist_line_2b',
    labelTopik: 'suhu',
    judul: 'PACKING MALKIST LINE 2B',
  },
  {
    name: 'packing_tcw_line7',
    labelTopik: 'suhu',
    judul: 'PACKING TCW LINE 7',
  },
  {
    name: 'oven_panel_line5',
    labelTopik: 'suhu',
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

// Ubah nilai jadi angka 2 desimal, atau '-' kalau tidak valid.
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

// Kalau alamat/topik belum diisi, jangan nyambung ke MQTT.
if (!alamatBroker || topikAktif.length === 0) {
  console.log('topik suhu belum diisi · perintah tetap aktif, data kosong');
} else {
  hubungkanMqtt();
}

// Susun pesan laporan dari data paling baru.
async function laporanMixer(perintah) {
  const dataDipilih = dataTerakhir[perintah.name];

  // Belum ada data, atau Node-RED bilang sudah > 10 menit tidak kirim data.
  if (dataDipilih == null || dataDipilih.status === false) {
    return `⚠️ Data Suhu ${perintah.judul} tidak tersedia`;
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
// Pasang perintah ke Telegram.
// ==========================================================

// Dipanggil dari server.js saat bot start.
module.exports = function pasangCommand({ bot, chatId, topics }) {
  pasangModul({
    bot,
    chatId,
    topics,
    namaModul: 'suhu',
    labelTopik: 'suhu',
    daftarCommand,
    buatLaporan: laporanMixer,
  });
};

// Dipakai untuk tes dari terminal, bukan untuk bot.
module.exports._internal = {
  daftarCommand,
  laporanMixer,
  getDataTerakhir: () => dataTerakhir,
};
