// supabase/functions/alef-assistant/index.ts
//
// Edge Function "alef-assistant" — P2 do projeto governance-navigator (Cockpit de Governança).
//
// O que ela faz:
//   Expõe as tabelas de governança (demands, delegations, risks, meetings,
//   follow_ups, pendencies, workstreams) para o assistente Alef através de
//   uma única rota POST, com autenticação por chave secreta, validação de
//   enums/datas e registro de auditoria em `alef_audit_log`.
//
// Autenticação:
//   Cabeçalho `X-Alef-Key` comparado com o segredo `ALEF_KEY` configurado em
//   Supabase Secrets (Dashboard > Edge Functions > Secrets). NENHUM segredo
//   existe neste código: a chave service_role é lida de
//   `SUPABASE_SERVICE_ROLE_KEY` (variável injetada pelo Supabase) e só é
//   usada dentro da função, no servidor. Sem `X-Alef-Key` válido -> 401.
//
// Segurança / pré-requisito:
//   Esta função SÓ deve ser usada depois que o P0 (PR #1) for aplicado no
//   banco de produção, pois o P0 fecha o RLS público de escrita. A função
//   usa service_role e ignora RLS, então a chave ALEF_KEY é a única barreira
//   de acesso — guarde-a como segredo e nunca a exponha em logs ou no repo.
//
// Contrato (POST, JSON):
//   { "action": "resumo_dia" | "listar" | "criar" | "atualizar" | "concluir"
//              | "reabrir" | "agenda" | "resumo_semana" | "excluir",
//     "entity": "demands" | "delegations" | "risks" | "meetings"
//              | "follow_ups" | "pendencies" | "workstreams",
//     "id": "<uuid, para atualizar/concluir/reabrir>",
//     "data": { ...campos em camelCase, como em src/types/index.ts... },
//     "filters": { ...filtros de listar/agenda/resumo... } }
//
//   A ação `excluir` existe apenas como previsão e vem DESABILITADA por
//   padrão: sempre responde 403. Exclusão só com confirmação explícita do
//   Julio em conversa (e futura liberação controlada aqui).
//
// Respostas (sempre JSON):
//   Sucesso: { "ok": true, "action": "...", "entity": "...", "data": ... }
//   Erro:    { "ok": false, "error": { "code": "unauthorized|bad_request|not_found|forbidden|internal",
//                                      "message": "..." } }
//   HTTP: 401 sem X-Alef-Key válido · 400 ação/entidade/campo inválido ·
//         403 excluir desabilitada · 404 registro não encontrado.
//
// Deploy (após merge + P0 aplicado):
//   supabase functions deploy alef-assistant
//   # e no painel Supabase (Edge Functions > Secrets) criar o segredo ALEF_KEY
//   # com um valor forte gerado pelo Julio — o valor NÃO vai para o repo.
//
// Conversão de campos:
//   A API fala camelCase (dueDate, riskLevel, nextStep, ...) como os tipos
//   de src/types/index.ts; o banco fala snake_case (due_date, risk_level,
//   next_step, ...). A conversão é feita nos dois sentidos aqui, igual ao
//   que src/hooks/useGovernanceData.ts já faz no front-end.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

// ---------------------------------------------------------------------------
// Constantes: entidades, ações e enums (espelham as migrations do banco)
// ---------------------------------------------------------------------------

const ENTITIES = [
  "demands",
  "delegations",
  "risks",
  "meetings",
  "follow_ups",
  "pendencies",
  "workstreams",
] as const;
type Entity = (typeof ENTITIES)[number];

const ACTIONS = [
  "resumo_dia",
  "listar",
  "criar",
  "atualizar",
  "concluir",
  "reabrir",
  "agenda",
  "resumo_semana",
  "excluir",
] as const;
type Action = (typeof ACTIONS)[number];

const DEMAND_PRIORITY = ["baixa", "media", "alta", "critica"] as const;
const DEMAND_STATUS = [
  "aberta",
  "em-progresso",
  "bloqueada",
  "concluida",
  "cancelada",
] as const;
const RISK_LEVEL = ["baixo", "medio", "alto", "critico"] as const;
const DELEGATION_STATUS = [
  "pendente",
  "em-progresso",
  "concluida",
  "atrasada",
] as const;
const RISK_IMPACT = ["baixo", "medio", "alto", "critico"] as const;
const RISK_PROBABILITY = ["baixa", "media", "alta", "muito-alta"] as const;
const RISK_STATUS = ["ativo", "mitigado", "encerrado"] as const;
const FOLLOWUP_STATUS = ["aberta", "em-progresso", "concluida"] as const;

type FieldType = "string" | "date" | "string[]" | "uuid";
interface FieldSpec {
  column: string;
  type: FieldType;
  enum?: readonly string[];
  requiredOnCreate?: boolean;
}

// camelCase (API) -> snake_case (banco), com validação. Campos fora desta
// lista são rejeitados com 400, para erro de digitação não passar batido.
const FIELDS: Record<Entity, Record<string, FieldSpec>> = {
  demands: {
    title: { column: "title", type: "string", requiredOnCreate: true },
    description: { column: "description", type: "string" },
    origin: { column: "origin", type: "string" },
    workstream: { column: "workstream", type: "string" },
    responsible: { column: "responsible", type: "string" },
    priority: { column: "priority", type: "string", enum: DEMAND_PRIORITY },
    status: { column: "status", type: "string", enum: DEMAND_STATUS },
    dueDate: { column: "due_date", type: "date" },
    riskLevel: { column: "risk_level", type: "string", enum: RISK_LEVEL },
    nextStep: { column: "next_step", type: "string" },
  },
  delegations: {
    responsible: { column: "responsible", type: "string", requiredOnCreate: true },
    deliverable: { column: "deliverable", type: "string", requiredOnCreate: true },
    dueDate: { column: "due_date", type: "date" },
    lastUpdate: { column: "last_update", type: "date" },
    status: { column: "status", type: "string", enum: DELEGATION_STATUS },
    riskLevel: { column: "risk_level", type: "string", enum: RISK_LEVEL },
    notes: { column: "notes", type: "string" },
  },
  risks: {
    description: { column: "description", type: "string", requiredOnCreate: true },
    impact: { column: "impact", type: "string", enum: RISK_IMPACT },
    probability: { column: "probability", type: "string", enum: RISK_PROBABILITY },
    level: { column: "level", type: "string", enum: RISK_LEVEL },
    mitigationPlan: { column: "mitigation_plan", type: "string" },
    responsible: { column: "responsible", type: "string" },
    status: { column: "status", type: "string", enum: RISK_STATUS },
  },
  meetings: {
    title: { column: "title", type: "string", requiredOnCreate: true },
    date: { column: "date", type: "date", requiredOnCreate: true },
    participants: { column: "participants", type: "string[]" },
    decisions: { column: "decisions", type: "string[]" },
    notes: { column: "notes", type: "string" },
  },
  pendencies: {
    meetingId: { column: "meeting_id", type: "uuid", requiredOnCreate: true },
    description: { column: "description", type: "string", requiredOnCreate: true },
    responsible: { column: "responsible", type: "string" },
    dueDate: { column: "due_date", type: "date" },
  },
  follow_ups: {
    person: { column: "person", type: "string", requiredOnCreate: true },
    subject: { column: "subject", type: "string", requiredOnCreate: true },
    lastInteraction: { column: "last_interaction", type: "date" },
    nextAction: { column: "next_action", type: "string" },
    followUpDate: { column: "follow_up_date", type: "date" },
    status: { column: "status", type: "string", enum: FOLLOWUP_STATUS },
    priority: { column: "priority", type: "string", enum: DEMAND_PRIORITY },
  },
  workstreams: {
    name: { column: "name", type: "string", requiredOnCreate: true },
    description: { column: "description", type: "string" },
    color: { column: "color", type: "string" },
  },
};

// Filtros aceitos em `listar` (camelCase -> coluna do banco).
const FILTER_COLUMNS: Record<string, string> = {
  status: "status",
  priority: "priority",
  riskLevel: "risk_level",
  level: "level",
  impact: "impact",
  probability: "probability",
  responsible: "responsible",
  workstream: "workstream",
  person: "person",
  meetingId: "meeting_id",
};

// Status de conclusão / reabertura por entidade.
const CONCLUDE_STATUS: Partial<Record<Entity, string>> = {
  demands: "concluida",
  delegations: "concluida",
  follow_ups: "concluida",
};
const REOPEN_STATUS: Partial<Record<Entity, string>> = {
  demands: "aberta",
  delegations: "pendente",
  follow_ups: "aberta",
};

// ---------------------------------------------------------------------------
// Erros e respostas
// ---------------------------------------------------------------------------

class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const badRequest = (msg: string) => new ApiError(400, "bad_request", msg);
const notFound = (msg: string) => new ApiError(404, "not_found", msg);

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-alef-key",
    },
  });
}

const ok = (action: string, entity: string | null, data: unknown) =>
  jsonResponse({ ok: true, action, entity, data });

const fail = (err: ApiError) =>
  jsonResponse(
    { ok: false, error: { code: err.code, message: err.message } },
    err.status,
  );

// ---------------------------------------------------------------------------
// Validação
// ---------------------------------------------------------------------------

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
  );
}

function assertUuid(value: unknown, field: string): string {
  if (typeof value !== "string" || !UUID_RE.test(value)) {
    throw badRequest(`Campo '${field}' deve ser um UUID válido.`);
  }
  return value;
}

function assertDate(value: unknown, field: string): string {
  if (typeof value !== "string" || !isValidDate(value)) {
    throw badRequest(
      `Campo '${field}' deve ser uma data válida no formato YYYY-MM-DD.`,
    );
  }
  return value;
}

/** Valida `data` (camelCase) e converte para linha snake_case do banco. */
function toDbRow(
  entity: Entity,
  data: Record<string, unknown>,
  opts: { requireAll: boolean },
): Record<string, unknown> {
  const spec = FIELDS[entity];
  const row: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(data)) {
    const field = spec[key];
    if (!field) {
      throw badRequest(
        `Campo desconhecido '${key}' para a entidade '${entity}'. Campos permitidos: ${Object.keys(spec).join(", ")}.`,
      );
    }
    if (value === undefined) continue;
    if (value === null) {
      row[field.column] = null;
      continue;
    }
    switch (field.type) {
      case "string":
        if (typeof value !== "string") {
          throw badRequest(`Campo '${key}' deve ser texto.`);
        }
        if (field.enum && !field.enum.includes(value)) {
          throw badRequest(
            `Campo '${key}' inválido: '${value}'. Valores permitidos: ${field.enum.join(", ")}.`,
          );
        }
        row[field.column] = value;
        break;
      case "date":
        row[field.column] = assertDate(value, key);
        break;
      case "uuid":
        row[field.column] = assertUuid(value, key);
        break;
      case "string[]":
        if (
          !Array.isArray(value) ||
          value.some((v) => typeof v !== "string")
        ) {
          throw badRequest(`Campo '${key}' deve ser uma lista de textos.`);
        }
        row[field.column] = value;
        break;
    }
  }

  if (opts.requireAll) {
    for (const [key, field] of Object.entries(spec)) {
      if (field.requiredOnCreate && row[field.column] === undefined) {
        throw badRequest(
          `Campo obrigatório '${key}' ausente para criar '${entity}'.`,
        );
      }
    }
  }
  return row;
}

/** Converte uma linha snake_case do banco para camelCase (src/types/index.ts). */
function toAppRow(entity: Entity, row: Record<string, unknown>): Record<string, unknown> {
  const spec = FIELDS[entity];
  const out: Record<string, unknown> = {};
  // Campos de controle que existem em quase todas as tabelas.
  if (typeof row.id === "string") out.id = row.id;
  for (const [camel, field] of Object.entries(spec)) {
    const v = row[field.column];
    out[camel] = v === null ? undefined : v;
  }
  if (typeof row.created_at === "string") out.createdAt = row.created_at;
  if (typeof row.updated_at === "string") out.updatedAt = row.updated_at;
  // Meetings trazem as pendências aninhadas (como useMeetings faz).
  if (entity === "meetings" && Array.isArray(row.pendencies)) {
    out.pendencies = (row.pendencies as Record<string, unknown>[]).map((p) =>
      toAppRow("pendencies", p),
    );
  }
  return out;
}

// ---------------------------------------------------------------------------
// Datas (resumos / agenda)
// ---------------------------------------------------------------------------

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function mondayOfWeek(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = dt.getUTCDay(); // 0 = domingo
  const offset = dow === 0 ? -6 : 1 - dow;
  return addDays(isoDate, offset);
}

function referenceDate(filters: Record<string, unknown>): string {
  const raw = filters.date;
  if (raw === undefined) return todayUtc();
  if (typeof raw !== "string" || !isValidDate(raw)) {
    throw badRequest("Filtro 'date' deve ser uma data válida (YYYY-MM-DD).");
  }
  return raw;
}

// ---------------------------------------------------------------------------
// Auditoria (best-effort: nunca quebra a resposta se falhar)
// ---------------------------------------------------------------------------

async function audit(
  // deno-lint-ignore no-explicit-any
  sb: any,
  entry: {
    action: string;
    entity: string | null;
    recordId: string | null;
    payload: unknown;
    result: unknown;
  },
): Promise<void> {
  try {
    await sb.from("alef_audit_log").insert({
      action: entry.action,
      entity: entry.entity,
      record_id: entry.recordId,
      actor: "alef",
      payload: entry.payload ?? null,
      result: entry.result ?? null,
    });
  } catch {
    // Auditoria é registro, não bloqueio: falha silenciosa.
  }
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

// deno-lint-ignore no-explicit-any
type SbClient = any;

async function handleListar(
  sb: SbClient,
  entity: Entity,
  filters: Record<string, unknown>,
): Promise<unknown> {
  const limitRaw = filters.limit;
  let limit = 50;
  if (limitRaw !== undefined) {
    const n = Number(limitRaw);
    if (!Number.isInteger(n) || n < 1 || n > 200) {
      throw badRequest("Filtro 'limit' deve ser um inteiro entre 1 e 200.");
    }
    limit = n;
  }

  const select =
    entity === "meetings" ? "*, pendencies(*)" : "*";
  let q = sb.from(entity).select(select).limit(limit);

  for (const [key, value] of Object.entries(filters)) {
    if (key === "limit" || key === "date" || key === "from" || key === "to") continue;
    const column = FILTER_COLUMNS[key];
    if (!column) {
      throw badRequest(
        `Filtro desconhecido '${key}'. Filtros permitidos: ${Object.keys(FILTER_COLUMNS).join(", ")}, limit.`,
      );
    }
    if (typeof value !== "string") {
      throw badRequest(`Filtro '${key}' deve ser texto.`);
    }
    q = q.eq(column, value);
  }

  // Ordenação igual à do front-end (useGovernanceData.ts).
  if (entity === "demands" || entity === "delegations") {
    q = q.order("due_date", { ascending: true, nullsFirst: false });
  } else if (entity === "follow_ups") {
    q = q.order("follow_up_date", { ascending: true, nullsFirst: false });
  } else if (entity === "meetings") {
    q = q.order("date", { ascending: false });
  } else {
    q = q.order("created_at", { ascending: false });
  }

  const { data, error } = await q;
  if (error) throw new ApiError(500, "internal", `Erro ao listar ${entity}: ${error.message}`);
  return (data as Record<string, unknown>[]).map((r) => toAppRow(entity, r));
}

async function handleCriar(
  sb: SbClient,
  entity: Entity,
  data: Record<string, unknown>,
): Promise<{ row: Record<string, unknown>; recordId: string }> {
  const row = toDbRow(entity, data, { requireAll: true });
  const { data: created, error } = await sb
    .from(entity)
    .insert(row)
    .select()
    .single();
  if (error) {
    throw new ApiError(500, "internal", `Erro ao criar ${entity}: ${error.message}`);
  }
  const record = created as Record<string, unknown>;
  return { row: toAppRow(entity, record), recordId: String(record.id) };
}

async function handleAtualizar(
  sb: SbClient,
  entity: Entity,
  id: string,
  data: Record<string, unknown>,
): Promise<{ row: Record<string, unknown>; recordId: string }> {
  if (Object.keys(data).length === 0) {
    throw badRequest("Nada para atualizar: 'data' está vazio.");
  }
  const row = toDbRow(entity, data, { requireAll: false });
  const { data: updated, error } = await sb
    .from(entity)
    .update(row)
    .eq("id", id)
    .select()
    .single();
  if (error) {
    if (error.code === "PGRST116") {
      throw notFound(`Registro '${id}' não encontrado em '${entity}'.`);
    }
    throw new ApiError(500, "internal", `Erro ao atualizar ${entity}: ${error.message}`);
  }
  const record = updated as Record<string, unknown>;
  return { row: toAppRow(entity, record), recordId: String(record.id) };
}

async function handleMudarStatus(
  sb: SbClient,
  entity: Entity,
  id: string,
  action: "concluir" | "reabrir",
): Promise<{ row: Record<string, unknown>; recordId: string }> {
  const target =
    action === "concluir" ? CONCLUDE_STATUS[entity] : REOPEN_STATUS[entity];
  if (!target) {
    const allowed =
      action === "concluir"
        ? "demands, delegations, follow_ups"
        : "demands, delegations, follow_ups";
    throw badRequest(
      `A ação '${action}' não se aplica à entidade '${entity}'. Entidades permitidas: ${allowed}. Para risks, use 'atualizar' com status 'mitigado' ou 'encerrado'.`,
    );
  }
  return await handleAtualizar(sb, entity, id, { status: target });
}

async function handleResumoDia(
  sb: SbClient,
  filters: Record<string, unknown>,
): Promise<unknown> {
  const ref = referenceDate(filters);
  const in7 = addDays(ref, 7);

  const { data: demands, error: e1 } = await sb
    .from("demands")
    .select("*")
    .neq("status", "concluida")
    .neq("status", "cancelada")
    .lte("due_date", in7)
    .order("due_date", { ascending: true });
  if (e1) throw new ApiError(500, "internal", e1.message);

  const { data: delegations, error: e2 } = await sb
    .from("delegations")
    .select("*")
    .in("status", ["pendente", "em-progresso", "atrasada"])
    .lte("due_date", in7)
    .order("due_date", { ascending: true });
  if (e2) throw new ApiError(500, "internal", e2.message);

  const { data: followUps, error: e3 } = await sb
    .from("follow_ups")
    .select("*")
    .neq("status", "concluida")
    .lte("follow_up_date", in7)
    .order("follow_up_date", { ascending: true });
  if (e3) throw new ApiError(500, "internal", e3.message);

  const { data: risks, error: e4 } = await sb
    .from("risks")
    .select("*")
    .eq("status", "ativo")
    .order("created_at", { ascending: false });
  if (e4) throw new ApiError(500, "internal", e4.message);

  const { data: meetings, error: e5 } = await sb
    .from("meetings")
    .select("*, pendencies(*)")
    .gte("date", ref)
    .lte("date", in7)
    .order("date", { ascending: true });
  if (e5) throw new ApiError(500, "internal", e5.message);

  const demandRows = (demands as Record<string, unknown>[]).map((r) =>
    toAppRow("demands", r),
  );
  const isOverdue = (d: Record<string, unknown>) =>
    typeof d.dueDate === "string" && d.dueDate < ref;
  const isToday = (d: Record<string, unknown>) => d.dueDate === ref;

  return {
    date: ref,
    demandsOverdue: demandRows.filter(isOverdue),
    demandsToday: demandRows.filter(isToday),
    demandsNext7Days: demandRows.filter(
      (d) => !isOverdue(d) && !isToday(d),
    ),
    delegationsDue: (delegations as Record<string, unknown>[]).map((r) =>
      toAppRow("delegations", r),
    ),
    followUpsDue: (followUps as Record<string, unknown>[]).map((r) =>
      toAppRow("follow_ups", r),
    ),
    activeRisks: (risks as Record<string, unknown>[]).map((r) =>
      toAppRow("risks", r),
    ),
    meetingsNext7Days: (meetings as Record<string, unknown>[]).map((r) =>
      toAppRow("meetings", r),
    ),
  };
}

async function handleAgenda(
  sb: SbClient,
  filters: Record<string, unknown>,
): Promise<unknown> {
  const from = typeof filters.from === "string" && isValidDate(filters.from)
    ? filters.from
    : todayUtc();
  if (typeof filters.from === "string" && !isValidDate(filters.from)) {
    throw badRequest("Filtro 'from' deve ser uma data válida (YYYY-MM-DD).");
  }
  const to = typeof filters.to === "string"
    ? assertDate(filters.to, "to")
    : addDays(from, 13);
  if (to < from) throw badRequest("Filtro 'to' não pode ser anterior a 'from'.");

  const { data: meetings, error: e1 } = await sb
    .from("meetings")
    .select("*, pendencies(*)")
    .gte("date", from)
    .lte("date", to)
    .order("date", { ascending: true });
  if (e1) throw new ApiError(500, "internal", e1.message);

  const { data: demands, error: e2 } = await sb
    .from("demands")
    .select("*")
    .neq("status", "concluida")
    .neq("status", "cancelada")
    .gte("due_date", from)
    .lte("due_date", to)
    .order("due_date", { ascending: true });
  if (e2) throw new ApiError(500, "internal", e2.message);

  const { data: followUps, error: e3 } = await sb
    .from("follow_ups")
    .select("*")
    .neq("status", "concluida")
    .gte("follow_up_date", from)
    .lte("follow_up_date", to)
    .order("follow_up_date", { ascending: true });
  if (e3) throw new ApiError(500, "internal", e3.message);

  return {
    from,
    to,
    meetings: (meetings as Record<string, unknown>[]).map((r) =>
      toAppRow("meetings", r),
    ),
    demandsDue: (demands as Record<string, unknown>[]).map((r) =>
      toAppRow("demands", r),
    ),
    followUpsDue: (followUps as Record<string, unknown>[]).map((r) =>
      toAppRow("follow_ups", r),
    ),
  };
}

async function handleResumoSemana(
  sb: SbClient,
  filters: Record<string, unknown>,
): Promise<unknown> {
  const ref = referenceDate(filters);
  const from = typeof filters.from === "string"
    ? assertDate(filters.from, "from")
    : mondayOfWeek(ref);
  const to = typeof filters.to === "string"
    ? assertDate(filters.to, "to")
    : addDays(from, 6);
  if (to < from) throw badRequest("Filtro 'to' não pode ser anterior a 'from'.");

  const { data: demands, error: e1 } = await sb
    .from("demands")
    .select("status, priority, due_date");
  if (e1) throw new ApiError(500, "internal", e1.message);
  const { data: delegations, error: e2 } = await sb
    .from("delegations")
    .select("status, due_date");
  if (e2) throw new ApiError(500, "internal", e2.message);
  const { data: risks, error: e3 } = await sb
    .from("risks")
    .select("status, level");
  if (e3) throw new ApiError(500, "internal", e3.message);
  const { data: meetings, error: e4 } = await sb
    .from("meetings")
    .select("id, date")
    .gte("date", from)
    .lte("date", to);
  if (e4) throw new ApiError(500, "internal", e4.message);
  const { data: followUps, error: e5 } = await sb
    .from("follow_ups")
    .select("status, follow_up_date");
  if (e5) throw new ApiError(500, "internal", e5.message);

  const countBy = (
    rows: Record<string, unknown>[],
    key: string,
  ): Record<string, number> => {
    const out: Record<string, number> = {};
    for (const r of rows) {
      const k = String(r[key] ?? "indefinido");
      out[k] = (out[k] ?? 0) + 1;
    }
    return out;
  };

  const demandRows = demands as Record<string, unknown>[];
  const openDemands = demandRows.filter(
    (d) => d.status !== "concluida" && d.status !== "cancelada",
  );

  return {
    from,
    to,
    demands: {
      total: demandRows.length,
      byStatus: countBy(demandRows, "status"),
      byPriority: countBy(demandRows, "priority"),
      overdue: openDemands.filter(
        (d) => typeof d.due_date === "string" && d.due_date < ref,
      ).length,
      dueThisWeek: openDemands.filter(
        (d) =>
          typeof d.due_date === "string" &&
          d.due_date >= from &&
          d.due_date <= to,
      ).length,
    },
    delegations: {
      total: (delegations as Record<string, unknown>[]).length,
      byStatus: countBy(delegations as Record<string, unknown>[], "status"),
    },
    risks: {
      active: (risks as Record<string, unknown>[]).filter(
        (r) => r.status === "ativo",
      ).length,
      activeByLevel: countBy(
        (risks as Record<string, unknown>[]).filter((r) => r.status === "ativo"),
        "level",
      ),
    },
    meetingsThisWeek: (meetings as Record<string, unknown>[]).length,
    followUpsPending: (followUps as Record<string, unknown>[]).filter(
      (f) => f.status !== "concluida",
    ).length,
  };
}

// ---------------------------------------------------------------------------
// Servidor
// ---------------------------------------------------------------------------

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-alef-key" } });
  }
  if (req.method !== "POST") {
    return fail(new ApiError(405, "bad_request", "Use POST com corpo JSON."));
  }

  // Cliente service_role: criado aqui, no servidor, a partir de variáveis
  // de ambiente. A chave NUNCA aparece no código nem na resposta.
  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!supabaseUrl || !serviceRoleKey) {
    return fail(
      new ApiError(
        500,
        "internal",
        "Função sem configuração de servidor (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY).",
      ),
    );
  }
  const sb = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // --- Autenticação por X-Alef-Key (segredo ALEF_KEY em Supabase Secrets) ---
  const expectedKey = Deno.env.get("ALEF_KEY") ?? "";
  const providedKey = req.headers.get("x-alef-key") ?? "";
  if (!expectedKey || !providedKey || !timingSafeEqual(providedKey, expectedKey)) {
    // Tentativa negada também vai para a auditoria (best-effort).
    let rawBody: unknown = null;
    try {
      rawBody = await req.clone().json();
    } catch {
      rawBody = null;
    }
    await audit(sb, {
      action: "auth_negada",
      entity: null,
      recordId: null,
      payload: rawBody,
      result: { ok: false, status: 401 },
    });
    return fail(
      new ApiError(401, "unauthorized", "X-Alef-Key ausente ou inválido."),
    );
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return fail(badRequest("Corpo da requisição deve ser JSON válido."));
  }

  const action = body.action;
  const entityRaw = body.entity;
  const data = (body.data ?? {}) as Record<string, unknown>;
  const filters = (body.filters ?? {}) as Record<string, unknown>;

  if (typeof action !== "string" || !(ACTIONS as readonly string[]).includes(action)) {
    return fail(
      badRequest(
        `Ação inválida: '${String(action)}'. Ações permitidas: ${ACTIONS.join(", ")}.`,
      ),
    );
  }
  const typedAction = action as Action;

  // Ações de resumo não exigem entidade.
  const needsEntity = !["resumo_dia", "agenda", "resumo_semana"].includes(typedAction);
  let entity: Entity | null = null;
  if (needsEntity) {
    if (typeof entityRaw !== "string" || !(ENTITIES as readonly string[]).includes(entityRaw)) {
      return fail(
        badRequest(
          `Entidade inválida: '${String(entityRaw)}'. Entidades permitidas: ${ENTITIES.join(", ")}.`,
        ),
      );
    }
    entity = entityRaw as Entity;
  } else if (typeof entityRaw === "string" && entityRaw !== "") {
    if (!(ENTITIES as readonly string[]).includes(entityRaw)) {
      return fail(
        badRequest(
          `Entidade inválida: '${entityRaw}'. Entidades permitidas: ${ENTITIES.join(", ")}.`,
        ),
      );
    }
    entity = entityRaw as Entity;
  }

  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    return fail(badRequest("Campo 'data' deve ser um objeto."));
  }
  if (typeof filters !== "object" || filters === null || Array.isArray(filters)) {
    return fail(badRequest("Campo 'filters' deve ser um objeto."));
  }

  try {
    // `excluir` existe apenas como previsão e vem desabilitada por padrão.
    if (typedAction === "excluir") {
      await audit(sb, {
        action: "excluir_negada",
        entity,
        recordId: typeof body.id === "string" ? body.id : null,
        payload: { id: body.id ?? null },
        result: { ok: false, status: 403, reason: "acao_desabilitada" },
      });
      return fail(
        new ApiError(
          403,
          "forbidden",
          "A ação 'excluir' está desabilitada por padrão. Exclusão só com confirmação explícita do Julio em conversa.",
        ),
      );
    }

    let resultData: unknown;
    let recordId: string | null = null;

    switch (typedAction) {
      case "listar": {
        resultData = await handleListar(sb, entity!, filters);
        break;
      }
      case "criar": {
        const created = await handleCriar(sb, entity!, data);
        resultData = created.row;
        recordId = created.recordId;
        break;
      }
      case "atualizar": {
        const id = assertUuid(body.id, "id");
        const updated = await handleAtualizar(sb, entity!, id, data);
        resultData = updated.row;
        recordId = updated.recordId;
        break;
      }
      case "concluir":
      case "reabrir": {
        const id = assertUuid(body.id, "id");
        const changed = await handleMudarStatus(sb, entity!, id, typedAction);
        resultData = changed.row;
        recordId = changed.recordId;
        break;
      }
      case "resumo_dia": {
        resultData = await handleResumoDia(sb, filters);
        break;
      }
      case "agenda": {
        resultData = await handleAgenda(sb, filters);
        break;
      }
      case "resumo_semana": {
        resultData = await handleResumoSemana(sb, filters);
        break;
      }
      default:
        throw badRequest(`Ação '${typedAction}' não implementada.`);
    }

    await audit(sb, {
      action: typedAction,
      entity,
      recordId,
      payload: { id: body.id ?? null, data, filters },
      result: { ok: true, status: 200 },
    });
    return ok(typedAction, entity, resultData);
  } catch (err) {
    if (err instanceof ApiError) {
      // Tentativas negadas por validação também ficam na auditoria.
      await audit(sb, {
        action: `${typedAction}_negada`,
        entity,
        recordId: typeof body.id === "string" ? body.id : null,
        payload: { id: body.id ?? null, data, filters },
        result: { ok: false, status: err.status, code: err.code, message: err.message },
      });
      return fail(err);
    }
    console.error("alef-assistant: erro inesperado", err);
    return fail(new ApiError(500, "internal", "Erro interno da função."));
  }
});
