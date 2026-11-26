// data kompresor lewat mqtt
// topic telegramnya satu (TOPIC_ID_KOMPRESSOR)
// tiap mesin punya format laporan sendiri-sendiri

const mqtt = require('mqtt');

const alamatBroker = process.env.MQTT_URL;

// Data dianggap masih bagus selama 10 menit.
// Node-RED biasanya kirim tiap 5 menit.
const BATAS_DATA_LAMA = 10 * 60 * 1000;

// Daftar command.
// name      = kata yang diketik di Telegram
// judul     = tulisan di kepala laporan
// namaLine  = nama untuk pesan "tidak tersedia"
// topikMqtt = alamat data yang dikirim Node-RED
// jenis     = pilihan format laporan
const daftarCommand = [
    {
        name: 'ingersol',
        judul: 'INGERSOL',
        namaLine: 'Ingersol',
        topikMqtt: process.env.MQTT_TOPIK_INGERSOL,
        jenis: 'ingersol',
    },
    {
        name: 'atlas_copco_cu',
        judul: 'ATLAS COPCO CU',
        namaLine: 'Atlas Copco CU',
        topikMqtt: process.env.MQTT_TOPIK_ATLAS_COPCO_CU,
        jenis: 'atlasCu',
    },
    {
        name: 'atlas_copco_lt3',
        judul: 'ATLAS COPCO LT3',
        namaLine: 'Atlas Copco LT3',
        topikMqtt: process.env.MQTT_TOPIK_ATLAS_COPCO_LT3,
        jenis: 'atlasLt3',
    },
    {
        name: 'kaeser1_lt3',
        judul: 'KAESER 1 LT.3',
        namaLine: 'Kaeser 1 LT.3',
        topikMqtt: process.env['MQTT_TOPIK_KAISER1_LT.3'],
        jenis: 'kaeser',
    },
    {
        name: 'kaeser2_lt3',
        judul: 'KAESER 2 LT.3',
        namaLine: 'Kaeser 2 LT.3',
        topikMqtt: process.env['MQTT_TOPIK_KAISER2_LT.3'],
        jenis: 'kaeser',
    },
];

// Tempat menyimpan data paling baru.
// Isinya json asli dari MQTT, ditambah waktu saat pesan diterima.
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

function formatJam(nilai) {
  const angka = Number(nilai);
  if (!Number.isFinite(angka)) {
    return '0';
  }
  return String(Math.round(angka));
}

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

// Ringkasan singkat untuk log di terminal.
function ringkasanData(data) {
  return formatAngka(data.discharge_pressure, 0, 1) + ' Bar | ' +
         formatAngka(data.discharge_temp, 0, 1) + ' °C';
}

// Simpan data terakhir ke kotak milik command itu.
function simpanData(perintah, isi) {
  try {
    const data = JSON.parse(isi.toString());

    // Cek apakah kotaknya masih kosong.
    // Kalau iya, log "data diterima" cukup sekali.
    const kotakMasihKosong = dataTerakhir[perintah.name] == null;

    // Json aslinya disimpan apa adanya.
    // Nanti dibaca sesuai format mesin masing-masing.
    dataTerakhir[perintah.name] = {
      ...data,
      waktu: Date.now(),
    };

    if (kotakMasihKosong === true) {
      console.log(
        'data diterima · ' + perintah.name + ' · ' + ringkasanData(dataTerakhir[perintah.name])
      );
    }
  } catch (err) {
    console.log('pesan kompresor tidak valid: ' + isi.toString());
  }
}

// Node-RED kirim waktu dengan dua bentuk:
// 2026-11-24T08:04:47.725Z  -> sudah dikenal JavaScript
// 24/11/2026 15:04:47       -> waktu WIB, diubah dulu
function ubahKeWaktu(nilai) {
  if (typeof nilai !== 'string') {
    return null;
  }

  const waktuIso = Date.parse(nilai);
  if (Number.isFinite(waktuIso)) {
    return waktuIso;
  }

  const bagian = nilai.match(/^(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2}):(\d{2})$/);
  if (bagian == null) {
    return null;
  }

  const hari = Number(bagian[1]);
  const bulan = Number(bagian[2]);
  const tahun = Number(bagian[3]);
  const jam = Number(bagian[4]);
  const menit = Number(bagian[5]);
  const detik = Number(bagian[6]);

  // WIB itu UTC+7, jadi dikurangi 7 jam.
  return Date.UTC(tahun, bulan - 1, hari, jam - 7, menit, detik);
}

// Pakai waktu dari json kalau ada.
// Kalau tidak ada, pakai waktu saat pesan diterima bot.
function waktuData(data) {
  const dariJson = data.timestamp || data.datetime;
  if (dariJson != null) {
    const waktuJson = ubahKeWaktu(dariJson);
    if (waktuJson != null) {
      return waktuJson;
    }
  }
  return data.waktu;
}

// Data yang sudah lewat batas waktu tidak dipakai.
function dataMasihBerlaku(data) {
  const waktuPakai = waktuData(data);
  if (waktuPakai == null) {
    return true;
  }
  return Date.now() - waktuPakai <= BATAS_DATA_LAMA;
}

// ==========================================================
// Nyambung ke broker dan mendengarkan semua topik kompresor.
// Fungsi ini ditulis sebelum dipanggil di bawah.
// ==========================================================

function hubungkanMqtt() {
  const klienMqtt = mqtt.connect(alamatBroker, {
    reconnectPeriod: 5000,
    connectTimeout: 10000,
  });

  klienMqtt.on('connect', () => {
    console.log('mqtt kompresor terhubung');

    klienMqtt.subscribe(daftarTopikMqtt, (err) => {
      if (err) {
        console.log('gagal berlangganan kompresor: ' + err.message);
      } else {
        console.log('kompresor mendengarkan: ' + daftarTopikMqtt.join(', '));
      }
    });
  });

  klienMqtt.on('error', (err) => {
    console.log('mqtt kompresor error: ' + err.message);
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

if (!alamatBroker || daftarTopikMqtt.length === 0) {
  console.log('topik kompresor belum diisi · perintah tetap aktif, data kosong');
} else {
  hubungkanMqtt();
}

// ==========================================================
// Format laporan tiap mesin.
// ==========================================================

function laporanIngersol(perintah, data) {
  return [
    `🏭 <b>STATUS KOMPRESOR ${perintah.judul}</b>`,
    '',
    '💨 <b>TEKANAN</b>',
    `• Package Discharge : ${formatAngka(data.discharge_pressure, 0, 1)} Bar`,
    `• Sump Pressure     : ${formatAngka(data.os_pressure, 0, 1)} Bar`,
    '',
    '⚡ <b>ARUS LISTRIK</b>',
    `• Phase A : ${formatAngka(data.current_phase_a, 0, 0)} A`,
    `• Phase B : ${formatAngka(data.current_phase_b, 0, 0)} A`,
    `• Phase C : ${formatAngka(data.current_phase_c, 0, 0)} A`,
    '',
    '🌡️ <b>TEMPERATUR</b>',
    `• Airend Discharge : ${formatAngka(data.discharge_temp, 0, 0)} °C`,
    '',
    '⏱️ <b>JAM OPERASI</b>',
    `• Power On : ${formatJam(data.power_on_hours)} Jam`,
    `• Running  : ${formatJam(data.running_hours)} Jam`,
    `• Loaded   : ${formatJam(data.loaded_hours)} Jam`,
  ].join('\n');
}

function laporanAtlasCu(perintah, data) {
  const statusMesin = data.status_mesin || 'Tidak diketahui';

  return [
    `🏭 <b>STATUS KOMPRESOR ${perintah.judul}</b>`,
    '',
    '⚙️ <b>STATUS MESIN</b>',
    `• Status : ${statusMesin}`,
    '',
    '💨 <b>TEKANAN</b>',
    `• Discharge Pressure : ${formatAngka(data.discharge_pressure, 0, 1)} Bar`,
    '',
    '🌡️ <b>TEMPERATUR</b>',
    `• Discharge Temp : ${formatAngka(data.discharge_temp, 0, 1)} °C`,
    `• Ambient Air    : ${formatAngka(data.ambient_temperature, 0, 1)} °C`,
    '',
    '⏱️ <b>JAM OPERASI</b>',
    `• Running  : ${formatJam(data.running_hours)} Jam`,
    `• Loaded   : ${formatJam(data.loaded_hours)} Jam`,
    `• Power On : ${formatJam(data.power_on_hours)} Jam`,
  ].join('\n');
}

function laporanAtlasLt3(perintah, data) {
  const statusMesin = String(data.machine_status || 'Tidak diketahui').toUpperCase();
  const ringkasanAlarm = data.alarm_summary || {};
  const statusAlarm = ringkasanAlarm.status || 'NORMAL';
  const jumlahAlarm = ringkasanAlarm.active_alarm_count ?? 0;

  return [
    `🏭 <b>STATUS KOMPRESOR ${perintah.judul}</b>`,
    '',
    '⚙️ <b>STATUS MESIN</b>',
    `• Status : ${statusMesin}`,
    '',
    '💨 <b>TEKANAN</b>',
    `• Discharge Pressure : ${formatAngka(data.discharge_pressure, 0, 1)} Bar`,
    '',
    '🌡️ <b>TEMPERATUR</b>',
    `• Element Outlet : ${formatAngka(data.element_outlet_temp_c, 0, 0)} °C`,
    `• Ambient Air : ${formatAngka(data.ambient_air_temp_c, 0, 0)} °C`,
    '',
    '⏱️ <b>JAM OPERASI</b>',
    `• Running : ${formatJam(data.running_hours)} Jam`,
    `• Loaded : ${formatJam(data.loaded_hours)} Jam`,
    `• Power On : ${formatJam(data.power_on_hours)} Jam`,
    '',
    '🚨 <b>ALARM</b>',
    `• Status : ${statusAlarm}`,
    `• Jumlah Alarm : ${jumlahAlarm}`,
  ].join('\n');
}

function laporanKaeser(perintah, data) {
  const statusMesin = data.status || 'Tidak diketahui';

  return [
    `🏭 <b>STATUS KOMPRESOR ${perintah.judul}</b>`,
    '',
    '⚙️ <b>STATUS MESIN</b>',
    `• Status : ${statusMesin}`,
    '',
    '💨 <b>TEKANAN</b>',
    `• Discharge Pressure : ${formatAngka(data.discharge_pressure, 0, 1)} Bar`,
    `• Oil Separator Pressure : ${formatAngka(data.o_s_pressure, 0, 1)} Bar`,
    `• Line Pressure : ${formatAngka(data.line_pressure, 0, 1)} Bar`,
    '',
    '🌡️ <b>TEMPERATUR</b>',
    `• Discharge Temp : ${formatAngka(data.discharge_temp, 0, 0)} °C`,
    `• Motor Coil Temp : ${formatAngka(data.motor_coil_temperature, 0, 0)} °C`,
    `• Oil Separator Temp : ${formatAngka(data.o_s_temp, 0, 1)} °C`,
    `• Ambient Temp : ${formatAngka(data.ambient_temp, 0, 0)} °C`,
    '',
    '⏱️ <b>JAM OPERASI</b>',
    `• Power On : ${formatJam(data.power_on_hours)} Jam`,
    `• Running  : ${formatJam(data.running_hours)} Jam`,
    `• Loaded   : ${formatJam(data.loaded_hours)} Jam`,
  ].join('\n');
}

function laporanKompresor(perintah, dataDipilih) {
  dataDipilih = dataDipilih || dataTerakhir[perintah.name];

  // Belum ada data atau sudah terlalu lama -> pesan singkat saja.
  if (dataDipilih == null || dataMasihBerlaku(dataDipilih) === false) {
    return `⚠️ Data ${perintah.namaLine} tidak tersedia`;
  }

  // Format laporan dipilih berdasarkan jenis mesin.
  if (perintah.jenis === 'atlasCu') {
    return laporanAtlasCu(perintah, dataDipilih);
  }
  if (perintah.jenis === 'atlasLt3') {
    return laporanAtlasLt3(perintah, dataDipilih);
  }
  if (perintah.jenis === 'kaeser') {
    return laporanKaeser(perintah, dataDipilih);
  }
  return laporanIngersol(perintah, dataDipilih);
}

// ==========================================================
// Pola pesan Telegram dan pengiriman.
// ==========================================================

// Pola pesan Telegram.
// Tanpa slash, dan huruf harus persis.
// /ingersol atau INGERSOL tidak dijawab.
for (const perintah of daftarCommand) {
    const namaAman = perintah.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    perintah.polaCocok = new RegExp('^\\s*' + namaAman + '\\s*$');
}

async function jalankan(bot, chatId, topics, perintah, pesan) {
    const topicTujuan = Number(topics.kompresor && topics.kompresor.id);
    const topicAsal = Number(pesan.message_thread_id);

    // Pesan dari grup lain atau topic lain tidak dikirim.
    if (Number(pesan.chat.id) !== Number(chatId) || topicAsal !== topicTujuan) {
        console.log(perintah.name + ' diabaikan · topic tidak sesuai');
        return;
    }

    const isiPesan = laporanKompresor(perintah);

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
    console.log('kompresor aktif · ' + daftarCommand.length + ' perintah terdaftar');
};

// Dipakai untuk tes dari terminal, bukan untuk bot.
module.exports._internal = {
  daftarCommand,
  laporanKompresor,
  laporanIngersol,
  laporanAtlasCu,
  laporanAtlasLt3,
  laporanKaeser,
  getDataTerakhir: () => dataTerakhir,
};
