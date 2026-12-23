---
version: 1.0
updatedAt: 2026-12-23
title: "Endpoints idempotentes no Spring"
summary: "20 requisições simultâneas com a mesma chave criaram 20 pagamentos na versão ingênua e só 1 na que reserva a chave antes. O cabeçalho Idempotency-Key, os casos a decidir, e o que muda quando a cobrança é externa."
---
## Objective

Deixar o cliente repetir um `POST` sem criar dois pagamentos. O cliente envia uma `Idempotency-Key`, e o servidor garante que a mesma chave executa **uma só vez**, mesmo com 20 requisições simultâneas.

## Use Cases

- Pagamentos, pedidos, envio de mensagens: tudo o que não pode acontecer duas vezes.
- Um aplicativo móvel que perde o sinal depois de enviar e não sabe se chegou.
- Chamadas entre serviços com repetição automática.

## Deep Dive

### O problema

O cliente envia, o servidor cobra, e a resposta se perde na volta. Para o cliente, parece uma falha. Se ele não repete, pode perder o pedido. Se repete, pode pagar duas vezes. Só o servidor consegue resolver, e ele precisa reconhecer a repetição.

```http
POST /payments
Idempotency-Key: 11111111-1111-4111-8111-111111111111
```

A chave nasce no cliente, **uma vez por intenção**: quando a pessoa abre a tela de pagamento, não a cada clique.

### A versão que falha

```java
var old = find(key);
if (old.isPresent()) return old.get();
var response = charge(request);
save(key, response);
return response;
```

Funciona no teste manual. Com 20 requisições simultâneas com a mesma chave, criou **20 pagamentos**. Todas olharam antes de qualquer uma gravar.

### Reserve a chave primeiro

```sql
CREATE TABLE idempotency (
    key          uuid PRIMARY KEY,
    request_hash text NOT NULL,
    status       int,
    response     text,
    created_at   timestamptz NOT NULL DEFAULT now()
);
```

```java
@Transactional
public ResponseEntity<String> pay(UUID key, String body) {
    var hash = sha256(body);
    int inserted = db.sql("""
            INSERT INTO idempotency (key, request_hash) VALUES (?, ?)
            ON CONFLICT DO NOTHING""").params(key, hash).update();

    if (inserted == 0) {
        var saved = db.sql("SELECT request_hash, status, response FROM idempotency WHERE key = ?")
                .param(key).query(Saved.class).single();
        if (!saved.requestHash().equals(hash))
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT, "key used with another request");
        return ResponseEntity.status(saved.status())
                .header("Idempotent-Replayed", "true").body(saved.response());
    }

    var response = charge(body);
    db.sql("UPDATE idempotency SET status = 201, response = ? WHERE key = ?")
            .params(response, key).update();
    return ResponseEntity.status(201).body(response);
}
```

| | Ingênua | Reservando |
|---|---|---|
| Pagamentos criados com 20 requisições | 20 | **1** |
| Respostas diferentes | 20 | 1 |

A chave primária faz o trabalho. O segundo `INSERT` **espera** a primeira transação terminar. Se ela confirma, o segundo lê a resposta pronta. Se ela falha, a reserva some junto, e o segundo executa.

### Os casos a decidir

| Situação | Resposta |
|---|---|
| chave repetida, mesmo corpo | a resposta guardada, com o mesmo status |
| chave repetida, **outro corpo** | `422`: é um defeito no cliente |
| sem o cabeçalho | `400`, se a operação o exige |
| falhou antes (500) | executa de novo |

O último foi testado: a primeira tentativa deu erro, a reserva foi desfeita, e a repetição com a mesma chave criou o pagamento.

A IETF tem um rascunho para o cabeçalho `Idempotency-Key`, que ainda não é um padrão. A Stripe popularizou o formato.

### Quando a cobrança é externa

A transação do banco não desfaz uma cobrança em um fornecedor. Se a aplicação cai entre cobrar e confirmar, a reserva some, e a repetição cobra de novo. Por isso:

1. **Repasse a chave** ao fornecedor, que também deveria aceitar uma.
2. Grave o estado `PROCESSING` em uma transação **separada**, antes de chamar.
3. Se alguém encontrar `PROCESSING`, responda `409`, e uma tarefa confere com o fornecedor o que aconteceu.

Isso evita também outro problema: com a chamada dentro da transação, cada repetição que espera segura uma conexão do pool.

### Detalhes que importam

- **A chave pertence a um usuário.** Use `(user_id, key)` como chave primária, para ninguém ler a resposta de outra pessoa.
- **Apague as antigas.** 24 horas é comum. Documente.
- **Não guarde erros de validação.** O cliente vai corrigir e enviar de novo.
- **Consumidores de mensagens** têm o mesmo problema, com o id da mensagem (veja `transactional-outbox-inbox-and-idempotent-consumers` em .NET, a ideia é a mesma).

## Trade-offs

- **Às vezes uma chave natural basta.** `UNIQUE (cart_id)` nos pedidos resolve sem tabela nem cabeçalho novos.
- **`PUT` com um id escolhido pelo cliente já é idempotente.** Se você pode desenhar a API assim, é mais simples.
- **Custa uma escrita por requisição** e o espaço das respostas guardadas. Aplique onde a repetição dói, não na API inteira.
- **O Redis é mais rápido, mas não participa da transação.** Se a chave é gravada e o pagamento não, ou o contrário, a garantia se perde.

## Documentation Links

- [IETF draft: The Idempotency-Key HTTP Header Field](https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/) - doc
- [Stripe API: Idempotent requests](https://docs.stripe.com/api/idempotent_requests) - doc
