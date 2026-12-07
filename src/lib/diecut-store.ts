// Diecut şablonlarının yerel (localStorage) deposu — paneldeki `diecut_templates` tablosunun yerine geçer.
// Şablonlar yalnızca bu bilgisayardaki tarayıcıda saklanır.
const KEY = 'kokpit_diecut_templates'

export interface StoredTemplate {
  id: string
  code: string
  name?: string
  category?: string
  thumbnail?: string
  params?: any[]
  formula?: any
  [k: string]: any
}

export function listTemplates(): StoredTemplate[] {
  try {
    const raw = localStorage.getItem(KEY)
    const data = raw ? JSON.parse(raw) : []
    return Array.isArray(data) ? data : []
  } catch {
    return []
  }
}

function writeAll(list: StoredTemplate[]) {
  localStorage.setItem(KEY, JSON.stringify(list))
}

export function findIdByCode(code: string): string | null {
  return listTemplates().find(t => t.code === code)?.id ?? null
}

export function saveTemplate(payload: Omit<StoredTemplate, 'id'>, id?: string | null): string {
  const list = listTemplates()
  const targetId = id ?? crypto.randomUUID()
  const idx = list.findIndex(t => t.id === targetId)
  if (idx >= 0) list[idx] = { ...list[idx], ...payload, id: targetId }
  else list.push({ ...(payload as StoredTemplate), id: targetId })
  writeAll(list)
  return targetId
}
