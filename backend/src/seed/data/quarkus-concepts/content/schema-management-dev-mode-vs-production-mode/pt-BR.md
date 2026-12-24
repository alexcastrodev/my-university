---
version: 1.1
updatedAt: 2026-12-24
title: "Gerenciamento de Schema: Modo Dev vs Modo Produção"
summary: "Renomeei uma coluna, e o update do Hibernate criou outra vazia ao lado. Os dados antigos ficaram para trás. Qual opção usar em desenvolvimento e em produção para as tabelas do banco."
---
## Objective

O Hibernate sabe criar as tabelas a partir das suas classes. Em desenvolvimento, isso é ótimo. Em produção, é perigoso. Esta configuração separa os dois:

```properties
%dev.quarkus.hibernate-orm.schema-management.strategy=drop-and-create
%prod.quarkus.hibernate-orm.schema-management.strategy=validate
```

Esta lição mostra o que cada opção faz, com o resultado de cada uma.

## Use Cases

- Começar um projeto sem escrever `CREATE TABLE`.
- Descobrir, ao subir, que o banco não combina com o código.
- Não apagar o banco de produção.

## Deep Dive

Rodei tudo com Quarkus 4.0 e PostgreSQL 18.

### As opções

| Opção | O que faz | Use em |
|---|---|---|
| `none` | Nada | Produção |
| `validate` | Compara, e não sobe se faltar algo | **Produção** |
| `update` | Acrescenta o que falta | Quase nunca |
| `drop-and-create` | **Apaga tudo** e cria de novo | Desenvolvimento e testes |

Se você não disser nada em produção, é `none`. A minha aplicação subiu sem nenhum aviso, e só deu erro na primeira consulta: `relation "product" does not exist`.

### `validate`: descobre cedo

Com uma coluna faltando, a aplicação nem subiu:

```text
Schema validation: missing column [name] in table [Product]
```

É por isso que prefiro `validate` a `none` em produção: o erro aparece no deploy, e não na mão do cliente.

### Por que não o `update`

Ele parece perfeito: acrescenta as colunas que faltam. Eu tinha uma tabela com a coluna `title`, e na classe o campo se chamava `name`:

```text
antes:   id, title
depois:  id, title, name
```

Ele não sabe que você **renomeou**. Criou outra, vazia, e os dados ficaram na antiga. Ele também nunca apaga uma coluna.

### Dados de teste: `import.sql`

Coloque um arquivo chamado `import.sql` em `src/main/resources`, e o Quarkus o roda depois de criar as tabelas:

```sql
insert into Product(id, name) values (1, 'pen');
```

No teste, o produto estava lá. Em produção, o arquivo **não** foi rodado, mesmo com as tabelas sendo criadas: fora do desenvolvimento e dos testes, ele vem desligado.

### E como as tabelas chegam à produção?

Com uma ferramenta de migração. Veja [Flyway no Quarkus](flyway-integration-with-hibernate-orm).

## Trade-offs

- **Sempre escreva o `%dev.` ou o `%prod.`**: `drop-and-create` sem prefixo vale em produção também, e apaga tudo a cada início.
- **O `drop-and-create` perde o que você digitou**: em desenvolvimento, coloque o que você sempre precisa no `import.sql`.
- **O `validate` confere tabelas e colunas, e não tudo**: um índice que falta, por exemplo, não aparece.
- **O usuário do banco em produção**: se possível, ele não deveria ter permissão para apagar tabelas. Aí, nem um engano as apaga.

## Documentation Links

- [Guia Hibernate ORM: Quarkus](https://quarkus.io/guides/hibernate-orm) (guia fonte cobrindo os valores de `schema-management.strategy`, `sql-load-script`/`import.sql`, e as recomendações de perfil `%dev`/`%prod`)
