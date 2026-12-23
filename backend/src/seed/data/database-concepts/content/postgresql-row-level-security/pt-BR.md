---
version: 1.0
updatedAt: 2026-12-23
title: "PostgreSQL: segurança por linha (RLS)"
summary: "O banco filtra as linhas de cada cliente mesmo quando o WHERE foi esquecido, e as três brechas que anulam essa proteção: a pessoa dona da tabela, as views e o pool de conexões."
---
## Objective

Fazer o próprio banco filtrar as linhas que cada cliente pode ver. Com a segurança por linha (row-level security, RLS), uma consulta que esqueceu o `WHERE tenant_id = ...` não devolve nada de outros clientes. É uma segunda barreira, e ela tem brechas que precisam ser fechadas: o papel dono da tabela, as views e o pool de conexões.

## Use Cases

- Um sistema com vários clientes nas mesmas tabelas, em que um filtro esquecido vira vazamento de dados.
- Um banco acessado por mais de uma aplicação, ou por uma ferramenta de análise.
- Revisar um sistema que já usa RLS, para conferir se ele protege de verdade.

## Deep Dive

Medido no PostgreSQL 18: uma tabela `invoices` com 500 mil linhas e 1.000 clientes.

### A política

```sql
CREATE ROLE app LOGIN;
GRANT SELECT, INSERT, UPDATE, DELETE ON invoices TO app;

ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoices FORCE ROW LEVEL SECURITY;

CREATE POLICY by_tenant ON invoices
    USING (tenant_id = nullif(current_setting('app.tenant', true), '')::int);
```

Em cada requisição, a aplicação diz quem é o cliente, dentro da transação:

```sql
BEGIN;
SELECT set_config('app.tenant', '7', true);   -- true: vale só nesta transação
SELECT count(*) FROM invoices;                -- 500, sem nenhum WHERE
COMMIT;
```

`set_config` aceita parâmetro, e `SET LOCAL` não. Não monte o comando juntando texto.

A gravação também é protegida. Um `INSERT` para o cliente 8 falha:

```
ERROR:  new row violates row-level security policy for table "invoices"
```

### O que acontece quando ninguém diz o cliente

Com a política acima, sem `app.tenant` a consulta devolve **0 linhas**. Essa é a falha desejada: fechada.

O `nullif(..., '')` está ali por um motivo. Depois que uma transação com `SET LOCAL` termina, o valor volta para um texto vazio, não para `NULL`. Sem o `nullif`, a consulta seguinte falha com `invalid input syntax for type integer: ""`.

### Brecha 1: quem criou a tabela não é filtrado

| Quem consulta | Linhas que vê |
|---|---|
| papel dono da tabela | 500.000 |
| papel dono, com `FORCE ROW LEVEL SECURITY` | 500 |
| papel `app` | 500 |
| superusuário, ou um papel com `BYPASSRLS` | todas, sempre |

Se a aplicação se conecta com o mesmo usuário que roda as migrations, a política **não faz nada**, e nenhuma mensagem avisa. Use dois usuários: um para as migrations e outro, sem poderes especiais, para a aplicação.

### Brecha 2: uma view comum contorna a política

```sql
CREATE VIEW v_invoices AS SELECT * FROM invoices;
```

O papel `app`, como cliente 7, consultou a view e viu **500 mil linhas**. Por padrão, uma view roda com as permissões do papel dono dela, que neste teste era um superusuário. A correção existe desde o PostgreSQL 15:

```sql
CREATE VIEW v_invoices WITH (security_invoker = true) AS SELECT * FROM invoices;   -- 500 linhas
```

Funções `SECURITY DEFINER` têm o mesmo efeito. Views materializadas não aceitam políticas: não dê à aplicação acesso a elas.

### Brecha 3: o pool de conexões

`SET app.tenant = '7'`, sem `LOCAL`, fica na conexão. Com um pool, a próxima requisição pode receber essa conexão e ver os dados do cliente 7. Use sempre a forma da transação, `set_config(..., true)` ou `SET LOCAL`. Depois do `COMMIT`, o teste devolveu 0 linhas.

### Desempenho

```
Bitmap Heap Scan on invoices (actual rows=500)
  ->  Bitmap Index Scan on invoices_tenant
Execution Time: 0.193 ms
```

A política vira uma condição da consulta, e usa o índice em `tenant_id`. **Crie esse índice**, e comece os outros índices por essa coluna. Uma política com subconsulta em outra tabela custa mais: meça com `EXPLAIN`, conectando com o papel da aplicação.

### Teste a política como código

Nos testes automatizados, conecte **com o papel da aplicação** e confira três coisas: o cliente A não vê o B, gravar para o B falha, e sem cliente nada volta. Um teste que se conecta como superusuário passa sempre e não prova nada.

## Trade-offs

- **É uma segunda barreira, não a única.** Mantenha o filtro na aplicação. Quem consegue executar qualquer SQL como `app` também consegue escolher o `app.tenant`.
- **A regra fica longe do código.** Alguém vai passar uma tarde procurando por que uma consulta não devolve nada. Documente, e versione as políticas nas migrations.
- **Rizvi et al.** listaram em 2004 as desvantagens de deixar esse controle só no código da aplicação, e propuseram levá-lo para o banco. O custo é que toda tarefa administrativa precisa de um papel próprio.
- **Para poucos clientes grandes, bancos ou schemas separados isolam mais.** O RLS é bom para muitos clientes pequenos nas mesmas tabelas.

## Documentation Links

- [PostgreSQL Documentation: Row Security Policies](https://www.postgresql.org/docs/18/ddl-rowsecurity.html) - doc
- [PostgreSQL Documentation: CREATE POLICY](https://www.postgresql.org/docs/18/sql-createpolicy.html) - doc
- [PostgreSQL Documentation: CREATE VIEW (security_invoker)](https://www.postgresql.org/docs/18/sql-createview.html) - doc
- [Rizvi et al., "Extending Query Rewriting Techniques for Fine-Grained Access Control", SIGMOD 2004](https://doi.org/10.1145/1007568.1007631) - paper
