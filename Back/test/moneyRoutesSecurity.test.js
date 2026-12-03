// Zona roja: toda ruta de dinero exige JWT válido y rol board/treasurer/admin.
// Estas pruebas no usan base de datos: el control de acceso se resuelve antes de cualquier consulta.
const test = require('node:test');
const assert = require('node:assert/strict');
const { app, request, pool, as } = require('./helpers/testApp');

test.after(() => pool.end());

const MONEY_ROUTES = [
  ['post', '/api/payments/collect'],
  ['post', '/api/payments/collect-combined'],
  ['post', '/api/payments/quote'],
  ['get', '/api/payments/collections/user/1'],
  ['delete', '/api/payments/void/1'],
  ['get', '/api/advances/users'],
  ['post', '/api/advances'],
  ['post', '/api/advances/1/void'],
  ['get', '/api/financial/balance'],
  ['post', '/api/financial/expenses'],
  ['delete', '/api/financial/expenses/1'],
  ['get', '/api/accounting-periods'],
  ['post', '/api/accounting-periods']
];

for (const [method, url] of MONEY_ROUTES) {
  test(`${method.toUpperCase()} ${url}: sin token responde 401`, async () => {
    const res = await request(app)[method](url).send({});
    assert.equal(res.status, 401);
  });

  test(`${method.toUpperCase()} ${url}: token inválido responde 401`, async () => {
    const res = await request(app)[method](url).set('Authorization', 'Bearer token.falso.xyz').send({});
    assert.equal(res.status, 401);
  });

  test(`${method.toUpperCase()} ${url}: rol "user" (socio) responde 403`, async () => {
    const res = await request(app)[method](url).set(as('user')).send({});
    assert.equal(res.status, 403);
  });
}

test('un token firmado con otra clave es rechazado', async () => {
  const forged = require('jsonwebtoken').sign({ id: 1, role: 'admin' }, 'otra-clave');
  const res = await request(app).get('/api/financial/balance').set('Authorization', `Bearer ${forged}`);
  assert.equal(res.status, 401);
});

test('un token expirado es rechazado', async () => {
  const expired = require('jsonwebtoken').sign({ id: 1, role: 'admin' }, process.env.JWT_SECRET, { expiresIn: -10 });
  const res = await request(app).get('/api/payments/collections/user/1').set('Authorization', `Bearer ${expired}`);
  assert.equal(res.status, 401);
});

test('los respaldos solo son accesibles para admin (treasurer recibe 403)', async () => {
  const res = await request(app).get('/api/backup/download').set(as('treasurer'));
  assert.equal(res.status, 403);
});

test('treasurer SÍ supera el control de acceso en dinero (no 401/403)', async () => {
  // La BD es inalcanzable por diseño: el error esperado es 500, nunca 401/403.
  const res = await request(app).get('/api/financial/balance').set(as('treasurer'));
  assert.ok(![401, 403].includes(res.status), `status inesperado ${res.status}`);
});

test('ruta inexistente protegida responde 404 con JSON', async () => {
  const res = await request(app).get('/api/no-existe').set(as('admin'));
  assert.equal(res.status, 404);
  assert.deepEqual(res.body, { error: 'Ruta no encontrada' });
});

test('el portal público no exige token y valida la cédula sin consultar la BD', async () => {
  const res = await request(app).post('/api/portal/consulta').send({ cedula: '123' });
  assert.equal(res.status, 400);
  assert.match(res.body.error, /10 dígitos/);
});

test('el portal público no acepta cédulas con letras ni inyección SQL', async () => {
  for (const cedula of ["1234567890' OR '1'='1", 'abcdefghij', '', null]) {
    const res = await request(app).post('/api/portal/consulta').send({ cedula });
    assert.equal(res.status, 400);
  }
});
