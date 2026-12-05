-- P2 — alef-assistant: tabela de auditoria das operações do Alef.
--
-- Cada operação bem-sucedida da Edge Function `alef-assistant` (e cada
-- tentativa negada: autenticação inválida, ação/entidade inválida, exclusão
-- desabilitada) é registrada aqui. A função grava com service_role, que
-- ignora RLS; por isso a tabela nasce com RLS LIGADO e SEM nenhuma política
-- pública — ninguém lê ou escreve nela pelo cliente anon/autenticado.
-- (Se no futuro o Julio quiser consultar o log pelo app, criar política
-- restrita a admin/coordenador, nunca pública.)
--
-- Pré-requisito: aplicar o P0 (PR #1) antes desta migration em produção.
-- Ordem de aplicação: P0 primeiro, depois esta migration, depois o deploy
-- da função. A tabela não existia antes; `if not exists` protege replays.

create table if not exists public.alef_audit_log (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  action text not null,
  entity text,
  record_id uuid,
  actor text not null default 'alef',
  payload jsonb,
  result jsonb
);

alter table public.alef_audit_log enable row level security;

-- Sem políticas: sem acesso público de leitura ou escrita.
-- (A Edge Function acessa via service_role, que ignora RLS.)

create index if not exists alef_audit_log_created_at_idx
  on public.alef_audit_log (created_at desc);

create index if not exists alef_audit_log_entity_record_idx
  on public.alef_audit_log (entity, record_id);
