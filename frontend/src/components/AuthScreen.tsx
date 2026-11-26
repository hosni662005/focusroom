import { useState, type FormEvent } from 'react'
import { AlertTriangle, CheckCircle2, Lock, Mail, Sparkles, User } from 'lucide-react'
import { isSupabaseConfigured, supabase } from '../lib/supabase'

interface AuthScreenProps {
  onError?: (msg: string) => void
}

export function AuthScreen({ onError }: AuthScreenProps) {
  const [mode, setMode] = useState<'login' | 'signup'>('login')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!supabase) return
    setError(null)
    setMessage(null)
    setLoading(true)

    try {
      if (mode === 'signup') {
        const cleanName = name.trim()
        if (!cleanName) {
          setError('Veuillez saisir votre prénom ou pseudo.')
          setLoading(false)
          return
        }
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: { name: cleanName },
          },
        })
        if (signUpError) throw signUpError
        if (!data.session) {
          setMessage(
            'Compte créé ! Vérifiez votre boîte e-mail pour confirmer votre adresse puis connectez-vous.',
          )
        }
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        })
        if (signInError) throw signInError
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur de connexion.'
      setError(msg)
      onError?.(msg)
    } finally {
      setLoading(false)
    }
  }

  async function handleGoogleLogin() {
    if (!supabase) return
    setError(null)
    setLoading(true)
    try {
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: window.location.href,
        },
      })
      if (oauthError) throw oauthError
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Connexion Google impossible.')
      setLoading(false)
    }
  }

  return (
    <div className="auth-shell">
      <div className="auth-hero">
        <span className="brand-pill">
          <Sparkles size={14} /> Coworking Pomodoro en direct
        </span>
        <h1>FocusRoom</h1>
        <p className="lead">
          Travaillez ensemble en silence avec un minuteur Pomodoro synchronisé, la vidéo, le chat
          ciblé et des tâches privées supervisées par l’hôte.
        </p>
        <ul className="feature-list">
          <li>
            <CheckCircle2 size={16} /> Minuteur partagé sans dérive entre tous les participants
          </li>
          <li>
            <CheckCircle2 size={16} /> Tâches privées isolées côté serveur (RLS PostgreSQL)
          </li>
          <li>
            <CheckCircle2 size={16} /> Consentement explicite et visualisation d’écran à la demande
          </li>
        </ul>
      </div>

      <div className="card auth-card">
        {!isSupabaseConfigured ? (
          <div className="setup-box">
            <div className="setup-title">
              <AlertTriangle size={20} /> Configuration Supabase requise
            </div>
            <p>
              Pour activer l’authentification (e-mail / Google) et la base de données PostgreSQL,
              renseignez vos clés dans <code>frontend/.env</code> et <code>backend/.env</code> :
            </p>
            <ol>
              <li>
                Copiez <code>frontend/.env.example</code> vers <code>frontend/.env</code> et
                remplissez <code>VITE_SUPABASE_URL</code> et <code>VITE_SUPABASE_ANON_KEY</code>.
              </li>
              <li>
                Copiez <code>backend/.env.example</code> vers <code>backend/.env</code> avec vos
                clés Supabase et LiveKit Cloud.
              </li>
              <li>
                Exécutez le script SQL <code>supabase/migrations/001_focusroom_schema.sql</code>{' '}
                dans l’éditeur SQL Supabase.
              </li>
            </ol>
          </div>
        ) : (
          <>
            <div className="segmented-tabs">
              <button
                type="button"
                className={mode === 'login' ? 'active' : ''}
                onClick={() => {
                  setMode('login')
                  setError(null)
                  setMessage(null)
                }}
              >
                Se connecter
              </button>
              <button
                type="button"
                className={mode === 'signup' ? 'active' : ''}
                onClick={() => {
                  setMode('signup')
                  setError(null)
                  setMessage(null)
                }}
              >
                Créer un compte
              </button>
            </div>

            <form onSubmit={handleSubmit} className="stack-form">
              {mode === 'signup' && (
                <label className="field">
                  <span>Nom affiché</span>
                  <div className="input-icon">
                    <User size={16} />
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Ex. Camille"
                      required
                    />
                  </div>
                </label>
              )}

              <label className="field">
                <span>Adresse e-mail</span>
                <div className="input-icon">
                  <Mail size={16} />
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="camille@exemple.fr"
                    required
                  />
                </div>
              </label>

              <label className="field">
                <span>Mot de passe</span>
                <div className="input-icon">
                  <Lock size={16} />
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    minLength={6}
                    required
                  />
                </div>
              </label>

              {error && <div className="alert error">{error}</div>}
              {message && <div className="alert success">{message}</div>}

              <button type="submit" className="btn primary full" disabled={loading}>
                {loading
                  ? 'Chargement…'
                  : mode === 'login'
                    ? 'Se connecter'
                    : 'Créer mon compte'}
              </button>
            </form>

            <div className="divider">
              <span>ou</span>
            </div>

            <button
              type="button"
              className="btn secondary full"
              onClick={handleGoogleLogin}
              disabled={loading}
            >
              Continuer avec Google
            </button>
          </>
        )}
      </div>
    </div>
  )
}
