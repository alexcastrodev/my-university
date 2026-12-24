---
version: 1.1
updatedAt: 2026-12-24
title: "Projetando um Sistema de Reservas de Hotel"
description: "Com 100 quartos e 1.000 pessoas reservando juntas, ler e depois gravar vendeu 1.000 reservas, e o contador mostrou 23. Travar as noites em ordem vendeu exatamente 100. Como reservar um período, segurar durante o pagamento e não vender duas vezes."
difficulty: Intermediate
readingTime: 6
tags:
  - Consistência de Dados
  - Transações ACID
  - Controle de Concorrência
  - Escalabilidade
prerequisites:
  - "Transactions, ACID, and Isolation Levels"
related:
  - label: "Transactions, ACID, and Isolation Levels"
    slug: transactions-acid-and-isolation-levels
  - label: "The Transactional Outbox Pattern"
    slug: outbox-pattern
  - label: "Read/Write Splitting and CQRS-Lite"
    slug: read-write-splitting-and-cqrs-lite
---

## Visão Geral

100 quartos, 3 noites, e 1.000 pessoas apertando "reservar" juntas. Testei no PostgreSQL 18:

| | Reservas vendidas | Contador na tabela |
|---|---|---|
| Ler, conferir no código, gravar | **1.000** | 23 |
| Travar as noites, conferir, gravar | **100** | 100 |

A primeira versão passa em todo teste com uma pessoa. Juntas, todas leem o mesmo número, todas acham que há quarto, e cada uma grava por cima da outra.

O hotel é um dos poucos sistemas em que o volume não é o problema. Uma rede com 1 milhão de quartos faz algumas reservas **por segundo**. A dificuldade é estar certo.

## Requisitos

- Buscar hotéis e preços por período.
- Reservar um **tipo** de quarto, e não um número. O número é escolhido no check-in.
- Segurar o quarto por 10 minutos durante o pagamento.
- Nunca vender mais do que há, nem cobrar duas vezes.

A busca pode estar alguns segundos atrasada. A reserva não.

## Uma Linha por Noite

```sql
CREATE TABLE inventory (
  room_type int,
  night     date,
  total     int NOT NULL,
  reserved  int NOT NULL DEFAULT 0 CHECK (reserved BETWEEN 0 AND total),
  PRIMARY KEY (room_type, night)
);

CREATE TABLE reservation (
  id         uuid PRIMARY KEY,
  room_type  int NOT NULL,
  check_in   date NOT NULL,
  check_out  date NOT NULL CHECK (check_out > check_in),
  status     text NOT NULL DEFAULT 'held',
  expires_at timestamptz NOT NULL DEFAULT now() + interval '10 minutes'
);
```

Uma estadia do dia 10 ao 13 ocupa **três** noites: 10, 11 e 12. O dia da saída não conta, e outra pessoa pode entrar nele. Portanto, sempre `night >= check_in AND night < check_out`.

Com uma linha por noite, um período só está disponível se **todas** estiverem. No teste, com a noite do dia 11 lotada, um pedido do dia 11 ao 14 foi recusado, e as noites 12 e 13 ficaram intactas.

## Reservar

```javascript
export async function book(client, { id, roomType, checkIn, checkOut }) {
  const stay = [roomType, checkIn, checkOut];
  await client.query('BEGIN');
  try {
    const inserted = await client.query(
      `INSERT INTO reservation (id, room_type, check_in, check_out)
       VALUES ($1, $2, $3, $4) ON CONFLICT (id) DO NOTHING`,
      [id, ...stay]);
    if (inserted.rowCount === 0) {
      await client.query('ROLLBACK');
      return 'already received';
    }
    const { rows } = await client.query(
      `SELECT night, reserved < total AS free, $3::date - $2::date AS nights
       FROM inventory
       WHERE room_type = $1 AND night >= $2 AND night < $3
       ORDER BY night
       FOR UPDATE`, stay);
    const available = rows.length > 0 && rows.length === rows[0].nights
      && rows.every((row) => row.free);
    if (!available) {
      await client.query('ROLLBACK');
      return 'sold out';
    }
    await client.query(
      `UPDATE inventory SET reserved = reserved + 1
       WHERE room_type = $1 AND night >= $2 AND night < $3`, stay);
    await client.query('COMMIT');
    return 'held';
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}
```

- **`FOR UPDATE`** faz quem chega depois esperar, e ler o número já atualizado.
- **`ORDER BY night`** faz todos travarem na mesma ordem.
- **O identificador vem da tela**, criado antes do clique. Mandei o mesmo pedido 20 vezes juntas: 1 reserva.
- **O `CHECK`** da tabela é a última defesa, para quando alguém escrever outro caminho e esquecer as regras.

## A Ordem Importa

| Três noites, 40 pessoas juntas | Reservas por segundo | Deadlocks em 4 s |
|---|---|---|
| Noites travadas em ordem | **3.600** | 0 |
| Cada um em uma ordem aleatória | **7** | 45 |

Ana trava o dia 10 e quer o 11. Bruno travou o 11 e quer o 10. O PostgreSQL leva um segundo para perceber, e cancela um deles.

Também tentei um único `UPDATE` para as três noites, sem o `SELECT`. É mais rápido (4.400 por segundo), mas em uma das rodadas houve **16 deadlocks**: um `UPDATE` não promete a ordem em que trava. Se usar, esteja pronto para tentar de novo.

E com todos na **mesma** noite, fez entre 1.200 e 1.800 por segundo. Nenhum hotel real chega perto disso.

## Segurar Durante o Pagamento

```mermaid
stateDiagram-v2
    [*] --> held: quartos descontados
    held --> confirmed: pagamento
    held --> expired: 10 minutos
    confirmed --> cancelled: cliente desiste
    expired --> [*]
```

Uma tarefa procura as vencidas, muda o status e devolve as noites. E se o pagamento chegar no mesmo instante? Cada lado muda o status **só se ainda for** `held`:

`UPDATE reservation SET status = 'confirmed' WHERE id = $1 AND status = 'held'`

Disparei os dois juntos: só um ganhou, e os quartos não foram devolvidos duas vezes. Se o pagamento perder, estorne, ou tente reservar de novo.

Nunca deixe a transação aberta esperando o pagamento. Ela seguraria as linhas por minutos.

## Casas e Apartamentos

Quando cada unidade é única, o banco pode impedir sozinho o cruzamento de períodos:

```sql
CREATE EXTENSION btree_gist;

CREATE TABLE stay (
  listing int,
  nights  daterange,
  EXCLUDE USING gist (listing WITH =, nights WITH &&)
);
```

De 200 pedidos iguais, 1 foi aceito. E sair no dia 13 com outra pessoa entrando no 13 funciona, porque o fim do período é aberto.

## Buscar

É cem vezes mais frequente que reservar, e pode vir de um cache ou de uma cópia de leitura. Mostra "restam 3", e a verdade é conferida ao reservar. Se esgotou, diga rápido e ofereça algo parecido.

## Vender Mais do Que Há

Hotéis fazem isso de propósito, porque algumas pessoas não aparecem. Ponha o limite na tabela (`total` de 105 para 100 quartos), e não escondido no código. É uma decisão do negócio.

## Trade-offs

- **Travar em ordem**: simples e certo. Quem quer a mesma noite espera.
- **Conferir uma versão** e tentar de novo: não espera, e desperdiça trabalho se a disputa for grande.
- **Dividir o banco por hotel** só quando um não bastar mais: uma reserva é sempre de um hotel só, então divide bem.

## Perguntas de Entrevista

- Como 1.000 reservas foram vendidas com um contador de 23?
- Por que não incluir a noite do dia da saída?
- Por que travar as noites em ordem?
- O que acontece se o pagamento chegar quando a reserva vence?

## Referências

- [Alex Xu e Sahn Lam, "System Design Interview – An Insider's Guide, Volume 2" (ByteByteGo, 2022) — Capítulo 7, "Hotel Reservation System"](https://bytebytego.com)
- [PostgreSQL Documentation — Constraints (Exclusion Constraints)](https://www.postgresql.org/docs/current/ddl-constraints.html)
- [PostgreSQL Documentation — Range Types: Constraints on Ranges](https://www.postgresql.org/docs/current/rangetypes.html)
- [H. T. Kung e John T. Robinson, "On Optimistic Methods for Concurrency Control" (ACM TODS, 1981)](https://dl.acm.org/doi/10.1145/319566.319567)
