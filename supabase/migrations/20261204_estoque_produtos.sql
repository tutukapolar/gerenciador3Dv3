-- Execute após 20261017_baixa_automatica_estoque.sql.
-- O estoque de produtos acabados é separado do estoque de materiais.
alter table public.produtos
  add column if not exists estoque_unidades integer not null default 0
  check (estoque_unidades >= 0);

alter table public.encomendas
  add column if not exists produto_id text;

create table if not exists public.produtos_movimentos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  produto_id text not null,
  tipo text not null check (tipo in ('producao', 'encomenda', 'baixa_manual')),
  quantidade integer not null check (quantidade > 0),
  motivo text not null,
  encomenda_id text,
  created_at timestamptz not null default now()
);

alter table public.produtos_movimentos enable row level security;
create policy "produtos_movimentos_owner_read"
  on public.produtos_movimentos for select to authenticated
  using (user_id = auth.uid());

create or replace function public._baixar_estoque_produto(
  p_user_id uuid,
  p_produto_id text,
  p_quantidade integer,
  p_tipo text,
  p_motivo text,
  p_encomenda_id text default null
) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_saldo integer;
begin
  if p_quantidade is null or p_quantidade < 1 or p_quantidade > 999 then
    raise exception 'Quantidade inválida';
  end if;
  if p_tipo not in ('encomenda', 'baixa_manual') then
    raise exception 'Tipo de movimentação inválido';
  end if;

  update public.produtos
     set estoque_unidades = estoque_unidades - p_quantidade
   where id::text = p_produto_id
     and user_id = p_user_id
     and estoque_unidades >= p_quantidade
  returning estoque_unidades into v_saldo;

  if not found then
    raise exception 'Produto inexistente ou estoque insuficiente';
  end if;

  insert into public.produtos_movimentos
    (user_id, produto_id, tipo, quantidade, motivo, encomenda_id)
  values
    (p_user_id, p_produto_id, p_tipo, p_quantidade,
     left(coalesce(nullif(trim(p_motivo), ''), 'Saída de estoque'), 120),
     p_encomenda_id);

  return v_saldo;
end;
$$;
revoke all on function public._baixar_estoque_produto(uuid,text,integer,text,text,text)
  from public, anon, authenticated;

create or replace function public.produzir_produto(
  p_produto_id text,
  p_quantidade integer
) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_saldo integer;
  v_referencia text := 'producao:' || gen_random_uuid()::text;
begin
  if auth.uid() is null then raise exception 'Login necessário'; end if;
  if p_quantidade is null or p_quantidade < 1 or p_quantidade > 999 then
    raise exception 'Quantidade inválida';
  end if;

  perform 1 from public.produtos
   where id::text = p_produto_id and user_id = auth.uid()
   for update;
  if not found then raise exception 'Produto não encontrado'; end if;

  -- O débito dos materiais e a entrada das unidades prontas ocorrem juntos.
  perform public._debitar_receita_produto(
    auth.uid(), p_produto_id, p_quantidade, v_referencia
  );

  update public.produtos
     set estoque_unidades = estoque_unidades + p_quantidade
   where id::text = p_produto_id and user_id = auth.uid()
  returning estoque_unidades into v_saldo;

  insert into public.produtos_movimentos
    (user_id, produto_id, tipo, quantidade, motivo)
  values
    (auth.uid(), p_produto_id, 'producao', p_quantidade, 'Produção de unidades');

  return v_saldo;
end;
$$;
revoke all on function public.produzir_produto(text,integer) from public, anon, authenticated;
grant execute on function public.produzir_produto(text,integer) to authenticated;

create or replace function public.retirar_estoque_produto(
  p_produto_id text,
  p_quantidade integer,
  p_motivo text
) returns integer
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Login necessário'; end if;
  if length(trim(coalesce(p_motivo, ''))) not between 3 and 120 then
    raise exception 'Informe um motivo entre 3 e 120 caracteres';
  end if;
  return public._baixar_estoque_produto(
    auth.uid(), p_produto_id, p_quantidade, 'baixa_manual',
    trim(p_motivo), null
  );
end;
$$;
revoke all on function public.retirar_estoque_produto(text,integer,text)
  from public, anon, authenticated;
grant execute on function public.retirar_estoque_produto(text,integer,text)
  to authenticated;

-- Encomenda manual vende unidades prontas; não consome a ficha novamente.
create or replace function public.criar_encomenda_com_estoque(
  p_produto_id text,
  p_cliente text,
  p_contato text,
  p_endereco text,
  p_quantidade integer,
  p_valor_total numeric,
  p_status text default 'Pendente',
  p_impressora_id text default null
) returns public.encomendas
language plpgsql security definer set search_path = public as $$
declare
  v_prod record;
  v_enc public.encomendas%rowtype;
begin
  if auth.uid() is null then raise exception 'Login necessário'; end if;
  if trim(coalesce(p_cliente,'')) = ''
     or p_quantidade not between 1 and 999
     or p_valor_total < 0 or p_valor_total is null then
    raise exception 'Dados inválidos';
  end if;

  select id, nome into v_prod
    from public.produtos
   where user_id = auth.uid() and id::text = p_produto_id;
  if not found then raise exception 'Selecione um produto cadastrado'; end if;

  insert into public.encomendas
    (user_id, produto_id, cliente, contato, endereco, produto_nome,
     quantidade, valor_total, status, impressora_id, data)
  values
    (auth.uid(), p_produto_id::uuid, p_cliente, p_contato, p_endereco, v_prod.nome,
     p_quantidade, p_valor_total, coalesce(p_status, 'Pendente'),
     nullif(p_impressora_id, '')::bigint, to_char(now(), 'DD/MM/YYYY'))
  returning * into v_enc;

  perform public._baixar_estoque_produto(
    auth.uid(), p_produto_id, p_quantidade, 'encomenda',
    'Encomenda ' || v_enc.id::text, v_enc.id::text
  );
  return v_enc;
end;
$$;
revoke all on function public.criar_encomenda_com_estoque(text,text,text,text,integer,numeric,text,text)
  from public;
grant execute on function public.criar_encomenda_com_estoque(text,text,text,text,integer,numeric,text,text)
  to authenticated;

-- Aceitar pedido da loja baixa os produtos acabados de forma atômica.
create or replace function public.aceitar_pedido_loja(p_pedido_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_pedido public.loja_pedidos%rowtype;
  v_item jsonb;
  v_nome text;
  v_qtd integer;
  v_enc_id text;
begin
  if auth.uid() is null then raise exception 'Login necessário'; end if;
  select * into v_pedido
    from public.loja_pedidos
   where id = p_pedido_id and user_id = auth.uid()
   for update;
  if not found then raise exception 'Pedido inexistente'; end if;
  if v_pedido.status <> 'novo' then raise exception 'Pedido já processado'; end if;

  select string_agg(value->>'nome', ', ')
    into v_nome from jsonb_array_elements(v_pedido.itens);
  select coalesce(sum((value->>'quantidade')::integer), 0)
    into v_qtd from jsonb_array_elements(v_pedido.itens);

  insert into public.encomendas
    (user_id, cliente, contato, endereco, produto_nome, quantidade,
     valor_total, status, data, loja_pedido_id)
  values
    (v_pedido.user_id, v_pedido.cliente_nome, v_pedido.cliente_whatsapp,
     coalesce(v_pedido.endereco_entrega, ''), v_nome, v_qtd,
     v_pedido.total, 'Pendente', to_char(now(), 'DD/MM/YYYY'), v_pedido.id)
  returning id::text into v_enc_id;

  for v_item in
    select value from jsonb_array_elements(v_pedido.itens)
     order by value->>'produto_id'
  loop
    perform public._baixar_estoque_produto(
      v_pedido.user_id,
      v_item->>'produto_id',
      (v_item->>'quantidade')::integer,
      'encomenda',
      'Pedido da loja ' || left(v_pedido.id::text, 8),
      v_enc_id
    );
  end loop;

  update public.loja_pedidos set status = 'aceito' where id = p_pedido_id;
end;
$$;
revoke all on function public.aceitar_pedido_loja(uuid) from public;
grant execute on function public.aceitar_pedido_loja(uuid) to authenticated;
