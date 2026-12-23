import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, MessageSquareText, Pencil, Send, Star, Trash2 } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import {
  createReview,
  deletePendingReview,
  listMyReviews,
  REVIEW_CATEGORIES,
  REVIEW_STATUSES,
  updatePendingReview,
} from '../lib/reviewService'
import '../styles/reviews.css'

const EMPTY_FORM = {
  rating: 0,
  title: '',
  category: REVIEW_CATEGORIES[0],
  content: '',
  is_anonymous: false,
}

function formatReviewDate(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '-'
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

function StatusBadge({ status }) {
  const label = REVIEW_STATUSES[status] || status
  return <span className={`rv-status rv-status-${status}`}>{label}</span>
}

function RatingStars({ rating, label }) {
  return (
    <span className="rv-stars" aria-label={label || `${rating} dari 5 bintang`}>
      {Array.from({ length: 5 }, (_, index) => (
        <Star key={index} size={16} fill={index < rating ? 'currentColor' : 'none'} aria-hidden="true" />
      ))}
    </span>
  )
}

export default function ClientReviews() {
  const { user } = useAuth()
  const [reviews, setReviews] = useState([])
  const [form, setForm] = useState(EMPTY_FORM)
  const [editingId, setEditingId] = useState(null)
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const submitLock = useRef(false)

  async function refreshReviews() {
    const data = await listMyReviews(user.id)
    setReviews(data)
  }

  useEffect(() => {
    if (!user?.id) return undefined
    let active = true
    setReviews([])
    setError('')
    setSuccess('')
    setLoading(true)
    listMyReviews(user.id)
      .then((data) => { if (active) setReviews(data) })
      .catch((cause) => { if (active) setError(cause.message || 'Ulasan gagal dimuat.') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [user?.id])

  const summary = useMemo(() => {
    const published = reviews.filter((review) => review.status === 'published').length
    const responses = reviews.filter((review) => review.admin_response?.trim()).length
    const average = reviews.length
      ? reviews.reduce((total, review) => total + Number(review.rating || 0), 0) / reviews.length
      : 0
    return { published, responses, average }
  }, [reviews])

  function updateField(key, value) {
    setForm((current) => ({ ...current, [key]: value }))
  }

  function startEdit(review) {
    setError('')
    setSuccess('')
    setEditingId(review.id)
    setForm({
      rating: review.rating,
      title: review.title,
      category: review.category,
      content: review.content,
      is_anonymous: review.is_anonymous,
    })
    document.getElementById('review-form-title')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  function cancelEdit() {
    setEditingId(null)
    setForm(EMPTY_FORM)
  }

  async function handleSubmit(event) {
    event.preventDefault()
    if (submitLock.current) return
    setError('')
    setSuccess('')
    if (!form.rating) {
      setError('Pilih rating 1 sampai 5 bintang.')
      return
    }
    if (!form.title.trim()) {
      setError('Judul ulasan wajib diisi.')
      return
    }
    if (!form.content.trim()) {
      setError('Ceritakan pengalaman Anda terlebih dahulu.')
      return
    }
    submitLock.current = true
    setSubmitting(true)
    try {
      if (editingId) {
        await updatePendingReview(user.id, editingId, form)
        setSuccess('Perubahan ulasan berhasil disimpan.')
      } else {
        await createReview(user.id, form)
        setSuccess('Terima kasih! Ulasan Anda dikirim dan menunggu moderasi.')
      }
      cancelEdit()
      try {
        await refreshReviews()
      } catch (cause) {
        setError(`Ulasan tersimpan, tetapi riwayat belum dapat diperbarui: ${cause.message || 'silakan muat ulang halaman.'}`)
      }
    } catch (cause) {
      setError(cause.message || 'Ulasan gagal dikirim. Silakan coba lagi.')
    } finally {
      submitLock.current = false
      setSubmitting(false)
    }
  }

  async function handleDelete(review) {
    if (!window.confirm('Hapus ulasan ini? Tindakan ini tidak dapat dibatalkan.')) return
    setError('')
    setSuccess('')
    try {
      await deletePendingReview(user.id, review.id)
      setReviews((current) => current.filter((item) => item.id !== review.id))
      setSuccess('Ulasan berhasil dihapus.')
    } catch (cause) {
      setError(cause.message || 'Ulasan gagal dihapus.')
    }
  }

  return (
    <section className="rv-page" aria-labelledby="reviews-heading">
      <header className="rv-heading">
        <div className="rv-heading-icon"><MessageSquareText size={22} aria-hidden="true" /></div>
        <div>
          <p className="rv-eyebrow">RUANG UNTUK BERTUMBUH</p>
          <h1 id="reviews-heading">Ulasan Pengguna</h1>
          <p>Bagikan pengalaman, kritik, dan saran untuk membantu Lanila menjadi lebih baik.</p>
        </div>
      </header>

      <div className="rv-summary" aria-label="Ringkasan ulasan Anda">
        <article className="rv-summary-card"><span>Total ulasan</span><strong>{reviews.length}</strong><small>ulasan terkirim</small></article>
        <article className="rv-summary-card"><span>Dipublikasikan</span><strong>{summary.published}</strong><small>ulasan ditampilkan</small></article>
        <article className="rv-summary-card"><span>Respons admin</span><strong>{summary.responses}</strong><small>balasan diterima</small></article>
        <article className="rv-summary-card"><span>Rating rata-rata</span><strong>{summary.average ? summary.average.toFixed(1) : '—'}<small>{summary.average ? ' / 5' : ''}</small></strong><small>dari ulasan Anda</small></article>
      </div>

      <div className="rv-columns">
        <section className="rv-panel rv-form-panel" aria-labelledby="review-form-title">
          <div className="rv-panel-heading">
            <div><h2 id="review-form-title">{editingId ? 'Edit ulasan' : 'Bagikan ulasan'}</h2><p>Masukan Anda membantu kami membuat pengalaman yang lebih baik.</p></div>
          </div>
          {error && <div className="rv-alert rv-alert-error" role="alert">{error}</div>}
          {success && <div className="rv-alert rv-alert-success" role="status"><Check size={17} />{success}</div>}
          <form className="rv-form" onSubmit={handleSubmit} noValidate>
            <fieldset className="rv-fieldset">
              <legend>Rating <span aria-hidden="true">*</span></legend>
              <div className="rv-rating-picker" role="radiogroup" aria-label="Pilih rating, wajib diisi">
                {[1, 2, 3, 4, 5].map((rating) => (
                  <button
                    key={rating}
                    type="button"
                    role="radio"
                    aria-checked={form.rating === rating}
                    aria-label={`${rating} bintang`}
                    className={form.rating >= rating ? 'is-selected' : ''}
                    onClick={() => updateField('rating', rating)}
                  ><Star size={27} fill={form.rating >= rating ? 'currentColor' : 'none'} aria-hidden="true" /></button>
                ))}
                <span className="rv-rating-caption">{form.rating ? `${form.rating} dari 5` : 'Pilih bintang'}</span>
              </div>
            </fieldset>

            <label className="rv-label" htmlFor="review-title">Judul ulasan <span aria-hidden="true">*</span>
              <input id="review-title" value={form.title} maxLength={120} required onChange={(event) => updateField('title', event.target.value)} placeholder="Contoh: Pencatatan jadi lebih praktis" />
            </label>

            <label className="rv-label" htmlFor="review-category">Kategori
              <select id="review-category" value={form.category} onChange={(event) => updateField('category', event.target.value)}>
                {REVIEW_CATEGORIES.map((category) => <option key={category}>{category}</option>)}
              </select>
            </label>

            <label className="rv-label" htmlFor="review-content">Ceritakan pengalaman Anda <span aria-hidden="true">*</span>
              <textarea id="review-content" value={form.content} maxLength={5000} required rows={5} onChange={(event) => updateField('content', event.target.value)} placeholder="Apa yang sudah membantu? Apa yang bisa kami tingkatkan?" />
              <small>{form.content.length}/5000 karakter</small>
            </label>

            <label className="rv-anonymous">
              <input type="checkbox" checked={form.is_anonymous} onChange={(event) => updateField('is_anonymous', event.target.checked)} />
              <span><strong>Kirim sebagai anonim</strong><small>Nama dan identitas akun tidak ditampilkan pada ulasan publik.</small></span>
            </label>

            <div className="rv-form-actions">
              {editingId && <button className="rv-button rv-button-secondary" type="button" onClick={cancelEdit} disabled={submitting}>Batal</button>}
              <button className="rv-button rv-button-primary" type="submit" disabled={submitting}>
                <Send size={16} />{submitting ? 'Menyimpan…' : editingId ? 'Simpan Perubahan' : 'Kirim Ulasan'}
              </button>
            </div>
            <p className="rv-policy-note">Ulasan baru menunggu moderasi. Ulasan hanya dapat diedit atau dihapus sebelum dimoderasi.</p>
          </form>
        </section>

        <section className="rv-panel rv-history-panel" aria-labelledby="review-history-title">
          <div className="rv-panel-heading rv-history-heading">
            <div><h2 id="review-history-title">Riwayat ulasan</h2><p>Lihat status dan respons untuk masukan Anda.</p></div>
            <span className="rv-count">{reviews.length}</span>
          </div>
          {loading ? (
            <div className="rv-skeleton-list" aria-label="Memuat riwayat ulasan">
              {[1, 2].map((item) => <div key={item} className="rv-skeleton" />)}
            </div>
          ) : reviews.length === 0 ? (
            <div className="rv-empty"><div><MessageSquareText size={22} /></div><strong>Belum ada ulasan</strong><p>Ulasan pertama Anda akan muncul di sini setelah dikirim.</p></div>
          ) : (
            <div className="rv-review-list">
              {reviews.map((review) => (
                <article className="rv-review-card" key={review.id}>
                  <div className="rv-review-top">
                    <RatingStars rating={review.rating} />
                    <StatusBadge status={review.status} />
                  </div>
                  <h3>{review.title}</h3>
                  <p className="rv-review-content">{review.content}</p>
                  <div className="rv-review-meta"><span>{review.category}</span><time dateTime={review.created_at}>{formatReviewDate(review.created_at)}</time></div>
                  {review.admin_response && <div className="rv-admin-response"><strong>Balasan Lanila</strong><p>{review.admin_response}</p>{review.responded_at && <time dateTime={review.responded_at}>{formatReviewDate(review.responded_at)}</time>}</div>}
                  {review.status === 'pending' && <div className="rv-review-actions">
                    <button type="button" onClick={() => startEdit(review)}><Pencil size={14} />Edit</button>
                    <button type="button" onClick={() => handleDelete(review)}><Trash2 size={14} />Hapus</button>
                  </div>}
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </section>
  )
}
