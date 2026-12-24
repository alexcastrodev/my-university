---
version: 1.1
updatedAt: 2026-12-24
title: "Escalabilidade e Manutenibilidade: Parâmetros de Carga e a Tríade Operabilidade-Simplicidade-Evolutibilidade"
description: "O cliente médio tinha 15 itens, e 99% tinham no máximo 10. Um tinha um milhão, e a tela dele levou 36 ms em vez de 0,2. Escolha o número certo antes de crescer, e mantenha o código fácil de mudar."
difficulty: Intermediate
readingTime: 5
tags:
  - Escalabilidade
  - Manutenibilidade
  - Fundamentos
  - Arquitetura
prerequisites:
  - "Escalonamento Horizontal vs. Vertical"
related:
  - label: "Horizontal vs. Vertical Scaling"
    slug: horizontal-vs-vertical-scaling
  - label: "Stateless Services and Decoupling Compute from Data"
    slug: stateless-services-and-decoupling
  - label: "Describing Performance: Latency, Response Time, and Percentiles"
    slug: describing-performance-latency-and-percentiles
---

## Visão Geral

Criei 200 mil clientes no PostgreSQL 18, com 3 milhões de itens, e somei os itens de cada um:

| Cliente | Itens | Tempo da soma |
|---|---|---|
| A média | 15 | |
| 99% deles têm até | 10 | 0,2 ms |
| O maior | **1.000.000** | **36 ms** |

A média é **maior** do que têm 99% dos clientes. Um só a puxou. Quem projeta olhando a média projeta para alguém que não existe, e se surpreende com o maior cliente, que costuma ser o que mais paga.

"Este sistema é escalável?" não tem resposta. A pergunta certa: **o que cresce, e o que quebra primeiro quando dobrar?**

## Ache o Número Que Dói

"Mil usuários" diz pouco. Estes dizem mais:

| Sistema | O número que costuma doer |
|---|---|
| Rede social | seguidores da pessoa mais popular |
| Chat | pessoas na mesma sala |
| Loja | pedidos do **mesmo produto** no mesmo instante |
| Sistema de empresa | linhas do maior cliente |
| Arquivos | tamanho do maior |

Eles têm algo em comum: são sobre **concentração**, e não sobre o total. O total se divide entre máquinas. Uma única linha com todo mundo em cima não.

## Duas Perguntas

1. Se a carga dobrar e as máquinas ficarem iguais, quanto mais lento fica?
2. Se a carga dobrar, quantas máquinas a mais para manter o mesmo tempo?

Se a resposta da segunda for "o dobro", ótimo. Se for "quatro vezes", algo está sendo compartilhado. Veja [Escala Vertical e Horizontal](horizontal-vs-vertical-scaling).

Meça, com dados de teste que tenham a **forma desigual** dos dados reais. Um teste com 15 itens para cada um passaria.

## O Que as Máquinas Podem Compartilhar

| Compartilham | Exemplo | Limite |
|---|---|---|
| Tudo | uma máquina grande | a maior à venda |
| O disco | bancos na nuvem, com armazenamento separado | quem escreve costuma ser um |
| Nada | dados divididos entre máquinas | juntar dados de duas delas |

Comece pela primeira. Ela vai mais longe do que parece.

## Não Construa para Um Milhão

Preparar para 1.000 vezes a carga atual custa meses, e costuma preparar para o problema errado: só o crescimento mostra o que dói. Uma regra prática: projete para **10 vezes** o hoje, e saiba o que mudaria em 100.

O que vale fazer cedo é o que é caro mudar depois: identificadores, o formato dos eventos, a qual cliente cada linha pertence.

## Fácil de Manter

A maior parte do custo de um sistema vem depois do lançamento: corrigir, atualizar, entender. Três qualidades:

**Fácil de operar.** Quem está de plantão descobre o que está acontecendo, volta uma versão em um minuto, e não precisa conhecer um comando secreto.

**Simples.** Há dois tipos de complexidade:

| | Exemplo | O que fazer |
|---|---|---|
| Do problema | regras de imposto são complicadas | aceitar, e isolar em um lugar |
| Criada por nós | cinco serviços para um formulário | remover |

**Fácil de mudar.** Ninguém adivinha o futuro. O que ajuda é poder mudar com confiança: testes, entregas pequenas e partes que sabem pouco umas das outras.

Um teste: quanto tempo uma pessoa nova leva para publicar uma mudança pequena?

```mermaid
flowchart LR
    A["O que cresce?"] --> B["Medir com dados desiguais"]
    B --> C["O que quebra primeiro?"]
    C --> D["Corrigir só isso"]
    D --> A
```

## Trade-offs

- **Preparar cedo** evita uma reescrita, e atrasa o que os clientes querem hoje.
- **Abstrações** escondem detalhes que não importam. A errada esconde o que importa, e é pior que código repetido.
- **Mais velocidade** muitas vezes custa simplicidade. Peça uma medida antes de aceitar.

## Perguntas de Entrevista

- Por que a média pode ser maior do que têm 99%?
- Que número você acompanharia em um chat?
- O que vale decidir cedo, mesmo com poucos usuários?
- Qual é a diferença entre a complexidade do problema e a que nós criamos?

## Referências

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2ª Edição (O'Reilly) — Capítulo 2, "Defining Nonfunctional Requirements", seções "Scalability" e "Maintainability"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- [Michael Stonebraker — "The Case for Shared Nothing" (HPTS, 1985)](https://dsf.berkeley.edu/papers/hpts85-nothing.pdf)
- [Frederick P. Brooks Jr. — "No Silver Bullet: Essence and Accidents of Software Engineering" (IEEE Computer, 1987)](https://ieeexplore.ieee.org/document/1663532)
- [Google SRE Book — Monitoring Distributed Systems](https://sre.google/sre-book/monitoring-distributed-systems/)
