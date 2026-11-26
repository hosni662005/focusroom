import 'dotenv/config'

/**
 * Parses comma-separated CORS origins from CLIENT_ORIGIN.
 * @param {string | undefined} rawOrigin
 * @returns {string[]}
 */
export function parseClientOrigins(rawOrigin) {
  const value = rawOrigin || 'http://localhost:5173,http://127.0.0.1:5173'
  return value
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
}

function isPlaceholder(value) {
  if (!value) return true
  return (
    value.includes('your-project') ||
    value.includes('your-supabase') ||
    value.includes('your-livekit')
  )
}

/**
 * Loads backend environment configuration without throwing if cloud keys are not set yet.
 */
export function loadConfig(env = process.env) {
  const supabaseUrl = env.SUPABASE_URL?.trim() || ''
  const supabaseServiceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim() || ''
  const livekitUrl = env.LIVEKIT_URL?.trim() || ''
  const livekitApiKey = env.LIVEKIT_API_KEY?.trim() || ''
  const livekitApiSecret = env.LIVEKIT_API_SECRET?.trim() || ''

  return {
    port: Number(env.PORT) || 3001,
    clientOrigins: parseClientOrigins(env.CLIENT_ORIGIN),
    supabaseUrl,
    supabaseServiceRoleKey,
    livekitUrl,
    livekitApiKey,
    livekitApiSecret,
    supabaseConfigured: !isPlaceholder(supabaseUrl) && !isPlaceholder(supabaseServiceRoleKey),
    livekitConfigured:
      !isPlaceholder(livekitUrl) &&
      !isPlaceholder(livekitApiKey) &&
      !isPlaceholder(livekitApiSecret),
  }
}
