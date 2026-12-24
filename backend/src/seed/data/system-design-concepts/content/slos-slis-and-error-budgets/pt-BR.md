---
version: 1.1
updatedAt: 2026-12-24
title: "SLIs, SLOs e Error Budgets"
description: "Um erro de 0,2% o mês todo gastou o dobro do orçamento, e o alerta comum nunca tocou. Um minuto com 20% não gastou quase nada, e acordou todo mundo. Como escolher uma meta e alertar pelo que ela custa."
difficulty: Intermediate
readingTime: 5
tags:
  - Confiabilidade
  - Observabilidade
  - SRE
  - Monitoramento
  - Sistemas Distribuídos
prerequisites:
  - label: "Describing Performance: Latency, Response Time, and Percentiles"
    slug: describing-performance-latency-and-percentiles
  - label: "Reliability and Fault Tolerance: Faults vs. Failures"
    slug: reliability-and-fault-tolerance
related:
  - label: "Distributed Tracing and Observability"
    slug: distributed-tracing-and-observability
  - label: "Scalability and Maintainability: Load Parameters and the Operability-Simplicity-Evolvability Triad"
    slug: scalability-and-maintainability-principles
  - label: "Designing a Metrics Monitoring and Alerting System"
    slug: metrics-monitoring-and-alerting-system
  - label: "Circuit Breakers and Bulkheads"
    slug: circuit-breakers-and-bulkheads
---

## Visão Geral

O alerta de sempre: "avise se os erros passarem de 5%". Simulei um mês de um serviço com meta de 99,9%, em quatro situações:

| O que aconteceu | Orçamento gasto | Alerta de 5% |
|---|---|---|
| 0,2% de erros o mês todo | **200%** | **nunca** |
| 5% por 3 horas | 21% | nunca |
| Tudo parado por 10 minutos | 23% | na hora |
| Um minuto com 20% | 0,5% | **acordou todo mundo** |

A pior das quatro passou em silêncio. A mais inofensiva acordou a equipe. O alerta olhou o tamanho do momento, e não **quanto ele custa ao usuário**.

## Três Siglas

- **SLI**, a medida: os pedidos bons divididos pelos válidos.
- **SLO**, a meta: "99,9% em 30 dias".
- **SLA**, o contrato: o que você paga se não cumprir. Sempre mais folgado que a meta.

O que sobra da meta é o **orçamento de erros**:

| Meta | Pode falhar em 30 dias |
|---|---|
| 99% | 7 h 12 min |
| 99,9% | **43 min** |
| 99,99% | 4 min 19 s |

Com 99,99%, até uma pessoa acordar e abrir o computador, o mês acabou. Só é possível com recuperação automática.

## Escolher a Medida

Comece pelo que o usuário tenta fazer, e não pelos servidores. "CPU em 90%" não é problema se as páginas abrem.

> Das tentativas de finalizar uma compra, a fração que respondeu sem erro em menos de 1 segundo.

Essa frase define a medida. Ponha o tempo dentro: para o usuário, lento é quebrado. E não conte como falha o que é erro dele, como uma senha errada.

Duas ou três bastam: finalizar a compra, abrir o produto, buscar.

## Alertar pela Velocidade do Gasto

Se o orçamento acabaria exatamente no fim do mês, a velocidade é 1. Em 14,4, ele acaba em dois dias. O livro de SRE do Google sugere:

| Velocidade | Olhando | Já gastou | Faça |
|---|---|---|---|
| 14,4 | 1 hora (e os últimos 5 min) | 2% | acorde alguém |
| 6 | 6 horas (e os últimos 30 min) | 5% | acorde alguém |
| 1 | 3 dias (e as últimas 6 h) | 10% | abra uma tarefa |

Na mesma simulação:

| | Avisou |
|---|---|
| 5% por 3 horas | depois de **17 minutos** |
| Tudo parado | na hora |
| 0,2% o mês todo | no terceiro dia, como tarefa |
| Um minuto com 20% | não avisou |

A janela curta existe para o alerta parar assim que o problema acaba.

Com poucos pedidos, um erro já é 5%. Nesse caso, use uma janela maior ou gere pedidos artificiais.

## Para Que Serve o Orçamento

Ele acaba com a discussão entre "lançar mais rápido" e "não mexe":

```mermaid
flowchart LR
    A{"Há orçamento?"} -->|"sim"| B["Lançar, experimentar"]
    A -->|"não"| C["Corrigir o que falha"]
    C --> A
    B --> A
```

Só funciona se for combinado **antes**, com o negócio, o que acontece quando acabar. E orçamento sobrando todo mês também é um recado: talvez vocês estejam lentos e cuidadosos demais, ou a meta é fácil demais.

## Que Meta

- **Não 100%.** A conexão do usuário falha mais que isso, e cada nove custa muito mais.
- Olhe os últimos três meses e comece um pouco abaixo do que você já tem.
- **O que você usa limita você.** Com um provedor de pagamento em 99,9%, sua compra não chega a 99,99%, a menos que funcione sem ele.

## Trade-offs

- **Meta alta**: mais confiança, e menos entregas.
- **Alerta por velocidade**: menos chamados falsos, e mais difícil de explicar que "mais de 5%".
- **Para um produto pequeno**, um SLO no caminho principal vale mais que um painel com trinta.

## Perguntas de Entrevista

- Por que o alerta de 5% não viu o pior caso?
- O que significa uma velocidade de 14,4?
- O que fazer quando o orçamento acaba?
- Por que 99,99% praticamente exclui a intervenção humana?

## Referências

- [Chris Jones, John Wilkes, e Niall Murphy com Cody Smith — Google SRE Book, Capítulo 4, "Service Level Objectives"](https://sre.google/sre-book/service-level-objectives/)
- [Steven Thurgood e David Ferguson com Alex Hidalgo e Betsy Beyer — Google SRE Workbook, Capítulo 2, "Implementing SLOs"](https://sre.google/workbook/implementing-slos/)
- [Steven Thurgood com Jess Frame, Anthony Lenton, Carmela Quinito, Anton Tolchanov, e Nejc Trdin — Google SRE Workbook, Capítulo 5, "Alerting on SLOs"](https://sre.google/workbook/alerting-on-slos/)
