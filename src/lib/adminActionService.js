import { supabase } from './supabase'

export async function performSuperAdminAction(action, payload) {
  const { data, error } = await supabase.functions.invoke('super-admin-action', {
    body: { action, payload },
  })
  if (error) {
    let responseError
    try {
      responseError = await error.context?.json?.()
    } catch (parseError) {
      console.warn('Could not read the administrative action error response:', parseError)
    }
    const detail = data?.error || responseError?.error || error.message
    const actionError = new Error(detail || 'Aksi admin gagal.')
    actionError.code = data?.code || responseError?.code
    actionError.status = error?.status || error?.context?.status
    throw actionError
  }
  if (data?.error) throw new Error(data.error)
  return data
}
