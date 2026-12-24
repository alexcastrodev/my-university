---
version: 1.1
updatedAt: 2026-12-24
title: Geração Distribuída de IDs
description: "Um gerador Snowflake repetiu 1.000 de 10.000 ids quando o relógio voltou 100 ms. UUID v4, v7 e bigint comparados no PostgreSQL, um gerador que não repete, e códigos curtos para links."
difficulty: Intermediate
readingTime: 6
tags:
  - Sistemas Distribuídos
  - Modelagem de Dados
  - Escalabilidade
  - Sharding
prerequisites:
  - Chaves primárias de banco de dados e auto-incremento / sequências
  - Conceitos básicos de sistemas distribuídos
related:
  - Consistent Hashing
  - CAP Theorem
  - Read/Write Splitting and CQRS-Lite
  - Base62 Encoding
---

## Visão Geral

O formato Snowflake promete ids únicos sem um servidor central. No meu teste, o relógio da máquina voltou 100 ms, algo que o ajuste automático da hora pode fazer. O código de costume gerou **1.000 ids repetidos** em 10.000.

Esta lição compara as formas de criar ids e mostra um gerador que não repete nesse caso.

## Qual Usar

| Situação | Use |
|---|---|
| Um banco só | `bigint` gerado por ele |
| A aplicação precisa do id antes de gravar, ou há vários bancos | **UUID v7** |
| O id não pode revelar a data | UUID v4 |
| Vários servidores e um id de 64 bits | Snowflake |

Comece pelo primeiro. Ele resolve a maioria dos casos.

## No Banco

Inseri 2 milhões de linhas de cada tipo no PostgreSQL 18:

| Tipo | Tamanho do índice | Log gravado |
|---|---|---|
| `bigint` | 43 MB | 270 MB |
| UUID v7 | 60 MB | 297 MB |
| UUID v4 | 76 MB | 325 MB |

O UUID v4 é aleatório, então cada linha nova entra no meio do índice. As páginas se dividem e ficam meio vazias. O UUID v7 começa com a hora, e os novos vão sempre para o fim. No PostgreSQL 18 ele vem pronto:

```sql
CREATE TABLE orders (
  id uuid PRIMARY KEY DEFAULT uuidv7()
);
```

Com um índice muito maior que a memória, a diferença tende a crescer. Não medi esse caso.

## Snowflake

Um número de 64 bits, em três partes:

```mermaid
flowchart LR
    T["Hora: 41 bits"] --- W["Máquina: 10 bits"] --- S["Contador: 12 bits"]
```

Cada máquina cria até 4.096 ids por milissegundo sem falar com ninguém. Dois cuidados:

**1. O relógio pode voltar.** O código comum zera o contador quando o milissegundo muda. Se a hora volta para um milissegundo já usado, os ids se repetem. A solução é nunca voltar:

```javascript
const EPOCH = 1767225600000;
let last = 0;
let sequence = 0;

function nextId(worker) {
  let now = Math.max(Date.now(), last);
  if (now === last) {
    sequence = (sequence + 1) & 4095;
    if (sequence === 0) now++;
  } else {
    sequence = 0;
  }
  last = now;
  return (BigInt(now - EPOCH) << 22n) | (BigInt(worker) << 12n) | BigInt(sequence);
}
```

Com o mesmo relógio voltando 100 ms, não houve repetidos, e todos cresceram. Isso protege enquanto o processo está rodando. Ao reiniciar, espere o relógio passar da última hora usada.

**2. Cada máquina precisa de um número diferente.** Duas com o mesmo número geram ids iguais. É o acidente mais comum, ao copiar a configuração.

**Em JavaScript, mande o id como texto.** A linguagem perde dígitos em números grandes:

| No JSON | Depois do `JSON.parse` |
|---|---|
| `7212345678901234567` | `7212345678901235000` |

## Códigos Curtos para Links

Sete caracteres, com letras e dígitos (62 opções), dão 3,5 trilhões de códigos. Parece impossível repetir, mas a chance aparece cedo:

| Códigos criados | Chance de haver uma repetição |
|---|---|
| 100 mil | 0,1% |
| 1 milhão | 13,2% |
| 10 milhões | quase 100% |

Então deixe o banco recusar:

```sql
INSERT INTO short_urls (code, long_url) VALUES ($1, $2)
ON CONFLICT (code) DO NOTHING
RETURNING code;
```

Se não voltar nada, sorteie outro. Uma repetição é rara, e a segunda tentativa resolve.

O outro caminho é escrever um contador na base 62: `12345` vira `3d7`. Nunca repete, e deixa qualquer um adivinhar os próximos links. Um id Snowflake dá 11 caracteres, e não 7.

## Ids Não São Segurança

Trocar `/orders/41` por `/orders/42` não deveria mostrar o pedido de outra pessoa, qualquer que seja o tipo de id. Verifique o dono. Um UUID só torna mais difícil adivinhar.

UUID v7 e Snowflake revelam o momento da criação. Se isso importa, mostre outro código ao público.

## Trade-offs

- **`bigint`**: pequeno e em ordem, e depende de um banco.
- **UUID**: funciona em qualquer lugar, e ocupa o dobro.
- **Snowflake**: pequeno e distribuído, e exige cuidar do relógio e dos números das máquinas.

## Perguntas de Entrevista

- Por que o UUID v4 deixa o índice maior que o v7?
- O que acontece com o Snowflake se o relógio volta?
- Por que mandar um id de 64 bits como texto para o JavaScript?
- Com 1 milhão de códigos de 7 caracteres, você deve se preocupar com repetição?

## Referências

- [Twitter (arquivado) — Gerador de ID Snowflake](https://github.com/twitter-archive/snowflake)
- Instagram Engineering, ["Sharding & IDs at Instagram"](https://instagram-engineering.com/sharding-ids-at-instagram-1cf5a71e5a5c)
- [RFC 9562 — UUID Version 7](https://www.rfc-editor.org/rfc/rfc9562) (IETF, 2024)
- [PostgreSQL Documentation — CREATE SEQUENCE](https://www.postgresql.org/docs/current/sql-createsequence.html)
