import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'

interface FluxorLayoutProps {
  children: ReactNode
}

// Layout exclusivo da Fluxor: nao usa AppSidebar nem o Header do TJCE/SEFIN.
// A pagina /fluxor fica fora do Cockpit de Governanca, com a identidade
// visual da Fluxor (fundo #0B0C11, texto #FFFFFF, azul #6B8AFF, texto
// secundario #9AA0AE; marca FLUXOR com o X em azul, handle @FLUXORTEC e
// slogan "Menos operação. Mais inteligência.") e um link claro de volta
// para o Cockpit.
// Nota: a cor da frente Fluxor no banco (tabela workstreams) continua
// bg-orange-100; esta tarefa muda so a identidade visual da pagina, nao
// o registro no banco.
// Decisao de escopo: pagina exclusiva com cabecalho proprio e link de volta;
// nenhum menu proprio com novas secoes foi criado.
export function FluxorLayout({ children }: FluxorLayoutProps) {
  return (
    <div className="dark flex min-h-screen flex-col bg-[#0B0C11] text-white">
      <header className="sticky top-0 z-40 border-b border-white/10 bg-[#0B0C11]/95 text-white backdrop-blur">
        <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-4 px-6 py-4">
          <div>
            <p className="text-xl font-bold leading-tight tracking-[0.35em] text-white">
              FLU<span className="text-[#6B8AFF]">X</span>OR
            </p>
            <div className="mt-1.5 h-0.5 w-10 bg-[#6B8AFF]" />
            <p className="mt-2 text-xs text-[#9AA0AE]">
              Menos operação. Mais inteligência.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-4">
            <span className="hidden text-sm font-semibold tracking-[0.2em] text-[#6B8AFF] sm:inline">
              @FLUXORTEC
            </span>
            <Link
              to="/"
              className="inline-flex items-center gap-2 rounded-md border border-white/20 px-3 py-2 text-sm font-medium text-white hover:bg-white/10"
            >
              <ArrowLeft className="h-4 w-4" />
              Voltar ao Cockpit TJCE
            </Link>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-7xl flex-1">{children}</main>
    </div>
  )
}
