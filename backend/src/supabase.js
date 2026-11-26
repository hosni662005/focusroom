import { createClient } from '@supabase/supabase-js'

/**
 * Extracts a friendly display name from a Supabase auth user record.
 */
export function extractDisplayName(authUser) {
  const meta = authUser?.user_metadata || {}
  const candidate =
    meta.name ||
    meta.full_name ||
    meta.preferred_username ||
    (authUser?.email ? authUser.email.split('@')[0] : '') ||
    'Participant'
  return String(candidate).trim().slice(0, 80) || 'Participant'
}

/**
 * Creates a Supabase admin client and JWT verification helper.
 */
export function createSupabaseService(config) {
  if (!config.supabaseConfigured) {
    return {
      configured: false,
      client: null,
      async verifyAccessToken() {
        throw new Error(
          'Supabase n’est pas encore configuré. Renseignez SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY dans backend/.env.',
        )
      },
    }
  }

  const client = createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  })

  async function verifyAccessToken(token) {
    const cleanToken = String(token || '').replace(/^Bearer\s+/i, '').trim()
    if (!cleanToken) {
      return null
    }

    const { data, error } = await client.auth.getUser(cleanToken)
    if (error || !data?.user) {
      return null
    }

    const authUser = data.user
    const name = extractDisplayName(authUser)
    const email = authUser.email || ''

    // Ensure profile row exists in public.users for foreign-key consistency
    const { error: upsertError } = await client.from('users').upsert(
      {
        id: authUser.id,
        name,
        email,
      },
      { onConflict: 'id' },
    )
    if (upsertError) {
      console.warn('Impossible de synchroniser public.users:', upsertError.message)
    }

    return {
      id: authUser.id,
      email,
      name,
    }
  }

  return {
    configured: true,
    client,
    verifyAccessToken,
  }
}
