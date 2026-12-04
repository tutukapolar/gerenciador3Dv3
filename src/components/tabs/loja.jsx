import React, { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../context/AppContext';

const dinheiro = valor => Number(valor || 0).toLocaleString('pt-BR', {
  style: 'currency',
  currency: 'BRL'
});

const campo = 'w-full rounded-lg border border-slate-700 bg-slate-950 p-2.5 text-sm text-slate-100';

export default function LojaTab() {
  const {
    abaAtiva,
    session,
    supabase,
    produtos,
    encomendas,
    impressoras,
    novaEncomenda,
    setNovaEncomenda,
    adicionarEncomenda,
    atualizarStatusEncomenda,
    excluirEncomenda,
    configuracoes,
    setEncomendas,
    setFilamentos,
    setProdutos
  } = useApp();
  const [secao, setSecao] = useState('pedidos');
  const [buscaPedido, setBuscaPedido] = useState('');
  const [filtroPedido, setFiltroPedido] = useState('todos');
  const [loja, setLoja] = useState({ slug: '', nome: '', whatsapp: '', descricao: '' });
  const [notificacoes, setNotificacoes] = useState({});
  const [pedidos, setPedidos] = useState([]);
  const [publicados, setPublicados] = useState({});
  const [edicoesProduto, setEdicoesProduto] = useState({});
  const [erro, setErro] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const userId = session?.user?.id;

  const recarregar = useCallback(async () => {
    if (!userId) return;
    const [lojaResult, produtosResult, pedidosResult, encomendasResult] = await Promise.all([
      supabase.from('lojas_3d').select('*').eq('user_id', userId).maybeSingle(),
      supabase.from('loja_produtos').select('*').eq('user_id', userId),
      supabase.from('loja_pedidos').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(100),
      supabase.from('encomendas').select('*').eq('user_id', userId)
    ]);

    if (lojaResult.error || produtosResult.error || pedidosResult.error || encomendasResult.error) {
      setErro('Não foi possível carregar todos os dados. Confira as migrações da loja no Supabase.');
      return;
    }

    setErro('');
    setLoja(lojaResult.data || {
      slug: '',
      nome: configuracoes.negocio?.nome || '',
      whatsapp: configuracoes.negocio?.whatsapp || '',
      descricao: ''
    });
    setPublicados(Object.fromEntries((produtosResult.data || []).map(item => [item.produto_id, item])));
    setEdicoesProduto(Object.fromEntries((produtosResult.data || []).map(item => [
      item.produto_id,
      { descricao: item.descricao || '', preco_venda: item.preco_venda == null ? '' : String(item.preco_venda) }
    ])));
    setPedidos(pedidosResult.data || []);
    setEncomendas(encomendasResult.data || []);

    const { data: notificacoesData, error: notificacoesError } = await supabase
      .from('loja_whatsapp_notificacoes')
      .select('pedido_id,status,erro')
      .eq('user_id', userId)
      .limit(150);
    if (!notificacoesError) {
      setNotificacoes(Object.fromEntries((notificacoesData || []).map(item => [item.pedido_id, item])));
    }
  }, [configuracoes.negocio?.nome, configuracoes.negocio?.whatsapp, setEncomendas, supabase, userId]);

  useEffect(() => {
    // Load persisted store and order data whenever the user opens this tab.
    // eslint-disable-next-line react/set-state-in-effect
    if (abaAtiva === 'loja' && userId) recarregar();
  }, [abaAtiva, recarregar, userId]);

  if (abaAtiva !== 'loja') return null;

  const salvar = async event => {
    event.preventDefault();
    setBusy(true);
    setMsg('');
    const { error } = await supabase.from('lojas_3d').upsert({
      user_id: session.user.id,
      slug: loja.slug.toLowerCase().trim(),
      nome: loja.nome,
      whatsapp: loja.whatsapp.replace(/\D/g, ''),
      descricao: loja.descricao
    }, { onConflict: 'user_id' });
    setBusy(false);
    setMsg(error?.message || 'Loja salva com sucesso.');
    if (!error) await recarregar();
  };

  const editarProduto = (id, field, value) => setEdicoesProduto(current => ({
    ...current,
    [id]: { ...(current[id] || { descricao: '', preco_venda: '' }), [field]: value }
  }));

  const salvarProduto = async produto => {
    const edicao = edicoesProduto[produto.id] || {};
    const preco = edicao.preco_venda === '' ? null : Number(String(edicao.preco_venda).replace(',', '.'));
    if (preco !== null && (!Number.isFinite(preco) || preco < 0 || preco > 99999999)) {
      setMsg('Informe um preço válido.');
      return;
    }
    setBusy(true);
    const { error } = await supabase.from('loja_produtos').upsert({
      user_id: session.user.id,
      produto_id: produto.id,
      ativo: !!publicados[produto.id]?.ativo,
      descricao: (edicao.descricao || '').trim(),
      preco_venda: preco
    }, { onConflict: 'user_id,produto_id' });
    setBusy(false);
    if (error) setMsg(`Não foi possível salvar: ${error.message}`);
    else {
      setMsg(`Informações de ${produto.nome} salvas.`);
      await recarregar();
    }
  };

  const publicar = async produto => {
    const atual = publicados[produto.id];
    const edicao = edicoesProduto[produto.id] || {};
    const preco = edicao.preco_venda === '' || edicao.preco_venda == null
      ? null
      : Number(String(edicao.preco_venda).replace(',', '.'));
    if (preco !== null && (!Number.isFinite(preco) || preco < 0)) {
      setMsg('Informe um preço válido antes de publicar.');
      return;
    }
    const { error } = await supabase.from('loja_produtos').upsert({
      user_id: session.user.id,
      produto_id: produto.id,
      ativo: !atual?.ativo,
      descricao: (edicao.descricao || '').trim(),
      preco_venda: preco
    }, { onConflict: 'user_id,produto_id' });
    if (error) setMsg(error.message);
    else await recarregar();
  };

  const aceitar = async pedidoId => {
    setBusy(true);
    setMsg('');
    const { error } = await supabase.rpc('aceitar_pedido_loja', { p_pedido_id: pedidoId });
    setBusy(false);
    if (error) {
      setMsg(`Não foi possível aceitar o pedido: ${error.message}`);
      return;
    }
    setMsg('Pedido aceito. Unidades prontas foram baixadas e a encomenda foi criada.');
    await recarregar();
    const [filamentosResult, produtosResult] = await Promise.all([
      supabase.from('estoque_filamentos').select('*').eq('user_id', session.user.id),
      supabase.from('produtos').select('*').eq('user_id', session.user.id)
    ]);
    if (filamentosResult.error) setMsg(`Pedido aceito, mas não foi possível atualizar os materiais: ${filamentosResult.error.message}`);
    else setFilamentos(filamentosResult.data || []);
    if (produtosResult.error) setMsg(`Pedido aceito, mas não foi possível atualizar os produtos: ${produtosResult.error.message}`);
    else setProdutos(produtosResult.data || []);
  };

  const atualizarPedido = async (pedidoId, status) => {
    const { error } = await supabase.from('loja_pedidos')
      .update({ status })
      .eq('id', pedidoId)
      .eq('user_id', session.user.id);
    if (error) setMsg(`Não foi possível atualizar o pedido: ${error.message}`);
    else await recarregar();
  };

  const tentarNovamente = async pedidoId => {
    const { error } = await supabase.rpc('reenfileirar_notificacao_whatsapp', { p_pedido_id: pedidoId });
    setMsg(error?.message || 'Notificação reenfileirada.');
    await recarregar();
  };

  const pedidosFiltrados = pedidos.filter(pedido => (
    (filtroPedido === 'todos' || pedido.status === filtroPedido)
    && (!buscaPedido.trim() || [
      pedido.cliente_nome,
      pedido.cliente_whatsapp,
      pedido.id,
      ...(pedido.itens || []).map(item => item.nome)
    ].join(' ').toLowerCase().includes(buscaPedido.trim().toLowerCase()))
  ));
  const linkLoja = loja.slug
    ? `${window.location.origin}${window.location.pathname}#/loja/${loja.slug}`
    : '';

  const renderNotificacao = pedido => {
    const notificacao = notificacoes[pedido.id];
    const status = notificacao?.status === 'enviado'
      ? 'Enviado à Meta (entrega não confirmada)'
      : notificacao?.status === 'erro'
        ? 'Falhou'
        : notificacao?.status === 'desativado'
          ? 'Desativado / sem configuração'
          : notificacao?.status === 'enviando'
            ? 'Enviando'
            : notificacao?.status === 'pendente'
              ? 'Aguardando webhook'
              : 'Sem registro';
    return (
      <p className="text-xs text-slate-400">
        WhatsApp: {status}
        {notificacao?.erro && <span className="text-amber-300"> — {notificacao.erro}</span>}
        {notificacao?.status === 'erro' && (
          <button type="button" className="ml-2 underline text-indigo-300" onClick={() => tentarNovamente(pedido.id)}>
            Tentar novamente
          </button>
        )}
      </p>
    );
  };

  const contatoCliente = pedido => {
    const numero = String(pedido.cliente_whatsapp || '').replace(/\D/g, '');
    return (
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-slate-300">Telefone: <strong className="text-white">{pedido.cliente_whatsapp || 'Não informado'}</strong></span>
        {numero.length >= 10 && (
          <a
            href={`https://wa.me/${numero.startsWith('55') ? numero : `55${numero}`}`}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-lg border border-emerald-500/30 bg-emerald-600/20 px-3 py-1.5 text-emerald-300 hover:bg-emerald-600/30"
          >
            Conversar no WhatsApp ↗
          </a>
        )}
      </div>
    );
  };

  const resumoPedidos = [
    ['Pedidos da loja aguardando', pedidos.filter(pedido => pedido.status === 'novo').length],
    ['Encomendas pendentes', encomendas.filter(item => item.status === 'Pendente').length],
    ['Em produção', encomendas.filter(item => item.status === 'Imprimindo').length],
    ['Vendas da loja', dinheiro(pedidos.reduce((total, pedido) => total + Number(pedido.total || 0), 0))]
  ];
  const produtosOrdenados = [...produtos].sort((a, b) => (
    String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR', { sensitivity: 'base' })
  ));
  return (
    <div className="space-y-6">
      <header>
        <h2 className="text-2xl font-bold text-white">Loja e encomendas</h2>
        <p className="mt-1 text-sm text-slate-400">Gerencie pedidos recebidos, encomendas manuais, produtos publicados e dados da sua vitrine.</p>
      </header>

      {erro && <p role="alert" className="rounded-lg border border-amber-500/30 bg-amber-950/50 p-3 text-amber-300">{erro}</p>}
      {msg && <p role="status" className="rounded-lg border border-indigo-500/30 bg-indigo-950/40 p-3 text-sm text-indigo-200">{msg}</p>}

      <nav className="flex flex-wrap gap-2 border-b border-slate-700 pb-3" aria-label="Seções da loja">
        {[
          ['pedidos', `Pedidos (${pedidos.length}) · Encomendas (${encomendas.length})`],
          ['produtos', `Produtos (${produtos.length})`],
          ['configuracao', 'Dados da loja']
        ].map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-current={secao === id ? 'page' : undefined}
            onClick={() => setSecao(id)}
            className={`rounded-lg px-4 py-2 text-sm font-semibold ${secao === id ? 'bg-indigo-600 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}
          >
            {label}
          </button>
        ))}
      </nav>

      {secao === 'configuracao' && (
        <div className="space-y-4">
          <form onSubmit={salvar} className="grid gap-4 rounded-xl border border-slate-700 bg-slate-800 p-5 md:grid-cols-2">
            <label className="text-sm text-slate-300">
              Nome da loja
              <input required maxLength={90} className={`${campo} mt-1`} value={loja.nome} onChange={event => setLoja({ ...loja, nome: event.target.value })} />
            </label>
            <label className="text-sm text-slate-300">
              Endereço exclusivo
              <input required minLength={3} pattern="[a-z0-9-]{3,45}" className={`${campo} mt-1`} value={loja.slug} onChange={event => setLoja({ ...loja, slug: event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') })} />
            </label>
            <label className="text-sm text-slate-300">
              WhatsApp da loja
              <input className={`${campo} mt-1`} placeholder="55 + DDD + número" value={loja.whatsapp} onChange={event => setLoja({ ...loja, whatsapp: event.target.value })} />
            </label>
            <label className="text-sm text-slate-300">
              Descrição
              <textarea maxLength={500} rows={3} className={`${campo} mt-1`} value={loja.descricao} onChange={event => setLoja({ ...loja, descricao: event.target.value })} />
            </label>
            <button type="submit" disabled={busy} className="rounded-lg bg-indigo-600 px-4 py-2.5 font-semibold text-white disabled:opacity-50">
              Salvar dados da loja
            </button>
            {linkLoja && (
              <div className="flex flex-wrap items-center gap-2 break-all text-sm">
                <a className="text-indigo-300 underline" href={linkLoja} target="_blank" rel="noreferrer">{linkLoja}</a>
                <button type="button" className="rounded-lg bg-slate-700 px-3 py-2" onClick={() => navigator.clipboard.writeText(linkLoja)}>
                  Copiar link
                </button>
              </div>
            )}
          </form>
          <p className="rounded-xl border border-indigo-500/30 p-3 text-sm text-slate-300">
            Avisos automáticos de pedidos exigem WhatsApp Business Platform, template aprovado e webhook configurado no Supabase.
          </p>
        </div>
      )}

      {secao === 'produtos' && (
        <section>
          <h3 className="mb-1 text-lg font-bold text-slate-100">Produtos da vitrine</h3>
          <p className="mb-4 text-sm text-slate-400">Defina o preço e a descrição mostrados ao cliente. O estoque de unidades prontas é gerenciado na aba Estoque.</p>
          {produtos.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-700 p-8 text-center text-sm text-slate-400">Cadastre produtos na aba Produtos para publicar sua vitrine.</p>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {produtosOrdenados.map(produto => {
                const edicao = edicoesProduto[produto.id] || { descricao: '', preco_venda: '' };
                return (
                  <article key={produto.id} className="space-y-3 rounded-xl border border-slate-700 bg-slate-800 p-4">
                    {produto.imagem_url && <img src={produto.imagem_url} alt={produto.nome} className="h-40 w-full rounded-lg object-cover" />}
                    <div>
                      <h4 className="font-bold text-white">{produto.nome}</h4>
                      <p className="text-xs text-slate-400">Preço sugerido: {dinheiro(produto.preco_sugerido)} · Estoque: {Number(produto.estoque_unidades || 0)} un.</p>
                    </div>
                    <label className="block text-sm text-slate-300">
                      Preço na loja (R$)
                      <input type="number" min="0" max="99999999" step="0.01" inputMode="decimal" placeholder={String(produto.preco_sugerido ?? '0.00')} value={edicao.preco_venda} onChange={event => editarProduto(produto.id, 'preco_venda', event.target.value)} className={`${campo} mt-1`} />
                    </label>
                    <label className="block text-sm text-slate-300">
                      Descrição do produto
                      <textarea rows={4} maxLength={2000} placeholder="Material, dimensões, cores e detalhes..." value={edicao.descricao} onChange={event => editarProduto(produto.id, 'descricao', event.target.value)} className={`${campo} mt-1`} />
                    </label>
                    <button type="button" disabled={busy} onClick={() => salvarProduto(produto)} className="w-full rounded-lg bg-slate-700 px-3 py-2 text-sm font-semibold hover:bg-slate-600 disabled:opacity-50">
                      Salvar informações
                    </button>
                    <button type="button" disabled={busy} onClick={() => publicar(produto)} className={`w-full rounded-lg px-3 py-2 text-sm font-semibold disabled:opacity-50 ${publicados[produto.id]?.ativo ? 'bg-rose-700' : 'bg-indigo-600'}`}>
                      {publicados[produto.id]?.ativo ? 'Retirar da vitrine' : 'Publicar na vitrine'}
                    </button>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {secao === 'pedidos' && (
        <div className="space-y-6">
          <section className="rounded-xl border border-slate-700 bg-slate-800 p-4">
            <h3 className="mb-3 text-lg font-bold text-slate-100">Resumo</h3>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {resumoPedidos.map(([label, valor]) => (
                <div key={label} className="rounded-lg bg-slate-900 p-3">
                  <p className="text-xs text-slate-400">{label}</p>
                  <p className="mt-1 text-lg font-bold text-white">{valor}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-xl border border-slate-700 bg-slate-800 p-5">
            <h3 className="mb-1 text-lg font-bold text-slate-100">Registrar encomenda manual</h3>
            <p className="mb-4 text-sm text-slate-400">Encomendas registradas aqui também atualizam o estoque de produtos prontos.</p>
            <form onSubmit={adicionarEncomenda} className="grid gap-3 md:grid-cols-2">
              <input required type="text" placeholder="Nome do cliente" value={novaEncomenda.cliente} onChange={event => setNovaEncomenda({ ...novaEncomenda, cliente: event.target.value })} className={campo} />
              <input type="text" placeholder="Telefone / contato" value={novaEncomenda.contato} onChange={event => setNovaEncomenda({ ...novaEncomenda, contato: event.target.value })} className={campo} />
              <input type="text" placeholder="Endereço de entrega" value={novaEncomenda.endereco} onChange={event => setNovaEncomenda({ ...novaEncomenda, endereco: event.target.value })} className={`${campo} md:col-span-2`} />
              <select
                required
                value={novaEncomenda.produtoId}
                onChange={event => {
                  const produto = produtos.find(item => String(item.id) === event.target.value);
                  setNovaEncomenda({
                    ...novaEncomenda,
                    produtoId: produto?.id || '',
                    produtoNome: produto?.nome || '',
                    valorProduto: produto?.preco_sugerido || ''
                  });
                }}
                className={campo}
              >
                <option value="">Selecione um produto do catálogo</option>
                {produtosOrdenados.map(produto => <option key={produto.id} value={produto.id}>{produto.nome} · {Number(produto.estoque_unidades || 0)} un.</option>)}
              </select>
              <input type="text" readOnly placeholder="Produto" value={novaEncomenda.produtoNome} className={`${campo} opacity-80`} />
              <input type="number" min="1" max="999" step="1" required placeholder="Quantidade" value={novaEncomenda.quantidade} onChange={event => setNovaEncomenda({ ...novaEncomenda, quantidade: event.target.value })} className={campo} />
              <input type="number" min="0" step="0.01" required placeholder="Valor unitário (R$)" value={novaEncomenda.valorProduto} onChange={event => setNovaEncomenda({ ...novaEncomenda, valorProduto: event.target.value })} className={campo} />
              <input type="number" min="0" step="0.01" placeholder="Taxa de entrega (R$)" value={novaEncomenda.taxaEntrega} onChange={event => setNovaEncomenda({ ...novaEncomenda, taxaEntrega: event.target.value })} className={campo} />
              <select value={novaEncomenda.status} onChange={event => setNovaEncomenda({ ...novaEncomenda, status: event.target.value })} className={campo}>
                <option value="Pendente">Pendente</option>
                <option value="Imprimindo">Imprimindo</option>
                <option value="Concluído">Concluído</option>
              </select>
              <select value={novaEncomenda.impressoraId} onChange={event => setNovaEncomenda({ ...novaEncomenda, impressoraId: event.target.value })} className={campo}>
                <option value="">Sem máquina alocada</option>
                {impressoras.filter(impressora => impressora.status === 'livre').map(impressora => (
                  <option key={impressora.id} value={impressora.id}>{impressora.nome}</option>
                ))}
              </select>
              <button type="submit" className="rounded-lg bg-indigo-600 px-4 py-2.5 font-semibold text-white md:col-span-2">
                Registrar encomenda
              </button>
            </form>
          </section>

          <section className="space-y-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h3 className="text-lg font-bold text-slate-100">Pedidos recebidos pela loja</h3>
                <p className="text-sm text-slate-400">Aceitar um pedido cria uma encomenda e baixa as unidades prontas.</p>
              </div>
              <button type="button" onClick={recarregar} disabled={busy} className="rounded-lg bg-slate-700 px-3 py-2 text-sm hover:bg-slate-600 disabled:opacity-50">Atualizar</button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <input className={campo} value={buscaPedido} onChange={event => setBuscaPedido(event.target.value)} placeholder="Buscar por cliente, telefone ou produto" />
              <select className={campo} value={filtroPedido} onChange={event => setFiltroPedido(event.target.value)}>
                <option value="todos">Todos os pedidos</option>
                <option value="novo">Aguardando aprovação</option>
                <option value="aceito">Aceitos</option>
                <option value="cancelado">Cancelados</option>
              </select>
            </div>
            {pedidosFiltrados.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-700 p-6 text-sm text-slate-400">Nenhum pedido da loja corresponde ao filtro.</p>
            ) : pedidosFiltrados.map(pedido => (
              <article key={pedido.id} className="space-y-2 rounded-xl border border-slate-700 bg-slate-800 p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h4 className="font-semibold text-white">Pedido #{String(pedido.id).slice(0, 8)} — {pedido.cliente_nome}</h4>
                    <p className="text-xs text-slate-400">{new Date(pedido.created_at).toLocaleString('pt-BR')}</p>
                  </div>
                  <span className="rounded-full bg-slate-950 px-3 py-1 text-xs">{pedido.status.replace('_', ' ')}</span>
                </div>
                <p className="text-sm text-slate-300">{(pedido.itens || []).map(item => `${item.nome} (${item.quantidade}x)`).join(', ')}</p>
                <p className="text-sm text-slate-300">Total: {dinheiro(pedido.total)} · Frete a combinar</p>
                {contatoCliente(pedido)}
                {renderNotificacao(pedido)}
                <p className="whitespace-pre-wrap text-sm text-slate-400">Endereço: {pedido.endereco_entrega || 'Não informado'}</p>
                {pedido.status === 'novo' && (
                  <div className="flex gap-2 pt-1">
                    <button type="button" disabled={busy} onClick={() => aceitar(pedido.id)} className="rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white disabled:opacity-50">Aceitar pedido</button>
                    <button type="button" disabled={busy} onClick={() => atualizarPedido(pedido.id, 'cancelado')} className="rounded-lg bg-rose-800 px-4 py-2 text-white disabled:opacity-50">Recusar</button>
                  </div>
                )}
              </article>
            ))}
          </section>

          <section className="space-y-3">
            <h3 className="text-lg font-bold text-slate-100">Acompanhamento de encomendas</h3>
            {encomendas.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-700 p-6 text-sm text-slate-400">Nenhuma encomenda registrada.</p>
            ) : encomendas.map(encomenda => {
              const impressora = impressoras.find(item => String(item.id) === String(encomenda.impressora_id));
              return (
                <article key={encomenda.id} className="flex flex-col gap-3 rounded-xl border border-slate-700 bg-slate-800 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h4 className="font-semibold text-white">{encomenda.produto_nome} — {encomenda.cliente}</h4>
                    <p className="text-sm text-slate-400">Qtd: {encomenda.quantidade} · Total: {dinheiro(encomenda.valor_total)}{impressora ? ` · Máquina: ${impressora.nome}` : ''}</p>
                    {encomenda.contato && <p className="text-xs text-slate-400">{encomenda.contato}</p>}
                    <span className="text-xs text-indigo-300">{encomenda.loja_pedido_id ? 'Origem: pedido da loja' : 'Origem: registro manual'}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      value={encomenda.status}
                      onChange={event => atualizarStatusEncomenda(encomenda.id, event.target.value, encomenda.impressora_id)}
                      className="rounded-lg border border-slate-700 bg-slate-900 p-2 text-sm text-slate-200"
                    >
                      <option value="Pendente">Pendente</option>
                      <option value="Imprimindo">Imprimindo</option>
                      <option value="Concluído">Concluído</option>
                    </select>
                    <button type="button" onClick={() => excluirEncomenda(encomenda.id, encomenda.impressora_id)} className="rounded-lg p-2 text-rose-400 hover:bg-rose-500/10" aria-label={`Excluir encomenda de ${encomenda.cliente}`}>
                      Excluir
                    </button>
                  </div>
                </article>
              );
            })}
          </section>
        </div>
      )}
    </div>
  );
}
