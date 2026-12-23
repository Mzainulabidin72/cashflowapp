import { supabase } from './supabase'

export const REVIEW_CATEGORIES = [
  'Pengalaman Penggunaan',
  'Fitur dan Fungsionalitas',
  'Tampilan dan Desain',
  'Performa Aplikasi',
  'Kritik dan Saran',
  'Lainnya',
]

export const REVIEW_STATUSES = {
  pending: 'Menunggu Moderasi',
  published: 'Dipublikasikan',
  hidden: 'Disembunyikan',
}

function throwIfError(error) {
  if (error) throw new Error(error.message || 'Permintaan ulasan gagal.')
}

export async function listMyReviews(userId) {
  const { data, error } = await supabase
    .from('user_reviews')
    .select('id, user_id, rating, title, content, category, is_anonymous, status, admin_response, responded_at, created_at, updated_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
  throwIfError(error)
  return data || []
}

export async function createReview(userId, review) {
  const { data, error } = await supabase
    .from('user_reviews')
    .insert({
      user_id: userId,
      rating: review.rating,
      title: review.title.trim(),
      content: review.content.trim(),
      category: review.category,
      is_anonymous: review.is_anonymous,
    })
    .select('id')
    .single()
  throwIfError(error)
  return data
}

export async function updatePendingReview(userId, reviewId, review) {
  const { data, error } = await supabase
    .from('user_reviews')
    .update({
      rating: review.rating,
      title: review.title.trim(),
      content: review.content.trim(),
      category: review.category,
      is_anonymous: review.is_anonymous,
    })
    .eq('id', reviewId)
    .eq('user_id', userId)
    .eq('status', 'pending')
    .select('id')
    .maybeSingle()
  throwIfError(error)
  if (!data) throw new Error('Ulasan sudah dimoderasi dan tidak dapat diubah.')
}

export async function deletePendingReview(userId, reviewId) {
  const { data, error } = await supabase
    .from('user_reviews')
    .delete()
    .eq('id', reviewId)
    .eq('user_id', userId)
    .eq('status', 'pending')
    .select('id')
    .maybeSingle()
  throwIfError(error)
  if (!data) throw new Error('Ulasan sudah dimoderasi dan tidak dapat dihapus.')
}

export async function listAdminReviews() {
  const pageSize = 500
  const reviews = []
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase
      .from('user_reviews')
      .select('id, user_id, rating, title, content, category, is_anonymous, status, admin_response, responded_by, responded_at, created_at, updated_at')
      .order('created_at', { ascending: false })
      .range(from, from + pageSize - 1)
    throwIfError(error)
    reviews.push(...(data || []))
    if (!data || data.length < pageSize) break
  }

  const profiles = new Map()
  const userIds = [...new Set(reviews.map((review) => review.user_id))]
  for (let index = 0; index < userIds.length; index += 100) {
    const { data, error } = await supabase
      .from('profiles')
      .select('id, email, full_name')
      .in('id', userIds.slice(index, index + 100))
    throwIfError(error)
    for (const profile of data || []) profiles.set(profile.id, profile)
  }

  return reviews.map((review) => ({ ...review, profile: profiles.get(review.user_id) || null }))
}

export async function setReviewStatus(reviewId, status) {
  if (!['published', 'hidden'].includes(status)) throw new Error('Status ulasan tidak valid.')
  const { data, error } = await supabase
    .from('user_reviews')
    .update({ status })
    .eq('id', reviewId)
    .select('id')
    .maybeSingle()
  throwIfError(error)
  if (!data) throw new Error('Ulasan tidak ditemukan atau akses ditolak.')
}

export async function replyToReview(reviewId, adminId, response) {
  const text = response.trim()
  if (!text) throw new Error('Balasan tidak boleh kosong.')
  const { data, error } = await supabase
    .from('user_reviews')
    .update({
      admin_response: text,
      responded_by: adminId,
      responded_at: new Date().toISOString(),
    })
    .eq('id', reviewId)
    .select('id')
    .maybeSingle()
  throwIfError(error)
  if (!data) throw new Error('Ulasan tidak ditemukan atau akses ditolak.')
}

export async function deleteReviewAsAdmin(reviewId) {
  const { data, error } = await supabase
    .from('user_reviews')
    .delete()
    .eq('id', reviewId)
    .select('id')
    .maybeSingle()
  throwIfError(error)
  if (!data) throw new Error('Ulasan tidak ditemukan atau akses ditolak.')
}
