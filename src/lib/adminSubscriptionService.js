import { supabase } from './supabase'
import { performSuperAdminAction } from './adminActionService'

export async function listAllSubscriptions() {
  const rows = []
  for (let page = 1; ; page += 1) {
    const result = await listSubscriptionPage({ page, pageSize: 100 })
    rows.push(...result.subscriptions)
    if (rows.length >= result.count) break
  }
  return rows
}

async function readAllPages(buildQuery, pageSize = 1000) {
  const rows = []
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await buildQuery().range(from, from + pageSize - 1)
    if (error) throw error
    rows.push(...(data || []))
    if (!data || data.length < pageSize) break
  }
  return rows
}

async function fetchPageRelations(rows) {
  if (!rows.length) return rows
  const userIds = [...new Set(rows.map((row) => row.user_id).filter(Boolean))]
  const planIds = [...new Set(rows.map((row) => row.plan_id).filter(Boolean))]
  const subscriptionIds = rows.map((row) => row.id)
  const [profiles, plans, payments] = await Promise.all([
    userIds.length
      ? supabase.from('profiles').select('id, full_name, email').in('id', userIds)
      : Promise.resolve({ data: [], error: null }),
    planIds.length
      ? supabase.from('subscription_plans').select('id, name, price, duration_days').in('id', planIds)
      : Promise.resolve({ data: [], error: null }),
    readAllPages(() => supabase
      .from('subscription_payments')
      .select('*')
      .in('subscription_id', subscriptionIds)
      .order('created_at', { ascending: false })),
  ])
  if (profiles.error) throw profiles.error
  if (plans.error) throw plans.error

  const profileMap = Object.fromEntries((profiles.data || []).map((profile) => [profile.id, profile]))
  const planMap = Object.fromEntries((plans.data || []).map((plan) => [plan.id, plan]))
  const paymentMap = {}
  payments.forEach((payment) => {
    if (!paymentMap[payment.subscription_id]) paymentMap[payment.subscription_id] = payment
  })

  return rows.map((row) => ({
    ...row,
    profile: profileMap[row.user_id] || null,
    plan: planMap[row.plan_id] || null,
    payment: paymentMap[row.id] || null,
  }))
}

export async function listSubscriptionPage({
  page = 1,
  pageSize = 20,
  status = 'all',
  planId = 'all',
  paymentMethod = 'all',
  search = '',
  createdFrom = '',
  createdTo = '',
  expiresFrom = '',
  expiresTo = '',
}) {
  const now = new Date()
  const nowIso = now.toISOString()
  const searchTerm = String(search || '').trim().slice(0, 120)
  const orGroups = []

  if (searchTerm) {
    const pattern = `%${searchTerm}%`
    const [nameMatches, emailMatches] = await Promise.all([
      readAllPages(() => supabase.from('profiles').select('id')
        .ilike('full_name', pattern)),
      readAllPages(() => supabase.from('profiles').select('id')
        .ilike('email', pattern)),
    ])
    const matchingProfiles = [...nameMatches, ...emailMatches]
    const matchingProfileIds = [...new Set(matchingProfiles.map((profile) => profile.id))]
    const matchingPlans = await readAllPages(() => supabase.from('subscription_plans').select('id')
      .ilike('name', pattern))

    const alternatives = []
    if (matchingProfileIds.length) alternatives.push(`user_id.in.(${matchingProfileIds.join(',')})`)
    if (matchingPlans.length) alternatives.push(`plan_id.in.(${matchingPlans.map((plan) => plan.id).join(',')})`)
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(searchTerm)) {
      alternatives.push(`id.eq.${searchTerm}`)
    }
    if (!alternatives.length) return { subscriptions: [], count: 0 }
    orGroups.push(alternatives)
  }

  if (paymentMethod !== 'all') {
    const matchingPayments = await readAllPages(() => supabase
      .from('subscription_payments')
      .select('subscription_id')
      .eq('payment_method', paymentMethod)
      .not('subscription_id', 'is', null))
    const subscriptionIds = [...new Set(matchingPayments.map((payment) => payment.subscription_id))]
    if (!subscriptionIds.length) return { subscriptions: [], count: 0 }
    orGroups.push([`id.in.(${subscriptionIds.join(',')})`])
  }

  let query = supabase
    .from('subscriptions')
    .select('*', { count: 'exact' })
    .order('created_at', { ascending: false })

  if (planId !== 'all') query = query.eq('plan_id', planId)
  if (createdFrom) query = query.gte('created_at', new Date(`${createdFrom}T00:00:00`).toISOString())
  if (createdTo) {
    const nextDay = new Date(`${createdTo}T00:00:00`)
    nextDay.setDate(nextDay.getDate() + 1)
    query = query.lt('created_at', nextDay.toISOString())
  }
  if (expiresFrom) query = query.gte('ends_at', new Date(`${expiresFrom}T00:00:00`).toISOString())
  if (expiresTo) {
    const nextDay = new Date(`${expiresTo}T00:00:00`)
    nextDay.setDate(nextDay.getDate() + 1)
    query = query.lt('ends_at', nextDay.toISOString())
  }

  if (status === 'active') {
    orGroups.push([`and(status.eq.active,or(ends_at.is.null,ends_at.gte.${nowIso}))`])
  } else if (status === 'expired') {
    orGroups.push([`status.eq.expired`, `and(status.eq.active,ends_at.lt.${nowIso})`])
  } else if (status === 'cancelled') {
    query = query.eq('status', 'cancelled')
  } else if (status !== 'all') {
    query = query.eq('status', status)
  }

  if (orGroups.length) {
    const clauses = orGroups.map((group) => `or(${group.join(',')})`)
    query = query.or(clauses.length === 1 ? orGroups[0].join(',') : `and(${clauses.join(',')})`)
  }

  const safePageSize = Math.min(100, Math.max(5, Number(pageSize) || 20))
  const safePage = Math.max(1, Number(page) || 1)
  const from = (safePage - 1) * safePageSize
  const { data, error, count } = await query.range(from, from + safePageSize - 1)
  if (error) throw error
  return {
    subscriptions: await fetchPageRelations(data || []),
    count: count || 0,
  }
}

export async function listSubscriptionPaymentHistory(subscriptionId, page = 1, pageSize = 10) {
  const safePage = Math.max(1, Number(page) || 1)
  const safePageSize = Math.min(50, Math.max(5, Number(pageSize) || 10))
  const from = (safePage - 1) * safePageSize
  const { data, error, count } = await supabase
    .from('subscription_payments')
    .select('*', { count: 'exact' })
    .eq('subscription_id', subscriptionId)
    .order('created_at', { ascending: false })
    .range(from, from + safePageSize - 1)
  if (error) throw error
  return { payments: data || [], count: count || 0 }
}

export async function listSubscriptionPaymentMethods() {
  const rows = await readAllPages(() => supabase
    .from('subscription_payments')
    .select('payment_method')
    .not('payment_method', 'is', null))
  return [...new Set(rows.map((row) => row.payment_method).filter(Boolean))].sort()
}

export async function getSubscriptionStats() {
  const now = new Date()
  const nowIso = now.toISOString()
  const soonIso = new Date(now.getTime() + 7 * 86400000).toISOString()
  const count = async (configure = (query) => query) => {
    const { count: value, error } = await configure(
      supabase.from('subscriptions').select('id', { count: 'exact', head: true })
    )
    if (error) throw error
    return value || 0
  }

  const [total, active, pending, expiringSoon, verifiedPayments] = await Promise.all([
    count(),
    count((query) => query.eq('status', 'active').or(`ends_at.is.null,ends_at.gte.${nowIso}`)),
    count((query) => query.eq('status', 'pending')),
    count((query) => query.eq('status', 'active').gte('ends_at', nowIso).lte('ends_at', soonIso)),
    readAllPages(() => supabase.from('subscription_payments')
      .select('amount')
      .in('status', ['verified', 'paid'])),
  ])

  return {
    total,
    active,
    pending,
    expiringSoon,
    revenue: verifiedPayments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0),
  }
}

export async function cancelSubscription(id) {
  return performSuperAdminAction('subscription-cancel', { subscriptionId: id })
}

export async function activateSubscription(id, durationDays = 30) {
  return performSuperAdminAction('subscription-activate', {
    subscriptionId: id,
    durationDays,
  })
}

export async function extendSubscription(id, days) {
  if (!Number.isInteger(Number(days)) || Number(days) < 1 || Number(days) > 3650) {
    throw new Error('Perpanjangan harus antara 1 dan 3650 hari.')
  }
  return performSuperAdminAction('subscription-extend', { subscriptionId: id, days: Number(days) })
}
