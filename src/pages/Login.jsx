import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import ThemeToggle from '../components/ThemeToggle'
import LanilaLogo from '../components/brand/LanilaLogo'
import '../styles/login-auth.css'

function isValidEmail(v) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v).trim())
}

export default function Login() {
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [loading, setLoading] = useState(false)
  const [googleLoading, setGoogleLoading] = useState(false)
  const [error, setError] = useState('')
  const [fieldErr, setFieldErr] = useState({ email: '', password: '' })

  async function handleGoogleLogin() {
    if (googleLoading || loading) return

    setError('')
    setGoogleLoading(true)

    try {
      const { error: err } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${window.location.origin}/auth/callback`,
          queryParams: {
            access_type: 'offline',
            prompt: 'consent',
          },
        },
      })

      if (err) {
        throw err
      }
    } catch (err) {
      setError(err.message || 'Login dengan Google gagal. Silakan coba lagi.')
      setGoogleLoading(false)
    }
  }

  function validate() {
    const next = { email: '', password: '' }
    if (!email.trim()) next.email = 'Email wajib diisi.'
    else if (!isValidEmail(email)) next.email = 'Masukkan email yang valid.'
    if (!password) next.password = 'Kata sandi wajib diisi.'
    setFieldErr(next)
    return !next.email && !next.password
  }

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')
    if (!validate()) return
    setLoading(true)
    try {
      const { error: err } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      })
      if (err) {
        setError(
          /invalid|credentials|password|email/i.test(err.message)
            ? 'Email atau kata sandi salah.'
            : err.message
        )
        return
      }
      navigate('/')
    } catch (e) {
      setError(e.message || 'Gagal masuk.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="login-page">
      <div className="login-theme-fixed">
        <ThemeToggle />
      </div>

      <aside className="login-brand" aria-label="Branding">
        <div className="login-brand-inner">
          <div className="login-logo-row">
            <LanilaLogo size={48} productName="Cash Flow / Buku Kas" />
          </div>
          <h2 className="login-tagline">
            Kelola keuangan dengan
            <br />
            lebih mudah dan teratur.
          </h2>
          <p className="login-desc">
            Better tools · brighter days — catat, pantau, dan rencanakan cash flow dalam satu
            tempat.
          </p>
          <ul className="login-benefits">
            <li>
              <span className="check">✓</span> Catat pemasukan &amp; pengeluaran harian
            </li>
            <li>
              <span className="check">✓</span> Pantau cash flow dan ringkasan bulanan
            </li>
            <li>
              <span className="check">✓</span> Langganan, chat support, dan tools Pro
            </li>
          </ul>
        </div>
      </aside>

      <main className="login-panel">
        <div className="login-card">
          <div className="login-card-logo">
            <LanilaLogo size={36} productName="Cash Flow" />
          </div>

          <h1 className="login-title">Masuk</h1>
          <p className="login-subtitle">
            Selamat datang kembali. Silakan masuk ke akun Anda.
          </p>

          {error && (
            <div className="login-alert" role="alert">
              {error}
            </div>
          )}

          <form className="login-form" onSubmit={handleSubmit} noValidate>
            <div className="login-field">
              <label htmlFor="login-email">Email</label>
              <input
                id="login-email"
                className="login-input"
                type="email"
                autoComplete="email"
                placeholder="nama@email.com"
                value={email}
                disabled={loading}
                onChange={(e) => setEmail(e.target.value)}
              />
              {fieldErr.email && (
                <span className="login-field-error" role="alert">
                  {fieldErr.email}
                </span>
              )}
            </div>

            <div className="login-field">
              <label htmlFor="login-password">Kata sandi</label>
              <div className="login-password-wrapper">
                <input
                  id="login-password"
                  className="login-input"
                  type={showPw ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="Masukkan kata sandi"
                  value={password}
                  disabled={loading}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button"
                  className="login-password-toggle"
                  onClick={() => setShowPw((v) => !v)}
                  aria-label={showPw ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                >
                  {showPw ? '🙈' : '👁'}
                </button>
              </div>
              {fieldErr.password && (
                <span className="login-field-error" role="alert">
                  {fieldErr.password}
                </span>
              )}
            </div>

            <div className="login-forgot">
              <Link to="/forgot-password">Lupa kata sandi?</Link>
            </div>

            <button className="login-submit" type="submit" disabled={loading}>
              {loading ? 'Memproses...' : 'Masuk'}
            </button>
          </form>

          <div className="login-divider">atau masuk dengan</div>
          <button
            type="button"
            className="login-google-btn"
            onClick={handleGoogleLogin}
            disabled={loading || googleLoading}
            aria-label="Masuk dengan Google"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path fill="#EA4335" d="M12 10.2v3.6h5.1c-.2 1.2-1.5 3.6-5.1 3.6-3.1 0-5.6-2.5-5.6-5.6S8.9 6.2 12 6.2c1.8 0 3 .7 3.7 1.4l2.5-2.4C16.7 3.7 14.5 2.7 12 2.7 6.9 2.7 2.7 6.9 2.7 12S6.9 21.3 12 21.3c5.5 0 9.1-3.9 9.1-9.3 0-.6-.1-1.1-.2-1.8H12z" />
              <path fill="#34A853" d="M3.8 7.6l3.4 2.5c.9-1.8 2.8-3 5.1-3 1.8 0 3 .7 3.7 1.4l2.5-2.4C16.7 3.7 14.5 2.7 12 2.7 8.1 2.7 4.8 4.9 3.8 7.6z" opacity=".9"/>
              <path fill="#FBBC05" d="M3.8 16.4A9.3 9.3 0 0 1 3.5 12c0-1 .2-2 .6-2.9l3.5 2.6c-.2.6-.3 1.2-.3 1.9 0 .7.1 1.3.3 1.9l-3.4 2.5z" opacity=".9"/>
              <path fill="#4285F4" d="M12 21.3c2.6 0 4.8-.9 6.4-2.4l-3-2.5c-.8.6-1.8 1-3.4 1-2.3 0-4.2-1.6-4.8-3.6l-3.4 2.5A9.3 9.3 0 0 0 12 21.3z" opacity=".9"/>
            </svg>
            {googleLoading ? 'Memproses...' : 'Masuk dengan Google'}
          </button>

          <p className="login-footer">
            Belum punya akun? <Link to="/register">Daftar</Link>
          </p>
        </div>
      </main>
    </div>
  )
}
