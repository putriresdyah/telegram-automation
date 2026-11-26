// =============================================================
// db.js — jembatan ke database PostgreSQL
// =============================================================
// File ini cuma punya satu tugas:
// membuat "kolam koneksi" lalu menyerahkannya ke file lain.
//
// File lain memakainya seperti ini:
//   const koneksiDb = require('./db');
//   await koneksiDb.query(...);
// =============================================================

// Baca file .env dulu.
// Tanpa ini, process.env.DB_USER dan teman-temannya belum terisi.
require('dotenv').config();

// Ambil class Pool dari library "pg".
// Pool = kumpulan koneksi yang dipakai bergantian,
// jadi tidak perlu buka koneksi baru tiap kali query.
const { Pool } = require('pg');

// Buat kolam koneksi dengan alamat yang ada di file .env.
const koneksiDb = new Pool({
  user: process.env.DB_USER,
  host: process.env.DB_HOST,
  database: process.env.DB_NAME,
  password: process.env.DB_PASSWORD,

  // Di .env semua nilai berupa teks, jadi diubah dulu ke angka.
  // Kalau kosong, pakai 5432 sebagai cadangan.
  port: Number(process.env.DB_PORT) || 5432,
});

// Serahkan kolam koneksi ini ke file mana pun yang memanggil require('./db')
module.exports = koneksiDb;
