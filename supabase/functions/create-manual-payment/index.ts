import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  })

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  try {
    const authorization = req.headers.get('Authorization')
    if (!authorization) return json({ error: 'Unauthorized' }, 401)

    const url = Deno.env.get('SUPABASE_URL')
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    if (!url || !anonKey || !serviceKey) {
      return json({ error: 'Payment service is not configured' }, 500)
    }

    const userClient = createClient(url, anonKey, {
      global: { headers: { Authorization: authorization } },
    })
    const { data: authData, error: authError } = await userClient.auth.getUser()
    if (authError || !authData.user) return json({ error: 'Unauthorized' }, 401)

    let body: unknown
    try {
      body = await req.json()
    } catch {
      return json({ error: 'Invalid payment request' }, 400)
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return json({ error: 'Invalid payment request' }, 400)
    }

    const payload = body as Record<string, unknown>
    const subscriptionId = payload.subscriptionId
    const paymentMethod = typeof payload.paymentMethod === 'string'
      ? payload.paymentMethod.trim()
      : ''
    const note = typeof payload.note === 'string' ? payload.note.trim() : ''
    if (typeof subscriptionId !== 'string' || !uuidPattern.test(subscriptionId)) {
      return json({ error: 'Paket langganan tidak valid' }, 400)
    }
    if (!paymentMethod || paymentMethod.length > 80 || note.length > 1000) {
      return json({ error: 'Metode atau referensi pembayaran tidak valid' }, 400)
    }

    const admin = createClient(url, serviceKey, {
      auth: { persistSession: false },
    })
    const { data: subscription, error: subscriptionError } = await admin
      .from('subscriptions')
      .select('id, user_id, plan_id, status')
      .eq('id', subscriptionId)
      .eq('user_id', authData.user.id)
      .maybeSingle()
    if (subscriptionError) throw subscriptionError
    if (!subscription || subscription.status !== 'pending' || !subscription.plan_id) {
      return json({ error: 'Tidak ada pengajuan paket aktif untuk dibayar' }, 409)
    }

    const { data: plan, error: planError } = await admin
      .from('subscription_plans')
      .select('id, price')
      .eq('id', subscription.plan_id)
      .maybeSingle()
    if (planError) throw planError
    const amount = Number(plan?.price)
    if (!plan || !Number.isSafeInteger(amount) || amount <= 0) {
      return json({ error: 'Harga paket tidak valid. Hubungi Super Admin.' }, 409)
    }

    const { data: existingPayment, error: existingError } = await admin
      .from('subscription_payments')
      .select('id')
      .eq('subscription_id', subscription.id)
      .eq('user_id', authData.user.id)
      .eq('status', 'pending')
      .limit(1)
      .maybeSingle()
    if (existingError) throw existingError
    if (existingPayment) {
      return json({
        code: 'PAYMENT_PENDING',
        error: 'Konfirmasi pembayaran untuk paket ini sudah menunggu verifikasi.',
      }, 409)
    }

    const { data: payment, error: insertError } = await admin
      .from('subscription_payments')
      .insert({
        subscription_id: subscription.id,
        user_id: authData.user.id,
        amount,
        payment_method: paymentMethod,
        status: 'pending',
        note: note || null,
      })
      .select()
      .single()
    if (insertError) {
      if (insertError.code === '23505') {
        return json({
          code: 'PAYMENT_PENDING',
          error: 'Konfirmasi pembayaran untuk paket ini sudah menunggu verifikasi.',
        }, 409)
      }
      throw insertError
    }

    const { error: logError } = await admin.from('activity_logs').insert({
      user_id: authData.user.id,
      role: 'user',
      action: 'payment_submit',
      target_id: payment.id,
      metadata: { subscription_id: subscription.id, amount },
    })
    if (logError) console.error('Payment created but audit logging failed:', logError)

    return json({ payment })
  } catch (error) {
    console.error('create-manual-payment failed:', error)
    return json({ error: 'Konfirmasi pembayaran gagal disimpan. Silakan coba lagi.' }, 500)
  }
})
