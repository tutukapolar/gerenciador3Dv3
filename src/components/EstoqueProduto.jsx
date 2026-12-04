import React, { useState } from 'react';
import { useApp } from '../context/AppContext';

export default function EstoqueProduto({ produto }) {
  const { session, supabase, setProdutos, setFilamentos } = useApp();
  const [quantidade, setQuantidade] = useState('1');
  const [motivo, setMotivo] = useState('');
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  const saldo = Number(produto.estoque_unidades || 0);

  const movimentar = async tipo => {
    const quantidadeNumerica = Number(quantidade);
    if (!Number.isInteger(quantidadeNumerica) || quantidadeNumerica < 1 || quantidadeNumerica > 999) {
      setFeedback('Informe uma quantidade entre 1 e 999.');
      return;
    }
    if (tipo === 'baixa' && motivo.trim().length < 3) {
      setFeedback('Informe o motivo da baixa (mínimo de 3 caracteres).');
      return;
    }

    setBusy(true);
    setFeedback('');
    try {
      const { data, error } = tipo === 'producao'
        ? await supabase.rpc('produzir_produto', {
            p_produto_id: String(produto.id),
            p_quantidade: quantidadeNumerica
          })
        : await supabase.rpc('retirar_estoque_produto', {
            p_produto_id: String(produto.id),
            p_quantidade: quantidadeNumerica,
            p_motivo: motivo.trim()
          });

      if (error) {
        setFeedback(`Não foi possível atualizar o estoque: ${error.message}`);
        return;
      }

      setProdutos(current => current.map(item => (
        String(item.id) === String(produto.id)
          ? { ...item, estoque_unidades: Number(data) }
          : item
      )));
      setMotivo('');
      setFeedback(
        tipo === 'producao'
          ? `${quantidadeNumerica} unidade(s) produzidas. Saldo: ${data}.`
          : `Baixa registrada. Saldo: ${data}.`
      );

      if (tipo === 'producao') {
        const { data: materiais, error: materiaisError } = await supabase
          .from('estoque_filamentos')
          .select('*')
          .eq('user_id', session.user.id);
        if (materiaisError) {
          setFeedback(`Produção concluída, mas não foi possível atualizar os materiais: ${materiaisError.message}`);
        } else {
          setFilamentos(materiais || []);
        }
      }
    } catch (error) {
      setFeedback(`Não foi possível atualizar o estoque: ${error.message || 'erro inesperado'}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <details className="mt-3 border-t border-slate-700 pt-3">
      <summary className="cursor-pointer text-sm font-semibold text-indigo-300">
        Estoque pronto: {saldo} {saldo === 1 ? 'unidade' : 'unidades'} · Gerenciar
      </summary>
      <div className="mt-3 space-y-3">
        {feedback && <p role="status" aria-live="polite" className="text-xs text-indigo-200">{feedback}</p>}
        <label className="block text-xs font-semibold text-slate-300">
          Quantidade
          <input
            type="number"
            min="1"
            max="999"
            step="1"
            value={quantidade}
            onChange={event => setQuantidade(event.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-800 p-2 text-sm text-slate-100"
          />
        </label>
        <label className="block text-xs font-semibold text-slate-300">
          Motivo da baixa sem venda
          <input
            type="text"
            maxLength="120"
            placeholder="Ex.: amostra, defeito, uso interno"
            value={motivo}
            onChange={event => setMotivo(event.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-800 p-2 text-sm text-slate-100"
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => movimentar('producao')}
            className="rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
          >
            Produzir e adicionar
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => movimentar('baixa')}
            className="rounded-lg bg-amber-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
          >
            Baixar sem venda
          </button>
        </div>
      </div>
    </details>
  );
}
