---
version: 1.2
updatedAt: 2026-12-24
title: "Segurança no Cassandra: Autenticação, RBAC e Criptografia"
summary: Como fechar um Cassandra que vem aberto, e o que a permissão de gravar também permite.
---
## Objective

Um Cassandra recém-instalado aceita qualquer pessoa, sem senha. Ao ligar o login, aparece um usuário `cassandra` com a senha `cassandra`, que todo mundo conhece. Esta lição fecha as duas portas, e mostra uma surpresa: a permissão de gravar também permite **esvaziar** a tabela.

## Use Cases

- Colocar um grupo em produção.
- Criar um usuário para cada aplicação.
- Revisar as permissões de um que já existe.

## Deep Dive

Rodei tudo com Cassandra 5.0.

### 1. Ligue o login

As duas linhas vêm como `AllowAll...`, ou seja, qualquer um pode tudo:

```yaml
# cassandra.yaml, em todos os nós
authenticator: PasswordAuthenticator
authorizer: CassandraAuthorizer
```

Depois de reiniciar, quem entra sem senha recebe `Remote end requires authentication`.

### 2. Troque o usuário conhecido

Entre como `cassandra`, crie o seu e saia. Depois, com o novo:

```sql
ALTER ROLE cassandra WITH LOGIN = false AND SUPERUSER = false;
```

Testei: `cassandra is not permitted to log in`.

E aumente as cópias do keyspace onde ficam os usuários. Com uma só, o nó que a tem cai e ninguém entra:

```sql
ALTER KEYSPACE system_auth
  WITH replication = {'class': 'NetworkTopologyStrategy', 'dc1': 3};
```

Depois, rode `nodetool repair system_auth`.

**Confira antes de rodar:** use o nome de data center que aparece no `nodetool status`, e tenha os três nós vivos. O login precisa da maioria dessas cópias. Rodei este comando em um grupo de um só nó, e **ninguém mais entrou**, nem o administrador:

```text
Unable to perform authentication: Cannot achieve consistency level LOCAL_QUORUM
```

Mantenha uma sessão aberta enquanto testa o login em outra.

### 3. O mínimo para cada aplicação

```sql
CREATE ROLE admin WITH PASSWORD = 'change-me' AND LOGIN = true AND SUPERUSER = true;

CREATE ROLE reader;
GRANT SELECT ON KEYSPACE app TO reader;

CREATE ROLE api WITH PASSWORD = 'change-me-too' AND LOGIN = true;
GRANT reader TO api;
GRANT MODIFY ON TABLE app.orders TO api;
```

| `api` tentou | Resultado |
|---|---|
| Ler | aceito |
| Gravar, antes do `MODIFY` | `User api has no MODIFY permission` |
| Gravar, depois | aceito |
| `TRUNCATE`, esvaziar a tabela | **aceito** |
| `DROP TABLE` | recusado |

O `MODIFY` inclui `INSERT`, `UPDATE`, `DELETE` **e** `TRUNCATE`: não há como separar. Para se proteger, desligue o `TRUNCATE` e o `DROP`:

```yaml
drop_truncate_table_enabled: false
```

Com isso, o `api` foi recusado, e o `admin` ainda pôde: esses limites **não valem para superusuários**. Mais um motivo para a aplicação nunca ser um.

Para ver o que um usuário pode: `LIST ALL PERMISSIONS OF api;`.

### 4. Criptografe a rede

São dois caminhos, ligados separadamente:

| Configuração | Protege |
|---|---|
| `client_encryption_options` | a aplicação e os nós |
| `server_encryption_options` | os nós entre si |

Sem a primeira, a própria senha viaja legível.

No disco, a versão gratuita não criptografa as tabelas: use a criptografia do disco ou da nuvem.

### 5. A porta da administração

A porta 7199 (JMX) controla o nó: com ela, o `nodetool` o desliga, ou apaga cópias. Por padrão, só aceita a própria máquina. Se você abrir para monitorar, coloque senha e TLS.

## Trade-offs

- **As permissões ficam na memória** por alguns segundos: tirar uma não tem efeito imediato.
- **Registre quem fez o quê** com `audit_logging_options`. Cria muitos dados: comece pelo login e pelas mudanças de tabelas.

## Documentation Links

- [Jeff Carpenter and Eben Hewitt, "Cassandra: The Definitive Guide", Revised 3rd Edition (O'Reilly, 2022), Chapter 14, "Security", p. 353-378](https://www.oreilly.com/library/view/cassandra-the-definitive/9781492097143/) - doc
- [Apache Cassandra Documentation, Security (Authentication, Authorization, SSL/TLS, JMX, Audit Logging)](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/security.html) - doc
- [Apache Cassandra Documentation, cassandra.yaml (authenticator, authorizer, encryption options)](https://cassandra.apache.org/doc/latest/cassandra/managing/configuration/cass_yaml_file.html) - doc
- [ASF Jira, CASSANDRA-17457, CEP-24 Password validation/generation](https://issues.apache.org/jira/browse/CASSANDRA-17457) - doc
- [Apache Cassandra Blog, 4.1 Features: Guardrails Framework](https://cassandra.apache.org/_/blog/Apache-Cassandra-4.1-Features-Guardrails-Framework.html) - doc
