---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A MongoDB installed without configuring security accepts any person as an administrator. I started one like this, and wrote without a user or password. This lesson shows the four protections, in the order in which they matter, and a common error: the application user that can delete the entire collection.

## Use Cases

- Put a MongoDB in production.
- Create a user for each application, with the minimum.
- Review an installation that already exists.

## Deep Dive

I ran the tests with MongoDB 8.3.

### 1. Do not leave it on the internet

It is the most important. Databases open on the internet are found in a few hours by programs that copy everything, delete it and ask for money. By default, MongoDB only accepts connections from the machine itself. But the Docker image **listens on all addresses**: publish it with `-p 127.0.0.1:27017:27017`, or do not publish it.

```yaml
net:
  bindIp: 127.0.0.1,10.0.0.5
security:
  authorization: enabled
```

### 2. Require a login

| | Without `authorization` | With it |
|---|---|---|
| Write without a user | accepted | `Unauthorized` |

The first user can be created from the machine itself, without a login. It works only once: the second attempt already gave `Unauthorized`.

```javascript
// in the database "admin", once
db.createUser({ user: "root", pwd: passwordPrompt(), roles: ["root"] })

// in the database "app"
db.createUser({ user: "api", pwd: passwordPrompt(), roles: [{ role: "readWrite", db: "app" }] })
```

The user belongs to the database where they were created. When connecting from another, say which: `?authSource=app`. Without it, the correct password gives `Authentication failed`.

### 3. Give the minimum

| User | Did | Result |
|---|---|---|
| `api`, with `readWrite` | read another database | refused |
| `api`, with `readWrite` | `db.orders.drop()` | **deleted the entire collection** |
| `report`, with `read` | write | refused |

`readWrite` includes `drop`. If the application never deletes, create a role:

```javascript
// in the database "app"
db.createRole({
  role: "writerWithoutDelete",
  privileges: [{ resource: { db: "app", collection: "" }, actions: ["find", "insert", "update"] }],
  roles: []
})
```

A user with it inserted, and received `Unauthorized` when trying to delete.

Never use `root` in the application. And one user per application: when a password leaks, you change only one.

### 4. Encrypt

- **On the way:** turn on TLS (`net.tls.mode: requireTLS`). Without it, the data travel readable. Atlas already requires it.
- **On the disk:** the free version does not encrypt. Use the encryption of the disk or of the cloud.
- **In the field:** *Queryable Encryption* encrypts in the application, and not even the database administrator reads it. It is for data such as documents and health.

### Between the servers

In a replica set, the nodes also need to prove who they are: use a `keyFile`, equal in all of them, or certificates.

### Injection

The login of the database does not protect against a badly made filter: see the test with `$ne` in `mongodb-querying-and-cursors`.

## Trade-offs

- **The record of who did what (auditing)** is only in the paid version and in Atlas.
- **Passwords outside the code,** in environment variables or in a vault, and exchanged when someone leaves.

## Documentation Links

- Shannon Bradshaw, Eoin Brazil, and Kristina Chodorow, "MongoDB: The Definitive Guide", 3rd Edition (O'Reilly, 2020) — Chapter 19, "An Introduction to MongoDB Security", p. 389-404 — doc
- Shannon Bradshaw, Eoin Brazil, and Kristina Chodorow, "MongoDB: The Definitive Guide", 3rd Edition (O'Reilly, 2020) — Chapter 21, "Setting Up MongoDB in Production" (Security, Data Encryption, SSL Connections), p. 415-424 — doc
- [MongoDB Documentation — SCRAM](https://www.mongodb.com/docs/manual/core/security-scram/) — doc
- [MongoDB Documentation — Use x.509 Certificates to Authenticate Clients](https://www.mongodb.com/docs/manual/tutorial/configure-x509-client-authentication/) — doc
- [MongoDB Documentation — Built-In Roles](https://www.mongodb.com/docs/manual/reference/built-in-roles/) — doc
- [MongoDB Documentation — Configure TLS/SSL](https://www.mongodb.com/docs/manual/tutorial/configure-ssl/) — doc
- [MongoDB Documentation — Encryption at Rest](https://www.mongodb.com/docs/manual/core/security-encryption-at-rest/) — doc
- [MongoDB Atlas Documentation — Security FAQ (TLS enforcement)](https://www.mongodb.com/docs/atlas/reference/faq/security/) — doc
