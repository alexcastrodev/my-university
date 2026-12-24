---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

A Cassandra just installed accepts any person, without a password. When turning on the login, a user `cassandra` appears with the password `cassandra`, which everyone knows. This lesson closes the two doors, and shows a surprise: the permission to write also allows **emptying** the table.

## Use Cases

- Put a group in production.
- Create a user for each application.
- Review the permissions of an existing one.

## Deep Dive

I ran everything with Cassandra 5.0.

### 1. Turn on the login

The two lines come as `AllowAll...`, that is, anyone can do anything:

```yaml
# cassandra.yaml, in all the nodes
authenticator: PasswordAuthenticator
authorizer: CassandraAuthorizer
```

After restarting, whoever enters without a password receives `Remote end requires authentication`.

### 2. Exchange the known user

Enter as `cassandra`, create yours and leave. Then, with the new one:

```sql
ALTER ROLE cassandra WITH LOGIN = false AND SUPERUSER = false;
```

I tested it: `cassandra is not permitted to log in`.

And increase the copies of the keyspace where the users are. With a single one, the node that has it falls and nobody enters:

```sql
ALTER KEYSPACE system_auth
  WITH replication = {'class': 'NetworkTopologyStrategy', 'dc1': 3};
```

Then, run `nodetool repair system_auth`.

**Check before running it:** use the data center name that appears in `nodetool status`, and have the three nodes alive. The login needs the majority of these copies. I ran this command in a group of a single node, and **nobody else could enter**, not even the administrator:

```text
Unable to perform authentication: Cannot achieve consistency level LOCAL_QUORUM
```

Keep a session open while you test the login in another.

### 3. The minimum for each application

```sql
CREATE ROLE admin WITH PASSWORD = 'change-me' AND LOGIN = true AND SUPERUSER = true;

CREATE ROLE reader;
GRANT SELECT ON KEYSPACE app TO reader;

CREATE ROLE api WITH PASSWORD = 'change-me-too' AND LOGIN = true;
GRANT reader TO api;
GRANT MODIFY ON TABLE app.orders TO api;
```

| `api` tried | Result |
|---|---|
| Read | accepted |
| Write, before the `MODIFY` | `User api has no MODIFY permission` |
| Write, after | accepted |
| `TRUNCATE`, empty the table | **accepted** |
| `DROP TABLE` | refused |

`MODIFY` includes `INSERT`, `UPDATE`, `DELETE` **and** `TRUNCATE`: there is no way to separate them. To protect yourself, turn off `TRUNCATE` and `DROP`:

```yaml
drop_truncate_table_enabled: false
```

With this, `api` was refused, and `admin` still could: these limits **do not apply to superusers**. One more reason for the application never to be one.

To see what a user can do: `LIST ALL PERMISSIONS OF api;`.

### 4. Encrypt the network

There are two paths, and they are turned on separately:

| Configuration | Protects |
|---|---|
| `client_encryption_options` | the application and the nodes |
| `server_encryption_options` | the nodes among themselves |

Without the first, the password itself travels readable.

On the disk, the free version does not encrypt the tables: use the encryption of the disk or of the cloud.

### 5. The administration door

Port 7199 (JMX) controls the node: with it, `nodetool` turns it off, or deletes copies. By default it only accepts the machine itself. If you open it for monitoring, put a password and TLS.

## Trade-offs

- **The permissions stay in memory** for a few seconds: removing one does not have an immediate effect.
- **Record who did what** with `audit_logging_options`. It creates a lot of data: start with the login and the changes of tables.

## Documentation Links

- [Jeff Carpenter and Eben Hewitt, "Cassandra: The Definitive Guide", Revised 3rd Edition (O'Reilly, 2022) — Chapter 14, "Security", p. 353-378](https://www.oreilly.com/library/view/cassandra-the-definitive/9781492097143/) — doc
- [Apache Cassandra Documentation — Security (Authentication, Authorization, SSL/TLS, JMX, Audit Logging)](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/security.html) — doc
- [Apache Cassandra Documentation — cassandra.yaml (authenticator, authorizer, encryption options)](https://cassandra.apache.org/doc/latest/cassandra/managing/configuration/cass_yaml_file.html) — doc
- [ASF Jira — CASSANDRA-17457, CEP-24 Password validation/generation](https://issues.apache.org/jira/browse/CASSANDRA-17457) — doc
- [Apache Cassandra Blog — 4.1 Features: Guardrails Framework](https://cassandra.apache.org/_/blog/Apache-Cassandra-4.1-Features-Guardrails-Framework.html) — doc
