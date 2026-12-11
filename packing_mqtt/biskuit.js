// Ambil library MQTT dan alat bantu modul.
const mqtt = require('mqtt');
const { pasangModul } = require('../alatModul');

// Alamat broker MQTT diambil dari .env.
const alamatBroker = process.env.MQTT_URL;

// Data dianggap masih bagus selama 10 menit.
// Node-RED kirim tiap beberapa detik, jadi batas ini aman.
const BATAS_DATA_LAMA = 10 * 60 * 1000;

// Alamat topik MQTT tiap line dan status proses.
const daftarTopikMqtt = {
  line5: process.env.MQTT_TOPIK_BISKUIT_LINE5,
  line2a: process.env.MQTT_TOPIK_BISKUIT_LINE2a,
  line2b: process.env.MQTT_TOPIK_BISKUIT_LINE2b,
  statusProses: process.env.MQTT_TOPIK_STATUSPROSES,
};

const daftarTopikMqttAktif = Object.values(daftarTopikMqtt).filter(Boolean);

// Tiap topik dilewati sekali kalau pesan pertamanya retain.
const sudahDibaca = new Set();

// Data mesin disimpan per line.
// Dua batch json yang datang bergantian digabung di sini.
let dataMesin = {
  line5: {},
  line2a: {},
  line2b: {},
};

// Counter line 5 ikut di payload JSON, field-nya counter_l5.
let counterLine5 = null;

// Data status proses paling baru.
let dataProses = null;

// Waktu terima data paling baru per bagian.
let waktuData = {
  line5: null,
  line2a: null,
  line2b: null,
  statusProses: null,
};

// Daftar command.
// name     = kata yang diketik di Telegram
// judul    = tulisan di kepala laporan
// subjudul = keterangan kecil di bawah judul
// jenis    = bagian data yang dibaca
const daftarCommand = [
  {
    name: 'status_mesin_L5',
    labelTopik: 'biskuit',
    judul: 'STATUS MESIN BISCUIT LINE 5',
    jenis: 'line5',
  },
  {
    name: 'status_mesin_L2a',
    labelTopik: 'biskuit',
    judul: 'STATUS MESIN PACKING L2A',
    subjudul: '⚙️ Mesin Bungkus',
    jenis: 'line2a',
  },
  {
    name: 'status_mesin_L2b',
    labelTopik: 'biskuit',
    judul: 'STATUS MESIN PACKING L2B',
    subjudul: '⚙️ Mesin Bungkus / MALCOK',
    jenis: 'line2b',
  },
  {
    name: 'status_oven&moulding',
    labelTopik: 'biskuit',
    judul: 'STATUS MESIN PROSES',
    subjudul: '⚙️ Area Moulding & Oven',
    jenis: 'statusProses',
  },
];

// ==========================================================
// Fungsi kecil ditaruh dulu.
// Yang dipanggil ditulis lebih dulu, baru yang memanggil.
// ==========================================================

// Pastikan nilai jadi angka, kalau tidak valid pakai 0.
function angkaAman(nilai) {
  const angka = Number(nilai);
  return Number.isFinite(angka) ? angka : 0;
}

// Ubah angka jadi teks dengan jumlah desimal tertentu.
function formatAngka(nilai, minDesimal, maksDesimal) {
  const angka = Number(nilai);
  if (!Number.isFinite(angka)) {
    return '-';
  }
  return angka.toLocaleString('id-ID', {
    minimumFractionDigits: minDesimal,
    maximumFractionDigits: maksDesimal,
  });
}

// Format jam dengan 2 angka desimal.
function formatJam(nilai) {
  return formatAngka(nilai, 2, 2);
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

// Teks status running/stop untuk mesin.
function labelRunning(nilai) {
  return statusNyala(nilai) ? '🟢 Running' : '🔴 Stop';
}

// Nama line yang enak dibaca.
function namaJenis(jenis) {
  if (jenis === 'line5') return 'Line 5';
  if (jenis === 'line2a') return 'Line 2A';
  if (jenis === 'line2b') return 'Line 2B';
  return 'Status Proses';
}

// Susun daftar nama mesin sesuai line.
function daftarMesin(jenis) {
  const daftar = [];

  if (jenis === 'line5') {
    for (let nomor = 1; nomor <= 14; nomor += 1) {
      daftar.push('E' + nomor);
    }
    return daftar;
  }

  if (jenis === 'line2a') {
    for (let nomor = 1; nomor <= 19; nomor += 1) {
      daftar.push('B' + nomor);
    }
    return daftar;
  }

  for (let nomor = 24; nomor <= 41; nomor += 1) {
    daftar.push('B' + nomor);
  }
  return daftar;
}

// Ambil status mesin dari data yang tersimpan.
function ambilStatus(jenis, mesin) {
  return dataMesin[jenis]['status_' + mesin];
}

// Ambil durasi jam mesin dari data yang tersimpan.
function ambilJam(jenis, mesin) {
  return dataMesin[jenis]['time_' + mesin];
}

// Cek apakah data masih baru (belum lewat 10 menit).
function dataMasihBerlaku(jenis) {
  const waktuPakai = waktuData[jenis];
  if (waktuPakai == null) {
    return false;
  }
  return Date.now() - waktuPakai <= BATAS_DATA_LAMA;
}

// Cari bagian data dari topik MQTT yang masuk.
function cariJenis(topik) {
  for (const [jenis, alamat] of Object.entries(daftarTopikMqtt)) {
    if (alamat === topik) {
      return jenis;
    }
  }
  return null;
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

// Ringkasan singkat data mesin untuk log.
function ringkasanMesin(jenis) {
  const data = dataMesin[jenis] || {};

  if (jenis === 'line5') {
    return 'counter ' + formatCounter(counterLine5);
  }
  if (jenis === 'line2a') {
    return 'renceng ' + formatCounter(data.CNTRL2a_Renceng) +
      ' | tray ' + formatCounter(data.CNTRL2a_Tray);
  }
  return 'renceng A ' + formatCounter(data.counter_renceng_legA) +
    ' | renceng B ' + formatCounter(data.counter_renceng_legB);
}

// Ringkasan singkat status proses untuk log.
function ringkasanProses() {
  const data = dataProses || {};
  return 'lam ' + labelRunning(data.Status_Lam) +
    ' | ovenband ' + labelRunning(data.Status_Ovenband);
}

// Payload baru berisi array machines.
// Diubah dulu ke kunci lama supaya format laporan tetap sama.
function ubahKeKunciLama(jenis, data) {
  if (Array.isArray(data.machines) === false) {
    return data;
  }

  const hasil = {};

  for (const mesin of data.machines) {
    const nama = mesin.machine || mesin.machine_no;
    if (nama == null) {
      continue;
    }
    hasil['status_' + nama] = mesin.status;
    hasil['time_' + nama] = mesin.hours;
  }

  const daftarCounter = {
    line5: { counter_l5: 'counter_l5' },
    line2a: {
      counter_l2a_renceng: 'CNTRL2a_Renceng',
      counter_l2a_tray: 'CNTRL2a_Tray',
    },
    line2b: {
      counter_l2b_rencengA: 'counter_renceng_legA',
      counter_l2b_rencengB: 'counter_renceng_legB',
      counter_l2b_tray: 'counter_tray',
    },
  };

  for (const [dari, ke] of Object.entries(daftarCounter[jenis] || {})) {
    if (data[dari] != null) {
      hasil[ke] = data[dari];
    }
  }

  return hasil;
}

// Simpan data mesin ke kotak milik line itu.
function simpanDataMesin(jenis, isi) {
  const teks = isi.toString().trim();

  try {
    const data = ubahKeKunciLama(jenis, JSON.parse(teks));
    const kotakMasihKosong = waktuData[jenis] == null;

    Object.assign(dataMesin[jenis], data);
    waktuData[jenis] = Date.now();

    if (data.counter_l5 != null) {
      counterLine5 = angkaAman(data.counter_l5);
    }

    if (kotakMasihKosong === true) {
      console.log('data diterima · ' + namaJenis(jenis) + ' · ' + ringkasanMesin(jenis));
    }
  } catch (err) {
    console.log('pesan ' + namaJenis(jenis) + ' tidak valid: ' + teks);
  }
}

// Simpan data status proses paling baru.
function simpanProses(isi) {
  const teks = isi.toString().trim();

  try {
    const data = JSON.parse(teks);
    const kotakMasihKosong = waktuData.statusProses == null;

    dataProses = data;
    waktuData.statusProses = Date.now();

    if (kotakMasihKosong === true) {
      console.log('data diterima · Status Proses · ' + ringkasanProses());
    }
  } catch (err) {
    console.log('pesan status proses tidak valid: ' + teks);
  }
}

// Nyambung ke broker dan mendengarkan empat topik biskuit.
function hubungkanMqtt() {
  const klienMqtt = mqtt.connect(alamatBroker, {
    reconnectPeriod: 5000,
    connectTimeout: 10000,
  });

  klienMqtt.on('connect', () => {
    console.log('mqtt biskuit terhubung');

    klienMqtt.subscribe(daftarTopikMqttAktif, (err) => {
      if (err) {
        console.log('gagal berlangganan biskuit: ' + err.message);
      } else {
        console.log('biskuit mendengarkan: ' + daftarTopikMqttAktif.join(', '));
      }
    });
  });

  klienMqtt.on('error', (err) => {
    console.log('mqtt biskuit error: ' + err.message);
  });

  klienMqtt.on('message', (topik, isi, packet) => {
    const jenis = cariJenis(topik);
    if (jenis == null) {
      return;
    }

    if (lewatiDataLama(topik, packet) === true) {
      return;
    }

    if (jenis === 'statusProses') {
      simpanProses(isi);
      return;
    }

    simpanDataMesin(jenis, isi);
  });
}

// Kalau alamat/topik belum diisi, jangan nyambung ke MQTT.
if (!alamatBroker || daftarTopikMqttAktif.length === 0) {
  console.log('topik packing biskuit belum diisi · perintah tetap aktif, data kosong');
} else {
  hubungkanMqtt();
}

// ==========================================================
// Format laporan.
// ==========================================================

// Pesan kalau data line belum tersedia.
function pesanTidakTersedia(jenis) {
  if (jenis === 'line5') return '⚠️ Data Biskuit L5 tidak tersedia';
  if (jenis === 'line2a') return '⚠️ Data Biskuit L2A tidak tersedia';
  if (jenis === 'line2b') return '⚠️ Data Biskuit L2B / MALCOK tidak tersedia';
  return '⚠️ Data Biskuit Status Proses Oven dan Moulding tidak tersedia';
}

// Susun laporan status mesin per line.
function laporanMesin(perintah) {
  const baris = [
    '🏭 MAYORA | MONITORING MESIN',
    '',
    '📊 ' + perintah.judul,
  ];

  if (perintah.subjudul) {
    baris.push(perintah.subjudul);
  }
  baris.push('━━━━━━━━━━━━━━', '');

  for (const mesin of daftarMesin(perintah.jenis)) {
    baris.push('⚙️ Mesin ' + mesin + ' — ' + labelNyala(ambilStatus(perintah.jenis, mesin)));
    baris.push('⏱️ Durasi: ' + formatJam(ambilJam(perintah.jenis, mesin)) + ' jam');
    baris.push('');
  }

  baris.push('━━━━━━━━━━━━━━');

  if (perintah.jenis === 'line5') {
    baris.push('🔢 Counter L5: ' + formatCounter(counterLine5));
    return baris.join('\n');
  }

  const data = dataMesin[perintah.jenis] || {};

  if (perintah.jenis === 'line2a') {
    const renceng = angkaAman(data.CNTRL2a_Renceng);
    const tray = angkaAman(data.CNTRL2a_Tray);

    baris.push('📦 DATA COUNTER L2A');
    baris.push('• Renceng: ' + formatCounter(renceng));
    baris.push('• Tray: ' + formatCounter(tray));
    baris.push('🔢 Total Renceng&Tray: ' + formatCounter(renceng + tray));
    return baris.join('\n');
  }

  const rencengA = angkaAman(data.counter_renceng_legA);
  const rencengB = angkaAman(data.counter_renceng_legB);

  baris.push('📦 DATA COUNTER L2B');
  baris.push('• Renceng Leg A: ' + formatCounter(rencengA));
  baris.push('• Renceng Leg B: ' + formatCounter(rencengB));
  baris.push('• Renceng Total: ' + formatCounter(rencengA + rencengB));
  baris.push('🔢 Counter Tray: ' + formatCounter(data.counter_tray));
  return baris.join('\n');
}

// Susun laporan status proses oven dan moulding.
function laporanProses(perintah) {
  const data = dataProses || {};

  return [
    '🏭 MAYORA | MONITORING MESIN',
    '━━━━━━━━━━━━━━',
    '',
    '📊 ' + perintah.judul,
    perintah.subjudul,
    '━━━━━━━━━━━━━━',
    '',
    '🔹 MOULDING',
    '🛠️ Laminator: ' + labelRunning(data.Status_Lam),
    '⏱️ Running Hour: ' + formatJam(data.Running_Hour_Lam) + ' jam',
    '🚗 RPM Moulding: ' + formatAngka(data.Rpm_Moulding, 2, 2),
    '',
    '━━━━━━━━━━━━━━',
    '',
    '🔹 OVEN',
    '⚒️ Ovenband: ' + labelRunning(data.Status_Ovenband),
    '⏱️ Running Hour: ' + formatJam(data.Running_Hour_Ovenband) + ' jam',
    '⏳ Baking Time: ' + formatCounter(data.BTM) + ' menit ' + formatCounter(data.BTS) + ' detik',
  ].join('\n');
}

// Pilih laporan sesuai perintah yang diketik.
function laporanBiskuit(perintah) {
  if (dataMasihBerlaku(perintah.jenis) === false) {
    return pesanTidakTersedia(perintah.jenis);
  }

  if (perintah.jenis === 'statusProses') {
    return laporanProses(perintah);
  }
  return laporanMesin(perintah);
}

// ==========================================================
// Pola pesan Telegram dan pengiriman.
// ==========================================================

// Tanpa slash, huruf harus persis.
// /status_mesin_L5 dan STATUS_MESIN_L5 tidak dijawab.
// Dipanggil dari server.js saat bot start.
module.exports = function pasangCommand({ bot, chatId, topics }) {
  pasangModul({
    bot,
    chatId,
    topics,
    namaModul: 'packing biskuit',
    labelTopik: 'biskuit',
    daftarCommand,
    buatLaporan: laporanBiskuit,
  });
};

// Dipakai untuk tes dari terminal, bukan untuk bot.
module.exports._internal = {
  daftarCommand,
  laporanBiskuit,
  getData: () => ({ dataMesin, counterLine5, dataProses, waktuData }),
};
