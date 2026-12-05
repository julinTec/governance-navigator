import { createClient } from '@supabase/supabase-js'
import type { Database } from '@/integrations/supabase/types'

// P0 — Segurança: as credenciais do Supabase vêm SOMENTE de variáveis de
// ambiente (ver .env.example). Nenhuma URL ou chave pode ficar embutida no
// código: a chave anônima anterior estava exposta no repositório e precisa
// ser rotacionada no painel do Supabase (ver checklist do PR do P0).
const BACKEND_URL = import.meta.env.VITE_SUPABASE_URL
const BACKEND_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

let browserClient: ReturnType<typeof createClient<Database>> | null = null

export async function getSupabase() {
  if (typeof window === 'undefined') {
    throw new Error('Cliente do backend indisponível durante a renderização do servidor')
  }

  if (!BACKEND_URL || !BACKEND_KEY) {
    throw new Error(
      'Variáveis VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY não configuradas. Copie .env.example para .env e preencha os valores do painel do Supabase.',
    )
  }

  if (!browserClient) {
    browserClient = createClient<Database>(BACKEND_URL, BACKEND_KEY, {
      auth: {
        storage: localStorage,
        persistSession: true,
        autoRefreshToken: true,
      },
    })
  }

  return browserClient
}
