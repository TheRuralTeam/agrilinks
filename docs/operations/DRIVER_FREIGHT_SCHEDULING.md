# AgriLink — Agendamento inteligente de cargas e acompanhamento em trânsito

## Modelo operacional

A agenda é baseada em janelas horárias e duração das viagens. Uma carga futura não bloqueia automaticamente o dia inteiro nem os dias anteriores.

- Fuso horário operacional: `Africa/Luanda` (UTC+01:00).
- Janela de recolha proposta pelo motorista: entre 15 minutos e 180 dias no futuro.
- Janela de recolha: máximo de 4 horas; a proposta do motorista usa 2 horas por defeito.
- Duração de rota: calculada a partir do percurso rodoviário usado na proposta.
- Margens de segurança padrão: 60 minutos antes e 120 minutos depois.
- Cargas em trânsito mantêm a disponibilidade bloqueada até à maior entre a ETA planeada e quatro horas a partir do momento actual, até haver confirmação de conclusão.

## Verificação de capacidade

A RPC privada `private.assert_driver_freight_schedule_available` serializa decisões concorrentes por motorista com advisory lock e verifica:

1. Cargas atribuídas nos estados `accepted`, `at_pickup` e `in_transit`.
2. Propostas seleccionadas pelo comprador que aguardam aprovação do fornecedor. Estas reservas provisórias também ocupam a agenda.
3. Duração da rota e janelas de recolha completas.
4. Margens de segurança antes/depois.
5. Reposicionamento entre o destino da viagem anterior e a origem da próxima.

O reposicionamento é uma estimativa geográfica conservadora: distância em linha recta, factor de estrada 1,4 e velocidade média operacional de 40 km/h. Se faltarem coordenadas, aplicam-se as margens padrão. Esta estimativa é uma salvaguarda de agenda, não uma rota rodoviária nem uma previsão de tráfego.

A validação é repetida quando:
- o motorista envia uma proposta;
- o comprador selecciona a proposta;
- o fornecedor aprova a proposta;
- o motorista aceita uma carga não marketplace;
- o motorista reagenda uma carga aceite.

Assim, duas acções concorrentes não conseguem reservar janelas incompatíveis para o mesmo motorista. Propostas ainda não seleccionadas não bloqueiam a agenda.

## Reagendamento e auditoria

`public.update_driver_freight_schedule` permite ao motorista atribuído alterar a janela apenas antes de iniciar a recolha. A RPC:

- valida o novo intervalo e volta a calcular conflitos;
- actualiza a ETA planeada;
- notifica comprador e fornecedor;
- regista o horário anterior e novo em `private.freight_schedule_change_events`.

A tabela de auditoria e o ledger de lembretes são privados, com RLS e sem privilégios de leitura/escrita para clientes autenticados ou anónimos.

## Lembretes automáticos

O cron `agrilink-freight-schedule-reminders` executa a cada cinco minutos. Emite notificações persistentes ao motorista, comprador e fornecedor:

- 24 horas antes;
- 2 horas antes;
- 30 minutos antes.

A janela de detecção é de dez minutos para tolerar atraso do cron. A chave única por carga, utilizador, tipo de lembrete e horário impede duplicações. Um reagendamento cria lembretes para o novo horário.

## Acompanhamento do comprador

Durante `in_transit`, o modal da operação dá prioridade ao mapa da carga:

- posição GPS mais recente do motorista via Supabase Realtime;
- actualização de fallback a cada 30 segundos;
- indicação da idade da posição;
- rota rodoviária recalculada a partir da posição actual após cerca de 750 metros de deslocação;
- distância restante, tempo restante e hora estimada de chegada.

A rota/ETA usa o perfil rodoviário disponível e **não inclui trânsito em directo**. Não deve ser apresentada como navegação Google Maps/Yango com tráfego. Se o GPS ou o serviço de rotas falhar, a interface conserva os dados reais disponíveis e informa a limitação.

## Validação

Regressão SQL: `supabase/tests/driver_freight_schedule_contract.test.sql`.

Os testes operacionais em transacção verificam:
- rejeição de janelas sobrepostas;
- aceitação de dias anteriores a uma carga futura;
- bloqueio de sequências que não deixam tempo suficiente para reposicionamento;
- reagendamento e criação de evento de auditoria;
- lembretes 24h/2h/30m sem persistir dados de teste.

A aprovação de CI e o replay limpo das migrations continuam a ser gates obrigatórios antes da publicação do frontend.
