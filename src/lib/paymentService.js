import { supabase } from './supabase'
import { performSuperAdminAction } from './adminActionService'

export async function createPayment({ subscriptionId, paymentMethod, note }) {
  const { data, error } = await supabase.functions.invoke('create-manual-payment', {
    body: {
      subscriptionId,
      paymentMethod,
      note,
    },
  })

  if (error || data?.error) {
    let response = data
    if (!response && error?.context?.json) {
      try {
        response = await error.context.json()
      } catch (parseError) {
        console.warn('Could not read the payment submission error response:', parseError)
      }
    }

    console.error('create-manual-payment failed:', error || response?.error)
    const submissionError = new Error(
      response?.error || 'Konfirmasi pembayaran gagal dikirim.'
    )
    submissionError.code = response?.code
    submissionError.status = error?.status
    throw submissionError
  }

  return data.payment
}

export async function listMyPayments(userId, page = 0, pageSize = 10) {
  const from = page * pageSize
  const { data, error, count } = await supabase
    .from('subscription_payments')
    .select('*', { count: 'exact' })
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .range(from, from + pageSize - 1)

  if (error) throw error
  return { payments: data || [], count: count || 0 }
}

export async function getPendingPayment(subscriptionId, userId) {
  const { data, error } = await supabase
    .from('subscription_payments')
    .select('id, status, created_at')
    .eq('subscription_id', subscriptionId)
    .eq('user_id', userId)
    .eq('status', 'pending')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error) throw error
  return data
}

export async function listAllPayments() {
  const { data, error } = await supabase
    .from('subscription_payments')
    .select('*')
    .order('created_at', { ascending: false })

  if (error) throw error
  if (!data?.length) return []

  const userIds = [...new Set(data.map((p) => p.user_id).filter(Boolean))]
  let profileMap = {}

  if (userIds.length) {
    const { data: profiles, error: pErr } = await supabase
      .from('profiles')
      .select('id, full_name, email')
      .in('id', userIds)
    if (pErr) throw pErr
    ;(profiles || []).forEach((p) => {
      profileMap[p.id] = p
    })
  }

  return data.map((p) => ({
    ...p,
    profile: profileMap[p.user_id] || null,
  }))
}

export async function markPaymentPaid(paymentId, adminUserId = null) {
  return performSuperAdminAction('payment-approve', { paymentId, adminUserId })
}