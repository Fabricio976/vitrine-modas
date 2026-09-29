-- Aplicação e desfazer da estimativa de custo pelo assistente.
--
-- Diferente das outras ações do assistente, esta NÃO é a transação em volta de
-- uma RPC que já existe: não há função de estoque que preencha custo_medio sem
-- acrescentar unidades — entrada_manual_item e importar_nota sempre somam
-- saldo. Preencher o custo de peça parada é justamente o que falta no app, por
-- isso o update é feito aqui, direto, e a checagem de concorrência e o log
-- ficam nesta função em vez de numa delegação.

create or replace function public.aplicar_custo_estimado_assistente(
  p_itens jsonb, p_pedido text, p_resumo text
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_usuario uuid := auth.uid();
  v_op      uuid;
  v_item    jsonb;
  v_id      uuid;
  v_custo   numeric(10,3);
  v_atual   numeric(10,3);
begin
  if v_usuario is null then raise exception 'sem usuario autenticado'; end if;
  if jsonb_array_length(p_itens) = 0 then raise exception 'nenhum item informado'; end if;
  if jsonb_array_length(p_itens) > 50 then
    raise exception 'operacao acima do teto de 50 itens';
  end if;

  insert into operacoes_assistente (usuario_id, pedido, acao, resumo)
  values (v_usuario, p_pedido, 'estimar_custo', p_resumo)
  returning id into v_op;

  for v_item in select * from jsonb_array_elements(p_itens) loop
    v_id    := (v_item->>'item_id')::uuid;
    v_custo := (v_item->>'custo')::numeric;

    if v_custo is null or v_custo <= 0 then
      raise exception 'custo invalido para a peca %', v_id;
    end if;

    select custo_medio into v_atual from itens_estoque
     where id = v_id and ativo = true for update;
    if not found then raise exception 'peca nao encontrada ou inativa: %', v_id; end if;

    -- O custo tem que continuar nulo. Se uma nota entrou enquanto a pessoa lia
    -- a proposta, o custo real que veio dela vale mais que qualquer estimativa.
    if v_atual is not null then
      raise exception 'a peca % mudou desde a proposta', v_id;
    end if;

    update itens_estoque
       set custo_medio = v_custo, custo_estimado = true, atualizado_em = now()
     where id = v_id;

    insert into operacoes_assistente_itens
      (operacao_id, item_id, campo, valor_anterior, valor_novo)
    values (v_op, v_id, 'custo_medio', 'null'::jsonb, to_jsonb(v_custo));
  end loop;

  return v_op;
end $$;

revoke execute on function
  public.aplicar_custo_estimado_assistente(jsonb, text, text) from public, anon;
grant execute on function
  public.aplicar_custo_estimado_assistente(jsonb, text, text) to authenticated, service_role;


-- Desfazer recriado inteiro, agora com o case estimar_custo.
--
-- Redefinir a funcao toda e o preco da escolha registrada em 20260918120200:
-- uma funcao so, com case por acao, sempre completa a cada migracao, em vez
-- de espalhar o desfazer por varios arquivos como aconteceu com
-- distribuir_tamanhos.
create or replace function public.desfazer_operacao_assistente(p_operacao_id uuid)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_usuario uuid := auth.uid();
  v_op      record;
  v_nova    uuid;
  v_item    record;
  v_tamanho text;
  v_delta   integer;
  v_atual   integer;
begin
  if v_usuario is null then raise exception 'sem usuario autenticado'; end if;

  select * into v_op from operacoes_assistente where id = p_operacao_id for update;
  if not found then raise exception 'operacao nao encontrada: %', p_operacao_id; end if;
  if v_op.desfeita_em is not null then raise exception 'esta operacao ja foi desfeita'; end if;
  if not v_op.reversivel then
    raise exception 'esta operacao nao pode ser desfeita (fusao ou distribuicao)';
  end if;

  insert into operacoes_assistente (usuario_id, pedido, acao, resumo)
  values (v_usuario, 'desfazer', 'desfazer', 'Desfazendo: ' || v_op.resumo)
  returning id into v_nova;

  case v_op.acao

  when 'editar_cadastro' then
    -- jsonb_object_agg e não max(case...): max() não agrega jsonb. Isto junta
    -- as três linhas de log do item num objeto {campo: valor_anterior}.
    for v_item in
      select item_id, jsonb_object_agg(campo, valor_anterior) as anterior
        from operacoes_assistente_itens
       where operacao_id = p_operacao_id
         and campo in ('marca_id', 'tipo_id', 'preco_venda')
       group by item_id
    loop
      select tamanho into v_tamanho from itens_estoque
       where id = v_item.item_id and ativo = true;
      if not found then
        raise exception 'peca % nao esta mais ativa, desfazer abortado', v_item.item_id;
      end if;

      perform public.editar_item_estoque(
        v_item.item_id,
        (v_item.anterior->>'marca_id')::uuid,
        (v_item.anterior->>'tipo_id')::uuid,
        v_tamanho,
        (v_item.anterior->>'preco_venda')::numeric
      );
    end loop;

  when 'ajustar_saldo' then
    for v_item in
      select item_id, valor_anterior, valor_novo
        from operacoes_assistente_itens
       where operacao_id = p_operacao_id and campo = 'saldo'
    loop
      -- Delta, não valor absoluto: se houve venda no meio, restaurar o número
      -- antigo ressuscitaria peças que saíram pela porta.
      v_delta := (v_item.valor_novo #>> '{}')::integer
               - (v_item.valor_anterior #>> '{}')::integer;

      select saldo into v_atual from itens_estoque where id = v_item.item_id for update;
      if not found then
        raise exception 'peca % nao encontrada, desfazer abortado', v_item.item_id;
      end if;

      if v_atual - v_delta < 0 then
        raise exception 'desfazer deixaria a peca % com saldo negativo', v_item.item_id;
      end if;

      perform public.ajustar_saldo(
        v_item.item_id, v_atual - v_delta, 'Desfazendo ajuste do assistente'
      );
    end loop;

  when 'excluir' then
    for v_item in
      select item_id, valor_anterior
        from operacoes_assistente_itens
       where operacao_id = p_operacao_id and campo = 'saldo'
    loop
      -- Reativar antes de repor: ajustar_saldo recusa item inativo, e a peça
      -- precisa voltar com o saldo que tinha quando foi excluída.
      update itens_estoque set ativo = true, atualizado_em = now()
       where id = v_item.item_id;

      perform public.ajustar_saldo(
        v_item.item_id,
        (v_item.valor_anterior #>> '{}')::integer,
        'Desfazendo exclusao do assistente'
      );
    end loop;

  when 'criar' then
    for v_item in
      select valor_novo from operacoes_assistente_itens
       where operacao_id = p_operacao_id and campo = 'criado'
    loop
      perform public.excluir_item_estoque((v_item.valor_novo #>> '{}')::uuid);
    end loop;

  when 'estimar_custo' then
    for v_item in
      select item_id, valor_novo from operacoes_assistente_itens
       where operacao_id = p_operacao_id and campo = 'custo_medio'
    loop
      -- Só volta a nulo se o custo ainda for exatamente o que a estimativa
      -- gravou. Se uma nota entrou depois, custo_medio virou média ponderada
      -- com dado real dentro, e apagar isso destruiria o custo verdadeiro.
      update itens_estoque
         set custo_medio = null, custo_estimado = false, atualizado_em = now()
       where id = v_item.item_id
         and custo_estimado = true
         and custo_medio = (v_item.valor_novo #>> '{}')::numeric;

      if not found then
        raise exception 'o custo da peca % mudou desde a estimativa, desfazer abortado',
          v_item.item_id;
      end if;
    end loop;

  else
    raise exception 'acao sem desfazer definido: %', v_op.acao;
  end case;

  update operacoes_assistente
     set desfeita_em = now(), desfeita_por = v_nova
   where id = p_operacao_id;

  return v_nova;
end $$;

revoke execute on function public.desfazer_operacao_assistente(uuid) from public, anon;
grant execute on function public.desfazer_operacao_assistente(uuid) to authenticated, service_role;
