---
version: 1.1
updatedAt: 2026-12-24
title: "Design de um Serviço de Armazenamento e Sincronização de Arquivos"
description: "Um aparelho perguntou o que havia de novo e perdeu uma mudança para sempre, por causa de uma sequência comum. Renomear uma pasta com 200 mil arquivos levou 1,8 s ou 0,6 ms. O projeto de um Dropbox: árvore, lista de mudanças e conflitos."
difficulty: Advanced
readingTime: 5
tags:
  - Sistemas Distribuídos
  - Armazenamento
  - Escalabilidade
  - Consistência
  - Armazenamento de Objetos
prerequisites:
  - label: "Object Storage and the Direct-Upload Pattern"
    slug: object-storage-and-direct-upload
  - label: "Chunked Upload, Deduplication, and Delta Sync"
    slug: chunked-upload-deduplication-and-delta-sync
related:
  - label: "Chunked Upload, Deduplication, and Delta Sync"
    slug: chunked-upload-deduplication-and-delta-sync
  - label: "Object Storage and the Direct-Upload Pattern"
    slug: object-storage-and-direct-upload
  - label: "Designing a Notification System"
    slug: notification-system-design
  - label: "Change Data Capture (CDC)"
    slug: change-data-capture
---

## Visão Geral

Cada aparelho guarda um número: "já vi até a mudança 57". Ao conectar, pede o que veio depois. Parece impossível falhar. Testei com a sequência de costume do banco (`bigserial`):

1. A transação A pega o número 1 e demora.
2. A transação B pega o número 2 e termina.
3. O aparelho pergunta, vê o **2** e anota.
4. A termina. O aparelho pede o que veio depois do 2, e não vem nada.

A mudança A **nunca** chegou. O arquivo fica diferente naquele aparelho para sempre. Esta lição mostra o projeto de um serviço como o Dropbox, e como não cair nisso.

Fiz os testes com o PostgreSQL 18.

## O Projeto

```mermaid
flowchart LR
    A["Notebook da Ana"] -->|"1. pedaços"| O[("Armazenamento de objetos")]
    A -->|"2. versão nova"| M["Metadados"]
    M --> D[("PostgreSQL: árvore e mudanças")]
    M -->|"3. algo mudou"| N["Aviso"]
    N --> B["Celular da Ana"]
    B -->|"4. o que veio depois do 57?"| M
    B -->|"5. pedaços que faltam"| O
```

Os bytes e a árvore são sistemas separados. Os pedaços estão explicados em [Envio em Partes](chunked-upload-deduplication-and-delta-sync). Primeiro sobem os pedaços, e **depois** a versão é registrada. Na ordem contrária, outro aparelho veria um arquivo cujo conteúdo ainda não existe.

O aviso diz só "algo mudou". Se ele se perder, nada acontece: o aparelho pergunta ao abrir e a cada poucos minutos.

## A Árvore

| Renomear uma pasta com 200 mil arquivos | Tempo |
|---|---|
| Cada arquivo guarda o caminho completo | 1.766 ms |
| Cada um guarda o pai e o nome | **0,6 ms** |

Com o pai, uma linha muda. `UNIQUE (parent_id, name)` impede dois arquivos com o mesmo nome na mesma pasta.

Mover uma pasta exige uma conferência: o destino não pode estar dentro da própria pasta. Sem ela, um pedaço inteiro da árvore se desliga.

## A Lista de Mudanças

A solução é um contador **por conta**, alterado na mesma transação que o arquivo:

```sql
WITH a AS (
  UPDATE account SET last_seq = last_seq + 1
  WHERE id = 7
  RETURNING last_seq
)
INSERT INTO change (account_id, seq, node_id, action)
SELECT 7, last_seq, 42, 'renamed' FROM a;
```

O `UPDATE` trava a linha da conta até o fim. A mudança B espera a A, então os números aparecem na ordem em que ficam visíveis. No meu teste, o aparelho recebeu A e B.

O preço é que duas mudanças da **mesma** conta esperam uma pela outra. Como são de uma pessoa ou equipe, não é um problema.

Um arquivo apagado também entra na lista, como `deleted`. Se você só apagar a linha, um aparelho que estava desligado nunca fica sabendo, e pode mandar o arquivo de volta.

## Conflitos

Ana e Bia editam a versão 1 de um arquivo, as duas sem conexão. Cada uma manda a mudança dizendo de qual versão partiu:

`UPDATE document SET version = 2, ... WHERE id = 42 AND version = 1`

A primeira altera uma linha. A segunda altera **zero**: alguém já passou por aqui. Sem essa condição, a última apagaria o trabalho da primeira, sem aviso.

E agora? O serviço não sabe juntar duas planilhas. O Dropbox faz o que é seguro: guarda **as duas**, e a segunda vira "relatório (cópia em conflito de Bia).docx". A pessoa decide. Juntar sozinho exige um formato feito para isso, como no Google Docs.

## Muito Tempo Desligado

Um aparelho volta depois de um ano. Ler um milhão de mudanças é mais lento que começar de novo. Guarde as mudanças por alguns meses. Se o número for mais antigo que isso, mande a árvore atual completa, e o aparelho compara com o que tem.

## Compartilhar

Uma pasta compartilhada pertence a várias contas, então ela tem o **próprio** contador, e cada aparelho acompanha a sua conta mais cada pasta compartilhada. Confira a permissão ao listar e também ao entregar cada arquivo.

## Trade-offs

- **Contador por conta**: a ordem certa, e uma escrita por vez em cada conta.
- **Duas cópias em um conflito**: nada se perde, e a pessoa tem trabalho.
- **Guardar versões antigas**: salva as pessoas de erros e de ransomware, e ocupa espaço. Defina um prazo.

## Perguntas de Entrevista

- Como uma sequência comum pode fazer um aparelho perder uma mudança?
- Por que registrar a versão só depois de enviar os pedaços?
- Por que um arquivo apagado precisa entrar na lista de mudanças?
- O que o `AND version = 1` impede?

## Referências

- [Alex Xu and Sahn Lam, "System Design Interview – An Insider's Guide, Volume 1" (ByteByteGo, 2020) — Capítulo 15, "Design Google Drive"](https://bytebytego.com)
- [Dropbox Tech Blog — "Rewriting the heart of our sync engine"](https://dropbox.tech/infrastructure/rewriting-the-heart-of-our-sync-engine)
- [Dropbox Tech Blog — "Low-latency notification of Dropbox file changes"](https://dropbox.tech/developers/low-latency-notification-of-dropbox-file-changes)
- [Dropbox Help — "What's a conflicted copy?"](https://help.dropbox.com/organize/conflicted-copy)
- [Google Drive API Documentation — "Notifications for resource changes"](https://developers.google.com/workspace/drive/api/guides/push)
- [Shapiro, Preguiça, Baquero, Zawirski — "Conflict-Free Replicated Data Types" (INRIA Research Report, 2011)](https://hal.science/inria-00609399)
