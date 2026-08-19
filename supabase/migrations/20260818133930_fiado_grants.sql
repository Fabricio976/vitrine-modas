-- vw_saldo_cliente e vw_pagamentos_mes nunca receberam grant explicito para
-- `authenticated` — so tinham `revoke ... from anon`. A suposicao de que
-- privilegios default cobririam authenticated automaticamente para VIEWS
-- nao se confirmou na pratica: a tela de venda real (navegador autenticado)
-- recebia 42501 permission denied ao ler vw_saldo_cliente.
--
-- security_invoker = true continua valendo nas duas views, entao conceder
-- SELECT ao role nao abre nada alem do que a RLS das tabelas de base ja
-- permite — so garante que o role tem o privilegio de objeto para tentar.
grant select on public.vw_saldo_cliente, public.vw_pagamentos_mes to authenticated;
