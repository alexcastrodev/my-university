---
version: 1.1
updatedAt: 2026-12-24
title: "Aplicando Upgrades de Software do PostgreSQL com Zero Downtime via Troca de Nó"
summary: Como aplicar as correções do PostgreSQL com uma parada de cerca de um segundo, com e sem réplica.
---
## Objective

De 17.5 para 17.12 é uma atualização **menor**: traz correções de segurança e de dados, e não muda o formato dos arquivos. Muita gente a adia com medo de parar o banco. Esta lição mostra que a parada é de cerca de um segundo e como reduzi-la ainda mais com uma réplica.

## Use Cases

- Aplicar uma correção de segurança.
- Criar uma rotina de atualização a cada três meses.
- Diferenciar uma atualização menor de uma maior.

## Deep Dive

### Menor ou maior?

| | Menor (17.5 para 17.12) | Maior (17 para 18) |
|---|---|---|
| Arquivos | os mesmos | precisam de conversão (`pg_upgrade`) |
| Funções novas | não | sim |
| Volta | instale a anterior | restaure o backup |
| Frequência | a cada 3 meses | todo ano, com suporte por 5 |

### Sem réplica

Troquei a versão de um container, com os dados em um volume:

```bash
docker stop db
docker run -d --name db -v pgdata:/var/lib/postgresql/data postgres:17.12
```

Entre parar e aceitar conexões, passaram **0,8 segundo**, e os dados estavam lá. O meu banco era pequeno e sem uso. Em um movimentado, parar leva o tempo do último checkpoint. Rode um antes, para encurtar:

```sql
checkpoint;
```

Em uma máquina, instale o pacote e reinicie. No Debian e no Ubuntu, instalar o pacote já reinicia o serviço: não deixe isso para as atualizações automáticas.

### Com uma réplica

```mermaid
flowchart LR
    A[atualize a réplica] --> B[troque os papéis] --> C[atualize o principal antigo] --> D[troque de volta, se quiser]
```

1. Atualize e reinicie a **réplica**. Ninguém percebe.
2. Espere ela alcançar o principal, em `pg_stat_replication`.
3. Pare o principal e promova a réplica: 239 ms no meu teste (veja `postgresql-server-migration-via-streaming-replication`).
4. Atualize o antigo e conecte-o como réplica do novo, com `pg_rewind`.

A réplica vai primeiro de propósito. Em uma atualização menor, as notas recomendam essa ordem quando há uma mudança na replicação.

Com o Patroni, são dois comandos:

```bash
patronictl restart cluster replica1
patronictl switchover cluster
```

### Leia as notas

Algumas versões menores pedem algo **depois** da atualização, como refazer um tipo de índice que foi criado com erro. As notas dizem "A dump/restore is not required" e, em seguida, "However, if you...". Leia essa parte de **todas** as versões que você pulou.

Atualize também as extensões, que têm a própria versão:

```sql
select name, default_version, installed_version
from pg_available_extensions
where installed_version is distinct from default_version
  and installed_version is not null;
-- depois: alter extension nome update;
```

### A aplicação

As conexões caem na troca. Um pool que testa a conexão e uma aplicação que tenta de novo transformam um segundo de parada em um segundo de lentidão. Teste isso antes, com tráfego.

## Trade-offs

- **Se você não tem a exigência de não parar, um segundo na madrugada basta.** A troca de servidores tem mais passos, e mais lugares para errar.
- **Fixe a versão completa** (`postgres:17.12`). Com `postgres:17`, um reinício pode atualizar sem você perceber.
- **Adiar é que é arriscado.** As correções de uma versão contam a todos quais falhas a anterior tem.

## Documentation Links

- [Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3rd Edition (Packt, 2020), Chapter 3, "Minimizing Downtime", recipe "Managing software upgrades", p. 122-126] - doc
- [PostgreSQL Documentation: pg_rewind](https://www.postgresql.org/docs/current/app-pgrewind.html) - doc
- [PostgreSQL Documentation: pg_basebackup](https://www.postgresql.org/docs/current/app-pgbasebackup.html) - doc
- [PostgreSQL 18 Release Notes: initdb defaults to enabling data checksums](https://www.postgresql.org/docs/release/18.0/) - doc
