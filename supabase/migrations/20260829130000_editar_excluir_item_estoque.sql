-- Tela de Estoque: ao tocar numa peça, "Corrigir saldo" era a única opção —
-- inútil para consertar um cadastro errado (marca/tipo/tamanho/preço) e pedia
-- motivo até quando não havia mudança de saldo nenhuma. Estas duas funções
-- dão à tela "Editar peça" um jeito de corrigir o cadastro sem tocar no saldo,
-- e de excluir a peça por completo (soft delete, mesmo padrão que já faz
-- itens sumirem da listagem hoje via `ativo`).

-- editar_item_estoque: corrige marca/tipo/tamanho/preço, sem exigir motivo
-- (não é movimento de estoque, é conserto de cadastro). Não faz checagem
-- manual de colisão: o índice único itens_estoque_chave_uidx (marca_id,
-- tipo_id, tamanho, preco_venda) já bloqueia com unique_violation (23505) se
-- a nova combinação colidir com outra peça já existente — mesclar
-- automaticamente esconderia de onde veio o saldo.
create or replace function public.editar_item_estoque(
  p_item_id   uuid,
  p_marca_id  uuid,
  p_tipo_id   uuid,
  p_tamanho   text,
  p_preco     numeric
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_usuario  uuid := auth.uid();
  v_linhas   integer;
begin
  if v_usuario is null then raise exception 'sem usuario autenticado'; end if;
  if p_preco <= 0 then raise exception 'preco invalido'; end if;

  update itens_estoque
     set marca_id = p_marca_id,
         tipo_id = p_tipo_id,
         tamanho = p_tamanho,
         pendente_tamanho = (p_tamanho is null),
         preco_venda = p_preco,
         atualizado_em = now()
   where id = p_item_id;

  get diagnostics v_linhas = row_count;
  if v_linhas = 0 then raise exception 'item de estoque nao encontrado: %', p_item_id; end if;
end $$;

revoke execute on function
  public.editar_item_estoque(uuid, uuid, uuid, text, numeric)
from public, anon;
grant execute on function
  public.editar_item_estoque(uuid, uuid, uuid, text, numeric)
to authenticated, service_role;

-- excluir_item_estoque: soft delete. Zera o saldo pela mesma rota que
-- qualquer outra baixa (ajustar_saldo), o que mantém o ledger em
-- movimentos_estoque consistente com um motivo fixo e explicável, e marca
-- ativo = false — listarEstoque (src/actions/estoque.ts) já filtra
-- `ativo = true`, então a peça some da tela sem apagar o histórico.
create or replace function public.excluir_item_estoque(p_item_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_usuario  uuid := auth.uid();
  v_saldo    integer;
begin
  if v_usuario is null then raise exception 'sem usuario autenticado'; end if;

  select saldo into v_saldo from itens_estoque where id = p_item_id;
  if v_saldo is null then raise exception 'item de estoque nao encontrado: %', p_item_id; end if;

  if v_saldo > 0 then
    perform public.ajustar_saldo(p_item_id, 0, 'Exclusão do cadastro');
  end if;

  update itens_estoque set ativo = false, atualizado_em = now() where id = p_item_id;
end $$;

revoke execute on function public.excluir_item_estoque(uuid) from public, anon;
grant execute on function public.excluir_item_estoque(uuid) to authenticated, service_role;
