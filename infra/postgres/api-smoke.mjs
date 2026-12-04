import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createApplication } from '../../src/application.mjs';
import { openConfiguredStore } from '../../src/data-store.mjs';
import { bootstrapAdministrator } from '../../src/identity.mjs';
import { createOperatorMfa } from '../../src/operator-mfa.mjs';
import { openPostgresPool } from './connection.mjs';
import { applyPostgresMigrations } from './migrate.mjs';
import { createPostgresOutboxStore } from './outbox-store.mjs';

const password = 'a synthetic marketplace fixture password';
const shipping = { name: 'Fixture Recipient', address: '17 Fixture Street', city: 'Cebu', postalCode: '6000', country: 'Philippines' };
const quiet = { info() {}, error(event) { console.error(event); } };

async function startApi(database, operatorMfaKey) {
  const app = createApplication({ database, operatorMfaKey, requireAdminMfa: true, logger: quiet });
  const { server } = app;
  const listening = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await listening;
  const origin = `http://127.0.0.1:${server.address().port}`;
  return { ...app, close: () => new Promise(resolve => server.close(resolve)),
    async call(path, { method = 'GET', data, cookie, expected = 200 } = {}) {
      const mutating = method !== 'GET';
      const response = await fetch(`${origin}/api/${path}`, {
        method, headers: { ...(cookie ? { Cookie: cookie } : {}), ...(mutating ? {
          Origin: origin, 'Content-Type': 'application/json', 'X-WSS-Request': '1'
        } : {}) }, body: mutating ? JSON.stringify(data ?? {}) : undefined
      });
      const body = await response.json();
      assert.equal(response.status, expected, `${path}: ${JSON.stringify(body)}`);
      return { body, cookie: response.headers.get('set-cookie')?.split(';')[0] };
    }
  };
}

export async function testMarketplaceApi(testEnv) {
  const owner = await openPostgresPool(testEnv, 'world-souk-fixture-owner');
  const role = `wss_fixture_${randomBytes(6).toString('hex')}`;
  let madeRole = false;
  const configured = [];
  const services = [];
  try {
    const { total } = await applyPostgresMigrations(owner);
    assert.ok(total >= 6);
    assert.equal((await owner.query('SELECT COUNT(*)::int AS users FROM wss.users')).rows[0].users, 0, 'Use a fresh disposable database.');
    // Generated hexadecimal identifiers and secrets contain no SQL metacharacters.
    const rolePassword = randomBytes(24).toString('hex');
    await owner.query(`CREATE ROLE ${role} LOGIN PASSWORD '${rolePassword}'`);
    madeRole = true;
    const grants = await readFile(new URL('./api-grants.sql', import.meta.url), 'utf8');
    await owner.query(grants.replaceAll(':"api_role"', `"${role}"`));
    const uri = new URL(testEnv.WSS_POSTGRES_URL);
    uri.username = role;
    uri.password = rolePassword;
    const apiEnv = { ...testEnv, WSS_POSTGRES_URL: uri.toString() };
    const operatorMfaKey = randomBytes(32);
    for (let replica = 0; replica < 2; replica++) {
      const selected = await openConfiguredStore(apiEnv);
      configured.push(selected);
      services.push(await startApi(selected.store, operatorMfaKey));
    }
    const [api, replica] = services;
    const adminEmail = 'postgres-operator@example.test';
    const { id: operatorId } = await bootstrapAdministrator(api.store, { email: adminEmail, name: 'PostgreSQL Operator', password });
    await assert.rejects(api.store.prepare('UPDATE users SET email = email WHERE id = ?').run(operatorId), { code: '42501' });
    const mfa = createOperatorMfa(api.store, { key: operatorMfaKey, clock: () => 59000 });
    const { recoveryCodes } = await mfa.enroll(operatorId, { secret: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', code: '287082' });
    const login = (email, otp, expected = 200) => api.call('session/login', { method: 'POST', data: { email, password, otp }, expected });
    const challenge = await login(adminEmail, undefined, 401);
    assert.equal(challenge.body.error.code, 'MFA_REQUIRED');
    const admin = await login(adminEmail, recoveryCodes[0]);
    assert.equal((await replica.call('session', { cookie: admin.cookie })).body.user.role, 'ADMIN');
    assert.equal((await replica.call('session/demo', { method: 'POST', data: { role: 'ADMIN' }, expected: 404 })).cookie, undefined);

    async function register(name, email) {
      return api.call('session/register', { method: 'POST', data: { name, email, password, acceptPrivacy: true }, expected: 201 });
    }
    async function approve(name, email, fields) {
      const account = await register(name, email);
      const application = await api.call('memberships', { method: 'POST', cookie: account.cookie, expected: 201,
        data: { companyName: name, countryCode: 'PH', businessSummary: 'Fixture business description', ...fields } });
      const reviewed = await replica.call(`memberships/${application.body.id}`, { method: 'PATCH', cookie: admin.cookie,
        data: { decision: 'APPROVED', verificationConfirmed: true, note: 'Fixture records checked' } });
      assert.ok(reviewed.body.screening.checks.length >= 3);
      assert.equal((await api.call('session', { cookie: account.cookie })).body.user, null);
      return login(email);
    }
    const maker = await approve('PostgreSQL Maker', 'maker@example.test', { requestedRole: 'MANUFACTURER',
      productionCapacity: 50, qualityControls: 'Fixture lot testing', complianceReference: 'FX-100' });
    const carrier = await approve('PostgreSQL Carrier', 'carrier@example.test', { requestedRole: 'FREIGHT_PARTNER',
      transportRegions: 'Philippines', coldChain: false, warehousing: 'Fixture dry storage' });
    const buyer = await register('Fixture Shopper', 'shopper@example.test');
    const { body: product } = await api.call('manufacturer/products', { method: 'POST', cookie: maker.cookie, expected: 201,
      data: { sku: 'PG-SMOKE', title: 'PostgreSQL Cotton Throw', category: 'Home', description: 'Fixture catalog item',
        unitCostCents: 600, retailPriceCents: 1500, wholesalePriceCents: 1300, groupPriceCents: 1100, quantityAvailable: 10 } });
    const catalog = await replica.call('catalog?q=cotton&category=home');
    assert.equal(catalog.body[0].priceCents, 1500);
    const orderBody = (quantity, key, poolId) => ({ items: [{ productId: product.id, quantity, ...(poolId ? { poolId } : {}) }],
      shipping, idempotencyKey: key });
    await api.call('orders', { method: 'POST', cookie: buyer.cookie, data: orderBody(1, 'live'), expected: 503 });

    // Use the domain on the same two backends while live HTTP checkout is gated on a payment provider.
    const [order, retry] = await Promise.all([api.commerce.checkout(buyer.body.user.id, orderBody(1, 'retry')),
      replica.commerce.checkout(buyer.body.user.id, orderBody(1, 'retry'))]);
    assert.equal(order.id, retry.id);
    const competitors = await Promise.allSettled([api.commerce.checkout(buyer.body.user.id, orderBody(6, 'race-a')),
      replica.commerce.checkout(buyer.body.user.id, orderBody(6, 'race-b'))]);
    assert.equal(competitors.filter(result => result.status === 'fulfilled').length, 1);
    assert.equal(competitors.find(result => result.status === 'rejected').reason.code, 'OUT_OF_STOCK');
    assert.equal((await api.call(`catalog/${product.id}`)).body.stock, 3);

    const { body: pool } = await replica.call('pools', { method: 'POST', cookie: maker.cookie, expected: 201,
      data: { productId: product.id, title: 'Fixture buying pool', description: 'Fixture pool', targetQuantity: 3,
        endsAt: new Date(Date.now() + 3600000).toISOString() } });
    const first = await api.commerce.checkout(buyer.body.user.id, orderBody(1, 'pool-a', pool.id));
    assert.equal(first.status, 'PENDING');
    await replica.commerce.checkout(buyer.body.user.id, orderBody(2, 'pool-b', pool.id));
    assert.equal((await api.call(`orders/${first.id}`, { cookie: buyer.cookie })).body.status, 'PAID');
    assert.equal((await replica.call(`catalog/${product.id}`)).body.stock, 0);

    const { body: shipment } = await api.call('freight/shipments', { method: 'POST', cookie: admin.cookie, expected: 201,
      data: { orderId: order.id, freightPartnerId: carrier.body.user.freightPartnerId, waybill: 'PG-WAYBILL-1', regionCode: 'APAC',
        location: 'Cebu', estimatedDelivery: '2027-03-25' } });
    assert.equal(shipment.estimatedDelivery, '2027-03-25');
    await replica.call(`freight/shipments/${shipment.id}/events`, { method: 'POST', cookie: carrier.cookie, expected: 201,
      data: { status: 'IN_TRANSIT', location: 'Cebu', note: 'Fixture scan' } });
    const { body: tracking } = await api.call(`orders/${order.id}/tracking`, { cookie: buyer.cookie });
    assert.equal(tracking.shipment.status, 'IN_TRANSIT');
    assert.equal(tracking.shipment.shippingAddress, undefined);
    assert.ok((await api.call('manufacturer', { cookie: maker.cookie })).body.roi.grossRevenueCents > 0);
    const exportData = await replica.call('privacy/export', { cookie: buyer.cookie });
    assert.equal(exportData.body.orders.length, 4);
    assert.equal(typeof exportData.body.wallet.availableCents, 'number');
    const { rows } = await owner.query(`SELECT event_type FROM wss.event_outbox WHERE aggregate_id = $1 ORDER BY sequence`, [order.id]);
    assert.deepEqual(rows.map(row => row.event_type), ['order.created', 'order.paid']);
    assert.ok((await createPostgresOutboxStore(owner).status()).pending >= 10);
    await assert.rejects(api.store.prepare('UPDATE event_outbox SET published_at = CURRENT_TIMESTAMP').run(), { code: '42501' });
    console.log('PostgreSQL API smoke passed (MFA, membership, two replicas, stock, pools, freight, and outbox privileges).');
  } finally {
    try {
      await Promise.all(services.map(service => service.close()));
      await Promise.all(configured.map(selected => selected.close()));
      if (madeRole) {
        await owner.query(`DROP OWNED BY ${role}`);
        await owner.query(`DROP ROLE ${role}`);
      }
    } finally { await owner.end(); }
  }
}

if (import.meta.main) {
  if (!process.env.WSS_POSTGRES_TEST_URL) throw new Error('Set WSS_POSTGRES_TEST_URL to a fresh disposable PostgreSQL database.');
  await testMarketplaceApi({ ...process.env, WSS_POSTGRES_URL: process.env.WSS_POSTGRES_TEST_URL });
}
