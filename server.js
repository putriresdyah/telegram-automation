// Isi file ini:
// 1. nyalakan bot
// 2. simpan topic + teks bantuan
// 3. pasang modul
// 4. pasang bantuan
// 5. penjaga format pesan

// Alat untuk mencari alamat internet (DNS).
// Dipakai supaya koneksi bot lebih stabil.
const dns = require('dns');

// Pakai DNS Google dan Cloudflare.
dns.setServers(['8.8.8.8', '1.1.1.1']);

// Alat untuk baca/tulis file.
const fs = require('fs');

// Alat untuk menyusun alamat file/folder.
const path = require('path');

// Baca isi file .env.
require('dotenv').config();

// Alat untuk membuat bot Telegram.
const TelegramBot = require('node-telegram-bot-api');

// Ambil teks panduan dari file panduanGeneral.js.
const panduanGeneral = require('./panduanGeneral');

// Ambil token bot dari .env.
let token = process.env.BOT_TOKEN_MQTT;

// Kalau token kosong, jadikan teks kosong.
if (token == null) {
  token = '';
}

// Buang spasi di depan/belakang token.
token = token.trim();

// Bentuk token yang benar: angka : huruf/angka.
const polaToken = /^\d{8,10}:[A-Za-z0-9_-]{30,40}$/;

// Kalau bentuk token salah, tampilkan error lalu berhenti.
if (polaToken.test(token) === false) {
  console.error('token BOT_TOKEN_MQTT tidak valid. Periksa file .env.');
  process.exit(1);
}

// Buat bot memakai token tadi.
const botMqtt = new TelegramBot(token, { polling: true });

// Ambil ID grup dari .env, ubah jadi angka.
const idGrup = Number(process.env.CHAT_ID);

// ID bot diambil dari token (angka sebelum ':')
const botId = Number(token.split(':')[0]);

// Daftar topic Telegram.
// Satu topic bisa dipakai banyak command.
// id-nya dibaca dari .env.
// Teks panjang di bawah ini cuma isi pesan bantuan, bukan logika bot.
const petaTopikTelegram = {
  suhu: {
    id: Number(process.env.TOPIC_ID_SUHU),
    message: `🌡️ <b>BANTUAN MONITORING SUHU &amp; KELEMBAPAN</b>
📌 <i>Mohon ketik perintah sesuai format penulisan di bawah ini:</i>
───────────────
  🌡️ <b>Suhu &amp; Kelembapan Packing TCW Line 7</b>
  <code>packing_tcw_line7</code>

  🌡️ <b>Suhu &amp; Kelembapan Packing Malkist Line 2b</b>
  <code>malkist_line_2b</code>

  🌡️ <b>Suhu &amp; Kelembapan Mixer Vertikal-Malkist CK</b>
  <code>mixer_vertikal</code>

  🌡️ <b>Suhu &amp; Kelembapan Oven Panel Line 5</b>
  <code>oven_panel_line5</code>`,
  },
  gas: {
    id: Number(process.env.TOPIC_ID_GAS),
    message: `📖 <b>Bantuan Monitoring Data Gas</b>
📌 <i>Mohon ketik perintah sesuai format penulisan di bawah ini:</i>
───────────────
  🔥 <b>Data Gas Biskuit Line 2</b>
  <code>biskuit_line2</code>

  🔥 <b>Data Gas Biskuit Line 5</b>
  <code>biskuit_line5</code>

  🔥 <b>Data Gas Wafer Line 1</b>
  <code>wafer_line1</code>

  🔥 <b>Data Gas Wafer Line 2</b>
  <code>wafer_line2</code>

  🔥 <b>Data Gas Wafer Line 6</b>
  <code>wafer_line6</code>

  🔥 <b>Data Gas Wafer Line 7</b>
  <code>wafer_line7</code>`,
  },
  kompresor: {
    id: Number(process.env.TOPIC_ID_KOMPRESSOR),
    message: `📖 <b>Bantuan Monitoring Data Kompressor</b>
📌 <i>Mohon ketik perintah sesuai format penulisan di bawah ini:</i>
───────────────
💨 <b>INGERSOL</b>
<code>ingersol</code>

💨 <b>ATLAS COPCO CU</b>
<code>atlas_copco_cu</code>

💨 <b>ATLAS COPCO LT 3</b>
<code>atlas_copco_lt3</code>

💨 <b>KAESER 1 LT 3</b>
<code>kaeser1_lt3</code>

💨 <b>KAESER 2 LT 3</b>
<code>kaeser2_lt3</code>`,
  },
  chiller: {
    id: Number(process.env.TOPIC_ID_CHILLER),
    message: `📖 <b>Bantuan Monitoring Data Chiller</b>
📌 <i>Mohon ketik perintah sesuai format penulisan di bawah ini:</i>
  ───────────────
❄️ <b>CHILLER 1200 TR</b>
<code>chiller_1200tr</code>

❄️ <b>CHILLER 80TR 1</b>
<code>chiller_80tr1</code>

❄️ <b>CHILLER 80TR 2</b>
<code>chiller_80tr2</code>`,
  },
  // packing biskuit memakai topic yang sama dengan bot database
  biskuit: {
    id: Number(process.env.TOPIC_ID_BISKUIT),
    message: `📖 <b>Bantuan Status Mesin Biskuit</b>

📦 <b>Packing Line 5</b>
<code>status_mesin_L5</code>

📦 <b>Packing L2A</b>
<code>status_mesin_L2a</code>

📦 <b>Packing L2B / MALCOK</b>
<code>status_mesin_L2b</code>

⚙️ <b>Status Proses Oven &amp; Mouldinng</b>
<code>status_oven&amp;moulding</code>`,
  },
  wafer: {
    id: Number(process.env.TOPIC_ID_WAFER),
    message: `📖 <b>Bantuan Status Mesin Wafer</b>

📦 <b>Line 1</b>
<code>status_mesin_L1</code>

📦 <b>Line 2</b>
<code>status_mesin_L2</code>

📦 <b>Line 6</b>
<code>status_mesin_L6</code>

📦 <b>Line 7</b>
<code>status_mesin_L7</code>`,
  },
  choki: {
    id: Number(process.env.TOPIC_ID_CHOKI),
    message: `📖 <b>Bantuan Status Mesin Choki</b>

<b>Laporan Counter Choki</b>
🍫 <code>laporan_counter_choki</code>`,
  }
};

// Daftar modul: file + topic Telegram-nya.
const daftarModul = [
  { file: './suhu_mqtt/suhu', labelTopik: 'suhu' },
  { file: './gas_mqtt/biskuit', labelTopik: 'gas' },
  { file: './gas_mqtt/wafer', labelTopik: 'gas' },
  { file: './kompressor_mqtt/compresor', labelTopik: 'kompresor' },
  { file: './chiller_mqtt/chiller', labelTopik: 'chiller' },
  { file: './packing_mqtt/biskuit', labelTopik: 'biskuit' },
  { file: './packing_mqtt/wafer', labelTopik: 'wafer' },
  { file: './packing_mqtt/choki', labelTopik: 'choki' },
];

// Catatan semua perintah sah, dipakai penjaga format pesan.
const daftarPerintahSah = [];

// Jalankan tiap modul.
for (const modul of daftarModul) {
  const mod = require(modul.file);
  mod({ bot: botMqtt, chatId: idGrup, topics: petaTopikTelegram });

  // Ambil daftar perintah dari modul.
  const daftar = mod._internal && mod._internal.daftarCommand;
  if (!Array.isArray(daftar)) {
    continue;
  }

  // Simpan perintah yang sudah punya pola.
  for (const cmd of daftar) {
    if (cmd.polaCocok) {
      daftarPerintahSah.push({
        pola: cmd.polaCocok,
        labelTopik: cmd.labelTopik || modul.labelTopik,
      });
    }
  }
}

//“Setiap ada pesan masuk, jalankan bagian ini.”
botMqtt.on('message', (pesan) => {
  //Ambil teks pesannya//Kalau pesannya bukan teks (misal foto/sticker), pesan.text kosong, jadi dipakai ''
  const isiPesan = pesan.text || '';
  //Kalau teksnya kosong atau cuma spasi → berhenti, jangan dicatat.
  if (isiPesan.trim() === '') {
    return;
  }
  //ambil nomor topic tempat pesan dikirim.//Kalau tidak ada topic (pesan di General) → pakai '-'.
  const nomorTopik = pesan.message_thread_id || '-';
  console.log('pesan diterima · topic ' + nomorTopik + ' · ' + JSON.stringify(isiPesan));
});

// Daftar help untuk tiap topik.
// namaTopik    = nama topik di petaTopikTelegram
// pola         = perintah help yang diterima
// perintahHelp = teks yang disarankan saat format salah
const daftarHelpTopik = [
  { namaTopik: 'suhu', pola: /^help suhu$/, perintahHelp: 'help suhu' },
  { namaTopik: 'gas', pola: /^help gas$/, perintahHelp: 'help gas' },
  { namaTopik: 'kompresor', pola: /^help kompressor$/, perintahHelp: 'help kompressor' },
  { namaTopik: 'chiller', pola: /^help chiller$/, perintahHelp: 'help chiller' },
  { namaTopik: 'biskuit', pola: /^help biskuit$/, perintahHelp: 'help biskuit' },
  { namaTopik: 'wafer', pola: /^help wafer$/, perintahHelp: 'help wafer' },
  { namaTopik: 'choki', pola: /^help choki$/, perintahHelp: 'help choki' },
];

// Pasang handler help untuk tiap topik.
for (const item of daftarHelpTopik) {
  const dataTopik = petaTopikTelegram[item.namaTopik];

  botMqtt.onText(item.pola, (pesan) => {
    // Cek grup dan topik.
    const grupSama = Number(pesan.chat.id) === idGrup;
    const topikSama = Number(pesan.message_thread_id) === dataTopik.id;

    // Kalau bukan grup/topik yang benar, diam.
    if (grupSama === false || topikSama === false) {
      console.log(item.perintahHelp + ' diabaikan · topic tidak sesuai');
      return;
    }

    // Kirim teks bantuan.
    kirimBantuan(dataTopik);
  });
}

// Kalau pesan di topik dikenal tapi format salah, kirim peringatan.
botMqtt.on('message', async (pesan) => {
  // Ambil teks pesan. Kalau bukan teks, jadikan kosong.
  const teksAsli = pesan.text || '';

  // Hapus spasi di depan/belakang.
  const isi = teksAsli.trim();

  // Kalau kosong, berhenti.
  if (isi === '') {
    return;
  }

  // Kalau pesan dari bot sendiri, berhenti. Biar tidak loop.
  if (botId && pesan.from && Number(pesan.from.id) === Number(botId)) {
    return;
  }

  // Kalau bukan dari grup kita, berhenti.
  if (Number(pesan.chat.id) !== idGrup) {
    return;
  }

  // Kalau pesan di General (tanpa topic).
  if (!pesan.message_thread_id) {
    // Kalau itu pesan panduan yang dipin, biarkan.
    if (idPesanPanduanGeneral && Number(pesan.message_id) === Number(idPesanPanduanGeneral)) {
      return;
    }
    // Kalau bukan, coba hapus.
    try {
      await botMqtt.deleteMessage(idGrup, pesan.message_id);
      console.log('pesan general dihapus · id ' + pesan.message_id);
    } catch (err) {
      console.log('gagal hapus pesan general · ' + (err.code || '') + ' ' + err.message);
    }
    return;
  }

  // Cari topic tempat pesan ini dikirim.
  const threadId = Number(pesan.message_thread_id);
  const topikKetemu = Object.entries(petaTopikTelegram).find(([, t]) => Number(t.id) === threadId);

  // Kalau topic tidak dikenal, berhenti.
  if (!topikKetemu) {
    return;
  }

  // Ambil nama topik dan data topiknya.
  const [namaTopik, dataTopik] = topikKetemu;

  // Kalau pesan ini help yang benar, biarkan handler help yang jawab.
  const kartuHelp = daftarHelpTopik.find((item) => item.namaTopik === namaTopik);
  if (kartuHelp && kartuHelp.pola.test(teksAsli)) {
    return;
  }

  // Kalau pesan ini perintah yang sah, biarkan handler modul yang jawab.
  const sudahPerintah = daftarPerintahSah.some((cmd) => cmd.labelTopik === namaTopik && cmd.pola.test(teksAsli));
  if (sudahPerintah === true) {
    return;
  }

  // Kalau sampai sini, format salah. Kirim peringatan.
  const formatHelp = kartuHelp ? kartuHelp.perintahHelp : ('help ' + namaTopik);
  const pesanPeringatan = '⚠️ Maaf, format pesan yang Anda masukkan belum sesuai.\nKetik dan kirim <code>' + formatHelp + '</code> untuk melihat panduan format yang benar.';

  // Coba kirim peringatan ke topic yang sama.
  try {
    await botMqtt.sendMessage(idGrup, pesanPeringatan, {
      parse_mode: 'HTML',
      message_thread_id: dataTopik.id,
    });
    console.log('peringatan format dikirim · topic ' + dataTopik.id + ' · input ' + JSON.stringify(isi));
  } catch (err) {
    console.log('gagal kirim peringatan format · ' + (err.code || '') + ' ' + err.message);
  }
});

// Fungsi untuk mengirim teks bantuan ke topik.
async function kirimBantuan(topik) {
  try {
    const pesanTerkirim = await botMqtt.sendMessage(idGrup, topik.message, {
      parse_mode: 'HTML',
      message_thread_id: topik.id,
    });
    console.log('send bantuan berhasil · topic ' + topik.id + ' · id ' + pesanTerkirim.message_id);
  } catch (err) {
    console.log('send bantuan gagal · ' + (err.code || '') + ' ' + err.message);
  }
}

// Kirim panduan ke General sekali saja saat startup, lalu pin
const fileStatePanduan = path.join(__dirname, 'panduanGeneral.state.json');
let idPesanPanduanGeneral = null;

// Kirim panduan ke General sekali saja, lalu simpan statusnya.
async function kirimPanduanGeneralSekali() {
  try {
    if (fs.existsSync(fileStatePanduan)) {
      const state = JSON.parse(fs.readFileSync(fileStatePanduan, 'utf8'));
      if (state && state.terkirim === true) {
        idPesanPanduanGeneral = state.message_id || null;
        console.log('panduan general sudah pernah dikirim · lewati');
        return;
      }
    }
  } catch (err) {
    console.log('gagal baca state panduan general · ' + err.message);
  }

  try {
    const pesanTerkirim = await botMqtt.sendMessage(idGrup, panduanGeneral, {
      parse_mode: 'HTML',
    });
    idPesanPanduanGeneral = pesanTerkirim.message_id;
    console.log('panduan general terkirim · id ' + pesanTerkirim.message_id);

    try {
      await botMqtt.pinChatMessage(idGrup, pesanTerkirim.message_id);
      console.log('panduan general dipin');
    } catch (err) {
      console.log('gagal pin panduan general · ' + (err.code || '') + ' ' + err.message);
    }

    fs.writeFileSync(fileStatePanduan, JSON.stringify({
      terkirim: true,
      message_id: pesanTerkirim.message_id,
      waktu: new Date().toISOString(),
    }, null, 2));
  } catch (err) {
    console.log('gagal kirim panduan general · ' + (err.code || '') + ' ' + err.message);
  }
}

// Jalankan pengiriman panduan saat bot mulai.
kirimPanduanGeneralSekali();

// error polling sering muncul berulang, jadi cukup sekali saja
const waktuErrorTerakhir = {};

// Tampilkan error yang sama paling sering sekali per menit.
function tampilkanErrorSekali(nama, tulisan, jeda = 60000) {
  const sekarang = Date.now();
  if (waktuErrorTerakhir[nama] == null || sekarang - waktuErrorTerakhir[nama] > jeda) {
    waktuErrorTerakhir[nama] = sekarang;
    console.error(tulisan);
  }
}

// Tangani error saat bot mengambil pesan dari Telegram.
botMqtt.on('polling_error', (err) => {
  const isiError = String((err && err.message) || '');
  if (isiError.includes('409')) {
    tampilkanErrorSekali('409', '409: token sedang digunakan bot lain.');
  } else if (isiError.includes('404')) {
    tampilkanErrorSekali('404', '404: token MQTT tidak valid. Periksa .env.');
  } else {
    console.error('polling error: ' + isiError);
  }
});

// Tangani error umum dari bot.
botMqtt.on('error', (err) => {
  console.error('bot mqtt error: ' + ((err && err.message) || err));
});

// Hentikan bot dengan rapi saat menerima sinyal berhenti.
for (const sinyal of ['SIGINT', 'SIGTERM']) {
  process.on(sinyal, async () => {
    console.log('\n' + sinyal + ' diterima · polling dihentikan.');
    await botMqtt.stopPolling();
    process.exit(0);
  });
}

console.log('bot mqtt aktif · chat ' + idGrup + ' · suhu ' + petaTopikTelegram.suhu.id + ' · gas ' + petaTopikTelegram.gas.id + ' · kompresor ' + petaTopikTelegram.kompresor.id + ' · chiller ' + petaTopikTelegram.chiller.id + ' · biskuit ' + petaTopikTelegram.biskuit.id + ' · wafer ' + petaTopikTelegram.wafer.id + ' · choki ' + petaTopikTelegram.choki.id);
console.log('bot mqtt siap menerima perintah');

// Cek bot sudah online dan tampilkan username-nya.
botMqtt.getMe()
  .then((dataBot) => console.log('polling aktif sebagai @' + dataBot.username + ' (PID ' + process.pid + ')'))
  .catch((err) => console.error('gagal getMe: ' + err.message));
