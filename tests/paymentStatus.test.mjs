import test from 'node:test'
import assert from 'node:assert/strict'
import {
  PAYMENT_STATUSES,
  normalizePaymentStatus,
  paymentErrorMessage,
} from '../src/lib/paymentStatus.js'

test('payment writes use the canonical application lifecycle', () => {
  assert.deepEqual(PAYMENT_STATUSES, [
    'pending',
    'verified',
    'rejected',
    'expired',
    'failed',
  ])
})

test('legacy paid history is presented as verified', () => {
  assert.equal(normalizePaymentStatus('paid'), 'verified')
  assert.equal(normalizePaymentStatus('VERIFIED'), 'verified')
  assert.equal(normalizePaymentStatus('expired'), 'expired')
})

test('payment errors are mapped to user-safe messages', () => {
  assert.equal(
    paymentErrorMessage({ code: 'PAYMENT_AMOUNT_MISMATCH' }),
    'Nominal pembayaran tidak sesuai dengan harga paket. Pembayaran tidak diaktifkan.'
  )
  assert.equal(
    paymentErrorMessage({ message: 'raw postgres internal detail' }),
    'Operasi pembayaran gagal. Silakan coba lagi atau hubungi Super Admin.'
  )
})
