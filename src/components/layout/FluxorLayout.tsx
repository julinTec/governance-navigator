import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, Building2 } from 'lucide-react'

interface FluxorLayoutProps {
  children: ReactNode
}

// Layout exclusivo da Fluxor: nao usa AppSidebar nem o Header do TJCE/SEFIN.
// A pagina /fluxor fica fora do Cockpit de Governanca, com marca propria
// (laranja, ja usada na pagina) e um link claro de volta para o Cockpit.
// Decisao de escopo: pagina exclusiva com cabecalho proprio e link de volta;
// nenhum menu proprio com novas secoes foi criado.
export function FluxorLayout({ children }: FluxorLayoutProps) {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="sticky top-0 z-40 border-b border-orange-700 bg-orange-600 text-white">
        <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="rounded-lg bg-white/15 p-2.5 text-white">
              <Building2 className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold leading-tight">Fluxor</h1>
              <p className="text-sm text-orange-100">
                Empresa de tecnologia — área exclusiva, separada do TJCE
              </p>
            </div>
          </div>
          <Link
            to="/"
            className="inline-flex shrink-0 items-center gap-2 rounded-md bg-white/15 px-3 py-2 text-sm font-medium text-white hover:bg-white/25"
          >
            <ArrowLeft className="h-4 w-4" />
            Voltar ao Cockpit TJCE
          </Link>
        </div>
      </header>
      <main className="mx-auto w-full max-w-7xl flex-1">{children}</main>
    </div>
  )
}
