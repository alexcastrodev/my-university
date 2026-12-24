---
version: 1.1
updatedAt: 2026-12-24
title: "Votação por Quorum e Indireção de Conexão no PostgreSQL"
summary: Quem decide o novo principal do PostgreSQL, e como a aplicação o encontra sozinha, pelo driver ou por um proxy.
---
## Objective

O principal caiu, e a réplica assumiu em segundos. A aplicação continuou fora por uma hora, porque o endereço do antigo estava escrito na configuração. Esta lição cuida das duas metades: quem decide o novo principal, e como a aplicação o encontra.

## Use Cases

- Fazer a aplicação achar o novo principal sozinha.
- Escolher entre uma lista de servidores na conexão, um proxy e um IP virtual.
- Evitar um problema de reconexão depois da troca.

## Deep Dive

Testei com três PostgreSQL 17 e Patroni.

### Quem decide

Os servidores não votam por opinião. No etcd há uma chave, "o principal é o p1", com um prazo de validade. Só o principal a renova. Se ela vence, as réplicas a disputam, e o etcd garante, por maioria, que só uma ganha. A réplica atrasada demais (`maximum_lag_on_failover`) não disputa.

```mermaid
flowchart LR
    A["Aplicação"] --> X["Proxy"]
    X -->|escritas| P[(p1)]
    X -.-> R1[(p2)]
    X -.-> R2[(p3)]
    P --- E{{"etcd: quem é o principal?"}}
    R1 --- E
    R2 --- E
```

### Opção 1: o próprio driver escolhe

É a mais simples e não precisa de um servidor novo. O cliente do PostgreSQL aceita vários endereços e testa qual aceita escritas:

```text
host=p1,p2,p3 dbname=app user=app target_session_attrs=read-write connect_timeout=3
```

Em Java:

```text
jdbc:postgresql://p1,p2,p3/app?targetServerType=primary&connectTimeout=3
```

Foi com a primeira forma que medi. Um programa inserindo sem parar ficou **1,4 s** sem escrever em uma troca planejada, e **23 s** quando matei o principal.

O `connect_timeout` é obrigatório. Sem ele, uma máquina que sumiu da rede pode prender a tentativa por minutos.

### Opção 2: um proxy

O Patroni responde por HTTP quem é o principal. Só um servidor responde 200 em `/primary`, e o HAProxy usa isso:

```haproxy
listen primary
    bind *:5000
    option httpchk OPTIONS /primary
    http-check expect status 200
    default-server inter 3s fall 3 rise 2 on-marked-down shutdown-sessions
    server p1 10.0.0.11:5432 check port 8008
    server p2 10.0.0.12:5432 check port 8008
    server p3 10.0.0.13:5432 check port 8008
```

A aplicação conhece um endereço só. Use outra porta com `/replica` para as leituras. O `on-marked-down shutdown-sessions` corta as conexões com o antigo, para ninguém continuar falando com ele.

O proxy não pode ser um só: coloque em dois servidores, ou um ao lado de cada aplicação.

### Qual escolher

| | Bom | Atenção |
|---|---|---|
| Vários endereços no driver | nada novo para manter | cada aplicação precisa da lista |
| HAProxy | qualquer linguagem, separa as leituras | mais um serviço, em dobro |
| IP virtual | o endereço nunca muda | só na mesma rede |
| DNS | simples | muitos programas guardam o endereço antigo |

### As conexões abertas

Nenhuma opção salva a transação em andamento. A aplicação recebe um erro e precisa tentar de novo a **transação inteira**. Para isso, a operação precisa poder repetir sem duplicar: use uma chave única para o pedido.

No pool, limite a vida da conexão (`maxLifetime` no HikariCP), para ele não guardar conexões antigas para sempre.

### Teste

Faça uma troca planejada com a aplicação rodando, no meio do dia, em um ambiente de testes. Se alguém precisa reiniciar a aplicação, ela não está pronta.

## Trade-offs

- **O PgBouncer não sabe quem é o principal.** Ele junta conexões; a escolha continua sendo de uma das opções acima.
- **Ler de uma réplica pode trazer dados antigos.** Separe as portas só para quem aceita isso.
- **Comece pela opção 1** e passe para o proxy quando houver muitas aplicações.

## Documentation Links

- [Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3rd Edition (Packt, 2020), Chapter 1, "Architectural Considerations", recipes "Considering quorum" and "Introducing indirection", p. 25-30] - doc
- [PostgreSQL Documentation: High Availability, Load Balancing, and Replication](https://www.postgresql.org/docs/current/warm-standby.html) - doc
- [Patroni Documentation: REST API (health-check endpoints for load balancers)](https://patroni.readthedocs.io/en/latest/rest_api.html) - doc
- [Patroni: example haproxy.cfg using the REST API health checks](https://github.com/patroni/patroni/blob/master/haproxy.cfg) - doc
