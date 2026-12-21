export const PAYMENT_STATUSES = Object.freeze([
  'pending',
  'verified',
  'rejected',
  'expired',
  'failed',
])

export function normalizePaymentStatus(status) {
  const normalized = String(status || '').toLowerCase()
  return normalized === 'paid' ? 'verified' : normalized
}

export function paymentErrorMessage(error) {
  const code = error?.code
  const message = String(error?.message || '').toLowerCase()

  if (code === 'PAYMENT_PENDING' || message.includes('already has a pending payment')) {
    return 'Konfirmasi pembayaran untuk paket ini sudah menunggu verifikasi.'
  }
  if (code === 'PAYMENT_NOT_PENDING' || message.includes('no longer pending')) {
    return 'Status pembayaran sudah berubah. Muat ulang daftar untuk melihat status terbaru.'
  }
  if (code === 'PAYMENT_AMOUNT_MISMATCH' || message.includes('payment_amount_mismatch') || message.includes('amount does not match')) {
    return 'Nominal pembayaran tidak sesuai dengan harga paket. Pembayaran tidak diaktifkan.'
  }
  if (code === 'PAYMENT_NOT_FOUND' || code === 'PAYMENT_PLAN_MISSING' || code === 'PAYMENT_SUBSCRIPTION_MISMATCH') {
    return 'Data pembayaran atau paket tidak dapat diverifikasi. Langganan tidak diaktifkan.'
  }
  if (code === 'SUPER_ADMIN_REQUIRED' || error?.status === 403) {
    return 'Aksi ini hanya dapat dilakukan oleh Super Admin.'
  }
  if (error?.name === 'TypeError' || message.includes('fetch')) {
    return 'Koneksi ke layanan pembayaran gagal. Periksa jaringan lalu coba lagi.'
  }

  return 'Operasi pembayaran gagal. Silakan coba lagi atau hubungi Super Admin.'
}
