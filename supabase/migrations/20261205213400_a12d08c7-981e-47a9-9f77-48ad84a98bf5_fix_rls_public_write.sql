-- P0 — Segurança: fecha escrita/leitura pública (RLS) e o bucket "materiais".
--
-- Contexto (estado final das migrations anteriores):
--  * 20260525125127 criou políticas "public write <tabela>"
--    (FOR ALL TO public USING (true) WITH CHECK (true)) nas 7 tabelas
--    operacionais e removeu as políticas "admins write".
--  * A migration inicial (20260524203829) criou "public read <tabela>"
--    (SELECT USING (true)) nas mesmas tabelas.
--  * 20260524211745 revogou EXECUTE de public.has_role de authenticated,
--    o que tornaria ineficazes as políticas de escrita por papel.
--  * 20260526121231 deixou o bucket "materiais" público (public = true)
--    com políticas de Storage TO public.
--
-- Esta migration NÃO é aplicada automaticamente por este PR: ela precisa ser
-- aplicada no banco pelo painel do Supabase / Lovable (ver checklist do PR).
-- Não altera dados, apenas políticas de acesso.

-- 1) Restaura a permissão de execução de has_role para usuários autenticados.
--    A função é SECURITY DEFINER; sem este GRANT as políticas de escrita
--    por papel abaixo falhariam (permission denied) para authenticated.
REVOKE EXECUTE ON FUNCTION public.has_role(UUID, public.app_role) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_role(UUID, public.app_role) TO authenticated;

-- 2) Tabelas operacionais: remove políticas públicas e restaura o modelo
--    original — leitura só para authenticated; escrita só para
--    admin/coordenador (workstreams: só admin).
--    Tabelas: demands, delegations, risks, meetings, pendencies,
--    follow_ups, workstreams.

-- demands
DROP POLICY IF EXISTS "public write demands" ON public.demands;
DROP POLICY IF EXISTS "public read demands" ON public.demands;
DROP POLICY IF EXISTS "temp anon write demands" ON public.demands;
DROP POLICY IF EXISTS "authenticated read demands" ON public.demands;
DROP POLICY IF EXISTS "admins write demands" ON public.demands;
CREATE POLICY "authenticated read demands" ON public.demands
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "admins write demands" ON public.demands FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'coordenador'))
  WITH CHECK (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'coordenador'));

-- delegations
DROP POLICY IF EXISTS "public write delegations" ON public.delegations;
DROP POLICY IF EXISTS "public read delegations" ON public.delegations;
DROP POLICY IF EXISTS "temp anon write delegations" ON public.delegations;
DROP POLICY IF EXISTS "authenticated read delegations" ON public.delegations;
DROP POLICY IF EXISTS "admins write delegations" ON public.delegations;
CREATE POLICY "authenticated read delegations" ON public.delegations
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "admins write delegations" ON public.delegations FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'coordenador'))
  WITH CHECK (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'coordenador'));

-- risks
DROP POLICY IF EXISTS "public write risks" ON public.risks;
DROP POLICY IF EXISTS "public read risks" ON public.risks;
DROP POLICY IF EXISTS "temp anon write risks" ON public.risks;
DROP POLICY IF EXISTS "authenticated read risks" ON public.risks;
DROP POLICY IF EXISTS "admins write risks" ON public.risks;
CREATE POLICY "authenticated read risks" ON public.risks
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "admins write risks" ON public.risks FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'coordenador'))
  WITH CHECK (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'coordenador'));

-- meetings
DROP POLICY IF EXISTS "public write meetings" ON public.meetings;
DROP POLICY IF EXISTS "public read meetings" ON public.meetings;
DROP POLICY IF EXISTS "temp anon write meetings" ON public.meetings;
DROP POLICY IF EXISTS "authenticated read meetings" ON public.meetings;
DROP POLICY IF EXISTS "admins write meetings" ON public.meetings;
CREATE POLICY "authenticated read meetings" ON public.meetings
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "admins write meetings" ON public.meetings FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'coordenador'))
  WITH CHECK (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'coordenador'));

-- pendencies
DROP POLICY IF EXISTS "public write pendencies" ON public.pendencies;
DROP POLICY IF EXISTS "public read pendencies" ON public.pendencies;
DROP POLICY IF EXISTS "temp anon write pendencies" ON public.pendencies;
DROP POLICY IF EXISTS "authenticated read pendencies" ON public.pendencies;
DROP POLICY IF EXISTS "admins write pendencies" ON public.pendencies;
CREATE POLICY "authenticated read pendencies" ON public.pendencies
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "admins write pendencies" ON public.pendencies FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'coordenador'))
  WITH CHECK (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'coordenador'));

-- follow_ups
DROP POLICY IF EXISTS "public write follow_ups" ON public.follow_ups;
DROP POLICY IF EXISTS "public read follow_ups" ON public.follow_ups;
DROP POLICY IF EXISTS "temp anon write follow_ups" ON public.follow_ups;
DROP POLICY IF EXISTS "authenticated read follow_ups" ON public.follow_ups;
DROP POLICY IF EXISTS "admins write follow_ups" ON public.follow_ups;
CREATE POLICY "authenticated read follow_ups" ON public.follow_ups
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "admins write follow_ups" ON public.follow_ups FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'coordenador'))
  WITH CHECK (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'coordenador'));

-- workstreams (escrita: só admin, como na migration inicial)
DROP POLICY IF EXISTS "public write workstreams" ON public.workstreams;
DROP POLICY IF EXISTS "public read workstreams" ON public.workstreams;
DROP POLICY IF EXISTS "authenticated read workstreams" ON public.workstreams;
DROP POLICY IF EXISTS "admins write workstreams" ON public.workstreams;
CREATE POLICY "authenticated read workstreams" ON public.workstreams
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "admins write workstreams" ON public.workstreams FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- 3) Bucket "materiais": deixa de ser público; leitura/escrita só authenticated.
UPDATE storage.buckets SET public = false WHERE id = 'materiais';

DROP POLICY IF EXISTS "materiais public read" ON storage.objects;
DROP POLICY IF EXISTS "materiais public insert" ON storage.objects;
DROP POLICY IF EXISTS "materiais public update" ON storage.objects;
DROP POLICY IF EXISTS "materiais public delete" ON storage.objects;
DROP POLICY IF EXISTS "materiais authenticated read" ON storage.objects;
DROP POLICY IF EXISTS "materiais authenticated insert" ON storage.objects;
DROP POLICY IF EXISTS "materiais authenticated update" ON storage.objects;
DROP POLICY IF EXISTS "materiais authenticated delete" ON storage.objects;

CREATE POLICY "materiais authenticated read" ON storage.objects
  FOR SELECT TO authenticated USING (bucket_id = 'materiais');
CREATE POLICY "materiais authenticated insert" ON storage.objects
  FOR INSERT TO authenticated WITH CHECK (bucket_id = 'materiais');
CREATE POLICY "materiais authenticated update" ON storage.objects
  FOR UPDATE TO authenticated USING (bucket_id = 'materiais') WITH CHECK (bucket_id = 'materiais');
CREATE POLICY "materiais authenticated delete" ON storage.objects
  FOR DELETE TO authenticated USING (bucket_id = 'materiais');
