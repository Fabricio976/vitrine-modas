-- fundir_marcas/fundir_tipos reatribuem marca_id/tipo_id em bloco antes de
-- colapsar duplicatas (fundir_itens_duplicados). Com o indice unico checado
-- na hora, o proprio UPDATE de reatribuicao ja falha com unique_violation
-- assim que duas linhas convergem para a mesma chave, antes do colapso
-- rodar. Tornando a restricao deferravel/adiada para o fim da transacao, o
-- colapso tem chance de rodar antes da checagem final -- sem abrir mao da
-- garantia, so adiando quando ela e cobrada.
drop index if exists public.itens_estoque_chave_uidx;

alter table public.itens_estoque
  add constraint itens_estoque_chave_uidx
  unique nulls not distinct (marca_id, tipo_id, tamanho, preco_venda)
  deferrable initially deferred;
