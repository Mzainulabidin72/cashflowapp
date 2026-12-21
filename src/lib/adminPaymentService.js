import { supabase } from './supabase'
import { performSuperAdminAction } from './adminActionService'

export async function listAllPayments() {
  const data = []
  const pageSize = 500
  for (let from = 0; ; from += pageSize) {
    const { data: page, error } = await supabase
      .from('subscription_payments')
      .select('*')
      .order('created_at', { ascending: false })
      .range(from, from + pageSize - 1)
    if (error) throw error
    data.push(...(page || []))
    if (!page || page.length < pageSize) break
  }
  if (!data.length) return []

  const userIds = [...new Set(data.map((p) => p.user_id).filter(Boolean))]
  let map = {}
  for (let index = 0; index < userIds.length; index += 100) {
    const { data: profiles, error: profileError } = await supabase
      .from('profiles').select('id, full_name, email').in('id', userIds.slice(index, index + 100))
    if (profileError) throw profileError
    ;(profiles || []).forEach((profile) => { map[profile.id] = profile })
  }

  const subscriptionIds = [...new Set(data.map((p) => p.subscription_id).filter(Boolean))]
  const subscriptionMap = {}
  for (let index = 0; index < subscriptionIds.length; index += 100) {
    const { data: subscriptions, error: subscriptionError } = await supabase
      .from('subscriptions')
      .select('id, plan_id')
      .in('id', subscriptionIds.slice(index, index + 100))
    if (subscriptionError) throw subscriptionError
    const planIds = [...new Set((subscriptions || []).map((s) => s.plan_id).filter(Boolean))]
    const planMap = {}
    if (planIds.length) {
      const { data: plans, error: planError } = await supabase
        .from('subscription_plans')
        .select('id, name')
        .in('id', planIds)
      if (planError) throw planError
      ;(plans || []).forEach((plan) => { planMap[plan.id] = plan })
    }
    ;(subscriptions || []).forEach((subscription) => {
      subscriptionMap[subscription.id] = { ...subscription, plan: planMap[subscription.plan_id] || null }
    })
  }

  return data.map((p) => ({
    ...p,
    profile: map[p.user_id] || null,
    subscription: subscriptionMap[p.subscription_id] || null,
  }))
}

export async function approvePayment(paymentId) {
  return performSuperAdminAction('payment-approve', { paymentId })
}

export async function rejectPayment(paymentId, reason = '') {
  return performSuperAdminAction('payment-reject', { paymentId, reason })
}
