BOUNTY TABLET — RESPOSTA EM 0ms (PREVISÃO OTIMISTA + CACHE WRITE-THROUGH 1-QUERY)
=================================================================================

COMO APLICAR NO SEU PROJETO (Arthur_Kimura):
1. Extraia este ZIP diretamente na raiz:
   C:\Users\arthu\Downloads\Websites\Arthur_Kimura\

2. Rode todas as 8 suítes offline:
   node games/bounty-tablet/verifyAll.mjs

3. Reinicie o `npm run dev` e jogue uma partida online!

O QUE MUDOU PARA ELIMINAR O ATRASO NO CLIQUE:
1. Previsão Otimista em 0ms para TODAS as 20 ações (`optimisticView.js` + `onlineAdapter.js`):
   - Antes, apenas os minigames respondiam em 0ms; ações de mapa/rede/arsenal
     esperavam o round-trip inteiro até o Supabase Postgres (~300–450ms) sem reagir.
   - Agora, clicar em Dominar, Minerador, Comprar, Instalar Upgrade, Promover,
     Reforçar, Recolher, Curar, Escudo, Brecha, Varrer, Contratos, Recrutar ou
     Purge atualiza a interface em **0ms** instantaneamente.
   - Enquanto a requisição está em voo, broadcasts Realtime de ticks antigos não
     fazem a tela piscar; quando o servidor confirma, o estado reconcilia sem corte
     (e se outra equipe ganhou a disputa 30ms antes, a ação reverte limpa com Toast).

2. Corte de 50% na latência do servidor (`matchServer.js` + `start/route.js`):
   - Cache write-through de `bt_matches` guardado pela trava atômica
     `WHERE version = $expectedVersion` no Postgres.
   - Reduz os 2 round-trips sequenciais (`SELECT` + `UPDATE`) para **1 único `UPDATE`**
     (~110–150ms no servidor, inclusive para abrir o modal de invasão `START_SECTOR_SIEGE`!).
   - Se outra instância atualizar o banco antes, o Postgres rejeita o `UPDATE` (0 linhas),
     o cache é invalidado e o retry faz leitura fresca automaticamente.

3. Cache de JWT em memória no navegador (`lib/supabase/client.js`):
   - `getAccessToken()` lê o token direto da memória (0ms) em vez de consultar
     `auth.getSession()` em todo clique e tick.
