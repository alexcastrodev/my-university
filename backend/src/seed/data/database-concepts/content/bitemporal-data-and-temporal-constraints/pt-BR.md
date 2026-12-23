---
version: 1.0
updatedAt: 2026-12-23
title: "Dados bitemporais e restrições de período"
summary: "O salário de fevereiro era 3.000 ou 3.500? Depende de quando você pergunta. Como guardar o tempo do fato e o do registro, e como o PostgreSQL 18 impede períodos sobrepostos."
---
## Objective

Responder a duas perguntas diferentes sobre o passado: "qual era o salário em fevereiro?" e "o que o sistema **dizia** em março que era o salário de fevereiro?". A primeira pede o tempo do fato. A segunda pede também o tempo do registro. Guardar os dois se chama dado **bitemporal**.

## Use Cases

- Um preço que muda em uma data futura, ou que foi corrigido com data retroativa.
- Reemitir um holerite ou uma fatura exatamente como saiu.
- Uma auditoria pergunta o que se sabia no dia da decisão.

## Deep Dive

### Dois tempos

| Tempo | Responde | Quem define |
|---|---|---|
| tempo de **validade** | desde quando isto é verdade no mundo real? | o negócio |
| tempo de **registro** (ou de transação) | desde quando o sistema sabe? | o relógio do banco |

A maioria dos sistemas não guarda nenhum dos dois: um `UPDATE` apaga o passado. Muitos guardam o primeiro. Poucos precisam dos dois, e os que precisam costumam descobrir em uma auditoria.

### Tempo de validade, com o banco garantindo

O PostgreSQL 18 aceita períodos na chave primária:

```sql
CREATE EXTENSION btree_gist;

CREATE TABLE price (
    product int,
    amount  numeric NOT NULL,
    valid   daterange,
    PRIMARY KEY (product, valid WITHOUT OVERLAPS)
);

INSERT INTO price VALUES
    (1, 10, '[2026-01-01, 2026-07-01)'),
    (1, 12, '[2026-07-01,)');
```

`[` inclui a data e `)` a exclui. Com essa convenção, um período termina exatamente onde o próximo começa, sem buraco e sem o famoso "23:59:59". Um período sem fim é "até segunda ordem".

Um preço que se sobrepõe a outro é recusado:

```
INSERT INTO price VALUES (1, 11, '[2026-06-01, 2026-08-01)');
ERROR:  conflicting key value violates exclusion constraint "price_pkey"
```

Fazer isso na aplicação tem o mesmo problema do e-mail único: duas requisições simultâneas passam (veja `constraints-vs-application-validation`).

### Chave estrangeira com período

```sql
CREATE TABLE item (
    id int, product int, during daterange,
    FOREIGN KEY (product, PERIOD during) REFERENCES price (product, PERIOD valid)
);
```

O produto precisa ter preço durante **todo** o período do item. O banco soma os períodos: um item de 15 de junho a 15 de julho é aceito, coberto pelos dois preços. Um que começa em dezembro de 2025, antes do primeiro preço, é recusado.

### A consulta

```sql
SELECT amount FROM price WHERE product = 1 AND valid @> DATE '2026-03-10';
```

`@>` quer dizer "contém". O índice da chave primária atende a essa busca.

### Bitemporal: corrigir sem apagar

Em 5 de janeiro, o sistema registra que o funcionário 7 ganha 3.000. Em 10 de março, o RH informa que houve um aumento para 3.500 **desde 1º de fevereiro**.

```sql
CREATE TABLE salary (
    emp    int,
    amount int,
    valid  daterange,
    known  tstzrange DEFAULT tstzrange(now(), NULL),
    EXCLUDE USING gist (emp WITH =, valid WITH &&, known WITH &&)
);
```

A correção encerra o que se sabia e registra o novo conhecimento, em uma só transação:

```sql
BEGIN;
UPDATE salary SET known = tstzrange(lower(known), now())
WHERE emp = 7 AND upper_inf(known);

INSERT INTO salary (emp, amount, valid) VALUES
    (7, 3000, '[2026-01-01, 2026-02-01)'),
    (7, 3500, '[2026-02-01,)');
COMMIT;
```

Nada foi apagado. Agora a mesma pergunta tem duas respostas, e as duas estão certas:

| Pergunta sobre fevereiro | Resposta |
|---|---|
| como se sabia em 1º de março | 3.000 |
| como se sabe hoje | 3.500 |

```sql
SELECT amount FROM salary
WHERE emp = 7
  AND valid @> DATE '2026-02-15'
  AND known @> TIMESTAMPTZ '2026-03-01';
```

A primeira resposta explica por que o holerite de fevereiro saiu com 3.000. A diferença entre as duas é o valor a pagar.

### Você precisa disto?

1. Só o presente importa: tabela comum.
2. "Qual era o valor no dia X?": tempo de validade. Resolve preços, contratos, endereços, câmbio.
3. "Quem mudou e quando?": uma tabela de auditoria, gravada por um trigger, costuma bastar.
4. "O que sabíamos no dia X sobre o dia Y?": bitemporal. Folha de pagamento, seguros, contabilidade, prontuários.

### Event sourcing não é a mesma coisa

Ali os fatos são guardados na ordem em que chegaram, e o estado é calculado. Isso dá de graça o tempo de registro. O tempo de validade ainda precisa ser um campo do evento, e a pergunta "como era fevereiro?" exige reprocessar (veja `event-sourcing-and-cqrs`).

## Trade-offs

- **Todas as consultas precisam do período.** Esquecer `known @> now()` traz versões antigas, e o erro é silencioso. Uma view só com os dados atuais protege a maior parte do código.
- **Mais linhas e índices maiores.** GiST é mais pesado que uma B-tree para gravar.
- **ORMs ajudam pouco.** A atualização vira "encerrar e inserir", o que não combina com o modelo de uma entidade que muda.
- **A remoção de verdade continua necessária.** Leis de proteção de dados podem exigir apagar também o histórico.
- **SQL Server e MariaDB têm tempo de registro nativo** (tabelas temporais com versionamento pelo sistema). O PostgreSQL não: é o padrão acima, ou uma extensão.

## Documentation Links

- [PostgreSQL 18: CREATE TABLE, WITHOUT OVERLAPS and PERIOD](https://www.postgresql.org/docs/18/sql-createtable.html) - doc
- [PostgreSQL 18: Range Types](https://www.postgresql.org/docs/18/rangetypes.html) - doc
- [Martin Fowler, "Bitemporal History"](https://martinfowler.com/articles/bitemporal-history.html) - doc
- [Richard Snodgrass, "Developing Time-Oriented Database Applications in SQL" (livro, PDF gratuito do autor)](https://www2.cs.arizona.edu/~rts/tdbbook.pdf) - doc
