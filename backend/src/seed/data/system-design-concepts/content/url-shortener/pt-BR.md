---
version: 1.1
updatedAt: 2026-12-24
title: "Projetando um Encurtador de URLs"
description: "Contando cliques na mesma linha, o PostgreSQL aguentou 5 mil por segundo. Somando na memória antes, o limite sumiu. O projeto de um encurtador de links, com as contas, o código, o cache e o redirecionamento."
difficulty: Beginner
readingTime: 5
tags:
  - Design de API
  - Modelagem de Dados
  - Caching
  - Escalabilidade
prerequisites:
  - APIs REST
  - Noções básicas de Base62 / hashing
related:
  - label: "Distributed ID Generation"
    slug: distributed-id-generation
  - label: "Caching Strategies and CDNs"
    slug: caching-strategies-and-cdns
  - label: "Rate Limiting"
    slug: rate-limiting
---

## Visão Geral

Um encurtador de links tem duas operações: guardar um endereço e redirecionar. A tabela é pequena e a busca é por chave. A dificuldade aparece onde quase ninguém olha: **o contador de cliques**. Quando um link fica famoso, todos os cliques querem alterar a mesma linha.

Fiz os testes com o PostgreSQL 18 e 20 conexões.

## A Conta Antes do Desenho

Suponha 100 milhões de links novos por dia e 10 leituras para cada escrita:

| | Conta | Resultado |
|---|---|---|
| Escritas | 100 milhões / 86.400 s | 1.160 por segundo |
| Leituras | 10 vezes | 11.600 por segundo |
| Em 10 anos | 100 milhões x 3.650 | 365 bilhões de links |
| Espaço, com 100 bytes cada | | 36,5 TB |

A maioria dos projetos reais tem mil vezes menos. Aí um PostgreSQL basta, e o resto desta lição vira duas páginas.

## O Projeto

```mermaid
flowchart LR
    U["Navegador"] -->|"GET /zn9edcu"| A["Servidor"]
    A --> C[("Cache")]
    C -->|"não achou"| D[("Banco")]
    A -->|"302 + endereço"| U
    A -.->|"clique, depois"| Q["Fila ou memória"]
    Q -.-> S[("Estatísticas")]
```

```sql
CREATE TABLE short_urls (
  code       text PRIMARY KEY,
  long_url   text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
```

**O código.** Sete caracteres com letras e dígitos dão 3,5 trilhões de combinações. Sorteie um e deixe a chave primária recusar os repetidos: veja [Geração Distribuída de IDs](distributed-id-generation).

**O cache.** Poucos links recebem quase tudo. Em uma simulação com uma distribuição comum (Zipf) e 1 milhão de links:

| Links no cache | Acessos atendidos |
|---|---|
| 0,1% | 52% |
| 1% | 68% |
| 10% | 84% |

Como um link não muda, o cache é fácil: não há o que atualizar.

## 301 ou 302

| | O navegador lembra? | Cliques contados | Dá para mudar o destino |
|---|---|---|---|
| `301` permanente | sim | só o primeiro de cada pessoa | não, para quem já visitou |
| `302` temporário | não | todos | sim |

Use `302`, com `Cache-Control: no-store`, se quer estatísticas ou precisa bloquear um link malicioso. Com `301`, quem já abriu vai direto, sem passar por você.

## Contar os Cliques

| Como | Cliques por segundo |
|---|---|
| `UPDATE ... SET clicks = clicks + 1` na mesma linha | 5.452 |
| `INSERT` de uma linha por clique | 23.375 |
| Somar na memória e gravar a cada 100 ms | 777.000 |

Na primeira, cada clique espera o anterior soltar a linha. Na última, se o servidor cair, até 100 ms de cliques se perdem. Para estatísticas, quase sempre é aceitável.

E nunca faça o redirecionamento esperar a contagem.

## Segurança

Esta é a parte que as entrevistas esquecem e que derruba o serviço:

- **Aceite só `http` e `https`.** Sem isso, entram `javascript:` e `data:`.
- **Recuse o seu próprio domínio**, para não criar um círculo sem fim.
- **Confira em listas de sites maliciosos**, na criação e depois. Encurtadores são a ferramenta favorita de quem manda golpes.
- **Limite as criações** por usuário: veja [Rate Limiting](rate-limiting).
- **Os links são públicos.** Alguém vai testar códigos. Um código sorteado dificulta, e não protege um documento secreto.

## Trade-offs

- **Código sorteado**: não revela a quantidade nem o próximo, e precisa lidar com repetições.
- **Código de um contador**: nunca repete, e qualquer um percorre todos os links.
- **302**: dados de cada clique, e todo o tráfego passa por você.

## Perguntas de Entrevista

- Por que um link famoso para o contador de cliques?
- Quando o `301` prejudica o produto?
- Quantos caracteres o código precisa ter para 365 bilhões de links?
- O que você confere antes de aceitar um endereço?

## Referências

- [Alex Xu, "System Design Interview – An Insider's Guide, Volume 1" (ByteByteGo, 2020) — Capítulo 8, "Design A URL Shortener"](https://bytebytego.com)
- [MDN Web Docs — Redirections in HTTP](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Redirections)
- [IETF RFC 9110 — HTTP Semantics, §15.4 Redirection 3xx](https://www.rfc-editor.org/rfc/rfc9110#name-redirection-3xx)
- [Google Search Central — Redirects and Google Search](https://developers.google.com/search/docs/crawling-indexing/301-redirects)
