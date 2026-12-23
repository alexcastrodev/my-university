---
version: 1.0
updatedAt: 2026-12-23
title: "Operações demoradas com 202 e recurso de status"
summary: "O relatório leva 3 minutos, e a conexão cai em 1. Responder na hora com 202, acompanhar por um endereço, e o que acontece quando o servidor é desligado no meio, com uma tabela no PostgreSQL."
---
## Objective

Gerar o relatório anual leva 3 minutos. A pessoa clica, o navegador espera, e depois de 60 segundos o balanceador desiste e mostra um erro. O relatório continuou sendo gerado, para ninguém. A pessoa clica de novo, e agora são dois.

Uma requisição HTTP é um lugar ruim para um trabalho demorado. A saída é separar **pedir** de **receber**: o servidor anota o pedido, responde na hora com uma "senha", e o cliente usa essa senha para acompanhar.

Este conceito constrói isso com Spring e uma tabela no PostgreSQL, incluindo o que acontece quando o servidor é desligado no meio.

## Use Cases

- **Relatórios e exportações.**
- **Importar arquivos** com milhares de linhas.
- **Processamento de vídeo, imagem e IA.**
- **Chamadas a um parceiro lento**, que pode levar de segundos a horas.

## Deep Dive

### A conversa

```mermaid
sequenceDiagram
    participant C as Cliente
    participant A as API
    participant W as Worker
    C->>A: POST /reports
    A-->>C: 202, Location: /reports/7
    W->>A: pega o job
    C->>A: GET /reports/7
    A-->>C: 200 RUNNING, Retry-After: 2
    W->>A: grava o resultado
    C->>A: GET /reports/7
    A-->>C: 303, Location: /reports/7/file
```

Tudo está no padrão HTTP, sem inventar nada:

- **`202 Accepted`**: "recebi, e ainda não fiz".
- **`Location`**: onde perguntar.
- **`Retry-After`**: em quantos segundos perguntar de novo.
- **`303 See Other`**: está pronto, o resultado está em outro endereço.

### Receber o pedido

```java
@PostMapping("/reports")
ResponseEntity<?> create(@RequestHeader("Idempotency-Key") String key) {
    db.sql("insert into job(id, key) values (gen_random_uuid(), ?) on conflict (key) do nothing")
      .param(key).update();
    var id = db.sql("select id from job where key = ?").param(key).query(UUID.class).single();
    return ResponseEntity.accepted()                       // 202
            .location(URI.create("/reports/" + id))
            .header("Retry-After", "2")
            .body(Map.of("id", id));
}
```

A `Idempotency-Key` é gerada pelo cliente, uma por clique. Se a rede cai e ele repete a requisição, a restrição `UNIQUE` impede a segunda linha. No teste, duas chamadas com a mesma chave receberam o **mesmo** endereço. Veja `idempotent-endpoints-in-spring`.

Em um sistema real, guarde também quem pediu. Uma chave pertence a um usuário, e a página de status tem que conferir o dono: um UUID é difícil de adivinhar, e isso não é permissão.

### Acompanhar

```java
@GetMapping("/reports/{id}")
ResponseEntity<?> status(@PathVariable UUID id) {
    var job = db.sql("select status, attempts, error from job where id = ?").param(id).query().listOfRows();
    if (job.isEmpty()) return ResponseEntity.notFound().build();
    if (job.getFirst().get("status").equals("DONE"))
        return ResponseEntity.status(303).location(URI.create("/reports/" + id + "/file")).build();
    return ResponseEntity.ok().header("Retry-After", "2").body(job.getFirst());
}
```

Um erro no **trabalho** não é um erro na **consulta**. Se o relatório falhou, este endereço responde `200`, com `"status": "FAILED"` e o motivo. Um `500` aqui diria que a pergunta falhou, e o cliente tentaria de novo para sempre.

### Quem faz o trabalho

A opção tentadora é `@Async`: uma anotação e pronto. Mas a fila fica na memória. Em um deploy, o que estava esperando some, e o cliente continua vendo "em andamento" para sempre.

Com o job na tabela, qualquer instância pode pegar:

```sql
UPDATE job SET status = 'RUNNING', attempts = attempts + 1, lease_until = now() + interval '1 minute'
WHERE id = (SELECT id FROM job
            WHERE status = 'PENDING' OR (status = 'RUNNING' AND lease_until < now())
            ORDER BY created_at LIMIT 1
            FOR UPDATE SKIP LOCKED)
RETURNING id;
```

O `SKIP LOCKED` faz com que dois workers nunca peguem o mesmo: no teste, com um único job, o primeiro recebeu e o segundo não recebeu nada. Veja `postgresql-job-queue-with-skip-locked`.

### Quando o worker morre

O worker não pega o job, ele pega **por um minuto**. É o prazo, `lease_until`. Se ainda está trabalhando, ele renova. Se foi desligado, ninguém renova, o tempo passa, e outro pega.

No teste, um worker pegou um job e "morreu". Depois do prazo, outro pegou o mesmo, com `attempts = 2`. Ninguém precisou intervir.

Duas consequências:

- **O trabalho pode rodar duas vezes.** O primeiro worker podia estar só lento. Grave o resultado de um jeito que repetir não faça mal.
- **Limite as tentativas.** Um arquivo que derruba o worker vai derrubar o próximo também. Depois de 3 ou 5, marque `FAILED`.

### A transação e o job

Se o pedido também muda outros dados, grave o job na **mesma transação**. Ou os dois existem, ou nenhum. Com uma fila externa isso não é possível de forma direta, e pede o `transactional-outbox-inbox-and-idempotent-consumers`.

### Como o cliente sabe que ficou pronto?

| | Bom para |
|---|---|
| perguntar a cada poucos segundos | quase tudo: simples, e passa por qualquer proxy |
| server-sent events | uma tela que mostra o andamento ao vivo |
| webhook | outro sistema, que pode esperar horas |

Comece pelo primeiro. Uma consulta por chave primária a cada 2 segundos custa quase nada. Veja `server-sent-events-with-sseemitter` e `webhooks-signatures-retries-and-duplicates`.

## Trade-offs

- **São mais peças.** Uma tabela, um worker, um job de limpeza, uma tela com estados. Se a operação leva 2 segundos, faça a pessoa esperar.
- **O limite é o da infraestrutura.** Descubra o menor timeout do caminho (balanceador, proxy, gateway). Uma operação que chega perto dele em um dia ruim já devia ser assíncrona.
- **Resultados ocupam espaço.** Defina por quanto tempo o arquivo vale, apague depois, e responda `410 Gone`.
- **Permita cancelar.** Um `DELETE` no mesmo endereço marca, e o worker confere entre as etapas. Sem isso, um clique por engano custa 3 minutos de processamento.
- **Monitore a idade do job mais antigo.** O tamanho da fila sobe e desce. A idade que só cresce quer dizer que ninguém está trabalhando.

## Documentation Links

- [Google AIP-151: Long-running operations](https://google.aip.dev/151) - doc
- [Azure Architecture Center: Asynchronous Request-Reply pattern](https://learn.microsoft.com/en-us/azure/architecture/patterns/asynchronous-request-reply) - doc
- [RFC 9110: 202 Accepted, 303 See Other and Retry-After](https://www.rfc-editor.org/rfc/rfc9110.html) - doc
