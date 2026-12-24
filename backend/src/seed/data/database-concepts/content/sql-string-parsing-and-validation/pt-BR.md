---
version: 1.1
updatedAt: 2026-12-24
title: "Análise e Validação de Strings: Removendo, Separando e Verificando o Tipo de Texto"
summary: Como limpar textos e achar as linhas ruins de um arquivo antes de converter, para a importação não parar no meio.
---
## Objective

Dados que vêm de arquivos e formulários têm telefones com traços, números com letras e datas que não existem. Uma única linha ruim para a importação inteira. Esta lição mostra como limpar textos e como descobrir as linhas ruins **antes** de converter.

## Use Cases

- Deixar só os dígitos de um telefone.
- Importar um CSV sem parar no primeiro erro.
- Descobrir por que dois nomes iguais não combinam.

## Deep Dive

Rodei tudo com PostgreSQL 17.

### Deixe só os dígitos

```sql
select regexp_replace('+351 912-345-678', '[^0-9]', '', 'g');   -- 351912345678
```

O `'g'` significa "todos". Sem ele, só o primeiro é removido: `a1b2` virou `1b2`, não `12`.

### É um número?

`select '12a'::int` dá erro e para o comando inteiro. Desde o PostgreSQL 16, você pode perguntar antes:

| Texto | `~ '^[0-9]+$'` | `pg_input_is_valid(v, 'integer')` |
|---|---|---|
| `12` | sim | sim |
| `-5` | **não** | sim |
| `' 12 '` | **não** | sim |
| `99999999999` | **sim** | não, não cabe |
| vazio | não | não |

A expressão regular responde "só tem dígitos?". A função responde "a conversão funciona?". Para importar, você quer a segunda.

Ela também serve para datas:

```sql
select pg_input_is_valid('2026-02-30', 'date');                    -- false
select (pg_input_error_info('2026-02-30', 'date')).message;
-- date/time field value out of range: "2026-02-30"
```

### Importe sem parar

Carregue tudo como `text` em uma tabela intermediária. Depois separe:

```sql
insert into orders (amount, day)
select amount::numeric, day::date
from raw_orders
where pg_input_is_valid(amount, 'numeric')
  and pg_input_is_valid(day, 'date');

select * from raw_orders
where not pg_input_is_valid(amount, 'numeric')
   or not pg_input_is_valid(day, 'date');      -- mostre estas a quem enviou o arquivo
```

Um valor vazio (`null`) faz a função devolver `null`, e a linha não aparece em nenhuma das duas. Trate-o à parte.

### Limpe antes de salvar

```sql
select nullif(trim(name), '')  as name,      -- só espaços vira null
       lower(trim(email))      as email
from raw_customers;
```

### Nomes iguais que não combinam

`José` pode ser escrito de duas formas em Unicode: o `é` como um caractere, ou como `e` mais um acento. Na tela são idênticos, mas a comparação deu **falso**, com tamanhos 4 e 5. Arquivos de um Mac podem trazer a segunda forma. Use `normalize(name)` antes de salvar.

### Extraia uma parte

```sql
select substring('Order 123 from Ana' from '[0-9]+');   -- 123
select split_part('ABC-2026-77', '-', 2);               -- 2026
```

## Trade-offs

- **Valide também na aplicação,** para responder bem ao usuário. O banco é a última proteção, com `check` e os tipos certos.
- **Salve o telefone limpo e formate na tela.** Buscar por um texto formatado não acha as variações.
- **Não valide e-mails com uma expressão gigante.** Verifique se há um `@` e envie uma mensagem de confirmação.

## Documentation Links

- Anthony Molinaro e Robert de Graaf, "SQL Cookbook", 2ª edição (O'Reilly, 2020): Capítulo 6, "Working with Strings", receitas 6.4, 6.5, 6.13, p. 110-116, 147-153: doc
- [PostgreSQL Documentation: String Functions and Operators (translate, regexp_replace)](https://www.postgresql.org/docs/current/functions-string.html): doc
- [PostgreSQL Documentation: Pattern Matching (POSIX regular expressions, `~`, regexp_like)](https://www.postgresql.org/docs/current/functions-matching.html): doc
- [PostgreSQL Documentation: System Information Functions (pg_input_is_valid, pg_input_error_info)](https://www.postgresql.org/docs/current/functions-info.html): doc
- [MySQL Reference Manual: Regular Expressions (REGEXP_LIKE, REGEXP_REPLACE, ICU engine)](https://dev.mysql.com/doc/refman/8.4/en/regexp.html): doc
- [Microsoft Learn: TRANSLATE (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/functions/translate-transact-sql): doc
- [Microsoft Learn: ISNUMERIC (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/functions/isnumeric-transact-sql): doc
- [Microsoft Learn: Regular Expressions Functions (Transact-SQL), SQL Server 2025](https://learn.microsoft.com/en-us/sql/t-sql/functions/regular-expressions-functions-transact-sql): doc
