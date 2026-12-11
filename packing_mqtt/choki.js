// counter choki lewat mqtt
// satu topik, satu command
// topic telegramnya satu (TOPIC_ID_CHOKI)

const { default: mqtt } = require("mqtt");
const { pasangModul } = require("../alatModul");

// Alamat broker MQTT diambil dari .env.
const alamatBroker = process.env.MQTT_URL;

// Data dianggap masih bagus selama 10 menit.
const BATAS_DATA_LAMA = 10 * 60 * 1000;

// Topik MQTT untuk counter choki.
const topikMqtt = process.env.MQTT_TOPIK_CHOKI_LINE1;

// Tiap topik dilewati sekali kalau pesan pertamanya retain.
const sudahDibaca = new Set();

// Data paling baru.
let dataChoki = null;

// Waktu terima data paling baru.
let waktuData = null;

// Daftar command.
const daftarCommand = [
  {
    name: 'laporan_counter_choki',
    labelTopik: 'choki',
    judul: 'LAPORAN COUNTER CHOKI',
  },
];

// ==========================================================
// Fungsi kecil ditaruh dulu.
// ==========================================================

// Ubah angka counter jadi teks dengan pemisah ribuan.
function formatCounter(nilai) {
  if (nilai === null || nilai === undefined) {
    return '-';
  }
  const angka = Number(nilai);
  return Number.isFinite(angka) ? angka.toLocaleString('id-ID') : '-';
}

// Cek apakah data masih baru (belum lewat 10 menit).
function dataMasihBerlaku() {
  if (waktuData == null) {
    return false;
  }
  return Date.now() - waktuData <= BATAS_DATA_LAMA;
}

// Lewati pesan lama (retain) saat pertama kali menyambung.
function lewatiDataLama(topik, packet) {
  const baruPertamaKali = sudahDibaca.has(topik) === false;
  sudahDibaca.add(topik);

  if (baruPertamaKali === true && packet != null && packet.retain === true) {
    console.log('data lama diabaikan: ' + topik);
    return true;
  }
  return false;
}

// Simpan data choki.
function simpanData(isi) {
  const teks = isi.toString().trim();

  try {
    const data = JSON.parse(teks);
    const kotakMasihKosong = waktuData == null;

    dataChoki = data;
    waktuData = Date.now();

    if (kotakMasihKosong === true) {
      console.log('data diterima · Choki · counter ' + formatCounter(data.COUNTER));
    }
  } catch (err) {
    console.log('pesan choki tidak valid: ' + teks);
  }
}

// ==========================================================
// Koneksi MQTT.
// ==========================================================

function hubungkanMqtt() {
  const klienMqtt = mqtt.connect(alamatBroker, {
    reconnectPeriod: 5000,
    connectTimeout: 10000,
  });

  klienMqtt.on('connect', () => {
    console.log('mqtt choki terhubung');

    klienMqtt.subscribe(topikMqtt, (err) => {
      if (err) {
        console.log('gagal berlangganan choki: ' + err.message);
      } else {
        console.log('choki mendengarkan: ' + topikMqtt);
      }
    });
  });

  klienMqtt.on('error', (err) => {
    console.log('mqtt choki error: ' + err.message);
  });

  klienMqtt.on('message', (topik, isi, packet) => {
    if (topik !== topikMqtt) {
      return;
    }

    if (lewatiDataLama(topik, packet) === true) {
      return;
    }

    simpanData(isi);
  });
}

if (!alamatBroker || !topikMqtt) {
  console.log('topik choki belum diisi · perintah tetap aktif, data kosong');
} else {
  hubungkanMqtt();
}

// ==========================================================
// Format laporan.
// ==========================================================

// Susun laporan counter choki.
function laporanChoki(perintah) {
  if (dataMasihBerlaku() === false) {
    return '⚠️ Data Choki tidak tersedia';
  }

  const nilaiCounter = formatCounter(dataChoki && dataChoki.COUNTER);

  return [
    '🏭 MAYORA | MONITORING MESIN',
    '📊 ' + perintah.judul,
    '━━━━━━━━━━━━━━',
    '',
    '• COUNTER MESIN CHOKI',
    '🔢 Total Counter: ' + nilaiCounter,
  ].join('\n');
}

// ==========================================================
// Pola pesan Telegram dan pengiriman.
// ==========================================================

// Dipanggil dari server.js saat bot start.
module.exports = function pasangCommand({ bot, chatId, topics }) {
  pasangModul({
    bot,
    chatId,
    topics,
    namaModul: 'packing choki',
    labelTopik: 'choki',
    daftarCommand,
    buatLaporan: laporanChoki,
  });
};

// Dipakai untuk tes dari terminal, bukan untuk bot.
module.exports._internal = {
  daftarCommand,
  laporanChoki,
  getData: () => ({ dataChoki, waktuData }),
  setWaktuData: (nilai) => { waktuData = nilai; },
};
