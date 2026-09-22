-- Desfazer do assistente.
--
-- Lê o log, nunca a conversa: pedir o valor antigo ao modelo de linguagem
-- devolveria 160 onde era 159,90 em algum momento, e o dado errado ficaria
-- com cara de restaurado.
--
-- Uma função só, com `case` por ação, de propósito: neste repo
-- distribuir_tamanhos já está redefinida em quatro migrações diferentes, e
-- achar qual vale custa caro. Esta nasce completa.
--
-- Cadastro volta por VALOR; saldo volta por DELTA. Restaurar saldo pelo valor
-- absoluto apagaria uma venda ocorrida entre a aplicação e o desfazer.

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
