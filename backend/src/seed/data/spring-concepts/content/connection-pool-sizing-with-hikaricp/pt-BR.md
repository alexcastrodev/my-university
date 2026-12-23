---
version: 1.0
updatedAt: 2026-12-23
title: "Tamanho do pool de conexões com o HikariCP"
summary: "Um pool de 90 conexões entregou o mesmo que um de 2. Como calcular o tamanho, e os dois erros que esgotam qualquer pool: segurar a conexão sem usar e precisar de duas."
---
## Objective

A aplicação está lenta, e o log mostra `Connection is not available, request timed out`. A reação é quase sempre a mesma: aumentar o pool de 10 para 100. Normalmente não melhora nada, e às vezes piora.

Uma conexão não é um lugar na fila. Do lado do PostgreSQL, é um processo que disputa as mesmas CPUs. Este conceito mede pools de 2 a 90 conexões, mostra como calcular o tamanho, e os dois erros que esgotam qualquer pool.

## Use Cases

- **Definir o pool** de um serviço novo, em vez de aceitar o padrão sem saber por quê.
- **Investigar timeouts** ao pegar uma conexão.
- **Acrescentar instâncias**, quando o total começa a chegar no limite do banco.
- **Ligar virtual threads**, que tiram o limite que existia antes.

## Deep Dive

### Um pool de 90 contra um de 2

200 threads pedindo sem parar uma consulta que soma 3.000 linhas, em um PostgreSQL 18 com **2 CPUs**:

| Pool | Consultas por segundo | p99 |
|---|---|---|
| **2** | 5.197 | 1,3 s |
| 5 | 5.617 | 1,5 s |
| 10 | 4.978 | 1,0 s |
| 20 | 5.138 | 0,7 s |
| 50 | 4.648 | 0,8 s |
| **90** | 4.819 | 0,7 s |

Quarenta e cinco vezes mais conexões, e o banco entregou o mesmo. Com 2 CPUs, ele executa 2 consultas por vez. As outras 88 não andam mais rápido: esperam **dentro do banco**, em vez de esperar na sua aplicação.

E lá elas custam: cada conexão é um processo com memória própria, e quando muitas estão ativas, disputam travas.

### Por onde começar

A documentação do HikariCP traz uma fórmula do projeto PostgreSQL:

```text
conexões = (núcleos de CPU do banco * 2) + discos
```

Para 4 núcleos e um SSD, cerca de 10, que é o padrão do HikariCP. É um ponto de partida, e não uma lei: meça com a sua carga.

O outro caminho é pela necessidade, com a lei de Little: `requisições por segundo × tempo com a conexão`. 200 por segundo, durante 15 ms cada, ocupam **3** conexões em média. Se a sua conta der 40, o problema provavelmente está no tempo, e não no pool.

### O que conta é o total

O limite é do banco, e o pool é de cada instância. 10 instâncias com pool de 20 são 200 conexões, e o limite padrão do PostgreSQL é 100. Durante um deploy, as instâncias antigas e novas convivem, e o número dobra por alguns minutos.

Com muitas instâncias, coloque o PgBouncer no meio. Veja `postgresql-connection-pooling-haproxy-pgbouncer`.

### Erro 1: segurar a conexão sem usar

```java
@Transactional
public void pay(long orderId) {
    Order order = orders.findById(orderId).orElseThrow();
    var receipt = paymentApi.charge(order);      // 800 ms, com a conexão presa
    order.paid(receipt.id());
}
```

A transação começa quando o método começa, e a conexão fica presa durante os 800 ms do serviço de pagamento. Com 50 pagamentos por segundo, são 40 conexões sem fazer nada. Quando o serviço externo fica lento, a sua aplicação **inteira** para, inclusive as telas que não têm nada a ver com pagamento.

Separe: uma transação curta para ler, a chamada fora, outra curta para gravar. Para isso ser seguro em caso de queda no meio, veja `idempotent-endpoints-in-spring`.

O `open-in-view` faz o mesmo em silêncio: vem ligado por padrão no Spring Boot, e pode manter a conexão até o fim da resposta. Desligue.

### Erro 2: precisar de duas

Com `REQUIRES_NEW`, ou pedindo uma conexão dentro de outra, uma tarefa precisa de **duas ao mesmo tempo**. Rodei 10 dessas juntas, com um pool de 10:

```text
Connection is not available, request timed out after 2000ms (total=10, active=10, idle=0, waiting=0)
```

As 10 falharam. Cada uma tinha a primeira e esperava a segunda, que nunca viria. É um deadlock, e o banco não vê, porque para ele ninguém está esperando. Em testes com um usuário, nunca acontece.

A fórmula para evitar: `threads × (conexões por tarefa - 1) + 1`. Aqui, 11. Mas a melhor solução é não precisar de duas.

### A configuração

```properties
spring.datasource.hikari.maximum-pool-size=10
spring.datasource.hikari.connection-timeout=3000
spring.datasource.hikari.leak-detection-threshold=20000
spring.jpa.open-in-view=false
```

- **`connection-timeout`**: o padrão é 30 segundos. Ninguém espera tanto em uma tela. Com 3, o erro vem cedo, e as threads não ficam todas presas.
- **`leak-detection-threshold`**: escreve no log onde está o código que segura uma conexão por mais de 20 segundos. Ele acha o erro 1.

Com o Actuator, acompanhe `hikaricp.connections.pending` (quem está esperando) e `hikaricp.connections.usage` (por quanto tempo cada uma fica presa). Se o `pending` sobe e a CPU do banco está baixa, alguém está segurando conexões. Se a CPU está alta, o problema está nas consultas.

### Com virtual threads

Antes, 200 threads do Tomcat limitavam quanta gente chegava ao pool. Com virtual threads, esse limite não existe: 5.000 requisições podem esperar por 10 conexões, e a maioria vai desistir. O pool continua sendo o limite certo. Faça a espera ser curta, e recuse cedo o que não cabe.

## Trade-offs

- **Um pool pequeno com fila é melhor que um grande.** A fila na aplicação é barata, e visível em uma métrica.
- **Consultas lentas e rápidas no mesmo pool se atrapalham.** Um relatório segura uma conexão por um minuto. Dê aos relatórios um pool próprio, de 2, ou uma réplica.
- **Meu teste tinha tudo na memória.** Se o seu banco lê muito do disco, as conexões esperam pelo disco, e algumas a mais ajudam.
- **Conexão ociosa também custa**, mas pouco. Tamanho fixo (`minimum-idle` igual ao máximo, o padrão) evita criar conexões no pico, que é a pior hora.
- **Antes de mexer no pool, olhe a consulta mais lenta.** Ir de 150 ms para 15 com um índice vale o mesmo que um pool 10 vezes maior.

## Documentation Links

- [HikariCP: About Pool Sizing](https://github.com/brettwooldridge/HikariCP/wiki/About-Pool-Sizing) - doc
- [PostgreSQL wiki: Number Of Database Connections](https://wiki.postgresql.org/wiki/Number_Of_Database_Connections) - doc
- [Spring Boot: SQL databases and connection pools](https://docs.spring.io/spring-boot/reference/data/sql.html) - doc
