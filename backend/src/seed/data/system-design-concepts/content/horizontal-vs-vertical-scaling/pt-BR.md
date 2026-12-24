---
version: 1.1
updatedAt: 2026-12-24
title: Escalabilidade Horizontal vs. Vertical
description: "Com 8 processos, um cálculo foi de 167 para 1.222 por segundo. Gravando na mesma linha, caiu de 5.747 para 4.127. Quando mais máquinas ajudam, quando atrapalham, e por que uma maior muitas vezes é a melhor resposta."
difficulty: Beginner
readingTime: 4
tags:
  - Escalabilidade
  - Fundamentos
  - Load Balancing
  - Infraestrutura
prerequisites:
  - Noções básicas de rede cliente-servidor
  - Load Balancing Strategies
related:
  - Load Balancing Strategies
  - Stateless Services and Decoupling Compute from Data
  - CAP Theorem
---

## Visão Geral

O sistema está lento. Você compra uma máquina maior (**vertical**) ou mais máquinas (**horizontal**)? Aumentei o número de processos de um servidor em Node.js 24 em dois tipos de pedido:

| Processos | Um cálculo pesado | Alterar a mesma linha do banco |
|---|---|---|
| 1 | 167/s | **5.747/s** |
| 2 | 287/s | 5.097/s |
| 4 | 605/s | 5.084/s |
| 8 | **1.222/s** | 4.127/s |

O cálculo cresceu 7 vezes. O segundo ficou **pior**: 8 processos disputam a mesma linha, e mais disputa não deixa a linha mais rápida.

Então a primeira pergunta não é "quantas máquinas?". É "**onde está a fila?**".

## Os Dois Caminhos

```mermaid
flowchart LR
    subgraph V["Vertical"]
      A["4 processadores"] --> B["32 processadores"]
    end
    subgraph H["Horizontal"]
      L["Balanceador"] --> S1["4"]
      L --> S2["4"]
      L --> S3["4"]
    end
```

| | Vertical | Horizontal |
|---|---|---|
| Mudanças no código | nenhuma | nada de estado no servidor |
| Limite | a maior máquina à venda | a parte que todos compartilham |
| Se uma falhar | para tudo | as outras continuam |
| Atualizar | com parada | uma por vez |

## Vá de Vertical Primeiro, no Banco

Um servidor com 64 processadores e 512 GB de memória existe em qualquer nuvem, e aguenta muito mais do que as pessoas imaginam. Dividir um banco entre máquinas traz mudanças que nunca acabam: veja [Sharding](sharding-strategies-rebalancing-and-secondary-indexes).

Em ordem: índice e consulta, máquina maior, cópias para leitura, e só depois dividir.

## Vá de Horizontal na Aplicação

Os servidores da aplicação são fáceis de multiplicar, se não guardarem nada: veja [Serviços sem Estado](stateless-services-and-decoupling). E tenha **pelo menos dois** desde o começo, mesmo com pouco tráfego. Não é por velocidade. É para atualizar e falhar sem parar.

## A Parte Que Não Se Divide

Se 5% do trabalho precisa ser feito por um de cada vez, 20 máquinas não são 20 vezes mais rápidas. O limite é 20 vezes com **infinitas** máquinas (lei de Amdahl), e com 20 são 10 vezes.

E tudo tem um custo de coordenar. Na tabela, de 1 a 8 processos na mesma linha, coordenar custou mais que o trabalho.

Antes de adicionar servidores, conte as **conexões**. 30 servidores com 20 conexões cada são 600 no PostgreSQL. Acima de algumas centenas, use um PgBouncer.

## Escala Automática

Ela cria servidores quando o uso sobe, e remove quando desce. Quatro ajustes:

- **Escolha o sinal certo.** Para processamento, CPU em 60%. Para trabalhadores de fila, o tamanho da fila. A CPU fica baixa quando o servidor só espera o banco.
- **Suba rápido, desça devagar.** Senão ele sobe e desce o tempo todo.
- **Não resolve um pico instantâneo.** Iniciar leva de segundos a minutos. Para a promoção das 20h, aumente às 19h30.
- **Ponha um máximo.** Se o problema é o banco, mais servidores pioram, e um ataque vira uma fatura.

## Trade-offs

- **Vertical**: imediato e simples, com um teto e um único ponto de falha.
- **Horizontal**: cresce e tolera falhas, e exige código sem estado e um balanceador.
- **A maioria usa os dois**: muitos servidores pequenos na aplicação, e um banco grande.

## Perguntas de Entrevista

- Por que mais processos deixaram a escrita mais lenta?
- O que precisa mudar no código para usar vários servidores?
- Por que ter dois servidores com pouco tráfego?
- Quando a escala automática piora um problema?

## Referências

- [AWS — What Is Amazon EC2 Auto Scaling?](https://docs.aws.amazon.com/autoscaling/ec2/userguide/what-is-amazon-ec2-auto-scaling.html)
- [Google Cloud — Autoscaling groups of instances](https://cloud.google.com/compute/docs/autoscaler)
- [Kubernetes Documentation — Horizontal Pod Autoscaling](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/)
- Martin L. Abbott e Michael T. Fisher, *The Art of Scalability* (Addison-Wesley, 2nd Edition) — sobre o AKF Scale Cube e eixos de escala
