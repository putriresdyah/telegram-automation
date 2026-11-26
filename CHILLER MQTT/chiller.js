// data chiller lewat mqtt
// topic telegramnya satu (TOPIC_ID_CHILLER)
// tiap mesin punya format laporan sendiri-sendiri

const mqtt = require('mqtt');

const alamatBroker = process.env.MQTT_URL;

// Data dianggap masih bagus selama 10 menit.
// Node-RED kirim tiap beberapa detik, jadi batas ini aman.
const BATAS_DATA_LAMA = 10 * 60 * 1000;

// Daftar command.
// name      = kata yang diketik di Telegram
// judul     = tulisan di kepala laporan
// namaLine  = nama untuk pesan "tidak tersedia"
// topikMqtt = alamat data yang dikirim Node-RED
// jenis     = pilihan format laporan
const daftarCommand = [
    {
        name: 'chiller_1200tr',
        judul: 'CHILLER 1200 TR',
        namaLine: 'Chiller 1200 TR',
        topikMqtt: process.env.MQTT_TOPIK_CHILLER_1200tr,
        jenis: '1200',
    },
    {
        name: 'chiller_80tr1',
        judul: 'CHILLER 80TR 1',
        namaLine: 'Chiller 80TR 1',
        topikMqtt: process.env.MQTT_TOPIK_CHILLER1_80tr,
        jenis: '80tr',
    },
    {
        name: 'chiller_80tr2',
        judul: 'CHILLER 80TR 2',
        namaLine: 'Chiller 80tr 2',
        topikMqtt: process.env.MQTT_TOPIK_CHILLER2_80tr,
        jenis: '80tr',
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
// Ini bukan pesan Telegram.
function ringkasanData(perintah, data) {
  if (perintah.jenis === '1200') {
    const status = data.unit_running === true ? 'RUNNING' : 'STOPPED';
    return status + ' · EWT ' + formatAngka(data.evap_ewt ?? data.ewt ?? 0, 0, 1) + ' °C';
  }
  const status = data.on_off === 1 ? 'ON' : 'OFF';
  return status + ' · EWT ' + formatAngka(data.ewt ?? 0, 0, 1) + ' °C';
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
        'data diterima · ' + perintah.name + ' · ' + ringkasanData(perintah, dataTerakhir[perintah.name])
      );
    }
  } catch (err) {
    console.log('pesan chiller tidak valid: ' + isi.toString());
  }
}

// Node-RED kirim waktu dengan dua bentuk:
// 2026-11-24T08:54:41.025Z  -> sudah dikenal JavaScript
// 24/11/2026 15:54:42       -> waktu WIB, diubah dulu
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
// Nyambung ke broker dan mendengarkan semua topik chiller.
// Fungsi ini ditulis sebelum dipanggil di bawah.
// ==========================================================

function hubungkanMqtt() {
  const klienMqtt = mqtt.connect(alamatBroker, {
    reconnectPeriod: 5000,
    connectTimeout: 10000,
  });

  klienMqtt.on('connect', () => {
    console.log('mqtt chiller terhubung');

    klienMqtt.subscribe(daftarTopikMqtt, (err) => {
      if (err) {
        console.log('gagal berlangganan chiller: ' + err.message);
      } else {
        console.log('chiller mendengarkan: ' + daftarTopikMqtt.join(', '));
      }
    });
  });

  klienMqtt.on('error', (err) => {
    console.log('mqtt chiller error: ' + err.message);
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
  console.log('topik chiller belum diisi · perintah tetap aktif, data kosong');
} else {
  hubungkanMqtt();
}

// ==========================================================
// Format laporan.
// ==========================================================

function laporan1200(perintah, data) {
  const statusMesin = data.unit_running === true
    ? '🟢 Nyala (RUNNING)'
    : '🔴 Mati (STOPPED)';
  const statusMode = data.unit_status || 'Unknown';

  return [
    '❄️ <b>MAYORA | MONITORING CHILLER</b> ❄️',
    `📊 <b>STATUS ${perintah.judul}</b> `,
    '━━━━━━━━━━━━━━',
    `• <b>Status Mesin:</b> ${statusMesin}`,
    `• <b>Mode Status:</b> ${statusMode}`,
    `• <b>RLA:</b> ${formatAngka(data.rla_percent ?? 0, 0, 0)} %`,
    '',
    '💧 <b>EVAPORATOR (CHILLED WATER)</b>',
    `• <b>Suhu Masuk (EWT):</b> ${formatAngka(data.evap_ewt ?? data.ewt ?? 0, 0, 1)} °C`,
    `• <b>Suhu Keluar (LWT):</b> ${formatAngka(data.evap_lwt ?? data.lwt ?? 0, 0, 1)} °C`,
    `• <b>Tekanan Evap:</b> ${formatAngka(data.evap_press ?? 0, 0, 1)} kPa`,
    `• <b>Evap Approach:</b> ${formatAngka(data.evap_approach ?? 0, 0, 1)} °C`,
    '',
    '🔥 <b>CONDENSER (COOLING WATER)</b>',
    `• <b>Suhu Masuk (EWT):</b> ${formatAngka(data.cond_ewt ?? 0, 0, 1)} °C`,
    `• <b>Suhu Keluar (LWT):</b> ${formatAngka(data.cond_lwt ?? 0, 0, 1)} °C`,
    `• <b>Tekanan Cond:</b> ${formatAngka(data.cond_press ?? 0, 0, 1)} kPa`,
    `• <b>Cond Approach:</b> ${formatAngka(data.cond_approach ?? 0, 0, 1)} °C`,
    '',
    '⚙️ <b>SISTEM &amp; OPERASI</b>',
    `• <b>Discharge Temp:</b> ${formatAngka(data.discharge_temp ?? 0, 0, 1)} °C`,
    `• <b>Oil Net Pressure:</b> ${formatAngka(data.oilnet_press ?? 0, 0, 1)} kPa`,
    `• <b>TDS Water:</b> ${formatAngka(data.tds ?? 0, 0, 0)}`,
    `• <b>Running Hours:</b> ${formatJam(data.run_hours)} Jam`,
    `• <b>Total Starts:</b> ${formatJam(data.starts)} kali`,
    '',
    '━━━━━━━━━━━━━━',
  ].join('\n');
}

function laporan80tr(perintah, data) {
  const statusMesin = data.on_off === 1
    ? '🟢 Nyala (ON)'
    : '🔴 Mati (OFF)';
  const statusAlarm = (data.alarm ?? 0) === 0
    ? '🟢 Aman (Normal)'
    : '⚠️ ALARM AKTIF (' + formatJam(data.alarm) + ')';

  return [
    '❄️ <b>MAYORA|MONITORING CHILLER</b>',
    `📊 <b>STATUS ${perintah.judul}</b> `,
    '━━━━━━━━━━━━━━',
    `• <b>Status Mesin:</b> ${statusMesin}`,
    `• <b>Alarm:</b> ${statusAlarm}`,
    `• <b>Suhu Air Masuk (EWT):</b> ${formatAngka(data.ewt ?? 0, 0, 1)} °C`,
    `• <b>Suhu Air Keluar (LWT):</b> ${formatAngka(data.lwt ?? 0, 0, 1)} °C`,
    `• <b>Run Mode:</b> ${formatJam(data.run_mode)}`,
    `• <b>Setpoint EWT Cooling:</b> ${formatAngka(data.setpoint_ewt_cooling ?? 0, 0, 0)} °C`,
    `• <b>Setpoint LWT Cooling:</b> ${formatAngka(data.setpoint_lwt_cooling ?? 0, 0, 0)} °C`,
    `• <b>Setpoint EWT Heating:</b> ${formatAngka(data.setpoint_ewt_heating ?? 0, 0, 0)} °C`,
    `• <b>Setpoint LWT Heating:</b> ${formatAngka(data.setpoint_lwt_heating ?? 0, 0, 0)} °C`,
    '━━━━━━━━━━━━━━',
  ].join('\n');
}

function laporanChiller(perintah, dataDipilih) {
  dataDipilih = dataDipilih || dataTerakhir[perintah.name];

  // Belum ada data atau sudah terlalu lama -> pesan singkat saja.
  if (dataDipilih == null || dataMasihBerlaku(dataDipilih) === false) {
    return `⚠️ Data ${perintah.namaLine} tidak tersedia`;
  }

  if (perintah.jenis === '1200') {
    return laporan1200(perintah, dataDipilih);
  }
  return laporan80tr(perintah, dataDipilih);
}

// ==========================================================
// Pola pesan Telegram dan pengiriman.
// ==========================================================

// Pola pesan Telegram.
// Tanpa slash, dan huruf harus persis.
// /chiller_1200tr atau CHILLER_1200TR tidak dijawab.
for (const perintah of daftarCommand) {
    const namaAman = perintah.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    perintah.polaCocok = new RegExp('^\\s*' + namaAman + '\\s*$');
}

async function jalankan(bot, chatId, topics, perintah, pesan) {
    const topicTujuan = Number(topics.chiller && topics.chiller.id);
    const topicAsal = Number(pesan.message_thread_id);

    // Pesan dari grup lain atau topic lain tidak dikirim.
    if (Number(pesan.chat.id) !== Number(chatId) || topicAsal !== topicTujuan) {
        console.log(perintah.name + ' diabaikan · topic tidak sesuai');
        return;
    }

    const isiPesan = laporanChiller(perintah);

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
    console.log('chiller aktif · ' + daftarCommand.length + ' perintah terdaftar');
};

// Dipakai untuk tes dari terminal, bukan untuk bot.
module.exports._internal = {
  daftarCommand,
  laporanChiller,
  laporan1200,
  laporan80tr,
  getDataTerakhir: () => dataTerakhir,
};
