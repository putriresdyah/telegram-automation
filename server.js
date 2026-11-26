// bot utama, semua data diambil dari MQTT
// tokennya BOT_TOKEN_MQTT
// jalan lewat: npm run dev

// dns diganti karena wifi meeting room sering gagal resolve
const dns = require('dns');
dns.setServers(['8.8.8.8', '1.1.1.1']);

require('dotenv').config();

const TelegramBot = require('node-telegram-bot-api');

let token = process.env.BOT_TOKEN_MQTT;
if (token == null) {
  token = '';
}
token = token.trim();

const polaToken = /^\d{8,10}:[A-Za-z0-9_-]{30,40}$/;

if (polaToken.test(token) === false) {
  console.error('token BOT_TOKEN_MQTT tidak valid. Periksa file .env.');
  process.exit(1);
}

const botMqtt = new TelegramBot(token, { polling: true });
const idGrup = Number(process.env.CHAT_ID);

// Daftar topic Telegram.
// Satu topic bisa dipakai banyak command.
// id-nya dibaca dari .env.
const daftarTopik = {
  suhu: {
    id: Number(process.env.TOPIC_ID_SUHU),
    message: `📖 <b>Bantuan Monitoring Suhu &amp; Kelembapan</b>

🔧 <b>Packing TCW Line 7</b>
<code>packing_tcw_line7</code>

⚙️ <b>Packing Malkist Line 2b</b>
<code>malkist_line_2b</code>

📦 <b>Mixer Vertikal-Malkist CK</b>
<code>mixer_vertikal</code>

📦 <b>Oven Panel Line 5</b>
<code>oven_panel_line5</code>`,
  },
  // satu topic dipakai semua gas, biskuit dan wafer
  gas: {
    id: Number(process.env.TOPIC_ID_GAS),
    message: `📖 <b>Bantuan Data Gas</b>

🔧 <b>Biskuit Line 2</b>
<code>biskuit_line2</code>

⚙️ <b>Biskuit Line 5</b>
<code>biskuit_line5</code>

📦 <b>Wafer Line 1</b>
<code>wafer_line1</code>

📦 <b>Wafer Line 2</b>
<code>wafer_line2</code>

📦 <b>Wafer Line 6</b>
<code>wafer_line6</code>

📦 <b>Wafer Line 7</b>
<code>wafer_line7</code>`,
  },
  kompresor: {
    id: Number(process.env.TOPIC_ID_KOMPRESSOR),
    message: `📖 <b>Bantuan Monitoring Data Kompressor</b>

🔧 <b>INGERSOL</b>
<code>ingersol</code>

⚙️ <b>ATLAS COPCO CU</b>
<code>atlas_copco_cu</code>

📦 <b>ATLAS COPCO LT 3</b>
<code>atlas_copco_lt3</code>

📦 <b>KAESER 1 LT 3</b>
<code>kaeser1_lt3</code>

📦 <b>KAESER 2 LT 3</b>
<code>kaeser2_lt3</code>`,
  },
  chiller: {
    id: Number(process.env.TOPIC_ID_CHILLER),
    message: `📖 <b>Bantuan Monitoring Data Chiller</b>

🔧 <b>CHILLER 1200 TR</b>
<code>chiller_1200tr</code>

⚙️ <b>CHILLER 80TR 1</b>
<code>chiller_80tr1</code>

📦 <b>CHILLER 80TR 2</b>
<code>chiller_80tr2</code>`,
  },
  // packing biskuit memakai topic yang sama dengan bot database
  biskuit: {
    id: Number(process.env.TOPIC_ID_BISKUIT),
    message: `📖 <b>Bantuan Status Mesin Biskuit</b>

⚙️ <b>Packing Line 5</b>
<code>status_mesin_L5</code>

📦 <b>Packing L2A</b>
<code>status_mesin_L2a</code>

📦 <b>Packing L2B / MALCOK</b>
<code>status_mesin_L2b</code>

📦 <b>Status Proses Oven &amp; Mouldinng</b>
<code>status_oven&amp;moulding</code>`,
  },
  wafer: {
    id: Number(process.env.TOPIC_ID_WAFER),
    message: `📖 <b>Bantuan Status Mesin Wafer</b>

🔧 <b>Line 1</b>
<code>status_mesin_L1</code>

⚙️ <b>Line 2</b>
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
<code>laporan_counter_choki</code>`,
  }
};

require('./SUHU MQTT/suhu')({ bot: botMqtt, chatId: idGrup, topics: daftarTopik });
require('./GAS MQTT/biskuit')({ bot: botMqtt, chatId: idGrup, topics: daftarTopik });
require('./GAS MQTT/wafer')({ bot: botMqtt, chatId: idGrup, topics: daftarTopik });
require('./KOMPRESOR/compresor')({ bot: botMqtt, chatId: idGrup, topics: daftarTopik });
require('./CHILLER MQTT/chiller')({ bot: botMqtt, chatId: idGrup, topics: daftarTopik });
require('./PACKING MQTT/biskuit')({ bot: botMqtt, chatId: idGrup, topics: daftarTopik });
require('./PACKING MQTT/wafer')({ bot: botMqtt, chatId: idGrup, topics: daftarTopik });
require('./PACKING MQTT/choki')({ bot: botMqtt, chatId: idGrup, topics: daftarTopik });

// Catat pesan yang masuk supaya mudah dicek di terminal.
botMqtt.on('message', (pesan) => {
  const isiPesan = pesan.text || '';
  if (isiPesan.trim() === '') {
    return;
  }
  const nomorTopik = pesan.message_thread_id || '-';
  console.log('pesan diterima · topic ' + nomorTopik + ' · ' + JSON.stringify(isiPesan));
});

// help sengaja tanpa slash, jadi "/help suhu" tidak dijawab.
const polaHelp = /^help\s*(suhu)\s*$/i;

botMqtt.onText(polaHelp, (pesan) => {
  const topikDipilih = daftarTopik.suhu;

  const grupSama = Number(pesan.chat.id) === idGrup;
  const topikSama = Number(pesan.message_thread_id) === topikDipilih.id;

  if (grupSama === false || topikSama === false) {
    console.log('help suhu diabaikan · topic tidak sesuai');
    return;
  }

  kirimBantuan(topikDipilih);
});

// Bantuan gas, aturannya sama seperti bantuan suhu.
const polaHelpGas = /^help\s*(gas)\s*$/i;

botMqtt.onText(polaHelpGas, (pesan) => {
  const topikDipilih = daftarTopik.gas;

  const grupSama = Number(pesan.chat.id) === idGrup;
  const topikSama = Number(pesan.message_thread_id) === topikDipilih.id;

  if (grupSama === false || topikSama === false) {
    console.log('help gas diabaikan · topic tidak sesuai');
    return;
  }

  kirimBantuan(topikDipilih);
});

// bantuan kompresor, menerima "help kompresor" dan "help kompressor"
const polaHelpKompresor = /^help\s*(kompresor|kompressor)\s*$/i;

botMqtt.onText(polaHelpKompresor, (pesan) => {
  const topikDipilih = daftarTopik.kompresor;

  const grupSama = Number(pesan.chat.id) === idGrup;
  const topikSama = Number(pesan.message_thread_id) === topikDipilih.id;

  if (grupSama === false || topikSama === false) {
    console.log('help kompresor diabaikan · topic tidak sesuai');
    return;
  }

  kirimBantuan(topikDipilih);
});

// bantuan chiller
const polaHelpChiller = /^help\s*(chiller)\s*$/i;

botMqtt.onText(polaHelpChiller, (pesan) => {
  const topikDipilih = daftarTopik.chiller;

  const grupSama = Number(pesan.chat.id) === idGrup;
  const topikSama = Number(pesan.message_thread_id) === topikDipilih.id;

  if (grupSama === false || topikSama === false) {
    console.log('help chiller diabaikan · topic tidak sesuai');
    return;
  }

  kirimBantuan(topikDipilih);
});

// bantuan packing biskuit
const polaHelpBiskuit = /^help\s*(biskuit)\s*$/i;

botMqtt.onText(polaHelpBiskuit, (pesan) => {
  const topikDipilih = daftarTopik.biskuit;

  const grupSama = Number(pesan.chat.id) === idGrup;
  const topikSama = Number(pesan.message_thread_id) === topikDipilih.id;

  if (grupSama === false || topikSama === false) {
    console.log('help biskuit diabaikan · topic tidak sesuai');
    return;
  }

  kirimBantuan(topikDipilih);
});

// bantuan packing wafer
const polaHelpWafer = /^help\s*(wafer)\s*$/i;

botMqtt.onText(polaHelpWafer, (pesan) => {
  const topikDipilih = daftarTopik.wafer;

  const grupSama = Number(pesan.chat.id) === idGrup;
  const topikSama = Number(pesan.message_thread_id) === topikDipilih.id;

  if (grupSama === false || topikSama === false) {
    console.log('help wafer diabaikan · topic tidak sesuai');
    return;
  }

  kirimBantuan(topikDipilih);
});

// bantuan packing choki
const polaHelpChoki = /^help\s*(choki)\s*$/i;

botMqtt.onText(polaHelpChoki, (pesan) => {
  const topikDipilih = daftarTopik.choki;

  const grupSama = Number(pesan.chat.id) === idGrup;
  const topikSama = Number(pesan.message_thread_id) === topikDipilih.id;

  if (grupSama === false || topikSama === false) {
    console.log('help choki diabaikan · topic tidak sesuai');
    return;
  }

  kirimBantuan(topikDipilih);
});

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

// error polling sering muncul berulang, jadi cukup sekali saja
const waktuErrorTerakhir = {};

function tampilkanErrorSekali(nama, tulisan, jeda = 60000) {
  const sekarang = Date.now();
  if (waktuErrorTerakhir[nama] == null || sekarang - waktuErrorTerakhir[nama] > jeda) {
    waktuErrorTerakhir[nama] = sekarang;
    console.error(tulisan);
  }
}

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

botMqtt.on('error', (err) => {
  console.error('bot mqtt error: ' + ((err && err.message) || err));
});

for (const sinyal of ['SIGINT', 'SIGTERM']) {
  process.on(sinyal, async () => {
    console.log('\n' + sinyal + ' diterima · polling dihentikan.');
    await botMqtt.stopPolling();
    process.exit(0);
  });
}

console.log('bot mqtt aktif · chat ' + idGrup + ' · suhu ' + daftarTopik.suhu.id + ' · gas ' + daftarTopik.gas.id + ' · kompresor ' + daftarTopik.kompresor.id + ' · chiller ' + daftarTopik.chiller.id + ' · biskuit ' + daftarTopik.biskuit.id + ' · wafer ' + daftarTopik.wafer.id + ' · choki ' + daftarTopik.choki.id);
console.log('bot mqtt siap menerima perintah');

botMqtt.getMe()
  .then((dataBot) => console.log('polling aktif sebagai @' + dataBot.username + ' (PID ' + process.pid + ')'))
  .catch((err) => console.error('gagal getMe: ' + err.message));
