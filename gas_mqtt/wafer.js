// gas wafer lewat mqtt
// topic telegramnya satu (TOPIC_ID_GAS)
// yang beda cuma topik mqtt tiap line

// Ambil library MQTT dan alat bantu modul.
const mqtt = require('mqtt');
const { pasangModul } = require('../alatModul');

// Alamat broker MQTT diambil dari .env.
const alamatBroker = process.env.MQTT_URL;

// Daftar command ini yang paling sering diubah.
// name      = kata yang diketik di Telegram
// judul     = tulisan di dalam pesan
// namaLine  = nama untuk pesan "tidak tersedia"
// topikMqtt = alamat data yang dikirim Node-RED
const daftarCommand = [
    {
        name: 'wafer_line1',
        judul: 'WAFER LINE 1',
        namaLine: 'Wafer Line 1',
        topikMqtt: process.env.MQTT_TOPIK_GAS_WAFER_LINE1,
    },
    {
        name: 'wafer_line2',
        judul: 'WAFER LINE 2',
        namaLine: 'Wafer Line 2',
        topikMqtt: process.env.MQTT_TOPIK_GAS_WAFER_LINE2,
    },
    {
        name: 'wafer_line6',
        judul: 'WAFER LINE 6',
        namaLine: 'Wafer Line 6',
        topikMqtt: process.env.MQTT_TOPIK_GAS_WAFER_LINE6,
    },
    {
        name: 'wafer_line7',
        judul: 'WAFER LINE 7',
        namaLine: 'Wafer Line 7',
        topikMqtt: process.env.MQTT_TOPIK_GAS_WAFER_LINE7,
    },
];

// Tempat menyimpan data paling baru.
// Nanti isinya seperti: { wafer_line1: { base: ..., pressure: ... } }
let dataTerakhir = {};

// Catatan topik yang sudah pernah dibaca bot.
// Ini supaya pesan lama dari broker tidak dipakai berulang.
const sudahDibaca = new Set();

// Topik yang benar-benar diisi di .env
const daftarTopikMqtt = daftarCommand
    .map((perintah) => perintah.topikMqtt)
    .filter(Boolean);

// ==========================================================
// Fungsi kecil ditaruh dulu.
// Yang dipanggil ditulis lebih dulu, baru yang memanggil.
// ==========================================================

// Ubah angka jadi teks dengan jumlah desimal tertentu.
function formatAngka(nilai, minDesimal, maksDesimal) {
  const angka = Number(nilai);
  if (!Number.isFinite(angka)) {
    return (0).toFixed(maksDesimal);
  }
  return angka.toLocaleString('en-US', {
    minimumFractionDigits: minDesimal,
    maximumFractionDigits: maksDesimal,
  });
}

// Cari command yang topik MQTT-nya sama dengan pesan yang masuk.
function cariPerintah(topik) {
  const ketemu = daftarCommand.find((item) => item.topikMqtt === topik);
  return ketemu == null ? null : ketemu;
}

// Saat bot baru menyambung, broker mengirim pesan lama (retain).
// Pesan itu dilewati sekali saja untuk setiap topik.
function lewatiDataLama(topik, packet) {
  const baruPertamaKali = sudahDibaca.has(topik) === false;
  sudahDibaca.add(topik);

  if (baruPertamaKali === true && packet != null && packet.retain === true) {
    console.log('data lama diabaikan: ' + topik);
    return true;
  }
  return false;
}

// Simpan data terakhir ke kotak milik command itu.
function simpanData(perintah, isi) {
  try {
    const data = JSON.parse(isi.toString());

    // Cek apakah kotaknya masih kosong.
    // Kalau iya, log "data diterima" cukup sekali.
    const kotakMasihKosong = dataTerakhir[perintah.name] == null;

    dataTerakhir[perintah.name] = {
      base: data.double1,
      primary: data.double2,
      pressure: data.float1,
      temperature: data.float2,
    };

    if (kotakMasihKosong === true) {
      console.log(
        'data diterima · ' + perintah.name + ' · ' +
        formatAngka(dataTerakhir[perintah.name].base, 0, 0) + ' | ' +
        formatAngka(dataTerakhir[perintah.name].pressure, 2, 2) + ' bar'
      );
    }
  } catch (err) {
    console.log('pesan gas wafer tidak valid: ' + isi.toString());
  }
}

// Nyambung ke broker dan mendengarkan semua topik gas wafer.
// Fungsi ini ditulis sebelum dipanggil di bawah.
function hubungkanMqtt() {
  const klienMqtt = mqtt.connect(alamatBroker, {
    reconnectPeriod: 5000,
    connectTimeout: 10000,
  });

  klienMqtt.on('connect', () => {
    console.log('mqtt gas wafer terhubung');

    klienMqtt.subscribe(daftarTopikMqtt, (err) => {
      if (err) {
        console.log('gagal berlangganan gas wafer: ' + err.message);
      } else {
        console.log('gas wafer mendengarkan: ' + daftarTopikMqtt.join(', '));
      }
    });
  });

  klienMqtt.on('error', (err) => {
    console.log('mqtt gas wafer error: ' + err.message);
  });

  klienMqtt.on('message', (topik, isi, packet) => {
    const perintah = cariPerintah(topik);
    if (perintah == null) {
      return;
    }

    if (lewatiDataLama(topik, packet) === true) {
      return;
    }

    simpanData(perintah, isi);
  });
}

// Kalau alamat/topik belum diisi, jangan nyambung ke MQTT.
if (!alamatBroker || daftarTopikMqtt.length === 0) {
  console.log('topik gas wafer belum diisi · perintah tetap aktif, data kosong');
} else {
  hubungkanMqtt();
}

// Susun pesan laporan dari data paling baru.
function laporanGas(perintah) {
  const dataDipilih = dataTerakhir[perintah.name];

  // Belum ada data, jangan tampilkan angka 0.
  if (dataDipilih == null) {
    return `⚠️ Data Gas ${perintah.namaLine} tidak tersedia`;
  }

  return [
    '🔥 MONITORING GAS METER 🔥',
    `📊 LINE: ${perintah.judul}`,
    '━━━━━━━━━━━━━━',
    `• Base Volume: ${formatAngka(dataDipilih.base, 0, 0)} m³`,
    `• Primary Volume: ${formatAngka(dataDipilih.primary, 0, 1)} m³`,
    `• Pressure: ${formatAngka(dataDipilih.pressure, 2, 2)} bar`,
    `• Temperature: ${formatAngka(dataDipilih.temperature, 1, 1)} °C`,
  ].join('\n');
}

// Dipanggil dari server.js saat bot start.
module.exports = function pasangCommand({ bot, chatId, topics }) {
    pasangModul({
        bot,
        chatId,
        topics,
        namaModul: 'gas wafer',
        labelTopik: 'gas',
        daftarCommand,
        buatLaporan: laporanGas,
    });
};

// Dipakai untuk tes dari terminal, bukan untuk bot.
module.exports._internal = {
  daftarCommand,
  laporanGas,
  getDataTerakhir: () => dataTerakhir,
};
