-- Prova em tela cheia (M08): avaliação individual no formato de certificação.
-- Roda no mesmo projeto Supabase do quiz ao vivo (exemplos/quiz-supabase/quiz.sql),
-- do qual usa só a função quiz_chave_ok, a chave do professor. É idempotente e só
-- cria objetos com prefixo prova_.
--
-- Modelo:
--   prova_sessoes        uma aplicação da prova: duração, estado e horário de término
--   prova_questoes       enunciado e alternativas, sem o gabarito
--   prova_gabarito       alternativa certa, pontos e rubrica de cada questão
--   prova_participantes  quem entrou, com a situação (ativo, bloqueado, entregue)
--   prova_respostas      uma resposta por participante por questão
--   prova_ocorrencias    saída da tela cheia, perda de foco, aba oculta, liberação
--   prova_notas          pontos que o professor dá às discursivas
--
-- Segurança: RLS em tudo e NENHUMA política. A chave anon não lê nem escreve em
-- tabela nenhuma: o aluno fala com o banco pelas funções prova_*, com o id que
-- recebeu ao entrar, e o professor pelas funções prova_admin_*, com a chave. As
-- questões só saem do banco com a sessão aberta, e o gabarito só sai com a chave.
-- Questões e gabarito são carregados direto no banco e nunca entram no repositório.

create table if not exists prova_sessoes (
  sessao text primary key,
  titulo text not null,
  duracao_min int not null check (duracao_min between 1 and 300),
  estado text not null default 'espera' check (estado in ('espera', 'aberta', 'encerrada')),
  iniciada_em timestamptz,
  termina_em timestamptz,
  encerrada_em timestamptz
);

create table if not exists prova_questoes (
  sessao text not null references prova_sessoes (sessao) on delete cascade,
  ordem int not null,
  tipo text not null check (tipo in ('objetiva', 'discursiva')),
  conteudo jsonb not null,
  primary key (sessao, ordem)
);

create table if not exists prova_gabarito (
  sessao text not null,
  ordem int not null,
  correta int,
  pontos numeric not null,
  rubrica text,
  primary key (sessao, ordem),
  foreign key (sessao, ordem) references prova_questoes (sessao, ordem) on delete cascade
);

create table if not exists prova_participantes (
  id uuid primary key default gen_random_uuid(),
  sessao text not null references prova_sessoes (sessao) on delete cascade,
  nome text not null check (char_length(nome) between 3 and 80),
  estado text not null default 'ativo' check (estado in ('ativo', 'bloqueado', 'entregue')),
  bloqueios int not null default 0,
  tela_cheia boolean not null default false,
  em_foco boolean not null default false,
  entrou_em timestamptz not null default now(),
  visto_em timestamptz not null default now(),
  comecou_em timestamptz,
  entregue_em timestamptz
);
create index if not exists prova_participantes_sessao on prova_participantes (sessao);

create table if not exists prova_respostas (
  participante uuid not null references prova_participantes (id) on delete cascade,
  ordem int not null,
  opcao int,
  texto text check (char_length(texto) <= 6000),
  atualizado_em timestamptz not null default now(),
  primary key (participante, ordem)
);

create table if not exists prova_ocorrencias (
  id bigint generated always as identity primary key,
  participante uuid not null references prova_participantes (id) on delete cascade,
  tipo text not null check (char_length(tipo) between 1 and 40),
  em timestamptz not null default now()
);
create index if not exists prova_ocorrencias_participante on prova_ocorrencias (participante);

create table if not exists prova_notas (
  participante uuid not null references prova_participantes (id) on delete cascade,
  ordem int not null,
  pontos numeric not null check (pontos >= 0),
  comentario text,
  primary key (participante, ordem)
);

alter table prova_sessoes enable row level security;
alter table prova_questoes enable row level security;
alter table prova_gabarito enable row level security;
alter table prova_participantes enable row level security;
alter table prova_respostas enable row level security;
alter table prova_ocorrencias enable row level security;
alter table prova_notas enable row level security;

-- Tolerância, em segundos, para a última gravação depois do horário de término.
create or replace function prova_folga() returns interval language sql immutable as $$
  select interval '20 seconds';
$$;

-- Aluno: entrar na sessão com o nome completo. Devolve o id, que é o segredo do
-- participante. Sessão encerrada não aceita entrada.
create or replace function prova_entrar(p_sessao text, p_nome text)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare s prova_sessoes; novo uuid;
begin
  select * into s from prova_sessoes where sessao = p_sessao;
  if s.sessao is null then raise exception 'sessão não encontrada'; end if;
  if s.estado = 'encerrada' then raise exception 'prova encerrada'; end if;
  if char_length(trim(coalesce(p_nome, ''))) < 3 then raise exception 'informe o nome completo'; end if;
  insert into prova_participantes (sessao, nome)
  values (p_sessao, left(trim(p_nome), 80))
  returning id into novo;
  return novo;
end $$;

-- Aluno: batimento. Registra a presença, a tela cheia e o foco, e devolve o
-- estado da sessão, o relógio do servidor e a situação do participante.
create or replace function prova_estado(p_participante uuid, p_tela_cheia boolean, p_em_foco boolean)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare p prova_participantes; s prova_sessoes;
begin
  update prova_participantes
     set visto_em = now(), tela_cheia = coalesce(p_tela_cheia, false), em_foco = coalesce(p_em_foco, false)
   where id = p_participante
  returning * into p;
  if p.id is null then raise exception 'participante não encontrado'; end if;
  select * into s from prova_sessoes where sessao = p.sessao;
  return jsonb_build_object(
    'sessao', s.estado, 'titulo', s.titulo, 'duracao_min', s.duracao_min,
    'agora', now(), 'termina_em', s.termina_em,
    'situacao', p.estado, 'nome', p.nome, 'bloqueios', p.bloqueios,
    'comecou', p.comecou_em is not null,
    'questoes', (select count(*) from prova_questoes q where q.sessao = p.sessao),
    'respondidas', (select count(*) from prova_respostas r where r.participante = p.id
                     and (r.opcao is not null or char_length(trim(coalesce(r.texto, ''))) > 0)));
end $$;

-- Aluno: as questões, sem gabarito, e as respostas já gravadas. Só com a sessão
-- aberta e o participante ativo. A primeira chamada marca o início da prova dele.
create or replace function prova_questoes_do_aluno(p_participante uuid)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare p prova_participantes; s prova_sessoes;
begin
  select * into p from prova_participantes where id = p_participante;
  if p.id is null then raise exception 'participante não encontrado'; end if;
  select * into s from prova_sessoes where sessao = p.sessao;
  if s.estado <> 'aberta' then raise exception 'prova fechada'; end if;
  if p.estado <> 'ativo' then raise exception 'participante %', p.estado; end if;
  update prova_participantes set comecou_em = coalesce(comecou_em, now()) where id = p.id;
  return jsonb_build_object(
    'questoes', (select coalesce(jsonb_agg(jsonb_build_object(
                    'ordem', q.ordem, 'tipo', q.tipo, 'conteudo', q.conteudo,
                    'pontos', g.pontos) order by q.ordem), '[]'::jsonb)
                   from prova_questoes q
                   left join prova_gabarito g on g.sessao = q.sessao and g.ordem = q.ordem
                  where q.sessao = p.sessao),
    'respostas', (select coalesce(jsonb_agg(jsonb_build_object(
                    'ordem', r.ordem, 'opcao', r.opcao, 'texto', r.texto)), '[]'::jsonb)
                    from prova_respostas r where r.participante = p.id));
end $$;

-- Aluno: gravar a resposta de uma questão. Recusa fora do horário, com a sessão
-- fechada ou com o participante bloqueado ou já entregue.
create or replace function prova_responder(p_participante uuid, p_ordem int, p_opcao int, p_texto text)
returns timestamptz language plpgsql security definer set search_path = public, extensions as $$
declare p prova_participantes; s prova_sessoes; q prova_questoes; v_quando timestamptz := now();
begin
  select * into p from prova_participantes where id = p_participante;
  if p.id is null then raise exception 'participante não encontrado'; end if;
  select * into s from prova_sessoes where sessao = p.sessao;
  if s.estado <> 'aberta' or v_quando > s.termina_em + prova_folga() then raise exception 'prova fechada'; end if;
  if p.estado <> 'ativo' then raise exception 'participante %', p.estado; end if;
  select * into q from prova_questoes where sessao = p.sessao and ordem = p_ordem;
  if q.ordem is null then raise exception 'questão inexistente'; end if;
  if q.tipo = 'objetiva' then
    if p_opcao is not null and (p_opcao < 0 or p_opcao >= jsonb_array_length(q.conteudo -> 'alternativas')) then
      raise exception 'alternativa inválida';
    end if;
    insert into prova_respostas (participante, ordem, opcao, atualizado_em)
    values (p.id, p_ordem, p_opcao, v_quando)
    on conflict (participante, ordem) do update set opcao = excluded.opcao, atualizado_em = v_quando;
  else
    insert into prova_respostas (participante, ordem, texto, atualizado_em)
    values (p.id, p_ordem, left(coalesce(p_texto, ''), 6000), v_quando)
    on conflict (participante, ordem) do update set texto = excluded.texto, atualizado_em = v_quando;
  end if;
  return v_quando;
end $$;

-- Aluno: registrar uma ocorrência. Com a sessão aberta e a prova dele já
-- começada, o participante ativo passa a bloqueado e só o professor libera.
create or replace function prova_ocorrencia(p_participante uuid, p_tipo text)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare p prova_participantes; s prova_sessoes;
begin
  select * into p from prova_participantes where id = p_participante;
  if p.id is null then raise exception 'participante não encontrado'; end if;
  select * into s from prova_sessoes where sessao = p.sessao;
  if s.estado <> 'aberta' or p.estado = 'entregue' or p.comecou_em is null then return p.estado; end if;
  insert into prova_ocorrencias (participante, tipo) values (p.id, left(p_tipo, 40));
  if p.estado = 'ativo' then
    update prova_participantes set estado = 'bloqueado', bloqueios = bloqueios + 1 where id = p.id;
  end if;
  return 'bloqueado';
end $$;

-- Aluno: entregar a prova. Depois disso nenhuma resposta é aceita.
create or replace function prova_entregar(p_participante uuid)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  update prova_participantes set estado = 'entregue', entregue_em = coalesce(entregue_em, now())
   where id = p_participante and comecou_em is not null;
end $$;

-- Professor: iniciar a prova. O horário de término sai do relógio do servidor.
create or replace function prova_admin_iniciar(p_chave text, p_sessao text)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if not quiz_chave_ok(p_chave) then raise exception 'chave do professor inválida'; end if;
  update prova_sessoes
     set estado = 'aberta', iniciada_em = now(), termina_em = now() + make_interval(mins => duracao_min),
         encerrada_em = null
   where sessao = p_sessao and estado = 'espera';
  if not found then raise exception 'a sessão não está em espera'; end if;
end $$;

-- Professor: somar minutos ao horário de término (negativo reduz).
create or replace function prova_admin_tempo(p_chave text, p_sessao text, p_minutos int)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if not quiz_chave_ok(p_chave) then raise exception 'chave do professor inválida'; end if;
  update prova_sessoes set termina_em = termina_em + make_interval(mins => p_minutos)
   where sessao = p_sessao and estado = 'aberta';
end $$;

-- Professor: encerrar a prova. Quem começou e não entregou fica como entregue.
create or replace function prova_admin_encerrar(p_chave text, p_sessao text)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if not quiz_chave_ok(p_chave) then raise exception 'chave do professor inválida'; end if;
  update prova_sessoes set estado = 'encerrada', encerrada_em = now()
   where sessao = p_sessao and estado = 'aberta';
  update prova_participantes set estado = 'entregue', entregue_em = coalesce(entregue_em, now())
   where sessao = p_sessao and comecou_em is not null and estado <> 'entregue';
end $$;

-- Professor: liberar um participante bloqueado, ou reabrir a prova de quem
-- entregou por engano, enquanto a sessão está aberta.
create or replace function prova_admin_liberar(p_chave text, p_participante uuid)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if not quiz_chave_ok(p_chave) then raise exception 'chave do professor inválida'; end if;
  update prova_participantes set estado = 'ativo', entregue_em = null where id = p_participante;
  if found then
    insert into prova_ocorrencias (participante, tipo) values (p_participante, 'liberado');
  end if;
end $$;

-- Professor: painel da sala, uma linha por participante.
create or replace function prova_admin_painel(p_chave text, p_sessao text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare s prova_sessoes;
begin
  if not quiz_chave_ok(p_chave) then raise exception 'chave do professor inválida'; end if;
  select * into s from prova_sessoes where sessao = p_sessao;
  if s.sessao is null then raise exception 'sessão não encontrada'; end if;
  return jsonb_build_object(
    'sessao', jsonb_build_object('estado', s.estado, 'titulo', s.titulo, 'duracao_min', s.duracao_min,
                                 'iniciada_em', s.iniciada_em, 'termina_em', s.termina_em, 'agora', now(),
                                 'questoes', (select count(*) from prova_questoes q where q.sessao = s.sessao)),
    'participantes', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id, 'nome', p.nome, 'situacao', p.estado, 'bloqueios', p.bloqueios,
        'tela_cheia', p.tela_cheia, 'em_foco', p.em_foco,
        'sem_sinal', extract(epoch from (now() - p.visto_em))::int,
        'comecou', p.comecou_em is not null, 'entregue_em', p.entregue_em,
        'respondidas', (select count(*) from prova_respostas r where r.participante = p.id
                         and (r.opcao is not null or char_length(trim(coalesce(r.texto, ''))) > 0)),
        'ocorrencias', (select coalesce(jsonb_agg(jsonb_build_object('tipo', o.tipo, 'em', o.em) order by o.em), '[]'::jsonb)
                          from prova_ocorrencias o where o.participante = p.id)
      ) order by p.nome), '[]'::jsonb)
      from prova_participantes p where p.sessao = s.sessao));
end $$;

-- Professor: respostas de todos, com o gabarito, a rubrica e as notas dadas.
create or replace function prova_admin_respostas(p_chave text, p_sessao text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
begin
  if not quiz_chave_ok(p_chave) then raise exception 'chave do professor inválida'; end if;
  return jsonb_build_object(
    'questoes', (select coalesce(jsonb_agg(jsonb_build_object(
        'ordem', q.ordem, 'tipo', q.tipo, 'conteudo', q.conteudo,
        'correta', g.correta, 'pontos', g.pontos, 'rubrica', g.rubrica) order by q.ordem), '[]'::jsonb)
      from prova_questoes q
      left join prova_gabarito g on g.sessao = q.sessao and g.ordem = q.ordem
      where q.sessao = p_sessao),
    'participantes', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id, 'nome', p.nome, 'situacao', p.estado, 'bloqueios', p.bloqueios,
        'comecou', p.comecou_em is not null,
        'respostas', (select coalesce(jsonb_agg(jsonb_build_object(
                        'ordem', r.ordem, 'opcao', r.opcao, 'texto', r.texto)), '[]'::jsonb)
                        from prova_respostas r where r.participante = p.id),
        'notas', (select coalesce(jsonb_agg(jsonb_build_object(
                    'ordem', n.ordem, 'pontos', n.pontos, 'comentario', n.comentario)), '[]'::jsonb)
                    from prova_notas n where n.participante = p.id)
      ) order by p.nome), '[]'::jsonb)
      from prova_participantes p where p.sessao = p_sessao));
end $$;

-- Professor: dar a nota de uma discursiva, limitada aos pontos da questão.
create or replace function prova_admin_nota(p_chave text, p_participante uuid, p_ordem int,
                                            p_pontos numeric, p_comentario text)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare v_max numeric;
begin
  if not quiz_chave_ok(p_chave) then raise exception 'chave do professor inválida'; end if;
  select g.pontos into v_max
    from prova_participantes p join prova_gabarito g on g.sessao = p.sessao and g.ordem = p_ordem
   where p.id = p_participante;
  if v_max is null then raise exception 'questão inexistente'; end if;
  if p_pontos < 0 or p_pontos > v_max then raise exception 'nota fora de 0 a %', v_max; end if;
  insert into prova_notas (participante, ordem, pontos, comentario)
  values (p_participante, p_ordem, p_pontos, p_comentario)
  on conflict (participante, ordem) do update set pontos = excluded.pontos, comentario = excluded.comentario;
end $$;

revoke execute on function prova_folga() from anon, authenticated, public;
grant execute on function prova_entrar(text, text) to anon, authenticated;
grant execute on function prova_estado(uuid, boolean, boolean) to anon, authenticated;
grant execute on function prova_questoes_do_aluno(uuid) to anon, authenticated;
grant execute on function prova_responder(uuid, int, int, text) to anon, authenticated;
grant execute on function prova_ocorrencia(uuid, text) to anon, authenticated;
grant execute on function prova_entregar(uuid) to anon, authenticated;
grant execute on function prova_admin_iniciar(text, text) to anon, authenticated;
grant execute on function prova_admin_tempo(text, text, int) to anon, authenticated;
grant execute on function prova_admin_encerrar(text, text) to anon, authenticated;
grant execute on function prova_admin_liberar(text, uuid) to anon, authenticated;
grant execute on function prova_admin_painel(text, text) to anon, authenticated;
grant execute on function prova_admin_respostas(text, text) to anon, authenticated;
grant execute on function prova_admin_nota(text, uuid, int, numeric, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Comprovante de respostas (01/12/2026).
--
-- Ao entregar, o banco congela um selo por participante:
--   respostas   linha canônica "1:C;2:-;...;17:<sha256 do texto>;18:-", com a letra
--               da alternativa na ordem original da prova e, nas discursivas, o
--               SHA-256 do texto em UTF-8 ("-" quando não há resposta)
--   sha256      SHA-256 dessa linha em UTF-8
--   assinatura  HMAC-SHA-256 de "sessao|nome|entregue_em em UTC|sha256", com um
--               segredo que só existe no banco, gerado nele e nunca lido por função
--               pública
--   codigo      os 20 primeiros dígitos da assinatura, para a verificação
--
-- O selo não é recalculado depois de emitido. A verificação refaz a conta sobre as
-- respostas gravadas agora e diz se ainda bate com o selo: qualquer resposta
-- alterada no banco depois da entrega aparece como divergência.

create table if not exists prova_segredo (
  id boolean primary key default true check (id),
  chave text not null
);

create table if not exists prova_comprovantes (
  participante uuid primary key references prova_participantes (id) on delete cascade,
  codigo text not null unique,
  respostas text not null,
  sha256 text not null,
  assinatura text not null,
  entregue_em timestamptz not null,
  emitido_em timestamptz not null default now()
);

alter table prova_segredo enable row level security;
alter table prova_comprovantes enable row level security;

insert into prova_segredo (id, chave) values (true, encode(gen_random_bytes(32), 'hex'))
on conflict (id) do nothing;

create or replace function prova_linha_respostas(p_participante uuid)
returns text language sql security definer set search_path = public, extensions as $$
  select coalesce(string_agg(q.ordem || ':' || case
           when q.tipo = 'objetiva' then coalesce(chr(65 + r.opcao), '-')
           when char_length(trim(coalesce(r.texto, ''))) > 0
             then encode(digest(convert_to(r.texto, 'UTF8'), 'sha256'), 'hex')
           else '-' end, ';' order by q.ordem), '')
    from prova_participantes p
    join prova_questoes q on q.sessao = p.sessao
    left join prova_respostas r on r.participante = p.id and r.ordem = q.ordem
   where p.id = p_participante;
$$;

create or replace function prova_assinar(p_sessao text, p_nome text, p_entregue_em timestamptz, p_sha256 text)
returns text language sql security definer set search_path = public, extensions as $$
  select encode(hmac(
           convert_to(p_sessao || '|' || p_nome || '|' ||
                      to_char(p_entregue_em at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') || '|' || p_sha256, 'UTF8'),
           convert_to((select chave from prova_segredo), 'UTF8'), 'sha256'), 'hex');
$$;

-- Interna: emite o selo do participante que entregou, uma vez por entrega.
create or replace function prova_selar(p_participante uuid)
returns prova_comprovantes language plpgsql security definer set search_path = public, extensions as $$
declare p prova_participantes; c prova_comprovantes; v_linha text; v_hash text; v_assinatura text;
begin
  select * into p from prova_participantes where id = p_participante;
  if p.id is null then raise exception 'participante não encontrado'; end if;
  if p.estado <> 'entregue' or p.entregue_em is null then raise exception 'prova não entregue'; end if;
  select * into c from prova_comprovantes where participante = p.id;
  if c.participante is not null and c.entregue_em = p.entregue_em then return c; end if;
  v_linha := prova_linha_respostas(p.id);
  v_hash := encode(digest(convert_to(v_linha, 'UTF8'), 'sha256'), 'hex');
  v_assinatura := prova_assinar(p.sessao, p.nome, p.entregue_em, v_hash);
  insert into prova_comprovantes (participante, codigo, respostas, sha256, assinatura, entregue_em)
  values (p.id, upper(left(v_assinatura, 20)), v_linha, v_hash, v_assinatura, p.entregue_em)
  on conflict (participante) do update
    set codigo = excluded.codigo, respostas = excluded.respostas, sha256 = excluded.sha256,
        assinatura = excluded.assinatura, entregue_em = excluded.entregue_em, emitido_em = now()
  returning * into c;
  return c;
end $$;

-- Aluno: entregar a prova e congelar o selo. Substitui a versão acima.
create or replace function prova_entregar(p_participante uuid)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  update prova_participantes set estado = 'entregue', entregue_em = coalesce(entregue_em, now())
   where id = p_participante and comecou_em is not null;
  if found then perform prova_selar(p_participante); end if;
end $$;

-- Professor: encerrar a prova e selar todos que entregaram. Substitui a versão acima.
create or replace function prova_admin_encerrar(p_chave text, p_sessao text)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if not quiz_chave_ok(p_chave) then raise exception 'chave do professor inválida'; end if;
  update prova_sessoes set estado = 'encerrada', encerrada_em = now()
   where sessao = p_sessao and estado = 'aberta';
  update prova_participantes set estado = 'entregue', entregue_em = coalesce(entregue_em, now())
   where sessao = p_sessao and comecou_em is not null and estado <> 'entregue';
  perform prova_selar(id) from prova_participantes
   where sessao = p_sessao and estado = 'entregue' and entregue_em is not null;
end $$;

-- Professor: liberar ou reabrir. Reabrir invalida o selo, e a nova entrega emite outro.
create or replace function prova_admin_liberar(p_chave text, p_participante uuid)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if not quiz_chave_ok(p_chave) then raise exception 'chave do professor inválida'; end if;
  update prova_participantes set estado = 'ativo', entregue_em = null where id = p_participante;
  if found then
    delete from prova_comprovantes where participante = p_participante;
    insert into prova_ocorrencias (participante, tipo) values (p_participante, 'liberado');
  end if;
end $$;

-- Aluno: o comprovante, depois de entregar. Traz as próprias respostas e o selo.
create or replace function prova_comprovante(p_participante uuid)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare p prova_participantes; s prova_sessoes; c prova_comprovantes;
begin
  c := prova_selar(p_participante);
  select * into p from prova_participantes where id = p_participante;
  select * into s from prova_sessoes where sessao = p.sessao;
  return jsonb_build_object(
    'titulo', s.titulo, 'nome', p.nome, 'entregue_em', c.entregue_em, 'bloqueios', p.bloqueios,
    'codigo', c.codigo, 'respostas', c.respostas, 'sha256', c.sha256, 'assinatura', c.assinatura,
    'itens', (select coalesce(jsonb_agg(jsonb_build_object(
                'ordem', q.ordem, 'tipo', q.tipo, 'titulo', q.conteudo ->> 'titulo',
                'alternativas', coalesce(jsonb_array_length(q.conteudo -> 'alternativas'), 0),
                'opcao', r.opcao, 'texto', r.texto) order by q.ordem), '[]'::jsonb)
                from prova_questoes q
                left join prova_respostas r on r.participante = p.id and r.ordem = q.ordem
               where q.sessao = p.sessao));
end $$;

-- Pública: verificar um comprovante pelo código. Refaz o SHA-256 sobre as respostas
-- gravadas agora e a assinatura sobre os dados do selo.
create or replace function prova_verificar(p_codigo text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare c prova_comprovantes; p prova_participantes; s prova_sessoes; v_hash text;
begin
  select * into c from prova_comprovantes
   where codigo = upper(regexp_replace(coalesce(p_codigo, ''), '[^0-9A-Fa-f]', '', 'g'));
  if c.participante is null then return jsonb_build_object('encontrado', false); end if;
  select * into p from prova_participantes where id = c.participante;
  select * into s from prova_sessoes where sessao = p.sessao;
  v_hash := encode(digest(convert_to(prova_linha_respostas(p.id), 'UTF8'), 'sha256'), 'hex');
  return jsonb_build_object(
    'encontrado', true, 'titulo', s.titulo, 'nome', p.nome, 'entregue_em', c.entregue_em,
    'codigo', c.codigo, 'sha256', c.sha256, 'assinatura', c.assinatura,
    'respostas_conferem', v_hash = c.sha256,
    'assinatura_confere', prova_assinar(p.sessao, p.nome, c.entregue_em, c.sha256) = c.assinatura);
end $$;

-- Professor: respostas de todos, agora com o selo de cada um. Substitui a versão acima.
create or replace function prova_admin_respostas(p_chave text, p_sessao text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
begin
  if not quiz_chave_ok(p_chave) then raise exception 'chave do professor inválida'; end if;
  return jsonb_build_object(
    'questoes', (select coalesce(jsonb_agg(jsonb_build_object(
        'ordem', q.ordem, 'tipo', q.tipo, 'conteudo', q.conteudo,
        'correta', g.correta, 'pontos', g.pontos, 'rubrica', g.rubrica) order by q.ordem), '[]'::jsonb)
      from prova_questoes q
      left join prova_gabarito g on g.sessao = q.sessao and g.ordem = q.ordem
      where q.sessao = p_sessao),
    'participantes', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id, 'nome', p.nome, 'situacao', p.estado, 'bloqueios', p.bloqueios,
        'comecou', p.comecou_em is not null,
        'codigo', c.codigo, 'sha256', c.sha256,
        'respostas', (select coalesce(jsonb_agg(jsonb_build_object(
                        'ordem', r.ordem, 'opcao', r.opcao, 'texto', r.texto)), '[]'::jsonb)
                        from prova_respostas r where r.participante = p.id),
        'notas', (select coalesce(jsonb_agg(jsonb_build_object(
                    'ordem', n.ordem, 'pontos', n.pontos, 'comentario', n.comentario)), '[]'::jsonb)
                    from prova_notas n where n.participante = p.id)
      ) order by p.nome), '[]'::jsonb)
      from prova_participantes p
      left join prova_comprovantes c on c.participante = p.id
      where p.sessao = p_sessao));
end $$;

revoke execute on function prova_linha_respostas(uuid) from anon, authenticated, public;
revoke execute on function prova_assinar(text, text, timestamptz, text) from anon, authenticated, public;
revoke execute on function prova_selar(uuid) from anon, authenticated, public;
grant execute on function prova_comprovante(uuid) to anon, authenticated;
grant execute on function prova_verificar(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Tela compartilhada (01/12/2026, ADR-022).
--
-- O navegador do aluno captura a tela inteira, com a autorização dele, e envia
-- uma miniatura a cada 10 segundos. O banco guarda só a última imagem de cada
-- participante, e apaga todas quando o painel consulta uma sessão encerrada.
--
-- A mesma linha carrega a sinalização do vídeo ao vivo (WebRTC): o professor
-- soma um ao pedido, o aluno grava a oferta, o professor grava a resposta. O
-- vídeo vai direto de um navegador ao outro e não passa pelo banco. Enquanto o
-- professor olha um aluno, detalhe_ate fica no futuro e o navegador desse
-- aluno envia imagens maiores, a cada 3 segundos.

create table if not exists prova_telas (
  participante uuid primary key references prova_participantes (id) on delete cascade,
  imagem text,
  enviada_em timestamptz,
  vista_em timestamptz not null default now(),
  pedido int not null default 0,
  oferta text,
  resposta text,
  detalhe_ate timestamptz
);

alter table prova_telas enable row level security;

-- Aluno: enviar a imagem atual da tela. Só enquanto a sessão não encerrou e
-- ele não entregou.
create or replace function prova_tela_enviar(p_participante uuid, p_imagem text)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare p prova_participantes; s prova_sessoes;
begin
  select * into p from prova_participantes where id = p_participante;
  if p.id is null then raise exception 'participante não encontrado'; end if;
  select * into s from prova_sessoes where sessao = p.sessao;
  if s.estado = 'encerrada' or p.estado = 'entregue' then raise exception 'captura fechada'; end if;
  if p_imagem is null or p_imagem not like 'data:image/jpeg;base64,%' or char_length(p_imagem) > 500000 then
    raise exception 'imagem inválida';
  end if;
  insert into prova_telas (participante, imagem, enviada_em, vista_em)
  values (p.id, p_imagem, now(), now())
  on conflict (participante) do update set imagem = excluded.imagem, enviada_em = now(), vista_em = now();
end $$;

-- Aluno: sinal de que a captura segue ligada, e troca da sinalização do vídeo
-- ao vivo. Devolve o número do pedido do professor, a resposta dele quando já
-- existe e se o professor está olhando esta tela agora.
create or replace function prova_tela_sinal(p_participante uuid, p_pedido int, p_oferta text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare p prova_participantes; s prova_sessoes; t prova_telas;
begin
  select * into p from prova_participantes where id = p_participante;
  if p.id is null then raise exception 'participante não encontrado'; end if;
  select * into s from prova_sessoes where sessao = p.sessao;
  if s.estado = 'encerrada' or p.estado = 'entregue' then raise exception 'captura fechada'; end if;
  insert into prova_telas (participante) values (p.id)
  on conflict (participante) do update set vista_em = now();
  if p_oferta is not null and char_length(p_oferta) <= 30000 then
    update prova_telas set oferta = p_oferta, resposta = null
     where participante = p.id and pedido = p_pedido;
  end if;
  select * into t from prova_telas where participante = p.id;
  return jsonb_build_object('pedido', t.pedido, 'resposta', t.resposta,
                            'detalhe', coalesce(t.detalhe_ate > now(), false));
end $$;

-- Professor: a última imagem de cada participante. A imagem só vem quando é
-- mais nova que p_desde. Sessão encerrada: as imagens são apagadas.
create or replace function prova_admin_telas(p_chave text, p_sessao text, p_desde timestamptz)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare s prova_sessoes;
begin
  if not quiz_chave_ok(p_chave) then raise exception 'chave do professor inválida'; end if;
  select * into s from prova_sessoes where sessao = p_sessao;
  if s.sessao is null then raise exception 'sessão não encontrada'; end if;
  if s.estado = 'encerrada' then
    delete from prova_telas where participante in (select id from prova_participantes where sessao = p_sessao);
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', t.participante,
      'enviada_em', t.enviada_em,
      'sem_tela', round(extract(epoch from now() - t.vista_em)),
      'imagem', case when t.enviada_em is not null and (p_desde is null or t.enviada_em > p_desde) then t.imagem end))
    from prova_telas t join prova_participantes p on p.id = t.participante
    where p.sessao = p_sessao), '[]'::jsonb);
end $$;

-- Professor: pedir o vídeo ao vivo de um participante. Devolve o número do pedido.
create or replace function prova_admin_tela_pedir(p_chave text, p_participante uuid)
returns int language plpgsql security definer set search_path = public, extensions as $$
declare n int;
begin
  if not quiz_chave_ok(p_chave) then raise exception 'chave do professor inválida'; end if;
  update prova_telas set pedido = pedido + 1, oferta = null, resposta = null,
                         detalhe_ate = now() + interval '15 seconds'
   where participante = p_participante returning pedido into n;
  if n is null then raise exception 'este aluno não está compartilhando a tela'; end if;
  return n;
end $$;

-- Professor: ler a oferta do aluno e gravar a resposta. Cada chamada mantém as
-- imagens maiores desse aluno por mais 15 segundos.
create or replace function prova_admin_tela_sinal(p_chave text, p_participante uuid, p_pedido int, p_resposta text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare t prova_telas;
begin
  if not quiz_chave_ok(p_chave) then raise exception 'chave do professor inválida'; end if;
  update prova_telas set detalhe_ate = now() + interval '15 seconds',
         resposta = case when p_resposta is not null and pedido = p_pedido and char_length(p_resposta) <= 30000
                         then p_resposta else resposta end
   where participante = p_participante returning * into t;
  return jsonb_build_object('pedido', t.pedido, 'oferta', t.oferta);
end $$;

grant execute on function prova_tela_enviar(uuid, text) to anon, authenticated;
grant execute on function prova_tela_sinal(uuid, int, text) to anon, authenticated;
grant execute on function prova_admin_telas(text, text, timestamptz) to anon, authenticated;
grant execute on function prova_admin_tela_pedir(text, uuid) to anon, authenticated;
grant execute on function prova_admin_tela_sinal(text, uuid, int, text) to anon, authenticated;
