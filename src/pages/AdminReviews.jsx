import { useEffect, useMemo, useState } from 'react'
import { Download, MessageSquareText, Send, Star, Trash2 } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import AdminShell from '../components/admin/AdminShell'
import {
  deleteReviewAsAdmin,
  listAdminReviews,
  replyToReview,
  REVIEW_CATEGORIES,
  REVIEW_STATUSES,
  setReviewStatus,
} from '../lib/reviewService'
import { downloadCsv } from '../lib/exportCsv'
import '../styles/reviews.css'

function safeCsv(value) {
  let text = String(value ?? '')
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return `"${text.replace(/"/g, '""')}"`
}

function exportReviews(reviews) {
  const header = ['Dibuat', 'Nama pengguna', 'ID pengguna', 'Rating', 'Judul', 'Kategori', 'Ulasan', 'Status', 'Balasan admin', 'Dibalas pada']
  const rows = reviews.map((review) => [
    review.created_at,
    review.profile?.full_name || review.profile?.email || 'Pengguna',
    review.user_id,
    review.rating,
    review.title,
    review.category,
    review.content,
    REVIEW_STATUSES[review.status] || review.status,
    review.admin_response || '',
    review.responded_at || '',
  ])
  downloadCsv(`lanila-ulasan-${new Date().toISOString().slice(0, 10)}.csv`, '\uFEFF' + [header, ...rows].map((row) => row.map(safeCsv).join(',')).join('\n'))
}

function formatDate(value) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '-' : new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}

export default function AdminReviews() {
  const { user, role } = useAuth()
  const [reviews, setReviews] = useState([])
  const [responses, setResponses] = useState({})
  const [query, setQuery] = useState('')
  const [ratingFilter, setRatingFilter] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busyId, setBusyId] = useState(null)
  const isSuperAdmin = role === 'super_admin'

  async function refresh() {
    const rows = await listAdminReviews()
    setReviews(rows)
  }

  useEffect(() => {
    let active = true
    setLoading(true)
    listAdminReviews()
      .then((rows) => { if (active) setReviews(rows) })
      .catch((cause) => { if (active) setError(cause.message || 'Ulasan gagal dimuat.') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  const filteredReviews = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase('id-ID')
    return reviews.filter((review) => {
      const username = `${review.profile?.full_name || ''} ${review.profile?.email || ''}`.toLocaleLowerCase('id-ID')
      const text = `${review.title} ${review.content}`.toLocaleLowerCase('id-ID')
      return (!needle || username.includes(needle) || text.includes(needle))
        && (!ratingFilter || String(review.rating) === ratingFilter)
        && (!categoryFilter || review.category === categoryFilter)
        && (!statusFilter || review.status === statusFilter)
    })
  }, [reviews, query, ratingFilter, categoryFilter, statusFilter])

  const summary = useMemo(() => {
    const total = reviews.length
    const published = reviews.filter((review) => review.status === 'published').length
    const responded = reviews.filter((review) => review.admin_response?.trim()).length
    const average = total ? reviews.reduce((sum, review) => sum + Number(review.rating), 0) / total : 0
    const recent = Array.from({ length: 6 }, (_, index) => {
      const month = new Date()
      month.setDate(1)
      month.setMonth(month.getMonth() - (5 - index))
      const key = `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, '0')}`
      return {
        key,
        label: new Intl.DateTimeFormat('id-ID', { month: 'short' }).format(month),
        count: reviews.filter((review) => String(review.created_at).slice(0, 7) === key).length,
      }
    })
    const maximum = Math.max(1, ...recent.map((item) => item.count))
    return { total, published, responded, average, recent, maximum }
  }, [reviews])

  async function act(reviewId, action) {
    setError('')
    setBusyId(reviewId)
    try {
      await action()
      await refresh()
    } catch (cause) {
      setError(cause.message || 'Aksi moderasi gagal.')
    } finally {
      setBusyId(null)
    }
  }

  function removeReview(review) {
    if (!window.confirm(`Hapus ulasan "${review.title}"? Tindakan ini tidak dapat dibatalkan.`)) return
    act(review.id, () => deleteReviewAsAdmin(review.id))
  }

  async function sendReply(review) {
    await act(review.id, async () => {
      await replyToReview(review.id, user.id, responses[review.id] || '')
      setResponses((current) => ({ ...current, [review.id]: '' }))
    })
  }

  return (
    <AdminShell title="Ulasan Pengguna">
      <section className="rv-admin-page">
        <header className="rv-admin-heading">
          <div><p className="rv-eyebrow">PUSAT MASUKAN</p><h2><MessageSquareText size={22} />Moderasi Ulasan</h2><p>Tinjau masukan pengguna dan bantu tindak lanjuti setiap respons.</p></div>
          {isSuperAdmin && <button className="ad-btn ad-btn-ghost" type="button" onClick={() => exportReviews(reviews)} disabled={!reviews.length}><Download size={16} />Ekspor CSV</button>}
        </header>
        {error && <div className="rv-alert rv-alert-error" role="alert">{error}</div>}
        <div className="ad-kpi-grid rv-admin-kpis">
          <div className="ad-kpi"><label>Total ulasan</label><strong>{summary.total}</strong></div>
          <div className="ad-kpi"><label>Dipublikasikan</label><strong>{summary.published}</strong></div>
          <div className="ad-kpi"><label>Direspons</label><strong>{summary.responded}</strong></div>
          <div className="ad-kpi"><label>Rating rata-rata</label><strong>{summary.average ? summary.average.toFixed(1) : '—'} <Star size={17} fill="currentColor" /></strong></div>
        </div>
        {isSuperAdmin && <section className="ad-card rv-trend">
          <h2>Tren ulasan · 6 bulan terakhir</h2>
          <div className="rv-trend-bars">
            {summary.recent.map((item) => <div className="rv-trend-item" key={item.key}><strong>{item.count}</strong><div><span style={{ height: `${Math.max(4, item.count / summary.maximum * 100)}%` }} /></div><small>{item.label}</small></div>)}
          </div>
        </section>}

        <section className="ad-card rv-admin-list">
          <div className="rv-admin-list-heading"><div><h2>Semua ulasan</h2><p className="ad-muted">{filteredReviews.length} dari {reviews.length} ulasan</p></div></div>
          <div className="rv-filters">
            <label className="rv-filter-search">Cari pengguna atau isi ulasan<input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Nama, email, judul, atau isi…" /></label>
            <label>Rating<select value={ratingFilter} onChange={(event) => setRatingFilter(event.target.value)}><option value="">Semua rating</option>{[5, 4, 3, 2, 1].map((rating) => <option key={rating} value={rating}>{rating} bintang</option>)}</select></label>
            <label>Kategori<select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)}><option value="">Semua kategori</option>{REVIEW_CATEGORIES.map((category) => <option key={category}>{category}</option>)}</select></label>
            <label>Status<select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="">Semua status</option>{Object.entries(REVIEW_STATUSES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          </div>
          {loading ? <div className="rv-skeleton-list"><div className="rv-skeleton" /><div className="rv-skeleton" /></div> : filteredReviews.length === 0 ? (
            <div className="rv-empty"><div><MessageSquareText size={22} /></div><strong>{reviews.length ? 'Tidak ada hasil' : 'Belum ada ulasan masuk'}</strong><p>{reviews.length ? 'Coba ubah kata kunci atau filter.' : 'Ulasan pengguna akan muncul di sini.'}</p></div>
          ) : (
            <div className="rv-admin-reviews">
              {filteredReviews.map((review) => (
                <article className="rv-admin-review" key={review.id}>
                  <div className="rv-admin-review-head">
                    <div><strong>{review.profile?.full_name || review.profile?.email || `Pengguna ${review.user_id.slice(0, 8)}`}</strong><small>{review.profile?.email && review.profile?.full_name ? review.profile.email : `ID ${review.user_id.slice(0, 8)}`}</small></div>
                    <span className={`rv-status rv-status-${review.status}`}>{REVIEW_STATUSES[review.status] || review.status}</span>
                  </div>
                  <div className="rv-admin-review-meta"><span className="rv-stars" aria-label={`${review.rating} dari 5 bintang`}>{Array.from({ length: 5 }, (_, index) => <Star key={index} size={14} fill={index < review.rating ? 'currentColor' : 'none'} />)}</span><span>{review.category}</span><time dateTime={review.created_at}>{formatDate(review.created_at)}</time>{review.is_anonymous && <span>Anonim</span>}</div>
                  <h3>{review.title}</h3><p className="rv-review-content">{review.content}</p>
                  {review.admin_response && <div className="rv-admin-response"><strong>Balasan saat ini · {formatDate(review.responded_at)}</strong><p>{review.admin_response}</p></div>}
                  <div className="rv-admin-actions">
                    <button className="ad-btn ad-btn-ghost" type="button" disabled={busyId === review.id || review.status === 'published'} onClick={() => act(review.id, () => setReviewStatus(review.id, 'published'))}>Publikasikan</button>
                    <button className="ad-btn ad-btn-ghost" type="button" disabled={busyId === review.id || review.status === 'hidden'} onClick={() => act(review.id, () => setReviewStatus(review.id, 'hidden'))}>Sembunyikan</button>
                    <button className="ad-btn ad-btn-ghost rv-delete-admin" type="button" disabled={busyId === review.id} onClick={() => removeReview(review)}><Trash2 size={14} />Hapus</button>
                  </div>
                  <div className="rv-reply-row">
                    <textarea rows={2} maxLength={2000} value={responses[review.id] ?? ''} onChange={(event) => setResponses((current) => ({ ...current, [review.id]: event.target.value }))} placeholder={review.admin_response ? 'Tulis balasan baru…' : 'Tulis balasan untuk pengguna…'} aria-label={`Balas ulasan ${review.title}`} />
                    <button className="ad-btn ad-btn-primary" type="button" disabled={busyId === review.id || !(responses[review.id] || '').trim()} onClick={() => sendReply(review)}><Send size={14} />{busyId === review.id ? 'Menyimpan…' : 'Balas'}</button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </section>
    </AdminShell>
  )
}
