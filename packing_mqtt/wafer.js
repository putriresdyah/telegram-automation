// packing wafer lewat mqtt
// empat topik: line1, line2, line6, line7
// command memakai nama yang sama seperti laporan database
// topic telegramnya satu (TOPIC_ID_WAFER)

// Ambil library MQTT dan alat bantu modul.
const mqtt = require('mqtt');
const { pasangModul } = require('../alatModul');


// Alamat broker MQTT diambil dari .env.
const alamatBroker = process.env.MQTT_URL;

// Data dianggap masih bagus selama 10 menit.
const BATAS_DATA_LAMA = 10 * 60 * 1000;

// Alamat topik MQTT tiap line.
const daftarTopikMqtt = {
  line1: process.env.MQTT_TOPIK_WAFER_LINE1,
  line2: process.env.MQTT_TOPIK_WAFERT_LINE2,
  line6: process.env.MQTT_TOPIK_WAFER_LINE6,
  line7: process.env.MQTT_TOPIK_WAFER_LINE7,
};

const daftarTopikMqttAktif = Object.values(daftarTopikMqtt).filter(Boolean);

// Tiap topik dilewati sekali kalau pesan pertamanya retain.
const sudahDibaca = new Set();

// Data paling baru per line.
let dataLine = {
  line1: null,
  line2: null,
  line6: null,
  line7: null,
};

// Waktu terima data paling baru per line.
let waktuData = {
  line1: null,
  line2: null,
  line6: null,
  line7: null,
};

// Daftar command.
const daftarCommand = [
  {
    name: 'status_mesin_L1',
    labelTopik: 'wafer',
    judul: 'STATUS MESIN WAFER L1',
    subjudul: '⚙️ Line 1 — Packing',
    jenis: 'line1',
  },
  {
    name: 'status_mesin_L2',
    labelTopik: 'wafer',
    judul: 'STATUS MESIN WAFER L2',
    subjudul: '⚙️ Line 2 — Packing',
    jenis: 'line2',
  },
  {
    name: 'status_mesin_L6',
    labelTopik: 'wafer',
    judul: 'STATUS MESIN WAFER L6',
    subjudul: '⚙️ Line 6 — Packing',
    jenis: 'line6',
  },
  {
    name: 'status_mesin_L7',
    labelTopik: 'wafer',
    judul: 'STATUS MESIN WAFER L7',
    subjudul: '⚙️ Line 7 — Packing',
    jenis: 'line7',
  },
];

// ==========================================================
// Fungsi kecil ditaruh dulu.
// ==========================================================

// Pastikan nilai jadi angka, kalau tidak valid pakai 0.
function angkaAman(nilai) {
  const angka = Number(nilai);
  return Number.isFinite(angka) ? angka : 0;
}

// Format jam dengan 2 angka desimal.
function formatJam(nilai) {
  const angka = Number(nilai);
  return (Number.isFinite(angka) ? angka : 0).toFixed(2);
}

// Format counter dengan pemisah ribuan.
function formatCounter(nilai) {
  return angkaAman(nilai).toLocaleString('id-ID');
}

// Cek apakah nilai menunjukkan mesin menyala.
function statusNyala(nilai) {
  if (nilai === true || nilai === 1) return true;
  if (nilai === false || nilai === 0 || nilai == null) return false;

  const teks = String(nilai).trim().toUpperCase();
  return teks === '1' || teks === 'TRUE' || teks === 'ON' ||
    teks === 'RUN' || teks === 'RUNNING' || teks === 'NYALA';
}

// Teks status nyala/mati untuk mesin.
function labelNyala(nilai) {
  return statusNyala(nilai) ? '🟢 Nyala' : '🔴 Mati';
}

// Nama line yang enak dibaca.
function namaJenis(jenis) {
  if (jenis === 'line1') return 'Line 1';
  if (jenis === 'line2') return 'Line 2';
  if (jenis === 'line6') return 'Line 6';
  return 'Line 7';
}

// Cek apakah data masih baru (belum lewat 10 menit).
function dataMasihBerlaku(jenis) {
  const waktuPakai = waktuData[jenis];
  if (waktuPakai == null) {
    return false;
  }
  return Date.now() - waktuPakai <= BATAS_DATA_LAMA;
}

// Cari line dari topik MQTT yang masuk.
function cariJenis(topik) {
  for (const [jenis, alamat] of Object.entries(daftarTopikMqtt)) {
    if (alamat === topik) {
      return jenis;
    }
  }
  return null;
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

// Urutkan nama mesin secara alami (A1, A2, A10).
function urutMesinAlami(daftar) {
  return [...daftar].sort((a, b) =>
    String(a.nama || a.machine || '').localeCompare(String(b.nama || b.machine || ''), undefined, {
      numeric: true,
      sensitivity: 'base',
    })
  );
}

// ==========================================================
// Normalisasi payload.
// ==========================================================

// Rapikan data mentah Line 1.
function normalLine1(data) {
  const a1 = data.status_a1_l1 || {};
  const a2 = data.status_a2_l1 || {};
  const a5 = data.status_a5_l1 || {};

  return {
    mesin: [
      { nama: 'A1', status: a1.RUNA1, durasi: a1.waktuA1, counter: a1.counterA1 },
      { nama: 'A2', status: a2.RUNA2, durasi: a2.waktuA2, counter: a2.counterA2 },
      { nama: 'A5', status: a5.RUNA5, durasi: a5.waktuA5, counter: a5.counterA5 },
    ],
    banded: a2.cntr_banded,
    carton: a2.cntr_carton,
  };
}

// Rapikan data mentah Line 2.
function normalLine2(data) {
  const b1 = data.packing_status_b1_l2 || {};
  const b2 = data.packing_status_b2_l2 || {};
  const b3 = data.packing_status_b3_l2 || {};
  const b4 = data.packing_status_b4_l2 || {};
  const a4 = data.packing_status_a4_l2 || {};

  return {
    mesin: [
      { nama: 'B1', status: b1.RUNB1, durasi: b1.waktuB1, counter: b1.counterB1 },
      { nama: 'B2', status: b2.RUNB2, durasi: b2.waktuB2, counter: b2.counterB2 },
      { nama: 'B3', status: b3.RUNB3, durasi: b3.waktuB3, counter: b3.counterB3 },
      { nama: 'B4', status: b4.RUNB4, durasi: b4.waktuB4, counter: b4.counterB4 },
      { nama: 'A4', status: a4.RUNA4, durasi: a4.waktuA4, counter: a4.counterA4 },
    ],
    banded: b1.crtn_bandit,
    carton: b1.crtn_carton,
  };
}

// Rapikan data mentah Line 6 dan Line 7.
function normalLineMesin(data, kunciCounter) {
  const mesin = Array.isArray(data.machines)
    ? data.machines.map((item) => ({
      nama: item.machine,
      status: item.status,
      durasi: item.hours,
    }))
    : [];

  return {
    mesin,
    counter: data[kunciCounter],
  };
}

// Pilih perapian data sesuai line.
function normalData(jenis, data) {
  if (jenis === 'line1') return normalLine1(data);
  if (jenis === 'line2') return normalLine2(data);
  if (jenis === 'line6') return normalLineMesin(data, 'counter_l6');
  return normalLineMesin(data, 'counter_l7');
}

// Ringkasan singkat data line untuk log.
function ringkasanLine(jenis) {
  const data = dataLine[jenis];
  if (data == null) {
    return '-';
  }
  if (jenis === 'line1' || jenis === 'line2') {
    return data.mesin.length + ' mesin';
  }
  return data.mesin.length + ' mesin · counter ' + formatCounter(data.counter);
}

// Simpan data ke kotak milik line itu.
function simpanData(jenis, isi) {
  const teks = isi.toString().trim();

  try {
    const data = normalData(jenis, JSON.parse(teks));
    const kotakMasihKosong = waktuData[jenis] == null;

    dataLine[jenis] = data;
    waktuData[jenis] = Date.now();

    if (kotakMasihKosong === true) {
      console.log('data diterima · ' + namaJenis(jenis) + ' · ' + ringkasanLine(jenis));
    }
  } catch (err) {
    console.log('pesan ' + namaJenis(jenis) + ' tidak valid: ' + teks);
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
    console.log('mqtt wafer packing terhubung');

    klienMqtt.subscribe(daftarTopikMqttAktif, (err) => {
      if (err) {
        console.log('gagal berlangganan wafer packing: ' + err.message);
      } else {
        console.log('wafer packing mendengarkan: ' + daftarTopikMqttAktif.join(', '));
      }
    });
  });

  klienMqtt.on('error', (err) => {
    console.log('mqtt wafer packing error: ' + err.message);
  });

  klienMqtt.on('message', (topik, isi, packet) => {
    const jenis = cariJenis(topik);
    if (jenis == null) {
      return;
    }

    if (lewatiDataLama(topik, packet) === true) {
      return;
    }

    simpanData(jenis, isi);
  });
}

// Kalau alamat/topik belum diisi, jangan nyambung ke MQTT.
if (!alamatBroker || daftarTopikMqttAktif.length === 0) {
  console.log('topik packing wafer belum diisi · perintah tetap aktif, data kosong');
} else {
  hubungkanMqtt();
}

// ==========================================================
// Format laporan.
// ==========================================================

// Blok teks mesin lengkap dengan counter.
function blokMesinDenganCounter(mesin) {
  return [
    '⚙️ Mesin ' + mesin.nama + ' — ' + labelNyala(mesin.status),
    '⏱️ Durasi: ' + formatJam(mesin.durasi) + ' jam',
    '🔢 Counter: ' + formatCounter(mesin.counter),
  ].join('\n');
}

// Blok teks mesin tanpa counter.
function blokMesinTanpaCounter(mesin) {
  return [
    '⚙️ Mesin ' + mesin.nama + ' — ' + labelNyala(mesin.status),
    '⏱️ Durasi: ' + formatJam(mesin.durasi) + ' jam',
  ].join('\n');
}

// Susun laporan Line 1.
function laporanLine1(perintah, data) {
  const baris = [
    '🏭 MAYORA | MONITORING MESIN',
    '━━━━━━━━━━━━━━',
    '',
    '📊 ' + perintah.judul,
    perintah.subjudul,
    '━━━━━━━━━━━━━━',
    '',
  ];

  baris.push(data.mesin.map(blokMesinDenganCounter).join('\n\n'));
  baris.push('');
  baris.push('━━━━━━━━━━━━━━');
  baris.push('📦 COUNTER LINE 1 — A2');
  baris.push('• Banded: ' + formatCounter(data.banded));
  baris.push('• Carton: ' + formatCounter(data.carton));

  return baris.join('\n');
}

// Susun laporan Line 2.
function laporanLine2(perintah, data) {
  const baris = [
    '🏭 MAYORA | MONITORING MESIN',
    '━━━━━━━━━━━━━━',
    '',
    '📊 ' + perintah.judul,
    perintah.subjudul,
    '━━━━━━━━━━━━━━',
    '',
  ];

  baris.push(data.mesin.map(blokMesinDenganCounter).join('\n\n'));
  baris.push('');
  baris.push('━━━━━━━━━━━━━━');
  baris.push('📦 COUNTER WAFER L2 — B1');
  baris.push('• Banded: ' + formatCounter(data.banded));
  baris.push('• Carton: ' + formatCounter(data.carton));

  return baris.join('\n');
}

// Susun laporan Line 6.
function laporanLine6(perintah, data) {
  const baris = [
    '🏭 MAYORA | MONITORING MESIN',
    '━━━━━━━━━━━━━━',
    '',
    '📊 ' + perintah.judul,
    perintah.subjudul,
    '━━━━━━━━━━━━━━',
    '',
  ];

  baris.push(data.mesin.map(blokMesinTanpaCounter).join('\n\n'));
  baris.push('');
  baris.push('━━━━━━━━━━━━━━');
  baris.push('🔢 COUNTER LINE 6: ' + formatCounter(data.counter));

  return baris.join('\n');
}

// Susun laporan Line 7.
function laporanLine7(perintah, data) {
  const mesinUrut = urutMesinAlami(data.mesin);

  const baris = [
    '🏭 MAYORA | MONITORING MESIN',
    '━━━━━━━━━━━━━━',
    '',
    '📊 ' + perintah.judul,
    perintah.subjudul,
    '━━━━━━━━━━━━━━',
    '',
  ];

  baris.push(mesinUrut.map(blokMesinTanpaCounter).join('\n\n'));
  baris.push('');
  baris.push('━━━━━━━━━━━━━━');
  baris.push('🔢 COUNTER LINE 7: ' + formatCounter(data.counter));

  return baris.join('\n');
}

// Pilih laporan sesuai line yang diminta.
function laporanWafer(perintah) {
  if (dataMasihBerlaku(perintah.jenis) === false) {
    const label = perintah.judul.replace('STATUS MESIN WAFER ', '');
    return '⚠️ Data Wafer ' + label + ' tidak tersedia';
  }

  const data = dataLine[perintah.jenis];

  if (perintah.jenis === 'line1') return laporanLine1(perintah, data);
  if (perintah.jenis === 'line2') return laporanLine2(perintah, data);
  if (perintah.jenis === 'line6') return laporanLine6(perintah, data);
  return laporanLine7(perintah, data);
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
    namaModul: 'packing wafer',
    labelTopik: 'wafer',
    daftarCommand,
    buatLaporan: laporanWafer,
  });
};

// Dipakai untuk tes dari terminal, bukan untuk bot.
module.exports._internal = {
  daftarCommand,
  laporanWafer,
  getData: () => ({ dataLine, waktuData }),
};
