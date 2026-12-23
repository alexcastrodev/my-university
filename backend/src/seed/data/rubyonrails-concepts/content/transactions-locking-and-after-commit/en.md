---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

A transaction makes a group of writes succeed or fail together. It does not, by
itself, stop two requests from reading the same balance and overwriting each other,
and it does not include the e-mail or the job you triggered in the middle. This
concept covers the three questions that remain: how to protect a value that several
requests change, what nested transactions really do, and when it is safe to tell the
outside world. Measured on Rails 8.1.4.1 with PostgreSQL 18.7.

## Use Cases

- Debiting a balance, reserving stock or using a coupon under concurrency.
- Preventing two people from overwriting each other's edits in a form.
- Investigating a job that fails with `RecordNotFound` and passes on retry.
- Building a simple work queue on a table.

## Deep Dive

### The lost update

Ten threads add 1 to a balance, 20 times each. The expected total is 200:

```ruby
wallet = Wallet.find(id)
wallet.update!(balance: wallet.balance + 1)
# final balance: 28
```

172 increments disappeared. Each thread read a value, computed in Ruby and wrote a
result based on an old number. `update!` already runs in a transaction, and that did
not help: at the default isolation level, both can read before either writes.

### Three ways to fix it

**Let the database do the math.** One statement, no gap between reading and writing:

```ruby
Wallet.where(id: id).update_all("balance = balance + 1") # final: 200
wallet.increment!(:balance)                              # final: 200
```

`increment!` generates `SET "balance" = COALESCE("wallets"."balance", 0) + 1`. The
same technique handles a debit that depends on a condition:

```ruby
updated = Wallet.where(id: id).where("balance >= 80")
                .update_all("balance = balance - 80")
raise InsufficientFunds if updated.zero?
```

With a balance of 100 and five simultaneous debits, the results were
`[1, 0, 0, 0, 0]` and the balance ended at 20. This is the simplest option when the
rule fits in SQL.

**Pessimistic lock.** When the decision needs Ruby, lock the row first:

```ruby
Wallet.transaction do
  wallet = Wallet.lock.find(id) # SELECT ... FOR UPDATE
  wallet.update!(balance: wallet.balance + 1)
end
# final: 200
```

The others wait at the `SELECT` until the commit. `wallet.with_lock { ... }` opens
the transaction, reloads the row with the lock and runs the block.

**Optimistic lock.** For a form open for ten minutes, holding a lock is not an
option. Add a `lock_version` column and Rails checks it on each update:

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

Send `lock_version` as a hidden field in the form, so the comparison covers the time
the user spent on the page, not only the request.

| Situation | Use |
| --- | --- |
| The rule fits in SQL (counter, stock, balance) | atomic `UPDATE` |
| Several steps in Ruby, short and frequent conflict | `lock` / `with_lock` |
| Human editing, rare conflict | `lock_version` |

In all of them, a check constraint is the safety net:

```ruby
add_check_constraint :wallets, "balance >= 0", name: "non_negative"
# ActiveRecord::CheckViolation when some forgotten path tries to go below zero
```

### Nested transactions are not what they seem

A `transaction` inside another joins the outer one. `ActiveRecord::Rollback` is
swallowed by the inner block and nothing is undone:

```ruby
Account.transaction do
  Account.create!(name: "outer")
  Account.transaction do
    Account.create!(name: "inner")
    raise ActiveRecord::Rollback
  end
end
# 2 records saved
```

To undo only the inner part, ask for a savepoint:

```ruby
Account.transaction(requires_new: true) do # SAVEPOINT active_record_1
  Account.create!(name: "inner")
  raise ActiveRecord::Rollback
end
# only "outer" is saved
```

Other details that surprise:

- `save` returning `false` does not roll back. Inside a transaction, use `save!`,
  `create!` and `update!`.
- `return` in the middle of the block commits what was done so far.
- On PostgreSQL, rescuing a database error inside the transaction leaves it unusable:
  ```
  PG::InFailedSqlTransaction: ERROR: current transaction is aborted, commands
  ignored until end of transaction block
  ```
  Rescue outside the block, or wrap the risky statement in `requires_new: true`.

### `after_commit`: when the outside world can know

A job enqueued in `after_create` can start before the commit. The test used a job
that looks for the record from another connection:

```ruby
after_create        { SeeJob.perform_later(id) } # record visible? false
after_create_commit { SeeJob.perform_later(id) } # record visible? true
```

In production this is the job that fails with `RecordNotFound` once in a while. And
if the transaction rolls back, the e-mail talks about an order that never existed.

Since the explicit transaction may be far from the callback, Rails can take care of
the delay for all jobs:

```ruby
class ApplicationJob < ActiveJob::Base
  self.enqueue_after_transaction_commit = true
end
```

The default is `false`. With it on, the job was enqueued only after the end of the
block, and was discarded when the transaction was undone. For code that is not a job,
use the object the block receives:

```ruby
Order.transaction do |tx|
  order.update!(state: "paid")
  tx.after_commit { SearchIndex.refresh(order) }
end
```

`ActiveRecord.after_all_transactions_commit { ... }` does the same when you do not
know whether there is an open transaction. If there is none, it runs right away.

### Queues and deadlocks

`SKIP LOCKED` lets several workers take different rows without waiting for each
other. Three workers took jobs 1, 2 and 3:

```ruby
Job.transaction do
  job = Job.where(state: "ready").order(:id)
           .lock("FOR UPDATE SKIP LOCKED").first
  job&.update!(state: "done")
end
```

A deadlock happens when two transactions lock the same rows in opposite order. The
database picks a victim, and one of the threads received `ActiveRecord::Deadlocked`.
The prevention is always locking in the same order:

```ruby
Account.where(id: [from_id, to_id]).order(:id).lock.to_a
```

For what is left, run the whole transaction again:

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

- **A lock turns concurrency into a queue.** Correct and slow if the transaction is
  long. Never call an external API with the row locked: the time of that call becomes
  everybody's waiting time.
- **`after_commit` can be lost.** If the process dies between the commit and the
  callback, the job never goes out. When losing the event is unacceptable, write the
  intention in a table in the same transaction (the outbox pattern) and publish it
  later.
- **Optimistic locking moves the problem to the interface.** The exception is easy.
  Showing the user what changed and letting them decide takes work.
- **Retrying requires that everything inside can be repeated.** The database undoes
  the writes, not the e-mail sent in the first attempt.
- **Higher isolation is also an option.** `transaction(isolation: :serializable)`
  makes the database detect conflicts, in exchange for serialization errors your code
  has to retry.

## Documentation Links

- [ActiveRecord::Transactions, Rails API](https://api.rubyonrails.org/classes/ActiveRecord/Transactions/ClassMethods.html) (doc)
- [ActiveRecord::Locking::Pessimistic, Rails API](https://api.rubyonrails.org/classes/ActiveRecord/Locking/Pessimistic.html) (doc)
- [ActiveRecord::Locking::Optimistic, Rails API](https://api.rubyonrails.org/classes/ActiveRecord/Locking/Optimistic.html) (doc)
- [Active Job Basics: transactional integrity, Rails Guides](https://guides.rubyonrails.org/active_job_basics.html) (doc)
- [Explicit Locking, PostgreSQL docs](https://www.postgresql.org/docs/current/explicit-locking.html) (doc)
- [Optimistic Offline Lock, Patterns of Enterprise Application Architecture (Martin Fowler)](https://martinfowler.com/eaaCatalog/optimisticOfflineLock.html) (doc)
