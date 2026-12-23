---
version: 1.0
updatedAt: 2026-12-23
title: "Transações, locks e after_commit"
summary: Dez threads somaram 1 num saldo 200 vezes e o total deu 28. Veja como proteger um valor disputado, o que uma transação aninhada faz de verdade e quando é seguro avisar o mundo de fora.
---
## Objective

Uma transação faz um grupo de escritas dar certo ou falhar em conjunto. Ela não
impede, sozinha, que duas requisições leiam o mesmo saldo e uma sobrescreva a outra, e
não inclui o e-mail nem o job que você disparou no meio. Este conceito cobre as três
perguntas que sobram: como proteger um valor que várias requisições alteram, o que as
transações aninhadas fazem de verdade, e quando é seguro avisar o mundo de fora.
Medido no Rails 8.1.4.1 com PostgreSQL 18.7.

## Use Cases

- Debitar um saldo, reservar estoque ou usar um cupom sob concorrência.
- Impedir que duas pessoas sobrescrevam as edições uma da outra num formulário.
- Investigar um job que falha com `RecordNotFound` e passa na segunda tentativa.
- Construir uma fila de trabalho simples em cima de uma tabela.

## Deep Dive

### A atualização perdida

Dez threads somam 1 a um saldo, 20 vezes cada. O total esperado é 200:

```ruby
wallet = Wallet.find(id)
wallet.update!(balance: wallet.balance + 1)
# saldo final: 28
```

172 incrementos sumiram. Cada thread leu um valor, calculou em Ruby e gravou um
resultado baseado num número velho. O `update!` já roda numa transação, e isso não
ajudou: no nível de isolamento padrão, as duas podem ler antes que qualquer uma
escreva.

### Três formas de corrigir

**Deixe o banco fazer a conta.** Um comando só, sem intervalo entre ler e escrever:

```ruby
Wallet.where(id: id).update_all("balance = balance + 1") # final: 200
wallet.increment!(:balance)                              # final: 200
```

O `increment!` gera `SET "balance" = COALESCE("wallets"."balance", 0) + 1`. A mesma
técnica resolve um débito que depende de uma condição:

```ruby
updated = Wallet.where(id: id).where("balance >= 80")
                .update_all("balance = balance - 80")
raise InsufficientFunds if updated.zero?
```

Com saldo 100 e cinco débitos simultâneos, os resultados foram `[1, 0, 0, 0, 0]` e o
saldo terminou em 20. Esta é a opção mais simples quando a regra cabe em SQL.

**Lock pessimista.** Quando a decisão precisa de Ruby, trave a linha antes:

```ruby
Wallet.transaction do
  wallet = Wallet.lock.find(id) # SELECT ... FOR UPDATE
  wallet.update!(balance: wallet.balance + 1)
end
# final: 200
```

As outras esperam no `SELECT` até o commit. `wallet.with_lock { ... }` abre a
transação, recarrega a linha com o lock e roda o bloco.

**Lock otimista.** Para um formulário aberto por dez minutos, segurar um lock não é uma
opção. Adicione uma coluna `lock_version`, e o Rails a confere em cada atualização:

```ruby
first  = Account.find(1)
second = Account.find(1)

first.update!(name: "one")
second.update!(name: "two")
# ActiveRecord::StaleObjectError: Attempted to update a stale object: Account.
```

```sql
UPDATE "accounts" SET "name" = $1, "lock_version" = $2
WHERE "accounts"."id" = $3 AND "accounts"."lock_version" = $4
```

Envie o `lock_version` como campo oculto no formulário, para a comparação cobrir o
tempo que o usuário passou na página, e não só a requisição.

| Situação | Use |
| --- | --- |
| A regra cabe em SQL (contador, estoque, saldo) | `UPDATE` atômico |
| Vários passos em Ruby, conflito curto e frequente | `lock` / `with_lock` |
| Edição humana, conflito raro | `lock_version` |

Em todas, uma check constraint é a rede de segurança:

```ruby
add_check_constraint :wallets, "balance >= 0", name: "non_negative"
# ActiveRecord::CheckViolation quando algum caminho esquecido tenta ir abaixo de zero
```

### Transações aninhadas não são o que parecem

Um `transaction` dentro de outro se junta ao de fora. O `ActiveRecord::Rollback` é
engolido pelo bloco de dentro e nada é desfeito:

```ruby
Account.transaction do
  Account.create!(name: "outer")
  Account.transaction do
    Account.create!(name: "inner")
    raise ActiveRecord::Rollback
  end
end
# 2 registros salvos
```

Para desfazer só a parte de dentro, peça um savepoint:

```ruby
Account.transaction(requires_new: true) do # SAVEPOINT active_record_1
  Account.create!(name: "inner")
  raise ActiveRecord::Rollback
end
# só o "outer" é salvo
```

Outros detalhes que surpreendem:

- `save` devolvendo `false` não faz rollback. Dentro de uma transação, use `save!`,
  `create!` e `update!`.
- `return` no meio do bloco faz commit do que já foi feito.
- No PostgreSQL, capturar um erro do banco dentro da transação a deixa inutilizável:
  ```
  PG::InFailedSqlTransaction: ERROR: current transaction is aborted, commands
  ignored until end of transaction block
  ```
  Capture fora do bloco, ou envolva o comando arriscado em `requires_new: true`.

### `after_commit`: quando o mundo de fora pode saber

Um job enfileirado no `after_create` pode começar antes do commit. O teste usou um job
que procura o registro a partir de outra conexão:

```ruby
after_create        { SeeJob.perform_later(id) } # registro visível? false
after_create_commit { SeeJob.perform_later(id) } # registro visível? true
```

Em produção, esse é o job que falha com `RecordNotFound` de vez em quando. E se a
transação for desfeita, o e-mail fala de um pedido que nunca existiu.

Como a transação explícita pode estar longe do callback, o Rails pode cuidar do
adiamento para todos os jobs:

```ruby
class ApplicationJob < ActiveJob::Base
  self.enqueue_after_transaction_commit = true
end
```

O padrão é `false`. Com ele ligado, o job só foi enfileirado depois do fim do bloco, e
foi descartado quando a transação foi desfeita. Para código que não é um job, use o
objeto que o bloco recebe:

```ruby
Order.transaction do |tx|
  order.update!(state: "paid")
  tx.after_commit { SearchIndex.refresh(order) }
end
```

`ActiveRecord.after_all_transactions_commit { ... }` faz o mesmo quando você não sabe se
há uma transação aberta. Se não houver, roda na hora.

### Filas e deadlocks

`SKIP LOCKED` deixa vários workers pegarem linhas diferentes sem esperar uns pelos
outros. Três workers pegaram os jobs 1, 2 e 3:

```ruby
Job.transaction do
  job = Job.where(state: "ready").order(:id)
           .lock("FOR UPDATE SKIP LOCKED").first
  job&.update!(state: "done")
end
```

Um deadlock acontece quando duas transações travam as mesmas linhas em ordem oposta. O
banco escolhe uma vítima, e uma das threads recebeu `ActiveRecord::Deadlocked`. A
prevenção é travar sempre na mesma ordem:

```ruby
Account.where(id: [from_id, to_id]).order(:id).lock.to_a
```

Para o que sobrar, rode a transação inteira de novo:

```ruby
attempts = 0
begin
  attempts += 1
  Account.transaction { transfer(from_id, to_id, amount) }
rescue ActiveRecord::Deadlocked
  retry if attempts < 3
  raise
end
```

## Trade-offs

- **Um lock transforma concorrência em fila.** Correto, e lento se a transação for
  longa. Nunca chame uma API externa com a linha travada: o tempo dessa chamada vira o
  tempo de espera de todo mundo.
- **O `after_commit` pode se perder.** Se o processo morrer entre o commit e o callback,
  o job nunca sai. Quando perder o evento é inaceitável, grave a intenção numa tabela na
  mesma transação (o padrão outbox) e publique depois.
- **O lock otimista leva o problema para a interface.** A exceção é a parte fácil.
  Mostrar ao usuário o que mudou e deixá-lo decidir dá trabalho.
- **Tentar de novo exige que tudo ali dentro possa ser repetido.** O banco desfaz as
  escritas, não o e-mail enviado na primeira tentativa.
- **Isolamento maior também é uma opção.** `transaction(isolation: :serializable)` faz o
  banco detectar os conflitos, em troca de erros de serialização que o seu código
  precisa repetir.

## Documentation Links

- [ActiveRecord::Transactions, Rails API](https://api.rubyonrails.org/classes/ActiveRecord/Transactions/ClassMethods.html) (doc)
- [ActiveRecord::Locking::Pessimistic, Rails API](https://api.rubyonrails.org/classes/ActiveRecord/Locking/Pessimistic.html) (doc)
- [ActiveRecord::Locking::Optimistic, Rails API](https://api.rubyonrails.org/classes/ActiveRecord/Locking/Optimistic.html) (doc)
- [Active Job Basics: transactional integrity, Rails Guides](https://guides.rubyonrails.org/active_job_basics.html) (doc)
- [Explicit Locking, PostgreSQL docs](https://www.postgresql.org/docs/current/explicit-locking.html) (doc)
- [Optimistic Offline Lock, Patterns of Enterprise Application Architecture (Martin Fowler)](https://martinfowler.com/eaaCatalog/optimisticOfflineLock.html) (doc)
