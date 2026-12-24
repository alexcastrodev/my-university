---
version: 1.1
updatedAt: 2026-12-24
title: "Projetando um Web Crawler"
description: "Com uma fila única, 100 trabalhadores atacaram o mesmo site ao mesmo tempo. O projeto de um crawler: uma fila por site, endereços repetidos, 2 milhões deles em 2,4 MB, e as armadilhas que nunca acabam."
difficulty: Advanced
readingTime: 5
tags:
  - Sistemas Distribuídos
  - Processamento em Batch
  - Tolerância a Falhas
  - Escalabilidade
prerequisites:
  - Fundamentos de HTTP/DNS
  - label: "Message Brokers: Queues vs. Log-Based Streaming"
    slug: message-brokers-queues-vs-logs
related:
  - label: "Message Brokers: Queues vs. Log-Based Streaming"
    slug: message-brokers-queues-vs-logs
  - label: "The Trouble with Distributed Systems: Partial Failures, Clocks, and Pauses"
    slug: distributed-systems-partial-failures
  - label: Rate Limiting
    slug: rate-limiting
  - label: Batch Processing in Distributed Systems
    slug: batch-processing-in-distributed-systems
---

## Visão Geral

Um crawler baixa uma página, acha os links e repete. Cabe em 20 linhas. Na minha simulação, um site com 900 páginas ficou no começo da fila, e os **100 trabalhadores** foram a ele juntos. Para o dono do site, isso é um ataque.

A parte difícil não é baixar. É escolher **o que** baixar, e **quando**. Esta lição mostra o projeto de um crawler que não derruba os outros nem se perde.

Os testes são em Node.js 24.

## A Conta

Para 1 bilhão de páginas por mês, com 500 KB cada:

| | Resultado |
|---|---|
| Páginas por segundo | cerca de 400 |
| Tráfego | 200 MB por segundo |
| Armazenamento por mês | 500 TB, sem compressão |

HTML comprime bem, cerca de 5 vezes ou mais. E guarde só o texto, se ele bastar para você.

## O Projeto

```mermaid
flowchart TB
    F["Filas, uma por site"] --> D["Baixar"]
    D --> P["Ler a página"]
    P --> S[("Guardar")]
    P --> L["Extrair links"]
    L --> N["Normalizar"]
    N --> V{"Já vi?"}
    V -->|"não"| F
    V -->|"sim"| X["Ignorar"]
```

## Respeite os Sites

| | Pedidos ao mesmo tempo ao mesmo site |
|---|---|
| Fila única, 100 trabalhadores | **100** |
| Uma fila por site | **1** |

Cada site tem a própria fila e uma hora da próxima visita permitida. Os trabalhadores pegam um site cuja hora chegou, e não uma página.

Outras regras:

- **Leia o `robots.txt`** e obedeça. É um padrão (RFC 9309).
- **Identifique-se** no `User-Agent`, com um endereço para reclamações.
- **Se o site ficar lento ou responder `429` ou `503`, diminua o ritmo.**
- **Não baixe de novo o que não mudou**: mande `If-None-Match` ou `If-Modified-Since`, e receba `304`.

## A Mesma Página, Muitos Endereços

Estes quatro levam à mesma página:

- `https://Example.com/a?b=2&a=1`
- `https://example.com:443/a?a=1&b=2#top`
- `https://example.com/a?a=1&b=2&utm_source=x`
- `https://example.com/x/../a?a=1&b=2`

```javascript
function normalize(address) {
  const url = new URL(address);
  url.hash = '';
  for (const name of [...url.searchParams.keys()]) {
    if (name.startsWith('utm_')) url.searchParams.delete(name);
  }
  url.searchParams.sort();
  return url.href;
}
```

Depois da função, os quatro viraram um. Endereços diferentes com o **mesmo conteúdo** ainda existem: compare o hash do texto.

## Lembrar o Que Já Viu

| 2 milhões de endereços | Memória | Erro |
|---|---|---|
| Conjunto comum (`Set`) | 272 MB | nenhum |
| Filtro de Bloom, 10 bits cada | **2,4 MB** | 0,82% |

O erro do filtro de Bloom é só em uma direção: ele pode dizer "já vi" sobre uma página nova, e nunca esquece uma que viu. Perder 0,8% das páginas costuma ser aceitável. Se não for, use uma tabela com chave única.

## As Armadilhas

A internet tem páginas sem fim, por acidente ou de propósito:

- **Um calendário** com o link "próximo mês" para sempre.
- **Filtros de uma loja**, que se combinam em milhões de endereços.
- **Arquivos de muitos GB**, e servidores que respondem 1 byte por segundo.
- **Endereços da rede interna.** Um link para `http://169.254.169.254/` pode entregar as credenciais da sua nuvem. Confira o IP **depois** de resolver o nome, e em cada redirecionamento.

Coloque limites em tudo: profundidade, páginas por site, tamanho, tempo e número de redirecionamentos.

## Escolher a Ordem

Sempre haverá mais endereços que capacidade. Dê prioridade a páginas importantes e às que mudam muito: a capa de um jornal a cada poucos minutos, uma página de 2010 uma vez por mês.

Muitos sites precisam de JavaScript para mostrar o conteúdo. Abrir um navegador de verdade é muito mais lento e caro, então faça isso só quando o HTML comum vier vazio.

## Trade-offs

- **Ir devagar por site** respeita os outros, e exige muitos sites para usar toda a capacidade.
- **Um filtro de Bloom** economiza memória, e perde algumas páginas.
- **Antes de escrever um**, veja se o site oferece uma API, ou se o Common Crawl já tem os dados.

## Perguntas de Entrevista

- Por que usar uma fila por site?
- Em que direção o filtro de Bloom erra, e por que isso é aceitável aqui?
- Como evitar baixar a mesma página com quatro endereços?
- Como um crawler pode entregar as credenciais da sua nuvem?

## Referências

- [Alex Xu, "System Design Interview – An Insider's Guide, Volume 1" (ByteByteGo, 2020) — Capítulo 9, "Design A Web Crawler"](https://bytebytego.com)
- [Allan Heydon e Marc Najork, "Mercator: A Scalable, Extensible Web Crawler" — World Wide Web 2(4), 1999](https://link.springer.com/article/10.1023/A:1019213109274)
- [Christopher Olston e Marc Najork, "Web Crawling" — Foundations and Trends in Information Retrieval 4(3), 2010](https://www.nowpublishers.com/article/Details/INR-017)
- [IETF, "RFC 9309 — Robots Exclusion Protocol"](https://www.rfc-editor.org/rfc/rfc9309.html)
