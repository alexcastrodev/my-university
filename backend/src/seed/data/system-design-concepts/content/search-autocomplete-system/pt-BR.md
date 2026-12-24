---
version: 1.1
updatedAt: 2026-12-24
title: "Projetando um Sistema de Autocomplete de Busca"
description: "Para uma letra, procurar os 5 mais populares levou 11,8 ms. Com a resposta pronta, 0,1 ms, em uma tabela de 12 MB. Autocompletar no PostgreSQL, os cuidados na tela, e quando uma estrutura especializada vale a pena."
difficulty: Intermediate
readingTime: 5
tags:
  - Estruturas de Dados
  - Caching
  - Processamento em Batch
  - Escalabilidade
prerequisites:
  - Estrutura de dados trie
  - Fundamentos de caching
related:
  - label: Caching Strategies and CDNs
    slug: caching-strategies-and-cdns
  - label: Batch Processing in Distributed Systems
    slug: batch-processing-in-distributed-systems
  - label: Load Balancing Strategies
    slug: load-balancing-strategies
---

## Visão Geral

O usuário digita `a` e quer as 5 buscas mais populares que começam assim. Em 1 milhão de termos, cerca de 60 mil começam com uma dada letra. Achar todos e ordenar levou **11,8 ms**. Com a resposta calculada antes, **0,1 ms**.

Parece pouco, mas cada pessoa faz um pedido por tecla. Esta lição mostra um projeto simples que aguenta muito tráfego.

Fiz os testes com o PostgreSQL 18 e 1 milhão de termos, cuja primeira letra varia entre 16.

## A Conta

10 milhões de pessoas, 10 buscas por dia, 20 letras cada:

`10.000.000 x 10 x 20 / 86.400 = cerca de 23.000 pedidos por segundo`

A primeira economia não é no servidor. Espere 150 ms depois da última tecla antes de pedir (*debounce*). Quem digita rápido faz um ou dois pedidos, e não 20.

## O Caminho Simples

```sql
CREATE INDEX ON term (t text_pattern_ops);

SELECT t FROM term
WHERE t LIKE 'abc%'
ORDER BY n DESC LIMIT 5;
```

| Digitado | Achar e ordenar | Resposta pronta |
|---|---|---|
| `a` | **11,8 ms** | 0,1 ms |
| `ab` | 1,2 ms | 0,2 ms |
| `abc` | 0,2 ms | 0,1 ms |
| `abcd` | 0,1 ms | 0,1 ms |

O problema está só nos curtos. A partir de três letras, o índice basta.

## A Resposta Pronta

Calcule antes os 5 melhores de cada começo com até 4 letras:

```sql
CREATE TABLE prefix (p text PRIMARY KEY, top text[]);
```

Ocupou 12 MB, com o índice. Cabe na memória de cada servidor, então o pedido nem precisa ir ao banco.

```mermaid
flowchart LR
    U["Digita 'ab'"] --> C["Cache do navegador"]
    C --> S["Servidor: tabela pronta na memória"]
    L["Buscas do dia"] --> J["Trabalho: contar e escolher os 5"]
    J -->|"troca tudo de uma vez"| S
```

A resposta de entrevista costuma ser uma **trie**, uma árvore de letras com os melhores em cada nó. É a mesma ideia: a resposta calculada para cada começo. Uma tabela faz isso sem código novo. Para erros de digitação e palavras no meio, use [trigramas](full-text-and-vector-search-indexes) ou um motor de busca.

## Atualizar

Os populares mudam devagar. Um trabalho por dia, ou por hora, basta: conte, calcule tudo em uma tabela nova e troque. Se o assunto do momento importa, dê mais peso às últimas horas.

Você não precisa de todas as buscas: com 1 em cada 100 ao acaso, os populares continuam os mesmos.

## Na Tela

**As respostas podem chegar fora de ordem.** O usuário digita `ab` e depois `abc`. A resposta de `abc` chega primeiro, e a de `ab` depois, e a cobre. Cancele o pedido anterior (`AbortController`), ou ignore a resposta cujo texto não é o atual.

Também:

- Mantenha a lista anterior até a nova chegar, para a tela não piscar.
- Precisa funcionar com o teclado e com leitor de tela (o padrão `combobox` da WAI-ARIA).
- Se o serviço cair, a caixa de busca continua funcionando. Autocompletar é uma ajuda.

## O Que Não Pode Aparecer

As sugestões vêm do que as pessoas digitaram, e pessoas digitam nomes, telefones e documentos. Aceite só termos digitados por **muitas pessoas diferentes**, e mantenha uma lista de palavras bloqueadas. Uma pessoa repetindo uma busca não deve contar várias vezes: é o jeito de plantar uma sugestão.

## Trade-offs

- **Resposta pronta**: muito rápida, e com algumas horas de idade.
- **Calcular na hora**: sempre atual, e pesado com uma letra.
- **Personalizar** por usuário ajuda, e impede um cache para todos.

## Perguntas de Entrevista

- Por que uma letra é mais lenta que quatro?
- Como evitar que uma resposta antiga cubra a nova?
- Por que o *debounce* economiza mais que um servidor mais rápido?
- Como uma sugestão pode revelar os dados de uma pessoa?

## Referências

- [Alex Xu, "System Design Interview – An Insider's Guide, Volume 1" (ByteByteGo, 2020) — Capítulo 13, "Design A Search Autocomplete System"](https://bytebytego.com)
- [Prefixy Team, "How We Built Prefixy: A Scalable Prefix Search Service for Powering Autocomplete"](https://medium.com/@prefixyteam/how-we-built-prefixy-a-scalable-prefix-search-service-for-powering-autocomplete-c20f98e2eff1)
- [Elasticsearch Reference — Suggesters (completion suggester for search-as-you-type)](https://www.elastic.co/docs/reference/elasticsearch/rest-apis/search-suggesters)
- [MDN Web Docs — `Cache-Control` header (`private`, `max-age`)](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Cache-Control)
