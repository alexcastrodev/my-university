---
version: 1.0
updatedAt: 2026-12-23
title: "Falha cinza: quando o painel está verde e os usuários reclamam"
description: "Um servidor que falha rápido recebeu 63% do tráfego, com 10 de 10 saudáveis no painel. Por que a verificação de saúde não vê, e como detectar uma falha pelo lado de quem chama."
difficulty: Advanced
readingTime: 9
tags:
  - Confiabilidade
  - Observabilidade
  - Balanceamento de carga
  - Sistemas distribuídos
prerequisites: []
related:
  - label: "Load Balancing Strategies"
    slug: load-balancing-strategies
  - label: "Gossip and Failure Detection with SWIM"
    slug: gossip-and-failure-detection-with-swim
  - label: "SLIs, SLOs, and Error Budgets"
    slug: slos-slis-and-error-budgets
---

## Visão Geral

Um servidor que morre é fácil: para de responder, sai do balanceador, outro ocupa o lugar. Os sistemas são desenhados para isso.

O difícil é o servidor que **não morre**. Ele responde à verificação de saúde, aparece verde no painel, e falha ou demora demais com requisições reais. Um disco que ficou lento, uma placa de rede que perde 1% dos pacotes, um pool de conexões cheio, uma credencial vencida.

Um paper da Microsoft, de 2017, deu a isso o nome de **gray failure**, falha cinza, e apontou o que esses casos têm em comum: a **observabilidade diferencial**. Quem verifica vê uma coisa, e quem usa vê outra.

```mermaid
flowchart LR
    C["Usuários"] -->|"20% de erros"| B["Servidor"]
    H["Verificação de saúde"] -->|"200 OK"| B
```

## Por Que a Verificação de Saúde Não Vê

A verificação pergunta "o processo está de pé?". O usuário pergunta "você consegue fazer a minha compra?". São perguntas diferentes, e passam por caminhos diferentes: a primeira não toca no banco, no disco nem no serviço externo.

A tentação é fazer a verificação testar tudo. Cuidado: se ela consulta o banco e o banco fica lento por um momento, **todos** os servidores ficam doentes ao mesmo tempo, e o balanceador tira todos. Uma lentidão pequena vira queda total.

Então mantenha a verificação simples, para o que ela faz bem, e procure a falha cinza em outro lugar.

## A Falha que Atrai Tráfego

Simulei 10 servidores com 20.000 requisições. Um normal leva 20 ms. Um deles tem um defeito: falha em 1 ms. A verificação diz que todos estão saudáveis:

| Balanceamento | Saudáveis no painel | Erros |
|---|---|---|
| sem defeito | 10 de 10 | 0% |
| rodízio | 10 de 10 | 10% |
| **menos conexões abertas** | 10 de 10 | **63,4%** |

Mandar para quem tem menos conexões abertas costuma ser melhor que o rodízio. Aqui foi um desastre. Quem falha em 1 ms está sempre livre, então sempre parece a melhor escolha, e o servidor com defeito engoliu quase dois terços do tráfego. É um **buraco negro**.

Com um defeito do outro tipo, um que leva 1 segundo para responder:

| Balanceamento | p50 | p99 |
|---|---|---|
| sem defeito | 20 ms | 23 ms |
| rodízio | 20 ms | **1.000 ms** |
| menos conexões abertas | 20 ms | 28 ms |

Agora foi o contrário: o lento acumula conexões, e é evitado sozinho. O mesmo algoritmo protege contra um defeito e piora o outro.

E olhe o p50: não mudou em nenhum. A média e a mediana escondem um problema em 1 de cada 10.

## Pergunte a Quem Usa

Se só quem usa vê, use o que ele vê. Quem chama já sabe como foi cada resposta. O balanceador anota as últimas 20 de cada servidor, e quem tem metade ruim sai por alguns segundos:

| | Erros |
|---|---|
| menos conexões | 63,4% |
| menos conexões, mais retirada por resultado | **0,2%** |

Isso se chama **outlier detection**, ou verificação de saúde passiva, e o Envoy, as service meshes e muitos balanceadores têm pronto. Costuma vir desligado.

Dois limites são obrigatórios:

- **Um máximo de servidores retirados**, por exemplo 30%. Se o problema está no banco, todos parecem ruins, e tirar todos piora tudo.
- **Voltar aos poucos.** Depois do tempo, deixe receber poucas requisições antes de confiar de novo.

No meu teste com o servidor lento, a retirada o levou de 10% para 1% do tráfego, e o p99 continuou em 1 segundo. Para descobrir que ele é lento, é preciso esperar as respostas lentas. Contra lentidão, um timeout curto e requisições duplicadas ajudam mais: veja `retries-backoff-and-hedged-requests`.

## Enxergar no Painel

- **Separe por instância.** A taxa de erros do serviço diz 2%. Por instância, é 0% em nove e 20% em uma. O mesmo vale para zona, versão e cliente.
- **Compare cada uma com as irmãs.** "Esta está diferente das outras?" acha mais do que um limite fixo.
- **Meça de fora.** Um robô que faz uma compra de verdade a cada minuto vê o que o usuário vê.
- **Meça em quem chama.** O que nem chega ao servidor não aparece nas métricas dele.
- **Acredite nas reclamações.** Se o painel está verde e os usuários reclamam, o painel está errado.

## Trade-offs

- **Retirar automaticamente pode tirar um saudável.** Com poucas requisições, 10 erros podem ser azar, ou um cliente mandando algo inválido. Conte só erros que são culpa do servidor (5xx e timeouts, não 4xx).
- **Exige volume.** Um serviço com 1 requisição por minuto não tem dados suficientes. Use o robô externo.
- **Um serviço pequeno, com 2 instâncias, ganha pouco.** Tirar uma é tirar metade.
- **Reiniciar resolve e apaga as provas.** Antes disso, tire a instância do tráfego, e mantenha viva para quem vai investigar.
- **A dependência também pode estar cinza.** O banco, o DNS, a rede entre duas zonas. A pergunta é a mesma: o que vê quem usa?

## Perguntas de Entrevista

- Por que um servidor com a verificação de saúde verde falha em requisições reais?
- O que acontece com "menos conexões abertas" quando um servidor começa a falhar muito rápido?
- Qual é o risco de fazer a verificação de saúde testar o banco?
- Por que a retirada automática deve ter um número máximo de servidores?
- Como você acharia uma instância com problema entre 200, se a média do serviço está normal?

## Referências

- [Huang et al., "Gray Failure: The Achilles' Heel of Cloud-Scale Systems" (HotOS 2017)](https://www.microsoft.com/en-us/research/publication/gray-failure-achilles-heel-cloud-scale-systems/)
- [Dean and Barroso, "The Tail at Scale" (Communications of the ACM, 2013)](https://research.google/pubs/the-tail-at-scale/)
