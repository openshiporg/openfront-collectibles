import assert from 'node:assert/strict';
import { test } from 'node:test';
import { paymentRecordData, redactSecrets } from './payment-record-data';

test('a payment record drops the client secret and keeps the provider ids', () => {
  const kept = paymentRecordData({ id: 'pi_1', client_secret: 'pi_1_secret_x', clientSecret: 'pi_1_secret_x', paymentIntentId: 'pi_1', latest_charge: 'ch_1', amount: 3333 });
  assert.deepEqual(kept, { id: 'pi_1', paymentIntentId: 'pi_1', latest_charge: 'ch_1', amount: 3333 });
});

test('empty payment data passes through', () => {
  assert.equal(paymentRecordData(null), null);
  assert.equal(paymentRecordData(undefined), undefined);
});

test('secrets saved earlier read as hidden, at any depth', () => {
  assert.deepEqual(redactSecrets({ id: 'pi_1', client_secret: 's', nested: [{ clientSecret: 's', ok: 1 }], empty: { client_secret: null } }),
    { id: 'pi_1', client_secret: 'Hidden', nested: [{ clientSecret: 'Hidden', ok: 1 }], empty: { client_secret: null } });
});
