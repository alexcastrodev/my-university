---
version: 1.0
updatedAt: 2026-12-23
title: "Chave primária: bigint, UUID v7 ou UUID v4"
summary: "Os dois UUIDs têm 16 bytes, e um levou quase o dobro do tempo e escreveu 6 vezes mais log. O PostgreSQL 18 traz uuidv7() pronto. O que medir, o que cada id revela, e qual escolher."
---
## Objective

Qual tipo usar na chave primária? A discussão costuma ficar no gosto: "UUID é mais moderno", "número é mais rápido". A escolha é feita no primeiro dia, é copiada por todas as chaves estrangeiras, e é uma das mais caras de mudar depois.

O PostgreSQL 18 mudou um pouco a resposta, ao trazer `uuidv7()` pronto. Este conceito mede as quatro opções comuns com 5 milhões de linhas e mostra de onde vem a diferença, e qual escolher.

## Use Cases

- **Criar uma tabela** em um sistema novo.
- **Entender por que a escrita ficou lenta** em uma tabela com UUIDs aleatórios.
- **Expor identificadores** em URLs e APIs.
- **Criar ids fora do banco**, na aplicação ou no celular.

## Deep Dive

### As opções

```sql
CREATE TABLE a (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY);
CREATE TABLE b (id uuid DEFAULT uuidv7() PRIMARY KEY);
CREATE TABLE c (id uuid DEFAULT gen_random_uuid() PRIMARY KEY);   -- v4
```

- **`bigint`**: 1, 2, 3. 8 bytes.
- **UUID v4**: 122 bits aleatórios. 16 bytes.
- **UUID v7**: começa com a hora, em milissegundos, e o resto é aleatório. 16 bytes.

### Medindo

5 milhões de linhas, no PostgreSQL 18 com 256 MB de `shared_buffers`:

| Chave | Inserção | Tamanho do índice |
|---|---|---|
| `bigint` | 5,8 s | 107 MB |
| UUID v7 | 7,9 s | 150 MB |
| UUID v4 | **15,3 s** | 192 MB |
| UUID v4 guardado como `text` | não medi | **365 MB** |

O v4 levou quase o dobro do v7, e os dois têm os mesmos 16 bytes. A diferença não é o tamanho. É a **ordem**.

### Por que o aleatório é caro

Um índice é mantido em ordem. Números que crescem entram sempre no fim, na mesma página, que já está na memória. Um valor aleatório cai em qualquer lugar: cada inserção mexe em uma página diferente.

Isso tem um segundo preço. Na primeira vez que uma página muda depois de um checkpoint, o PostgreSQL escreve a página **inteira** no log (WAL). Inseri mais 200 mil linhas, uma de cada vez, logo depois de um checkpoint:

| Chave | Log escrito | Tempo |
|---|---|---|
| `bigint` | 27 MB | 0,9 s |
| UUID v7 | 30 MB | 1,0 s |
| UUID v4 | **170 MB** | 1,5 s |

Quase 6 vezes mais log, que vai para o disco, para as réplicas e para o backup. E aqui o índice ainda cabia na memória. Quando não couber mais, cada inserção pode virar uma leitura do disco, e é aí que as pessoas percebem.

O tamanho também vem daí: quando as páginas se dividem no meio, ficam em parte vazias.

### O v7 conta a hora

```sql
SELECT uuid_extract_timestamp(id) FROM b LIMIT 1;   -- a hora da criação
```

Quem vê o id sabe quando a linha foi criada. Para um pedido, não importa. Para um usuário, ou um prontuário, pode ser mais do que você quer mostrar. O v4 não revela nada.

E o `bigint` revela outra coisa: `/orders/1042` hoje e `/orders/1100` amanhã contam a um concorrente quantos pedidos você tem. Também convida a tentar o 1041.

**Nenhum id é proteção.** Conferir se a pessoa pode ver aquele pedido é obrigatório com qualquer um. Veja `object-level-authorization-and-idor`.

### Qual escolher

| Situação | Chave |
|---|---|
| um banco só, tabelas internas | `bigint` |
| o id nasce fora do banco, ou vários bancos vão se juntar | UUID v7 |
| o id aparece em uma URL e a hora não pode vazar | `bigint` por dentro, e um v4 para fora |

A última, em uma tabela:

```sql
CREATE TABLE orders (
    id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    public_id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE
);
```

As chaves estrangeiras usam o número pequeno, e o mundo de fora vê só o `public_id`. Custa um índice a mais, com o preço do v4, mas só nas tabelas expostas.

### Três erros

- **UUID em coluna de texto.** O índice ficou com 365 MB, contra 192 com o tipo `uuid`. O mesmo valor, e cada chave estrangeira repete o desperdício.
- **`int` em vez de `bigint`.** Acaba em 2,1 bilhões, e a troca acontece às pressas. Veja `postgresql-changing-large-tables-without-downtime`.
- **Ordenar pelo id achando que é a ordem de criação.** Com `bigint` e v7 é quase isso, e não exatamente: transações terminam em ordem diferente da que começaram, e relógios de máquinas diferentes divergem. Se a ordem importa, tenha uma coluna para ela.

## Trade-offs

- **Em uma tabela pequena, tanto faz.** Com milhares de linhas, escolha pela conveniência.
- **Não migre por causa desta tabela.** Trocar a chave de um sistema grande custa mais que o ganho, na maioria dos casos. Tabelas novas podem começar com v7: o tipo é o mesmo, então v4 e v7 convivem na mesma coluna.
- **Antes da versão 18**, gere o v7 na aplicação. O .NET 9 tem uma função para isso. O Java 25 não tem (o `randomUUID` dele é v4), e precisa de uma biblioteca.
- **Um número é mais fácil para as pessoas.** Dizer "pedido 1042" ao telefone vale alguma coisa. Se a chave é um UUID, considere um código curto para mostrar.
- **Os meus números são de um computador com disco rápido.** A diferença do v4 cresce com um disco lento e com um índice maior que a memória.

## Documentation Links

- [PostgreSQL 18: UUID Functions](https://www.postgresql.org/docs/18/functions-uuid.html) - doc
- [RFC 9562: Universally Unique IDentifiers (UUIDs)](https://www.rfc-editor.org/rfc/rfc9562.html) - doc
- [PostgreSQL 18: WAL Configuration](https://www.postgresql.org/docs/18/wal-configuration.html) - doc
