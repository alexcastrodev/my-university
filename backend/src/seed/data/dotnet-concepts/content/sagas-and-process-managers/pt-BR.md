---
version: 1.0
updatedAt: 2026-12-23
title: "Sagas e Process Managers"
summary: "Um pedido que passa por três serviços não cabe em uma transação. Por que o try/catch perde a compensação quando o processo morre, e um process manager com estado persistido, morto em cada ponto e sempre retomado. Com a cobrança dupla e a atualização perdida que aparecem sem idempotência e sem versão."
---
## Objective

Um pedido reserva estoque, cobra o cartão e envia. Cada etapa está em um serviço diferente, com o próprio banco, então não há uma transação que cubra as três. Uma **saga** resolve isso com uma sequência de transações locais, cada uma com uma **compensação** que desfaz o efeito se uma posterior falhar.

O nome vem de Garcia-Molina e Salem, em 1987, que queriam quebrar transações longas dentro de um único banco. A garantia é a mesma hoje: ou todas as etapas se completam, ou as compensações rodam.

Um `try/catch` parece fazer isso, e não faz. Este concept mostra onde ele falha e monta um **process manager**: um objeto com estado persistido que sabe qual é a próxima etapa. As saídas vêm do .NET 11.

## Use Cases

- **Uma compra, uma viagem, uma abertura de conta**: vários serviços, com pagamento no meio.
- **Processos que duram horas ou dias**, esperando uma pessoa ou um parceiro.
- **Desfazer de forma controlada** quando uma etapa externa falha.

## Deep Dive

### Por que o `try/catch` não basta

```csharp
await stock.ReserveAsync(orderId);
try
{
    await payments.ChargeAsync(orderId);
    await shipping.ShipAsync(orderId);
}
catch
{
    await stock.ReleaseAsync(orderId);
    throw;
}
```

Ele trata uma exceção. Não trata o processo morrer, o que acontece em todo deploy. Interrompido depois da cobrança:

```
reservas=1  cobranças=1  envios=0  estornos=0  liberações=0
```

O cliente pagou, nada foi enviado, e ninguém sabe. O estado estava em variáveis locais.

### Estado persistido

O processo vira uma máquina de estados, e cada transição é gravada:

```
Started -> Reserved -> Charged -> Completed
                          |
                          v (o envio falhou)
                      Refunding -> Releasing -> Cancelled
```

```csharp
public async Task RunAsync(string id, CancellationToken ct)
{
    while (true)
    {
        var state = await store.LoadAsync(id, ct);
        var next = state switch
        {
            "Started"   => await Do(() => stock.ReserveAsync(id), "Reserved"),
            "Reserved"  => await Do(() => payments.ChargeAsync(id), "Charged"),
            "Charged"   => await TryShipAsync(id) ? "Completed" : "Refunding",
            "Refunding" => await Do(() => payments.RefundAsync(id), "Releasing"),
            "Releasing" => await Do(() => stock.ReleaseAsync(id), "Cancelled"),
            _           => null,
        };
        if (next is null) return;
        await store.SaveAsync(id, next, ct);
    }
}
```

Quando a aplicação inicia, um serviço em segundo plano procura as sagas que não terminaram e chama `RunAsync`. O processo foi morto em cada ponto possível, com e sem falha no envio:

| Envio | Morto em | Estado final | Efeitos |
|---|---|---|---|
| funciona | qualquer ponto | `Completed` | 1 reserva, 1 cobrança, 1 envio |
| falha | qualquer ponto | `Cancelled` | 1 reserva, 1 cobrança, 1 estorno, 1 liberação |

As compensações rodam na ordem inversa, e são etapas como as outras: também são retomadas.

### Cada etapa precisa aceitar ser repetida

Entre cobrar e gravar `Charged` há um instante. Se o processo morre ali, a etapa roda de novo quando ele volta:

```
sem chave de idempotência:   cobranças = 2
com a chave:                 cobranças = 1
```

A saga garante **pelo menos uma vez**. É quem recebe que transforma isso em um único efeito, com uma chave sempre igual para aquela etapa: `"{orderId}:charge"`. Veja `transactional-outbox-inbox-and-idempotent-consumers`.

### Duas mensagens ao mesmo tempo

Em uma saga movida por mensagens, "pago" e "reservado" podem chegar juntos, em duas instâncias. Cada uma lê o estado, muda a sua parte e grava:

| Gravação | Resultado |
|---|---|
| sem conferir a versão | `pago=0 reservado=1`: uma atualização se perdeu, e a saga **para para sempre** |
| conferindo a versão | a segunda detecta o conflito, lê de novo: `pago=1 reservado=1` |

No EF Core, é um token de concorrência:

```csharp
modelBuilder.Entity<OrderSaga>().Property(s => s.Version).IsConcurrencyToken();
```

E o handler tenta de novo em `DbUpdateConcurrencyException`.

### O que nunca chega

Um parceiro que não responde deixa a saga esperando. Todo estado de espera precisa de um **prazo**: grave quando ele vence e tenha um job que procura os vencidos. Sem isso, só o cliente percebe.

### Orquestração ou coreografia

- **Orquestração** é o que foi feito aqui: um lugar conhece o fluxo inteiro e dá as ordens.
- **Coreografia** não tem centro: cada serviço reage aos eventos dos outros. Funciona com duas ou três etapas. Com mais, ninguém consegue dizer onde um pedido está, porque o fluxo não está escrito em lugar nenhum.

### Bibliotecas prontas

Escrever à mão é bom para entender. Em produção, prazos, novas tentativas e correlação por mensagem já estão resolvidos no MassTransit (máquinas de estado), no NServiceBus, no Wolverine ou, no Azure, no Durable Functions. Confira a licença antes de escolher: algumas passaram a ser comerciais.

## Trade-offs

- **Não há isolamento.** Entre a cobrança e o estorno, outros veem o pedido como pago. Use um estado intermediário visível a todos (`Pending`), e não prometa o que pode ser desfeito.
- **Compensar não é desfazer.** Um estorno aparece na fatura ao lado da cobrança. Um e-mail enviado não volta. Deixe a etapa irreversível por último.
- **E se a compensação falhar?** Ela não tem compensação. Tente de novo com intervalo crescente e, depois de um limite, chame uma pessoa. Esse caminho precisa de uma tela ou de um alerta.
- **Prefira não precisar.** Se as etapas estão no mesmo banco, uma transação resolve. A saga é o preço de ter separado os serviços, e às vezes a resposta certa é juntá-los.

## Documentation Links

- [Sagas, Garcia-Molina e Salem, SIGMOD 1987](https://www.cs.cornell.edu/andru/cs711/2002fa/reading/sagas.pdf) (paper)
- [Saga design pattern, Azure Architecture Center](https://learn.microsoft.com/en-us/azure/architecture/patterns/saga) (doc)
- [Handling concurrency conflicts in EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/saving/concurrency) (doc)
