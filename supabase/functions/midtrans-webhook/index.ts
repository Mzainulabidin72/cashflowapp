import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  })

async function signatureFor(orderId: string, statusCode: string, grossAmount: string, serverKey: string) {
  const message = `${orderId}${statusCode}${grossAmount}${serverKey}`
  const digest = await crypto.subtle.digest('SHA-512', new TextEncoder().encode(message))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function signaturesMatch(actual: string, expected: string) {
  if (actual.length !== expected.length) return false
  let difference = 0
  for (let index = 0; index < actual.length; index += 1) {
    difference |= actual.charCodeAt(index) ^ expected.charCodeAt(index)
  }
  return difference === 0
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  try {
    const body = await req.json()
    const orderId = typeof body.order_id === 'string' ? body.order_id : ''
    const statusCode = String(body.status_code ?? '')
    const grossAmount = String(body.gross_amount ?? '')
    const signature = typeof body.signature_key === 'string' ? body.signature_key : ''
    const serverKey = Deno.env.get('MIDTRANS_SERVER_KEY')
    if (!orderId || !statusCode || !grossAmount || !signature || !serverKey) {
      return json({ error: 'Invalid notification' }, 400)
    }

    const expectedSignature = await signatureFor(orderId, statusCode, grossAmount, serverKey)
    if (!signaturesMatch(signature.toLowerCase(), expectedSignature)) {
      return json({ error: 'Invalid notification signature' }, 401)
    }

    const url = Deno.env.get('SUPABASE_URL')
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    if (!url || !serviceKey) return json({ error: 'Payment service is not configured' }, 500)

    const admin = createClient(url, serviceKey, { auth: { persistSession: false } })
    const { data: payment, error: paymentError } = await admin
      .from('subscription_payments')
      .select('id, status, provider')
      .eq('provider_order_id', orderId)
      .maybeSingle()
    if (paymentError) throw paymentError
    if (!payment || payment.provider !== 'midtrans') return json({ ok: true })
    if (payment.status === 'verified') return json({ ok: true })
    if (payment.status !== 'pending') return json({ ok: true })

    const transactionStatus = body.transaction_status
    const fraudStatus = body.fraud_status
    const isVerified =
      transactionStatus === 'settlement' ||
      (transactionStatus === 'capture' && fraudStatus === 'accept')

    if (isVerified) {
      const { error: verifyError } = await admin.rpc('verify_subscription_payment', {
        p_payment_id: payment.id,
        p_actor_id: null,
        p_provider_payload: body,
      })
      if (verifyError) throw verifyError
      return json({ ok: true })
    }

    const nextStatus =
      transactionStatus === 'expire'
        ? 'expired'
        : transactionStatus === 'pending' || fraudStatus === 'challenge'
          ? 'pending'
          : 'failed'
    const { error: updateError } = await admin
      .from('subscription_payments')
      .update({ provider_payload: body, status: nextStatus, paid_at: null })
      .eq('id', payment.id)
      .eq('provider', 'midtrans')
      .eq('status', 'pending')
    if (updateError) throw updateError
    return json({ ok: true })
  } catch (error) {
    console.error('midtrans-webhook failed:', error)
    return json({ error: 'Payment notification could not be processed' }, 500)
  }
})
