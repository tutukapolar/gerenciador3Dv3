# Negócio 3D v12 — Estoque de produtos

## Atualização do banco

1. Faça um backup do banco antes de atualizar.
2. No Supabase SQL Editor, execute `supabase/migrations/20261204_estoque_produtos.sql` depois da migração v10 (`20261017_baixa_automatica_estoque.sql`). Se a v12 já foi aplicada, execute também `supabase/migrations/20261204_corrigir_produto_id_encomenda.sql`.
3. Atualize e publique o frontend.

## Fluxo de estoque

- Na aba **Estoque**, selecione **Produzir e adicionar unidades** para registrar produtos acabados. O sistema desconta os materiais da ficha por unidade e soma as unidades prontas na mesma transação.
- A produção exige uma ficha de materiais válida e saldo suficiente. Se o débito de qualquer material falhar, nenhuma alteração é salva.
- Encomendas manuais e pedidos da loja virtual aceitos debitam unidades prontas, sem descontar a ficha de materiais novamente.
- **Baixar sem venda** registra uma saída com motivo obrigatório. O histórico fica em `produtos_movimentos`.
- O saldo de produtos não pode ficar negativo. Cancelamentos e exclusões de encomenda não repõem unidades automaticamente; confira o que foi produzido/expedido antes de corrigir o saldo.
- O dashboard considera estoque baixo de produto abaixo de 3 unidades e material abaixo de 200 g.

## Organização das telas

- **Produtos** mostra o saldo de unidades prontas em cada produto e reúne produção e baixas manuais no próprio cadastro.
- **Estoque** fica dedicado aos materiais, listados por ordem alfabética.
- O catálogo de produtos também é exibido em ordem alfabética.
- **Loja** reúne pedidos recebidos pela vitrine e encomendas registradas manualmente, além da publicação de produtos e dos dados da loja.
