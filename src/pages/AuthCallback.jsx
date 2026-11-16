import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import LanilaLogo from '../components/brand/LanilaLogo'
import { supabase } from '../lib/supabase'

async function ensureProfileFromUser(user) {
  if (!user) return null

  const fullName =
    user.user_metadata?.full_name ||
    user.user_metadata?.name ||
    user.email?.split('@')[0] ||
    'Pengguna Lanila'

  const payload = {
    id: user.id,
    email: user.email,
    full_name: fullName,
    role: 'user',
    updated_at: new Date().toISOString(),
  }

  const { data: existingProfile, error: fetchError } = await supabase
    .from('profiles')
    .select('id, role, email, full_name')
    .eq('id', user.id)
    .maybeSingle()

  if (fetchError && fetchError.code !== 'PGRST116') {
    console.error('Google profile lookup failed:', fetchError)
  }

  const { data, error } = await supabase
    .from('profiles')
    .upsert(
      {
        ...payload,
        role: existingProfile?.role || 'user',
      },
      { onConflict: 'id' }
    )
    .select('id, role, email, full_name')
    .single()

  if (error) {
    console.error('Google profile upsert failed:', error)
    throw error
  }

  return data || null
}

export default function AuthCallback() {
  const navigate = useNavigate()
  const [status, setStatus] = useState('Memproses masuk dengan Google...')

  useEffect(() => {
    let isMounted = true

    async function finalizeAuth() {
      try {
        const params = new URLSearchParams(window.location.search)
        const callbackError = params.get('error_description') || params.get('error')

        if (callbackError) {
          throw new Error(callbackError)
        }

        const code = params.get('code')
        if (code) {
          const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code)
          if (exchangeError) {
            throw exchangeError
          }
        }

        const { data: { session }, error } = await supabase.auth.getSession()

        if (error) {
          throw error
        }

        const user = session?.user
        if (!user) {
          throw new Error('Sesi Google tidak ditemukan. Silakan coba lagi.')
        }

        await ensureProfileFromUser(user)

        const { data: profile } = await supabase
          .from('profiles')
          .select('role')
          .eq('id', user.id)
          .maybeSingle()

        const nextRoute =
          profile?.role === 'super_admin'
            ? '/super-admin'
            : profile?.role === 'admin'
              ? '/admin'
              : '/dashboard'

        if (isMounted) {
          setStatus('Login berhasil. Mengarahkan ke dashboard...')
          navigate(nextRoute, { replace: true })
        }
      } catch (err) {
        console.error('Google auth callback error:', err)
        if (isMounted) {
          setStatus(err.message || 'Proses login Google gagal. Silakan coba lagi.')
          setTimeout(() => {
            navigate('/login', { replace: true })
          }, 1800)
        }
      }
    }

    finalizeAuth()

    return () => {
      isMounted = false
    }
  }, [navigate])

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: '#0f1a17',
        color: '#EDEAE0',
        padding: 24,
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 360,
          background: '#1a2b26',
          border: '1px solid #2b3e37',
          borderRadius: 20,
          padding: 28,
          textAlign: 'center',
          boxShadow: '0 10px 32px rgba(0,0,0,0.18)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 16 }}>
          <LanilaLogo size={46} showWordmark={false} />
        </div>
        <p style={{ margin: 0, fontSize: 14, color: '#A9B0A8' }}>Lanila</p>
        <h2 style={{ margin: '10px 0 8px', fontSize: 24, letterSpacing: '-0.03em' }}>
          Masuk dengan Google
        </h2>
        <p style={{ margin: 0, fontSize: 14, color: '#A9B0A8', lineHeight: 1.5 }}>{status}</p>
      </div>
    </div>
  )
}
