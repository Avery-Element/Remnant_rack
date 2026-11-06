// All Supabase access for Remnant Rack (same pattern as Stanley and the Shipping Dashboard:
// screens call these functions, never the client directly).
import { createClient } from '@supabase/supabase-js'

export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_ANON_KEY,
  { auth: { flowType: 'implicit' } }
)

// --- Accounts (shared with Stanley and Shipping) ---

export const LOGIN_DOMAIN = 'users.elementcontract.com'

export const toLoginEmail = (identifier) => {
  const id = (identifier || '').trim().toLowerCase()
  return id.includes('@') ? id : `${id}@${LOGIN_DOMAIN}`
}

export const loginName = (email, username) => username || email || ''

// app_my_access() is Stanley's shared account check; rem_my_role() adds this app's role.
// { user_id, email, username, display_name, must_change_password, disabled, stanley_role, ship_role, rem_role }
export async function fetchMyAccess() {
  const [{ data: access, error }, { data: role, error: roleErr }] = await Promise.all([
    supabase.rpc('app_my_access'), supabase.rpc('rem_my_role'),
  ])
  if (error) { console.error('fetchMyAccess error:', error); return null }
  if (roleErr) { console.error('rem_my_role error:', roleErr); return null }
  return { ...access, rem_role: role || null }
}

export async function markPasswordChanged() {
  const { error } = await supabase.rpc('app_password_changed')
  if (error) console.error('markPasswordChanged error:', error)
}

// --- Rack ---

export async function fetchSettings() {
  const { data, error } = await supabase.from('rem_settings').select('*').maybeSingle()
  if (error) { console.error('fetchSettings error:', error); throw error }
  return data
}

export async function fetchRemnants() {
  const { data, error } = await supabase.from('rem_board').select('*').order('created_at', { ascending: false })
  if (error) { console.error('fetchRemnants error:', error); throw error }
  return data || []
}

export async function fetchSync() {
  const { data, error } = await supabase.from('rem_cutlist_sync').select('*').maybeSingle()
  if (error) { console.error('fetchSync error:', error); return null }
  return data
}

export async function fetchHistory(remnantId) {
  const { data, error } = await supabase.from('rem_history').select('*').eq('remnant_id', remnantId).order('changed_at')
  if (error) { console.error('fetchHistory error:', error); return [] }
  return data || []
}

// Programmer / Production Lead / Admin: log a new remnant (status defaults to Programmed - Not Cut)
export async function logRemnant(row) {
  const { data, error } = await supabase.from('rem_remnants').insert(row).select('tag').single()
  if (error) { console.error('logRemnant error:', error); return { error: error.message } }
  return { data }
}

// Direct edits. The database trigger rejects anything the user's role may not change.
export async function updateRemnant(id, patch) {
  const { error } = await supabase.from('rem_remnants').update(patch).eq('id', id)
  if (error) { console.error('updateRemnant error:', error); return { error: error.message } }
  return {}
}

export async function deleteRemnant(id) {
  const { error } = await supabase.from('rem_remnants').delete().eq('id', id)
  if (error) { console.error('deleteRemnant error:', error); return { error: error.message } }
  return {}
}

// Runs the sync-cutlist Edge Function now (it also runs every 10 minutes)
export async function checkCutlistNow() {
  const { data, error } = await supabase.functions.invoke('sync-cutlist', { body: {} })
  if (error) {
    let msg = error.message
    try { msg = (await error.context.json()).error || msg } catch { /* not JSON */ }
    return { error: msg }
  }
  return data
}

// --- Admin ---

async function rpc(name, args) {
  const { data, error } = await supabase.rpc(name, args)
  if (error) { console.error(`${name} error:`, error); return { error: error.message } }
  return { data }
}

export const listUsers      = () => rpc('rem_list_users')
export const setUserRole    = (userId, role) => rpc('rem_set_user_role', { p_user_id: userId, p_role: role })   // null → remove access
export const updateSettings = (patch) => rpc('rem_update_settings', { p_patch: patch })

// --- Live updates ---

// Calls onChange (debounced 400 ms, like Stanley) when remnants or the cutlist check change
export function subscribeToRack(onChange) {
  let timer = null
  const fire = () => { clearTimeout(timer); timer = setTimeout(onChange, 400) }
  const channel = supabase.channel('rem-rack')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'rem_remnants' }, fire)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'rem_cutlist_sync' }, fire)
    .subscribe(status => { if (status === 'CHANNEL_ERROR') console.error('Realtime channel error — live updates disabled') })
  return () => { clearTimeout(timer); supabase.removeChannel(channel) }
}
