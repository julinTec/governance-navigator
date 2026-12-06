import { useState } from 'react'
import { Plus, Clock, TrendingUp, CheckCircle2, Building2, CalendarDays } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Card } from '@/components/ui/card'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { KpiCard } from '@/components/dashboard/KpiCard'
import { getPriorityColor, getStatusColor, getRiskColor, formatDate } from '@/lib/utils'
import { useDemands, useDeleteDemand, useDelegations, useFollowUps } from '@/hooks/useGovernanceData'
import { RowActions } from '@/components/shared/RowActions'
import { EditDemandDialog } from '@/components/forms/EditDemandDialog'
import type { Demand } from '@/types'

// Frente da Fluxor no banco (tabela workstreams, criada via API em 06/12/2026).
// O campo workstream das demandas é texto livre, por isso a comparação usa trim().
// Identidade visual da Fluxor (imagem de referência do Julio): fundo #0B0C11,
// texto #FFFFFF, azul #6B8AFF, texto secundário #9AA0AE. A cor da frente no
// banco continua bg-orange-100 — não foi alterada nesta tarefa.
export const FLUXOR_WORKSTREAM = 'Fluxor'

export function Fluxor() {
  const { data: allDemands = [] } = useDemands()
  const { data: allDelegations = [] } = useDelegations()
  const { data: allFollowUps = [] } = useFollowUps()
  const deleteDemand = useDeleteDemand()
  const [editing, setEditing] = useState<Demand | null>(null)
  const [filterStatus, setFilterStatus] = useState<string>('ativas')
  const [searchTerm, setSearchTerm] = useState('')

  const today = new Date().toISOString().split('T')[0]
  const inSevenDays = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
    .toISOString()
    .split('T')[0]
  const finished = (s: string) => s === 'concluida' || s === 'cancelada'

  // Só as demandas têm frente no modelo. Delegações, follow-ups e reuniões
  // não têm campo workstream, por isso não dá para filtrá-los por Fluxor.
  const fluxorDemands = allDemands.filter(
    (d) => (d.workstream ?? '').trim() === FLUXOR_WORKSTREAM
  )

  const openDemands = fluxorDemands.filter((d) => !finished(d.status))
  const overdueDemands = openDemands.filter(
    (d) => d.dueDate && d.dueDate < today
  )
  const dueInSevenDays = openDemands.filter(
    (d) => d.dueDate && d.dueDate >= today && d.dueDate <= inSevenDays
  )
  const completedDemands = fluxorDemands.filter((d) => d.status === 'concluida')

  // Contagens gerais (não filtráveis por frente no modelo atual).
  const openDelegations = allDelegations.filter((d) => d.status !== 'concluida')
  const openFollowUps = allFollowUps.filter((f) => f.status !== 'concluida')

  let filtered = fluxorDemands
  if (filterStatus === 'ativas') {
    filtered = filtered.filter((d) => !finished(d.status))
  } else if (filterStatus !== 'todas') {
    filtered = filtered.filter((d) => d.status === filterStatus)
  }
  if (searchTerm) {
    filtered = filtered.filter((d) =>
      d.title.toLowerCase().includes(searchTerm.toLowerCase())
    )
  }

  const newFluxorDemand: Demand = {
    id: '',
    title: '',
    origin: '',
    workstream: FLUXOR_WORKSTREAM,
    responsible: '',
    priority: 'media',
    status: 'aberta',
    dueDate: '',
    riskLevel: 'baixo',
    nextStep: '',
    createdAt: '',
    updatedAt: '',
  }

  return (
    <div className="p-6 space-y-6 text-white">
      {/* Header */}
      <div className="flex justify-between items-center flex-wrap gap-4">
        <div className="flex items-start gap-3">
          <div className="p-3 rounded-lg bg-[#6B8AFF]/15 text-[#6B8AFF]">
            <Building2 className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-3xl font-bold tracking-[0.2em]">
              FLU<span className="text-[#6B8AFF]">X</span>OR
            </h1>
            <p className="text-muted-foreground">
              Empresa de tecnologia — área separada do TJCE. Frente{' '}
              <Badge className="bg-[#6B8AFF]/15 text-[#6B8AFF] border-[#6B8AFF]/40">
                Fluxor
              </Badge>{' '}
              · {fluxorDemands.length} demanda(s)
            </p>
          </div>
        </div>
        <Button className="gap-2 bg-[#6B8AFF] text-[#0B0C11] hover:bg-[#829CFF]" onClick={() => setEditing(newFluxorDemand)}>
          <Plus className="h-4 w-4" />
          Nova Demanda Fluxor
        </Button>
      </div>

      {/* KPIs — só demandas, que são as únicas com frente no modelo */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          title="Demandas Abertas — Fluxor"
          value={openDemands.length}
          icon={TrendingUp}
          description="Em andamento ou aguardando"
          color="default"
        />
        <KpiCard
          title="Demandas Atrasadas — Fluxor"
          value={overdueDemands.length}
          icon={Clock}
          description="Prazo vencido"
          color="warning"
        />
        <KpiCard
          title="Vencendo em 7 dias — Fluxor"
          value={dueInSevenDays.length}
          icon={CalendarDays}
          description="Prazo até 7 dias"
          color="default"
        />
        <KpiCard
          title="Demandas Concluídas — Fluxor"
          value={completedDemands.length}
          icon={CheckCircle2}
          description={`${completedDemands.length} de ${fluxorDemands.length} demandas`}
          color="success"
        />
      </div>

      {/* Limite do modelo, explícito na tela */}
      <Card className="p-4 border-[#6B8AFF]/30 bg-[#6B8AFF]/10">
        <p className="text-sm text-white/90">
          Delegações ({openDelegations.length} abertas) e follow-ups (
          {openFollowUps.length} abertos) aparecem aqui só em contagem geral:
          delegações, follow-ups e reuniões não têm campo de frente no modelo
          atual, por isso não dá para filtrá-los por Fluxor. Reuniões da
          Fluxor ainda não são separáveis das do TJCE — isso precisa de um
          campo novo no banco, fora do escopo desta tela.
        </p>
      </Card>

      {/* Filtros */}
      <Card className="p-4">
        <div className="flex gap-4 flex-wrap items-end">
          <div className="flex-1 min-w-60">
            <label className="text-sm font-medium">Buscar</label>
            <Input
              placeholder="Buscar por título..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="mt-1"
            />
          </div>
          <div className="min-w-40">
            <label className="text-sm font-medium">Status</label>
            <Select value={filterStatus} onValueChange={setFilterStatus}>
              <SelectTrigger className="mt-1">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ativas">Ativas (sem concluídas)</SelectItem>
                <SelectItem value="todas">Todas</SelectItem>
                <SelectItem value="aberta">Aberta</SelectItem>
                <SelectItem value="em-progresso">Em Progresso</SelectItem>
                <SelectItem value="bloqueada">Bloqueada</SelectItem>
                <SelectItem value="concluida">Concluídas (arquivo)</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      </Card>

      {/* Tabela de demandas da Fluxor */}
      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Título</TableHead>
              <TableHead>Origem</TableHead>
              <TableHead>Responsável</TableHead>
              <TableHead>Prioridade</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Risco</TableHead>
              <TableHead>Prazo</TableHead>
              <TableHead className="text-right">Ações</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="text-center py-8 text-muted-foreground">
                  Nenhuma demanda da Fluxor ainda. Crie a primeira com o botão
                  “Nova Demanda Fluxor” — a frente já vem pré-selecionada.
                </TableCell>
              </TableRow>
            ) : (
              filtered.map((demand) => (
                <TableRow
                  key={demand.id}
                  className="hover:bg-muted/50 cursor-pointer"
                  onClick={() => setEditing(demand)}
                >
                  <TableCell className="font-medium max-w-xs truncate">{demand.title}</TableCell>
                  <TableCell>{demand.origin}</TableCell>
                  <TableCell className="text-sm">{demand.responsible}</TableCell>
                  <TableCell>
                    <Badge className={getPriorityColor(demand.priority)}>
                      {demand.priority}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <Badge className={getStatusColor(demand.status)}>
                      {demand.status}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <Badge className={getRiskColor(demand.riskLevel)}>
                      {demand.riskLevel}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-sm">{formatDate(demand.dueDate)}</TableCell>
                  <TableCell onClick={(e) => e.stopPropagation()}>
                    <RowActions
                      onEdit={() => setEditing(demand)}
                      onDelete={() => deleteDemand.mutate(demand.id)}
                      deleteConfirmMessage={`Excluir a demanda "${demand.title}"?`}
                    />
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Card>

      <EditDemandDialog
        demand={editing}
        open={!!editing}
        onOpenChange={(o) => !o && setEditing(null)}
      />
    </div>
  )
}
