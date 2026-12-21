import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useGSAP } from '@gsap/react'
import gsap from 'gsap'
import {
  AlertCircle,
  ArrowUpRight,
  Banknote,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  CreditCard,
  ExternalLink,
  FilterX,
  Mail,
  RefreshCw,
  Search,
  ShieldCheck,
  UserRound,
  X,
} from 'lucide-react'
import AdminShell from '../components/admin/AdminShell'
import { useAuth } from '../context/AuthContext'
import {
  activateSubscription,
  cancelSubscription,
  extendSubscription,
  getSubscriptionStats,
  listSubscriptionPage,
  listSubscriptionPaymentHistory,
  listSubscriptionPaymentMethods,
} from '../lib/adminSubscriptionService'
import { listAllPlans } from '../lib/subscriptionService'
import { approvePayment, rejectPayment } from '../lib/adminPaymentService'
import { getAdminBadges } from '../lib/adminStatsService'
import { normalizePaymentStatus, paymentErrorMessage } from '../lib/paymentStatus'

const INITIAL_FILTERS = {
  status: 'all',
  planId: 'all',
  paymentMethod: 'all',
  createdFrom: '',
  createdTo: '',
  expiresFrom: '',
  expiresTo: '',
}

const STATUS_FILTERS = [
  ['all', 'Semua'],
  ['active', 'Aktif'],
  ['pending', 'Pending'],
  ['cancelled', 'Dibatalkan'],
  ['expired', 'Kedaluwarsa'],
]

const STAT_CARDS = [
  { key: 'total', label: 'Total langganan', caption: 'Seluruh catatan langganan', Icon: UserRound },
  { key: 'active', label: 'Langganan aktif', caption: 'Masa aktif belum berakhir', Icon: CheckCircle2 },
  { key: 'pending', label: 'Menunggu pembayaran', caption: 'Belum selesai diverifikasi', Icon: Clock3 },
  { key: 'expiringSoon', label: 'Segera berakhir', caption: 'Berakhir dalam 7 hari', Icon: CalendarDays },
  { key: 'revenue', label: 'Pendapatan terverifikasi', caption: 'Total pembayaran verified', Icon: Banknote, money: true },
]

function formatRupiah(value) {
  return `Rp ${Number(value || 0).toLocaleString('id-ID')}`
}

function formatDate(value, withTime = false) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat('id-ID', withTime
    ? { dateStyle: 'medium', timeStyle: 'short' }
    : { day: 'numeric', month: 'short', year: 'numeric' }).format(date)
}

function getSubscriptionState(row) {
  const status = String(row?.status || '').toLowerCase()
  if (status === 'active' && row?.ends_at && new Date(row.ends_at).getTime() <= Date.now()) {
    return 'expired'
  }
  return status
}

function remainingDays(endDate) {
  if (!endDate) return null
  const timestamp = new Date(endDate).getTime()
  if (Number.isNaN(timestamp)) return null
  return Math.ceil((timestamp - Date.now()) / 86400000)
}

function subscriptionMeta(status) {
  const labels = {
    active: ['Aktif', 'success'],
    pending: ['Pending', 'warning'],
    cancelled: ['Dibatalkan', 'muted'],
    canceled: ['Dibatalkan', 'muted'],
    expired: ['Kedaluwarsa', 'danger'],
  }
  const [label, tone] = labels[status] || [status || 'Tidak diketahui', 'muted']
  return { label, tone }
}

function paymentMeta(status) {
  const normalized = normalizePaymentStatus(status)
  const labels = {
    pending: ['Menunggu', 'warning'],
    verified: ['Terverifikasi', 'success'],
    rejected: ['Ditolak', 'danger'],
    expired: ['Kedaluwarsa', 'muted'],
    failed: ['Gagal', 'danger'],
  }
  const [label, tone] = labels[normalized] || [normalized || 'Belum ada', 'muted']
  return { label, tone, normalized }
}

function expirationCopy(row) {
  const state = getSubscriptionState(row)
  if (state === 'expired') return 'Sudah berakhir'
  const days = remainingDays(row.ends_at)
  if (days === null) return 'Belum ditentukan'
  if (days <= 0) return 'Sudah berakhir'
  if (days <= 7) return `${days} hari lagi`
  return 'Lebih dari 7 hari'
}

function avatarInitials(profile) {
  const name = profile?.full_name || profile?.email || 'U'
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase()
}

function proofHref(payment) {
  const proof = payment?.proof_url || payment?.payment_proof || payment?.proof
  if (typeof proof !== 'string') return ''
  try {
    const url = new URL(proof)
    return ['https:', 'http:'].includes(url.protocol) ? url.href : ''
  } catch {
    return ''
  }
}

function StatusBadge({ status, kind = 'subscription' }) {
  const meta = kind === 'payment' ? paymentMeta(status) : subscriptionMeta(status)
  return <span className={`subm-status is-${meta.tone}`}>{meta.label}</span>
}

function SubscriptionSkeleton() {
  return (
    <div className="subm-skeleton-list" aria-label="Memuat langganan">
      {[1, 2, 3, 4].map((item) => <span key={item} />)}
    </div>
  )
}

export default function AdminSubscriptions() {
  const { profile } = useAuth()
  const canManage = profile?.role === 'super_admin'
  const pageRef = useRef(null)
  const [subscriptions, setSubscriptions] = useState([])
  const [stats, setStats] = useState(null)
  const [plans, setPlans] = useState([])
  const [paymentMethods, setPaymentMethods] = useState([])
  const [badges, setBadges] = useState({})
  const [count, setCount] = useState(0)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [filters, setFilters] = useState(INITIAL_FILTERS)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [loadingRows, setLoadingRows] = useState(true)
  const [loadingStats, setLoadingStats] = useState(true)
  const [error, setError] = useState('')
  const [actionError, setActionError] = useState('')
  const [diagnosticCode, setDiagnosticCode] = useState('')
  const [notice, setNotice] = useState('')
  const [lastUpdated, setLastUpdated] = useState(null)
  const [refreshKey, setRefreshKey] = useState(0)
  const [selected, setSelected] = useState(null)
  const [payments, setPayments] = useState([])
  const [paymentCount, setPaymentCount] = useState(0)
  const [paymentPage, setPaymentPage] = useState(1)
  const [loadingPayments, setLoadingPayments] = useState(false)
  const [paymentHistoryError, setPaymentHistoryError] = useState(false)
  const [busyAction, setBusyAction] = useState('')
  const [extendDays, setExtendDays] = useState(30)
  const [rejectReason, setRejectReason] = useState('')

  const pageCount = Math.max(1, Math.ceil(count / pageSize))
  const selectedRow = subscriptions.find((row) => row.id === selected?.id) || selected
  const selectedPayment = selectedRow?.payment
  const selectedPaymentStatus = paymentMeta(selectedPayment?.status).normalized
  const paymentHistoryPages = Math.max(1, Math.ceil(paymentCount / 10))
  const hasFilters = Boolean(
    searchInput.trim() ||
    Object.entries(filters).some(([key, value]) => key !== 'status' && value !== 'all' && value) ||
    filters.status !== 'all'
  )

  useGSAP(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const elements = pageRef.current?.querySelectorAll('[data-subscription-enter]')
    if (!elements?.length) return
    gsap.fromTo(elements,
      { opacity: 0, y: 12 },
      { opacity: 1, y: 0, duration: 0.42, stagger: 0.055, ease: 'power2.out', clearProps: 'all' },
    )
  }, { scope: pageRef, dependencies: [loadingRows, loadingStats], revertOnUpdate: true })

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchInput.trim())
      setPage(1)
    }, 260)
    return () => window.clearTimeout(timer)
  }, [searchInput])

  useEffect(() => {
    let active = true
    setLoadingRows(true)
    setError('')
    setDiagnosticCode('')
    listSubscriptionPage({
      page,
      pageSize,
      search,
      ...filters,
    }).then((result) => {
      if (!active) return
      setSubscriptions(result.subscriptions)
      setCount(result.count)
      setLastUpdated(new Date())
    }).catch((loadError) => {
      console.error('Subscription page query failed:', loadError)
      if (!active) return
      setError('Terjadi kendala saat memuat data langganan. Silakan coba kembali.')
      setDiagnosticCode(loadError?.code || 'SUBSCRIPTION_QUERY_FAILED')
    }).finally(() => {
      if (active) setLoadingRows(false)
    })
    return () => { active = false }
  }, [page, pageSize, filters, search, refreshKey])

  useEffect(() => {
    let active = true
    setLoadingStats(true)
    setError('')
    setDiagnosticCode('')
    Promise.all([
      getSubscriptionStats(),
      listAllPlans(),
      listSubscriptionPaymentMethods(),
      getAdminBadges(),
    ]).then(([summary, planRows, methods, nextBadges]) => {
      if (!active) return
      setStats(summary)
      setPlans(planRows)
      setPaymentMethods(methods)
      setBadges(nextBadges)
      setLastUpdated(new Date())
    }).catch((loadError) => {
      console.error('Subscription summary query failed:', loadError)
      if (!active) return
      setError('Statistik langganan tidak dapat dimuat. Silakan coba kembali.')
      setDiagnosticCode(loadError?.code || 'SUBSCRIPTION_SUMMARY_FAILED')
    }).finally(() => {
      if (active) setLoadingStats(false)
    })
    return () => { active = false }
  }, [refreshKey])

  useEffect(() => {
    if (!selected?.id) return undefined
    let active = true
    setLoadingPayments(true)
    setPaymentHistoryError(false)
    listSubscriptionPaymentHistory(selected.id, paymentPage, 10)
      .then((result) => {
        if (!active) return
        setPayments(result.payments)
        setPaymentCount(result.count)
      })
      .catch((historyError) => {
        console.error('Subscription payment history query failed:', historyError)
        if (active) setPaymentHistoryError(true)
      })
      .finally(() => {
        if (active) setLoadingPayments(false)
      })
    return () => { active = false }
  }, [selected?.id, paymentPage, refreshKey])

  useEffect(() => {
    if (!selected) return undefined
    const previousOverflow = document.body.style.overflow
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !busyAction) setSelected(null)
    }
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', onKeyDown)
    window.requestAnimationFrame(() => document.querySelector('.subm-drawer-close')?.focus())
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [selected, busyAction])

  function updateFilter(key, value) {
    setFilters((current) => ({ ...current, [key]: value }))
    setPage(1)
  }

  function clearFilters() {
    setFilters(INITIAL_FILTERS)
    setSearchInput('')
    setSearch('')
    setPage(1)
  }

  function refresh() {
    setNotice('')
    setActionError('')
    setRefreshKey((value) => value + 1)
  }

  async function performAction(action) {
    if (!selectedRow || !canManage || busyAction) return
    setNotice('')
    setActionError('')

    if (action === 'verify') {
      if (!selectedPayment?.id || selectedPaymentStatus !== 'pending') {
        setNotice('Tidak ada pembayaran pending untuk diverifikasi.')
        return
      }
      if (!window.confirm('Verifikasi pembayaran ini dan aktifkan langganan sesuai paket?')) return
    }

    if (action === 'reject') {
      if (!selectedPayment?.id || selectedPaymentStatus !== 'pending') {
        setNotice('Tidak ada pembayaran pending untuk ditolak.')
        return
      }
      const reason = rejectReason.trim()
      if (!reason) {
        setNotice('Masukkan alasan penolakan terlebih dahulu.')
        return
      }
      if (!window.confirm('Tolak pembayaran ini? Langganan tidak akan diaktifkan.')) return
    }

    if (action === 'cancel' && !window.confirm('Batalkan langganan ini?')) return
    if (action === 'extend') {
      const days = Number(extendDays)
      if (!Number.isInteger(days) || days < 1 || days > 3650) {
        setNotice('Durasi harus antara 1 dan 3650 hari.')
        return
      }
      if (!window.confirm(`Perpanjang langganan selama ${days} hari?`)) return
    }
    if (action === 'activate' && !window.confirm('Aktifkan langganan dengan pembayaran yang sudah terverifikasi?')) return

    setBusyAction(action)
    setNotice('')
    setError('')
    let successMessage = ''
    try {
      if (action === 'verify') {
        const result = await approvePayment(selectedPayment.id)
        successMessage = result?.auditWarning
          ? 'Pembayaran diverifikasi, tetapi pencatatan audit gagal. Hubungi administrator.'
          : 'Pembayaran diverifikasi dan langganan diproses.'
      } else if (action === 'reject') {
        await rejectPayment(selectedPayment.id, rejectReason.trim())
        setRejectReason('')
        successMessage = 'Pembayaran ditolak; langganan tidak diaktifkan.'
      } else if (action === 'cancel') {
        await cancelSubscription(selectedRow.id)
        successMessage = 'Langganan dibatalkan.'
      } else if (action === 'extend') {
        await extendSubscription(selectedRow.id, Number(extendDays))
        successMessage = 'Masa langganan berhasil diperpanjang.'
      } else if (action === 'activate') {
        await activateSubscription(selectedRow.id, selectedRow.plan?.duration_days || 30)
        successMessage = 'Langganan diaktifkan.'
      }
      setPaymentPage(1)
      setRefreshKey((value) => value + 1)
      setNotice(successMessage)
      setActionError('')
    } catch (actionError) {
      console.error(`Subscription ${action} failed:`, actionError)
      setNotice('')
      setActionError(action === 'verify' || action === 'reject'
        ? paymentErrorMessage(actionError)
        : actionError?.status === 403
          ? 'Aksi ini hanya dapat dilakukan oleh Super Admin.'
          : 'Terjadi kendala saat memproses langganan. Silakan coba kembali.')
    } finally {
      setBusyAction('')
    }
  }

  function renderCustomer(row) {
    const name = row.profile?.full_name || row.profile?.email || 'Pelanggan'
    return (
      <div className="subm-customer">
        <span className="subm-avatar" aria-hidden="true">{avatarInitials(row.profile)}</span>
        <span className="subm-customer-copy">
          <strong>{name}</strong>
          <small>{row.profile?.email || row.user_id || 'Email tidak tersedia'}</small>
        </span>
      </div>
    )
  }

  return (
    <AdminShell title="Subscription Management" badges={badges}>
      <main className="subm-page" ref={pageRef}>
        <header className="subm-heading" data-subscription-enter>
          <div className="subm-heading-copy">
            <div className="subm-breadcrumb"><span>Super Admin</span><span aria-hidden="true">/</span><strong>Subscription Management</strong></div>
            <h2>Subscription Management</h2>
            <p>Manage customer subscriptions, plans, renewals, and subscription status.</p>
          </div>
          <div className="subm-heading-actions">
            <span className="subm-updated">
              {lastUpdated ? `Diperbarui ${formatDate(lastUpdated, true)}` : 'Belum diperbarui'}
            </span>
            <button type="button" className="ad-btn ad-btn-ghost subm-refresh" onClick={refresh} disabled={loadingRows || loadingStats}>
              <RefreshCw size={15} className={loadingRows || loadingStats ? 'subm-spin' : ''} />
              Refresh
            </button>
          </div>
        </header>

        {(notice || actionError) && <div className={actionError ? 'subm-error' : 'subm-notice'} role={actionError ? 'alert' : 'status'}>{actionError || notice}</div>}
        {error && (
          <div className="subm-error" role="alert">
            <AlertCircle size={17} />
            <span>{error}</span>
            <button type="button" className="ad-btn ad-btn-ghost" onClick={refresh}>Coba lagi</button>
            {canManage && diagnosticCode && (
              <details className="subm-diagnostic">
                <summary>Diagnostik</summary>
                <code>{diagnosticCode}</code>
              </details>
            )}
          </div>
        )}

        <section className="subm-stats" aria-label="Statistik langganan">
          {STAT_CARDS.map(({ key, label, caption, Icon, money }) => (
            <article className="subm-stat-card" data-subscription-enter key={key}>
              <div className="subm-stat-top">
                <span>{label}</span>
                <span className="subm-stat-icon"><Icon size={18} /></span>
              </div>
              {loadingStats
                ? <span className="subm-stat-skeleton" />
                : <strong>{money ? formatRupiah(stats?.[key]) : Number(stats?.[key] || 0).toLocaleString('id-ID')}</strong>}
              <small>{caption}</small>
            </article>
          ))}
        </section>

        <section className="subm-toolbar" data-subscription-enter aria-label="Filter langganan">
          <div className="subm-search">
            <Search size={17} aria-hidden="true" />
            <input
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Cari pelanggan, email, ID langganan, atau paket"
              aria-label="Cari pelanggan, email, ID langganan, atau paket"
            />
            {searchInput && <button type="button" onClick={() => setSearchInput('')} aria-label="Hapus pencarian"><X size={15} /></button>}
          </div>
          <div className="subm-status-filters" role="group" aria-label="Filter status langganan">
            {STATUS_FILTERS.map(([value, label]) => (
              <button
                type="button"
                key={value}
                className={filters.status === value ? 'is-selected' : ''}
                aria-pressed={filters.status === value}
                onClick={() => updateFilter('status', value)}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="subm-filter-grid">
            <label>
              <span>Paket</span>
              <select value={filters.planId} onChange={(event) => updateFilter('planId', event.target.value)}>
                <option value="all">Semua paket</option>
                {plans.map((plan) => <option value={plan.id} key={plan.id}>{plan.name}</option>)}
              </select>
            </label>
            <label>
              <span>Metode pembayaran</span>
              <select value={filters.paymentMethod} onChange={(event) => updateFilter('paymentMethod', event.target.value)}>
                <option value="all">Semua metode</option>
                {paymentMethods.map((method) => <option value={method} key={method}>{method}</option>)}
              </select>
            </label>
            <label>
              <span>Tanggal berlangganan dari</span>
              <input type="date" value={filters.createdFrom} onChange={(event) => updateFilter('createdFrom', event.target.value)} />
            </label>
            <label>
              <span>Sampai</span>
              <input type="date" value={filters.createdTo} onChange={(event) => updateFilter('createdTo', event.target.value)} />
            </label>
            <label>
              <span>Kedaluwarsa dari</span>
              <input type="date" value={filters.expiresFrom} onChange={(event) => updateFilter('expiresFrom', event.target.value)} />
            </label>
            <label>
              <span>Sampai</span>
              <input type="date" value={filters.expiresTo} onChange={(event) => updateFilter('expiresTo', event.target.value)} />
            </label>
            <button type="button" className="ad-btn ad-btn-ghost subm-clear" onClick={clearFilters} disabled={!hasFilters}>
              <FilterX size={15} /> Clear filters
            </button>
          </div>
        </section>

        <section className="subm-results" data-subscription-enter aria-labelledby="subm-results-title">
          <div className="subm-results-heading">
            <div>
              <h3 id="subm-results-title">Subscriptions</h3>
              <p>{loadingRows ? 'Memuat data langganan…' : `${count.toLocaleString('id-ID')} langganan ditemukan`}</p>
            </div>
            <label className="subm-page-size">
              <span>Baris</span>
              <select value={pageSize} onChange={(event) => { setPageSize(Number(event.target.value)); setPage(1) }}>
                {[10, 20, 50, 100].map((size) => <option value={size} key={size}>{size}</option>)}
              </select>
            </label>
          </div>

          {loadingRows ? <SubscriptionSkeleton /> : subscriptions.length ? (
            <>
              <div className="subm-table-scroll">
                <table className="subm-table">
                  <thead>
                    <tr>
                      <th>Customer</th>
                      <th>Subscription ID</th>
                      <th>Package</th>
                      <th>Amount</th>
                      <th>Payment status</th>
                      <th>Subscription status</th>
                      <th>Start date</th>
                      <th>Expiration</th>
                      <th><span className="subm-visually-hidden">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {subscriptions.map((row) => (
                      <tr key={row.id}>
                        <td>{renderCustomer(row)}</td>
                        <td><code className="subm-id">{row.id}</code></td>
                        <td>
                          <strong>{row.plan?.name || 'Paket tidak tersedia'}</strong>
                          <small className="subm-cell-note">{row.plan?.duration_days || '—'} hari</small>
                        </td>
                        <td className="subm-amount">{formatRupiah(row.payment?.amount ?? row.plan?.price)}</td>
                        <td><StatusBadge kind="payment" status={row.payment?.status} /></td>
                        <td><StatusBadge status={getSubscriptionState(row)} /></td>
                        <td>{formatDate(row.starts_at)}</td>
                        <td>
                          <span className={`subm-expiration ${getSubscriptionState(row) === 'expired' ? 'is-expired' : remainingDays(row.ends_at) <= 7 ? 'is-soon' : ''}`}>
                            {formatDate(row.ends_at)}
                          </span>
                          <small className="subm-cell-note">{expirationCopy(row)}</small>
                        </td>
                        <td><button type="button" className="subm-detail-button" onClick={() => { setSelected(row); setPaymentPage(1); setPayments([]) }}>Detail <ArrowUpRight size={14} /></button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="subm-mobile-list">
                {subscriptions.map((row) => (
                  <article className="subm-mobile-card" key={row.id}>
                    <div className="subm-mobile-card-top">
                      {renderCustomer(row)}
                      <StatusBadge status={getSubscriptionState(row)} />
                    </div>
                    <div className="subm-mobile-meta">
                      <span>{row.plan?.name || 'Paket tidak tersedia'}</span>
                      <strong>{formatRupiah(row.payment?.amount ?? row.plan?.price)}</strong>
                    </div>
                    <div className="subm-mobile-meta">
                      <span>Pembayaran</span>
                      <StatusBadge kind="payment" status={row.payment?.status} />
                    </div>
                    <div className="subm-mobile-dates">
                      <span>Mulai <strong>{formatDate(row.starts_at)}</strong></span>
                      <span>Berakhir <strong>{expirationCopy(row)}</strong></span>
                    </div>
                    <button type="button" className="ad-btn ad-btn-ghost subm-mobile-detail" onClick={() => { setSelected(row); setPaymentPage(1); setPayments([]) }}>
                      Lihat detail <ArrowUpRight size={15} />
                    </button>
                  </article>
                ))}
              </div>
              <div className="subm-pagination">
                <span>Menampilkan {((page - 1) * pageSize) + 1}–{Math.min(page * pageSize, count)} dari {count.toLocaleString('id-ID')}</span>
                <div>
                  <button type="button" className="ad-btn ad-btn-ghost" disabled={page <= 1 || loadingRows} onClick={() => setPage((value) => value - 1)} aria-label="Halaman sebelumnya"><ChevronLeft size={16} /> Sebelumnya</button>
                  <span>Halaman {page} / {pageCount}</span>
                  <button type="button" className="ad-btn ad-btn-ghost" disabled={page >= pageCount || loadingRows} onClick={() => setPage((value) => value + 1)} aria-label="Halaman berikutnya">Berikutnya <ChevronRight size={16} /></button>
                </div>
              </div>
            </>
          ) : (
            <div className="subm-empty">
              <span className="subm-empty-icon"><CreditCard size={26} /></span>
              <h3>{hasFilters ? 'Tidak ada langganan yang cocok' : 'Belum Ada Langganan'}</h3>
              <p>{hasFilters
                ? 'Coba ubah pencarian atau filter untuk melihat hasil lainnya.'
                : 'Catatan langganan akan muncul di sini saat pelanggan berlangganan.'}</p>
              <div>
                {hasFilters && <button type="button" className="ad-btn ad-btn-ghost" onClick={clearFilters}>Clear filters</button>}
                <button type="button" className="ad-btn ad-btn-primary" onClick={refresh}><RefreshCw size={15} /> Refresh data</button>
              </div>
            </div>
          )}
        </section>
      </main>

      {selectedRow && (
        <div className="subm-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget && !busyAction) setSelected(null) }}>
          <aside className="subm-drawer" role="dialog" aria-modal="true" aria-labelledby="subm-drawer-title">
            <header className="subm-drawer-header">
              <div>
                <span className="subm-eyebrow">SUBSCRIPTION DETAILS</span>
                <h2 id="subm-drawer-title">{selectedRow.profile?.full_name || selectedRow.profile?.email || 'Langganan pelanggan'}</h2>
                <p>{selectedRow.profile?.email || 'Email tidak tersedia'}</p>
              </div>
              <button type="button" className="subm-drawer-close" onClick={() => setSelected(null)} disabled={Boolean(busyAction)} aria-label="Tutup detail"><X size={19} /></button>
            </header>

            {(notice || actionError) && (
              <div className={`${actionError ? 'subm-error' : 'subm-notice'} subm-drawer-notice`} role={actionError ? 'alert' : 'status'}>
                {actionError || notice}
              </div>
            )}

            <div className="subm-drawer-body">
              <section className="subm-detail-section">
                <h3><UserRound size={16} /> Akun pelanggan</h3>
                <div className="subm-detail-grid">
                  <div><span>Nama</span><strong>{selectedRow.profile?.full_name || '—'}</strong></div>
                  <div><span>Email</span><strong className="subm-break">{selectedRow.profile?.email || '—'}</strong></div>
                  <div className="subm-detail-wide"><span>Account ID</span><code>{selectedRow.user_id || '—'}</code></div>
                </div>
                {selectedRow.profile?.email && <a className="subm-inline-link" href={`mailto:${selectedRow.profile.email}`}><Mail size={14} /> Hubungi pelanggan</a>}
              </section>

              <section className="subm-detail-section">
                <h3><ShieldCheck size={16} /> Langganan</h3>
                <div className="subm-detail-grid">
                  <div className="subm-detail-wide"><span>Subscription ID</span><code>{selectedRow.id}</code></div>
                  <div><span>Paket / durasi</span><strong>{selectedRow.plan?.name || '—'} · {selectedRow.plan?.duration_days || '—'} hari</strong></div>
                  <div><span>Status langganan</span><StatusBadge status={getSubscriptionState(selectedRow)} /></div>
                  <div><span>Tanggal mulai</span><strong>{formatDate(selectedRow.starts_at, true)}</strong></div>
                  <div><span>Kedaluwarsa</span><strong>{formatDate(selectedRow.ends_at, true)}<small className="subm-cell-note">{expirationCopy(selectedRow)}</small></strong></div>
                </div>
              </section>

              <section className="subm-detail-section">
                <h3><CreditCard size={16} /> Pembayaran</h3>
                {selectedPayment ? (
                  <>
                    <div className="subm-detail-grid">
                      <div><span>Nominal</span><strong>{formatRupiah(selectedPayment.amount)}</strong></div>
                      <div><span>Status verifikasi</span><StatusBadge kind="payment" status={selectedPayment.status} /></div>
                      <div><span>Metode</span><strong>{selectedPayment.payment_method || '—'}</strong></div>
                      <div><span>Waktu pembayaran</span><strong>{formatDate(selectedPayment.paid_at || selectedPayment.created_at, true)}</strong></div>
                      <div className="subm-detail-wide"><span>Referensi</span><strong className="subm-break">{selectedPayment.payment_reference || selectedPayment.reference || selectedPayment.note || '—'}</strong></div>
                    </div>
                    {proofHref(selectedPayment) && <a className="subm-inline-link" href={proofHref(selectedPayment)} target="_blank" rel="noreferrer"><ExternalLink size={14} /> Lihat bukti pembayaran</a>}
                  </>
                ) : <p className="subm-muted">Belum ada catatan pembayaran untuk langganan ini.</p>}
              </section>

              <section className="subm-detail-section">
                <div className="subm-section-title-row">
                  <h3><Clock3 size={16} /> Riwayat pembayaran</h3>
                  {paymentCount > 0 && <span>{paymentCount} transaksi</span>}
                </div>
                {loadingPayments ? <div className="subm-history-skeleton" /> : paymentHistoryError ? (
                  <div className="subm-history-error">
                    <span>Riwayat pembayaran tidak dapat dimuat.</span>
                    <button type="button" className="ad-btn ad-btn-ghost" onClick={refresh}>Coba lagi</button>
                  </div>
                ) : payments.length ? (
                  <div className="subm-history-list">
                    {payments.map((payment) => (
                      <div className="subm-history-row" key={payment.id}>
                        <div>
                          <strong>{formatRupiah(payment.amount)}</strong>
                          <small>{formatDate(payment.created_at, true)} · {payment.payment_method || 'Metode tidak tercatat'}</small>
                          {payment.note && <small className="subm-history-reference">{payment.note}</small>}
                        </div>
                        <StatusBadge kind="payment" status={payment.status} />
                      </div>
                    ))}
                    {paymentHistoryPages > 1 && <div className="subm-history-pagination">
                      <button type="button" disabled={paymentPage <= 1 || loadingPayments} onClick={() => setPaymentPage((value) => value - 1)} aria-label="Riwayat sebelumnya"><ChevronLeft size={15} /></button>
                      <span>{paymentPage} / {paymentHistoryPages}</span>
                      <button type="button" disabled={paymentPage >= paymentHistoryPages || loadingPayments} onClick={() => setPaymentPage((value) => value + 1)} aria-label="Riwayat selanjutnya"><ChevronRight size={15} /></button>
                    </div>}
                  </div>
                ) : <p className="subm-muted">Belum ada riwayat pembayaran.</p>}
              </section>

              {canManage && (
                <section className="subm-detail-section subm-admin-actions">
                  <h3><ShieldCheck size={16} /> Tindakan Super Admin</h3>
                  {selectedPaymentStatus === 'pending' && (
                    <>
                      <div className="subm-action-buttons">
                        <button type="button" className="ad-btn ad-btn-primary" disabled={Boolean(busyAction)} onClick={() => performAction('verify')}>
                          {busyAction === 'verify' ? 'Memverifikasi…' : 'Verifikasi pembayaran'}
                        </button>
                        <button type="button" className="ad-btn ad-btn-danger" disabled={Boolean(busyAction)} onClick={() => performAction('reject')}>
                          {busyAction === 'reject' ? 'Menolak…' : 'Tolak pembayaran'}
                        </button>
                      </div>
                      <label className="subm-reject-reason">Alasan penolakan
                        <textarea value={rejectReason} onChange={(event) => setRejectReason(event.target.value)} rows={2} maxLength={1000} placeholder="Jelaskan mengapa pembayaran ditolak" />
                      </label>
                    </>
                  )}
                  {getSubscriptionState(selectedRow) === 'active' && (
                    <>
                      <label className="subm-extend-input">Tambah hari
                        <input type="number" min="1" max="3650" value={extendDays} onChange={(event) => setExtendDays(event.target.value)} />
                      </label>
                      <div className="subm-action-buttons">
                        <button type="button" className="ad-btn ad-btn-ghost" disabled={Boolean(busyAction)} onClick={() => performAction('extend')}>
                          {busyAction === 'extend' ? 'Memperpanjang…' : 'Perpanjang'}
                        </button>
                        <button type="button" className="ad-btn ad-btn-danger" disabled={Boolean(busyAction)} onClick={() => performAction('cancel')}>
                          {busyAction === 'cancel' ? 'Membatalkan…' : 'Batalkan langganan'}
                        </button>
                      </div>
                    </>
                  )}
                  {getSubscriptionState(selectedRow) === 'pending' && (
                    <div className="subm-action-buttons">
                      {selectedPaymentStatus === 'verified' && (
                        <button type="button" className="ad-btn ad-btn-primary" disabled={Boolean(busyAction)} onClick={() => performAction('activate')}>
                          {busyAction === 'activate' ? 'Mengaktifkan…' : 'Aktifkan dari pembayaran terverifikasi'}
                        </button>
                      )}
                      <button type="button" className="ad-btn ad-btn-danger" disabled={Boolean(busyAction)} onClick={() => performAction('cancel')}>
                        {busyAction === 'cancel' ? 'Membatalkan…' : 'Batalkan pengajuan'}
                      </button>
                    </div>
                  )}
                  {!['pending', 'active'].includes(getSubscriptionState(selectedRow)) && selectedPaymentStatus !== 'pending' && (
                    <p className="subm-muted">Tidak ada tindakan yang tersedia untuk status ini.</p>
                  )}
                </section>
              )}
            </div>

            <footer className="subm-drawer-footer">
              <Link to={`/super-admin/users?search=${encodeURIComponent(selectedRow.profile?.email || selectedRow.user_id || '')}`} className="ad-btn ad-btn-ghost">
                <ExternalLink size={14} /> Buka akun pelanggan
              </Link>
              <button type="button" className="ad-btn ad-btn-primary" onClick={() => setSelected(null)} disabled={Boolean(busyAction)}>Tutup detail</button>
            </footer>
          </aside>
        </div>
      )}
    </AdminShell>
  )
}
