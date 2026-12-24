---
version: 1.1
updatedAt: 2026-12-24
title: "Segurança no MongoDB: SCRAM, Autenticação x.509, RBAC e TLS"
summary: As quatro proteções de um MongoDB em produção, e o usuário da aplicação que pode apagar tudo.
---
## Objective

Um MongoDB instalado sem configurar a segurança aceita qualquer pessoa como administrador. Iniciei um assim e escrevi sem usuário nem senha. Esta lição mostra as quatro proteções, na ordem em que importam, e um erro comum: o usuário da aplicação que pode apagar a coleção inteira.

## Use Cases

- Colocar um MongoDB em produção.
- Criar um usuário para cada aplicação, com o mínimo.
- Revisar uma instalação que já existe.

## Deep Dive

Rodei os testes com MongoDB 8.3.

### 1. Não deixe na internet

É a mais importante. Bancos abertos na internet são achados em poucas horas por programas que copiam tudo, apagam e pedem dinheiro. Por padrão, o MongoDB só aceita conexões da própria máquina. Mas a imagem Docker **escuta em todos os endereços**: publique com `-p 127.0.0.1:27017:27017`, ou não publique.

```yaml
net:
  bindIp: 127.0.0.1,10.0.0.5
security:
  authorization: enabled
```

### 2. Exija um login

| | Sem `authorization` | Com ela |
|---|---|---|
| Escrever sem usuário | aceito | `Unauthorized` |

O primeiro usuário pode ser criado da própria máquina, sem login. Só funciona uma vez: a segunda tentativa já deu `Unauthorized`.

```javascript
// no banco "admin", uma vez
db.createUser({ user: "root", pwd: passwordPrompt(), roles: ["root"] })

// no banco "app"
db.createUser({ user: "api", pwd: passwordPrompt(), roles: [{ role: "readWrite", db: "app" }] })
```

O usuário pertence ao banco onde foi criado. Ao conectar por outro, diga qual: `?authSource=app`. Sem isso, a senha certa dá `Authentication failed`.

### 3. Dê o mínimo

| Usuário | Fez | Resultado |
|---|---|---|
| `api`, com `readWrite` | ler outro banco | recusado |
| `api`, com `readWrite` | `db.orders.drop()` | **apagou a coleção inteira** |
| `report`, com `read` | escrever | recusado |

O `readWrite` inclui o `drop`. Se a aplicação nunca apaga, crie um papel:

```javascript
// no banco "app"
db.createRole({
  role: "writerWithoutDelete",
  privileges: [{ resource: { db: "app", collection: "" }, actions: ["find", "insert", "update"] }],
  roles: []
})
```

Um usuário com ele inseriu, e recebeu `Unauthorized` ao tentar apagar.

Nunca use o `root` na aplicação. E um usuário por aplicação: quando uma senha vaza, você troca só uma.

### 4. Criptografe

- **No caminho:** ligue o TLS (`net.tls.mode: requireTLS`). Sem ele, os dados viajam legíveis. O Atlas já exige.
- **No disco:** a versão gratuita não criptografa. Use a criptografia do disco ou da nuvem.
- **No campo:** o *Queryable Encryption* criptografa na aplicação, e nem o administrador do banco lê. É para dados como documentos e saúde.

### Entre os servidores

Em um replica set, os nós também precisam provar quem são: use um `keyFile`, igual em todos, ou certificados.

### Injeção

O login do banco não protege de um filtro mal feito: veja o teste com `$ne` em `mongodb-querying-and-cursors`.

## Trade-offs

- **O registro de quem fez o quê (auditoria)** só existe na versão paga e no Atlas.
- **Senhas fora do código,** em variáveis de ambiente ou em um cofre, e trocadas quando alguém sai.

## Documentation Links

- Shannon Bradshaw, Eoin Brazil e Kristina Chodorow, "MongoDB: The Definitive Guide", 3ª edição (O'Reilly, 2020): Capítulo 19, "An Introduction to MongoDB Security", p. 389-404: doc
- Shannon Bradshaw, Eoin Brazil e Kristina Chodorow, "MongoDB: The Definitive Guide", 3ª edição (O'Reilly, 2020): Capítulo 21, "Setting Up MongoDB in Production" (Security, Data Encryption, SSL Connections), p. 415-424: doc
- [MongoDB Documentation: SCRAM](https://www.mongodb.com/docs/manual/core/security-scram/): doc
- [MongoDB Documentation: Use x.509 Certificates to Authenticate Clients](https://www.mongodb.com/docs/manual/tutorial/configure-x509-client-authentication/): doc
- [MongoDB Documentation: Built-In Roles](https://www.mongodb.com/docs/manual/reference/built-in-roles/): doc
- [MongoDB Documentation: Configure TLS/SSL](https://www.mongodb.com/docs/manual/tutorial/configure-ssl/): doc
- [MongoDB Documentation: Encryption at Rest](https://www.mongodb.com/docs/manual/core/security-encryption-at-rest/): doc
- [MongoDB Atlas Documentation: Security FAQ (TLS enforcement)](https://www.mongodb.com/docs/atlas/reference/faq/security/): doc
