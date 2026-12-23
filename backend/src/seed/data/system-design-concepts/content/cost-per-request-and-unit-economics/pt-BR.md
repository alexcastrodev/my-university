---
version: 1.0
updatedAt: 2026-12-23
title: "Custo por requisição: achar o que faz a conta"
description: "Comprimir a resposta gastou 3 centavos de CPU e poupou 12 dólares de rede, por milhão de requisições. Como dividir a conta pelo trabalho feito, e descobrir onde vale a pena otimizar."
difficulty: Intermediate
readingTime: 8
tags:
  - Custo
  - Desempenho
  - Capacidade
  - Nuvem
prerequisites: []
related:
  - label: "Investigating Performance with the USE Method"
    slug: performance-investigation-with-the-use-method
  - label: "Back-of-the-Envelope Capacity Estimation"
    slug: back-of-envelope-capacity-estimation
  - label: "Cloud vs. Self-Hosting, and When to Distribute at All"
    slug: cloud-vs-self-hosting-tradeoffs
---

## Visão Geral

A conta da nuvem foi de 4 para 6 mil dólares. É ruim? Depende: se o número de clientes dobrou, é uma ótima notícia. O total, sozinho, não diz nada.

O **custo por requisição** (ou por pedido, por cliente, por relatório) divide a conta pelo trabalho feito. Ele responde três perguntas que o total não responde: estamos melhorando ou piorando? Qual função custa mais do que rende? E onde vale a pena otimizar?

## A Conta

```text
custo por requisição = custo por hora / requisições por hora
```

Um serviço custa 0,40 dólar por hora e responde 100 requisições por segundo, 360.000 por hora. São **1,11 dólar por milhão**. É melhor falar em milhões, porque o custo de uma requisição tem zeros demais para alguém comparar.

Inclua tudo o que existe por causa dela: máquinas, banco, cache, tráfego, logs, APIs externas. A surpresa costuma estar nos três últimos.

## Um Exemplo: Vale a Pena Comprimir?

Um endpoint devolve uma lista de 1.000 produtos, 164 KB de JSON. Medi o tempo de CPU do `gzip` em três níveis, e apliquei os preços públicos da AWS na Virgínia do Norte, em dezembro de 2026: 0,04048 dólar por vCPU-hora (Fargate) e 0,09 por GB enviado para a internet.

Por **milhão** de requisições:

| Compressão | Tamanho | CPU por resposta | CPU | Rede | Total |
|---|---|---|---|---|---|
| nenhuma | 164 KB | 0 | US$ 0,00 | US$ 14,72 | **US$ 14,72** |
| nível 1 | 42 KB | 0,62 ms | US$ 0,01 | US$ 3,82 | **US$ 3,83** |
| nível 6 | 31 KB | 3,07 ms | US$ 0,03 | US$ 2,75 | **US$ 2,79** |
| nível 9 | 30 KB | 6,50 ms | US$ 0,07 | US$ 2,69 | **US$ 2,76** |

- Comprimir gasta 3 **centavos** e poupa 12 **dólares**. Quem olha só o gráfico de CPU desligaria.
- Do nível 6 para o 9, a CPU dobra para poupar 6 centavos. É um empate, e o usuário espera 3 ms a mais.
- E há uma pergunta melhor: alguém lê 1.000 produtos? Com 20 por página, a resposta tem 3 KB, ou menos de 1 comprimida. **A requisição mais barata é a que faz menos.**

A conta muda com os preços. Dentro da mesma rede, onde o tráfego é de graça ou quase, comprimir pode ser desperdício. Refaça com os seus.

## Máquinas Ociosas

A outra metade da conta não está no código. A mesma máquina, de 0,40 dólar por hora, poderia responder 1.000 requisições por segundo:

| Uso médio | Requisições por segundo | Custo por milhão |
|---|---|---|
| 10% | 100 | US$ 1,11 |
| 30% | 300 | US$ 0,37 |
| 60% | 600 | US$ 0,19 |

Deixar o código duas vezes mais rápido na primeira linha poupa **nada**, se a máquina continua a mesma. O ganho só aparece na conta quando você desliga alguma coisa: menos instâncias, instâncias menores, ou escala automática.

Mas não mire em 100%. Perto do limite, a fila cresce e a latência explode: veja `queueing-theory-for-backend-developers`. E parte da folga está lá de propósito, para sobreviver à perda de uma zona.

## Onde Olhar Primeiro

Na ordem em que costuma compensar:

1. **O que ninguém usa.** Ambientes de teste ligados à noite, discos sem máquina, snapshots antigos.
2. **Logs e métricas.** Uma linha de log por requisição, de 1 KB, com um milhão de requisições, é 1 GB. A ingestão costuma custar mais que o armazenamento.
3. **Tráfego.** Para a internet, e entre zonas.
4. **Máquinas ociosas.** A tabela acima.
5. **Banco.** Consultas que leem muito, e réplicas que ninguém lê.
6. **Código.** Com um profiler, no endpoint que mais pesa.

A maioria começa pelo último, porque é o mais divertido.

## Como Medir na Prática

- **Marque tudo** com serviço e ambiente. Sem isso, a conta é um número só.
- **Um gráfico**: custo diário dividido por requisições diárias, por serviço. Olhe a tendência, e não o valor.
- **Compare antes e depois de um deploy**, como você faz com a latência.
- **Para um banco compartilhado**, divida pelo tempo total das consultas de cada serviço. É aproximado, e suficiente.

## Trade-offs

- **O seu tempo também custa.** Uma pessoa por uma semana para poupar 50 dólares por mês não se paga em anos. Faça a conta antes de começar.
- **A média esconde.** Um cliente com 100 vezes mais dados pode consumir o lucro dos outros. Se puder, meça por cliente.
- **Barato e frágil sai caro.** Cortar a réplica poupa até o dia da falha. Compare com o custo de ficar parado.
- **Os preços mudam**, e os descontos também. Guarde as medidas (ms, KB) separadas dos preços, para que refazer a conta leve um minuto.
- **Não faça disso uma meta sozinha.** O custo por requisição cai se você receber muitas requisições inúteis. Acompanhe junto com algo que importa ao negócio, como pedidos.

## Perguntas de Entrevista

- A conta da nuvem subiu 50%. Como você descobre se isso é um problema?
- Quando comprimir uma resposta não compensa?
- Você deixou um endpoint duas vezes mais rápido e a conta não mudou. Por quê?
- Como você dividiria o custo de um banco compartilhado por cinco serviços?
- Qual é o risco de mirar em 90% de uso de CPU para economizar?

## Referências

- [FinOps Foundation: Unit Economics](https://www.finops.org/framework/capabilities/unit-economics/)
- [AWS Fargate Pricing](https://aws.amazon.com/fargate/pricing/)
- [Amazon EC2 On-Demand Pricing: Data Transfer](https://aws.amazon.com/ec2/pricing/on-demand/)
