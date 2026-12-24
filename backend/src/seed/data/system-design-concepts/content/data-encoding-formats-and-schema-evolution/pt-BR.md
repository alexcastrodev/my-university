---
version: 1.1
updatedAt: 2026-12-24
title: "Formatos de Codificação de Dados e Evolução de Schema"
description: "Reaproveitei o número de um campo Protobuf apagado, e o nome do usuário apareceu como e-mail, sem erro. JSON, Protobuf e Avro em tamanho, e as regras para mudar um formato com duas versões no ar."
difficulty: Intermediate
readingTime: 6
tags:
  - Modelagem de Dados
  - Serialização
  - Design de API
  - Compatibilidade Retroativa
prerequisites:
  - Noções básicas de formatos JSON/binários
related:
  - label: "Relational vs. Document Data Models"
    slug: relational-vs-document-data-models
---

## Visão Geral

Apaguei o campo `name = 2` de uma mensagem Protobuf e criei `email = 2`. Ao ler uma mensagem antiga, o programa deu `email: "Ana"`. O nome virou o e-mail, **sem nenhum erro**.

Durante uma publicação, a versão antiga e a nova rodam juntas, e uma lê o que a outra gravou. Mensagens em uma fila e linhas no banco podem ter anos. Esta lição compara os formatos e mostra como mudar sem quebrar.

Fiz os testes com o Node.js 24, o `protobufjs` 7 e o `avsc` 5.

## O Tamanho

O mesmo usuário, com 6 campos:

| Formato | 1 usuário | 1.000 usuários | 1.000, com gzip |
|---|---|---|---|
| JSON | 121 bytes | 125 KB | 8,5 KB |
| Protobuf | 62 bytes | 60 KB | 6,6 KB |
| Avro | 57 bytes | 54 KB | 6,4 KB |

Os binários têm a metade do tamanho porque não repetem os nomes dos campos. Com compressão, a vantagem cai muito: na web, JSON com gzip quase sempre basta.

## As Diferenças

| | JSON | Protobuf | Avro |
|---|---|---|---|
| Uma pessoa consegue ler? | sim | não | não |
| Identifica o campo pelo | nome | **número** | **lugar** |
| Para ler, você precisa de | nada | o `.proto` | o esquema de **quem gravou** |
| Comum em | APIs públicas | gRPC, entre serviços | Kafka, arquivos de dados |

O JSON tem as próprias armadilhas:

| Você grava | Volta |
|---|---|
| `9007199254740993` | `9007199254740992` |
| uma data | um texto |
| `NaN` | `null` |

Números grandes e dinheiro devem ir como texto.

Não use o formato da própria linguagem (`Serializable` em Java, `pickle` em Python) para dados que vêm de fora. Ele prende você a uma linguagem, e ler um arquivo malicioso pode executar código.

## Duas Versões ao Mesmo Tempo

```mermaid
flowchart LR
    N1["Versão nova grava"] -->|"compatível para a frente"| O["Versão antiga lê"]
    O2["Versão antiga grava"] -->|"compatível para trás"| N2["Versão nova lê"]
```

- **Para trás**: o código novo lê o dado antigo. É sempre necessário.
- **Para a frente**: o código antigo lê o dado novo. É necessário durante a publicação, e para poder voltar.

## As Regras

| Mudança | É segura? |
|---|---|
| Adicionar um campo opcional | sim |
| Apagar um campo que ninguém mais usa | sim, reservando o número no Protobuf |
| Renomear | no Protobuf sim, no JSON não |
| Mudar o tipo | não: crie outro campo |
| Reaproveitar um número ou um nome | **nunca** |

No Protobuf, reserve o número do campo apagado. Assim o compilador recusa usá-lo de novo:

```proto
syntax = "proto3";

message User {
  reserved 2;
  int32 id = 1;
  string email = 3;
}
```

No Avro, todo campo novo precisa de um **valor padrão**. Sem ele, ler o dado antigo falhou no meu teste. Com ele, funcionou.

E o Avro precisa do esquema de quem gravou. Com dois campos trocados de lugar e sem esse esquema, o nome virou o e-mail, também sem erro. Por isso, com Kafka, usa-se um **registro de esquemas**: ele guarda cada versão e recusa as mudanças que quebram.

## O Código Antigo Que Apaga o Novo

Este é o perigo menos lembrado:

1. A versão nova grava `{id, name, phone}`.
2. A antiga lê, muda o nome e grava tudo.
3. A antiga não conhece `phone`, e **ele some**.

Aconteceu no meu teste com JSON copiado campo a campo, e também com o `protobufjs` 7, que descarta o que não conhece. As bibliotecas oficiais do Protobuf preservam.

Para evitar, grave só o campo que mudou (`UPDATE ... SET name`), e não o objeto inteiro.

## Como Mudar Algo Grande

Para renomear ou mudar um tipo, em publicações separadas:

1. Adicione o campo novo, e grave nos **dois**.
2. Preencha o novo nos dados antigos.
3. Mude as leituras para o novo.
4. Pare de gravar o antigo, e só então apague.

## Trade-offs

- **JSON**: fácil de ver e de usar, maior e sem tipo fixo.
- **Protobuf**: pequeno e com tipos, e exige gerar código.
- **Avro**: o menor, e depende de ter o esquema certo.

## Perguntas de Entrevista

- Por que o número de um campo Protobuf nunca pode ser reaproveitado?
- Por que o código antigo precisa ler o dado do novo?
- Como uma versão antiga pode apagar um campo novo?
- Com gzip, ainda vale trocar JSON por Protobuf?

## Referências

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2nd Edition (O'Reilly) — Capítulo 5, "Encoding and Evolution", seção "Formats for Encoding Data"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- [Protocol Buffers Language Guide (proto3) — Updating A Message Type](https://protobuf.dev/programming-guides/proto3/#updating)
- [Protocol Buffers — Encoding (wire format, varints, and field tags)](https://protobuf.dev/programming-guides/encoding/)
- [Apache Avro Specification — Schema Resolution](https://avro.apache.org/docs/1.12.0/specification/#schema-resolution)
