-- Correção para instalações que já executaram 20261204_estoque_produtos.sql.
-- Em algumas bases encomendas.produto_id é UUID, enquanto o RPC recebe texto.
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
