// Helper de pruebas HTTP. SEGURIDAD: fuerza una BD inalcanzable ANTES de cargar la app,
// de modo que ninguna prueba pueda conectarse jamás a la base real (ni local ni producción).
process.env.DB_HOST = '127.0.0.1';
process.env.DB_PORT = '1';
process.env.DB_USER = 'test_sin_acceso';
process.env.DB_PASSWORD = 'x';
process.env.DB_NAME = 'erpagua_test_inexistente';
process.env.JWT_SECRET = 'secreto-solo-para-pruebas';

const jwt = require('jsonwebtoken');
const request = require('supertest');
const app = require('../../src/app');
const pool = require('../../src/config/db');

const tokenFor = (role, extra = {}) =>
  jwt.sign({ id: 1, user_id: 1, username: `qa-${role}`, role, ...extra }, process.env.JWT_SECRET, { expiresIn: '5m' });

const as = (role, extra) => ({ Authorization: `Bearer ${tokenFor(role, extra)}` });

module.exports = { app, request, pool, tokenFor, as };

