// Alat bantu untuk semua modul.
// Tugasnya cuma dua:
// 1. mengenali perintah Telegram
// 2. mengirim laporan ke topic yang benar

// Ubah nama perintah jadi pola yang harus persis sama.
// Contoh: "mixer_vertikal" -> /^mixer_vertikal$/
function siapkanPola(daftarCommand) {
  // Cek tiap perintah satu per satu.
  for (const perintah of daftarCommand) {
    // Lindungi karakter spesial regex agar nama dipakai apa adanya.
    const namaAman = perintah.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Simpan pola ke perintah.
    perintah.polaCocok = new RegExp('^' + namaAman + '$');
  }
}

// Pasang semua perintah modul ke bot.
function pasangModul({
  bot,
  chatId,
  topics,
  daftarCommand,
  labelTopik,
  buatLaporan,
  namaModul,
}) {
  // Siapkan pola untuk semua perintah dulu.
  siapkanPola(daftarCommand);

  // Pasang satu handler untuk tiap perintah.
  for (const perintah of daftarCommand) {
    bot.onText(perintah.polaCocok, async (pesan) => {
      // Cari nama topik tujuan perintah ini.
      const namaTopik = perintah.labelTopik || labelTopik;
      // Ambil ID topik tujuan dari peta topics.
      const topicTujuan = Number(topics[namaTopik] && topics[namaTopik].id);
      // Ambil ID topik asal pesan.
      const topicAsal = Number(pesan.message_thread_id);

      // Hanya jawab jika grup dan topiknya benar.
      if (Number(pesan.chat.id) !== Number(chatId) || topicAsal !== topicTujuan) {
        console.log(perintah.name + ' diabaikan · topic tidak sesuai');
        return;
      }

      // Susun isi laporan.
      const isiPesan = await buatLaporan(perintah);

      // Coba kirim laporan ke Telegram.
      try {
        const pesanTerkirim = await bot.sendMessage(chatId, isiPesan, {
          parse_mode: 'HTML',
          message_thread_id: topicTujuan,
        });
        console.log('send berhasil · topic ' + topicTujuan + ' · id ' + pesanTerkirim.message_id);
      } catch (err) {
        // Kalau gagal kirim, catat errornya.
        console.log('send gagal · ' + perintah.name + ' · ' + (err.code || '') + ' ' + err.message);
      }
    });
  }

  // Tulis log bahwa modul ini sudah aktif.
  console.log(namaModul + ' aktif · ' + daftarCommand.length + ' perintah terdaftar');
}

// Ekspor fungsi supaya bisa dipakai modul lain.
module.exports = { pasangModul };
