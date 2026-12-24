---
version: 1.1
updatedAt: 2026-12-24
title: "Design do YouTube"
description: "Converter um vídeo inteiro levou 16 segundos. Cortado em 6 pedaços e em paralelo, 2,9. O caminho de um vídeo: envio, conversão, pedaços de 4 segundos e o player que muda a qualidade sozinho."
difficulty: Advanced
readingTime: 5
tags:
  - Armazenamento de Objetos
  - CDN
  - Streaming de Vídeo
  - Escalabilidade
  - Polyglot Persistence
prerequisites:
  - Object Storage and the Direct-Upload Pattern
  - CDN basics
related:
  - label: "Object Storage and the Direct-Upload Pattern"
    slug: object-storage-and-direct-upload
  - label: "Caching Strategies and CDNs"
    slug: caching-strategies-and-cdns
  - label: "Chunked Upload, Deduplication, and Delta Sync"
    slug: chunked-upload-deduplication-and-delta-sync
  - label: "Polyglot Persistence"
    slug: polyglot-persistence
---

## Visão Geral

Converti um vídeo de 1 minuto para 720p com o `ffmpeg`, usando um processador por tarefa:

| Como | Tempo |
|---|---|
| O vídeo inteiro | 16,1 s |
| 6 pedaços de 10 segundos, ao mesmo tempo | **2,9 s** |

O resultado tem os mesmos 1.800 quadros e quase o mesmo tamanho. Esta é a ideia principal de uma plataforma de vídeo: **cortar**. Cortar para enviar, para converter e para assistir.

Fiz os testes com o ffmpeg 9 em um notebook, com um vídeo sintético.

## O Caminho de um Vídeo

```mermaid
flowchart LR
    U["Celular"] -->|"direto, em pedaços"| O[("Originais")]
    O --> C["Cortar"]
    C --> W1["Converter o pedaço 1"]
    C --> W2["Converter o pedaço 2"]
    W1 --> P[("Pedaços prontos")]
    W2 --> P
    P --> N["CDN"]
    N --> V["Player"]
```

O seu servidor cuida só dos dados: título, autor, estado. Os bytes do vídeo nunca passam por ele: veja [Envio Direto](object-storage-and-direct-upload).

## Converter

As pessoas mandam qualquer formato. Você precisa de vários tamanhos em um formato que todos tocam:

| | Taxa típica | 1 hora |
|---|---|---|
| 1080p | 5 Mbit/s | 2,25 GB |
| 720p | 2,5 Mbit/s | 1,1 GB |
| 480p | 1 Mbit/s | 450 MB |
| 240p | 0,3 Mbit/s | 135 MB |

É a parte mais cara em processamento, e pode esperar. Use uma fila e máquinas baratas que podem ser interrompidas: se uma cair, só o pedaço dela é refeito.

Libere o vídeo assim que o 480p estiver pronto, e continue com os outros.

Formatos mais novos, como o AV1, gastam menos rede e demoram muito mais para converter. Vale a pena para os vídeos que muitos assistem, e não para todos.

## Assistir

O player baixa uma lista (HLS ou DASH) e depois pedaços de alguns segundos. A cada pedaço ele pode mudar a qualidade, de acordo com a rede:

```bash
ffmpeg -i original.mp4 -vf scale=-2:720 -c:v libx264 -crf 23 -c:a aac \
  -force_key_frames 'expr:gte(t,n_forced*4)' \
  -f hls -hls_time 4 -hls_playlist_type vod 720p.m3u8
```

A linha `-force_key_frames` importa. Um pedaço só pode começar em um quadro completo. Sem ela, pedi pedaços de 4 segundos e recebi de **8,3**. Com ela, exatamente 4. Todas as qualidades precisam ser cortadas nos mesmos instantes, ou a troca dá um salto.

Pedaços menores começam antes e trocam mais rápido, e fazem mais pedidos e comprimem pior. De 2 a 6 segundos é o comum.

## Se For Só um Arquivo

Para um vídeo curto em uma página, um MP4 basta, com um cuidado. O índice do arquivo é gravado **no fim**: no meu, no byte 10.714.043 de 10.735.558. O navegador precisa dele para começar. Com `-movflags +faststart`, ele vai para o byte 36.

## A Conta

1 milhão de visualizações de 10 minutos em 720p são cerca de 190 TB de rede. A 0,02 dólar por GB, **3.750 dólares**. O armazenamento do mesmo vídeo custa centavos.

Portanto a rede é a conta, e não o disco. Os vídeos populares ficam na CDN. Os que quase ninguém assiste podem vir de um armazenamento mais barato, com menos qualidades.

## Antes de Publicar

- **Converta em um ambiente isolado**, sem rede e com limites. O arquivo vem de desconhecidos, e programas de vídeo já tiveram muitas falhas.
- **Confira o conteúdo**: direitos autorais e violência, com análise automática e pessoas.
- **Visualizações**: aproximadas e depois. Ninguém precisa do número exato na hora.

## Trade-offs

- **Converter tudo**: qualquer aparelho toca, e custa até pelos que ninguém assiste.
- **Converter na primeira visualização**: economiza, e a primeira pessoa espera.
- **Um serviço pronto** (Mux, Cloudflare Stream) custa mais por minuto, e poupa você desta lição inteira.

## Perguntas de Entrevista

- Por que cortar acelera a conversão?
- O que acontece se as qualidades forem cortadas em instantes diferentes?
- Por que um MP4 demora para começar no navegador?
- O que pesa mais na conta: guardar ou enviar?

## Referências

- [Alex Xu, "System Design Interview – An Insider's Guide, Volume 1" (ByteByteGo, 2020) — Chapter 14, "Design YouTube"](https://bytebytego.com)
- [IETF — RFC 8216, "HTTP Live Streaming"](https://datatracker.ietf.org/doc/html/rfc8216)
- [Huang et al. — "SVE: Distributed Video Processing at Facebook Scale" (SOSP 2017)](https://www.cs.princeton.edu/~wlloyd/papers/sve-sosp17.pdf)
- [Netflix Technology Blog — "Content Popularity for Open Connect"](https://netflixtechblog.com/content-popularity-for-open-connect-b86d56f613b)
