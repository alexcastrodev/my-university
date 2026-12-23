---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Validations, callbacks and concerns are how a Rails model grows. They are also how
it becomes the file nobody wants to open. The three have precise limits: a
validation is not a guarantee, a callback runs inside a transaction you may not be
thinking about, and a concern moves code without separating responsibilities. This
concept shows those limits with real outputs, and gives a rule for what belongs in
the model. Tested on Rails 8.1.4.1 with PostgreSQL 18.7.

## Use Cases

- Deciding between a validation, a database constraint, or both.
- Finding out why a record was saved with an invalid value.
- Choosing between `after_save` and `after_commit` for an e-mail or a job.
- Splitting a large model without only hiding the lines in other files.

## Deep Dive

### A validation is a friendly question

`uniqueness` asks the database before writing:

```ruby
class User < ApplicationRecord
  validates :email, presence: true, uniqueness: true
end

User.new(email: "b@x.com").valid?
# SELECT 1 AS one FROM "users" WHERE "users"."email" = 'b@x.com' LIMIT 1
```

Between the `SELECT` and the `INSERT`, another request can do the same. With two
threads creating the same e-mail at the same time, both passed:

```ruby
{ race: [true, true], rows: 2 }
```

Only a unique index decides that contest:

```ruby
add_index :users, :email, unique: true
```

Keep both. The index guarantees, the validation produces a good message. When the
race happens, turn the exception into the same message:

```ruby
def register(user)
  user.save
rescue ActiveRecord::RecordNotUnique
  user.errors.add(:email, :taken)
  false
end
```

One trap: `create_or_find_by` relies on the exception from the index. If the model
also has the `uniqueness` validation, the validation fails first and you receive an
unsaved record:

```ruby
user = User.create_or_find_by(email: "a@x.com") # already exists
user.persisted?           # => false
user.errors.full_messages # => ["Email has already been taken"]
```

In that case use `find_or_create_by`, which searches first.

### Methods that skip validations

With `validates :age, numericality: { greater_than: 0 }`, only the first line
refuses the value:

```ruby
user.update(age: -1)                        # => false
user.update_attribute(:age, -5)             # saved, callbacks run
user.update_column(:age, -1)                # saved, no callbacks
user.increment!(:age, -1)                   # saved
User.where(id: user.id).update_all(age: -2) # saved
User.insert_all([{ email: "z@x.com", age: -9 }]) # saved
```

They exist for good reasons, bulk speed above all. If a rule can never be broken, it
belongs in the database too, as `NOT NULL`, a check constraint or a foreign key.

### Rules for one moment only

A draft may be incomplete, a checkout may not. Use a context instead of a pile of
`if:`:

```ruby
class Order < ApplicationRecord
  validates :total_cents, presence: true, on: :checkout
end

order.valid?                   # => true
order.save(context: :checkout) # => false
```

To clean data before validating, `normalizes` is clearer than a callback, and also
applies to queries:

```ruby
normalizes :email, with: ->(email) { email.strip.downcase }

User.new(email: " Foo@X.com ").email       # => "foo@x.com"
User.where(email: " A@X.COM ").count       # => 1
```

### Callbacks: the order, and where the transaction is

Order observed when creating a record:

```
before_validation > after_validation > before_save > around_save (in) >
before_create > after_create > around_save (out) > after_save > after_commit
```

Everything up to `after_save` happens inside the transaction. An error there undoes
the write. In `after_commit` it is too late:

```ruby
after_save   { raise "smtp down" } # exception, order NOT saved
after_commit { raise "smtp down" } # exception, order saved
```

Neither is what you want for an e-mail: in the first, an unstable mail server stops
sales; in the second, the user sees an error for an order that exists. Enqueue a job
after the commit, and let the job retry.

To stop a save, `throw :abort`. Returning `false` does nothing since Rails 5.1:

```ruby
before_save { throw :abort if total_cents.zero? } # save => false
before_save { false }                             # save => true
```

Inside `after_save`, ask what was saved, not what is pending:

```ruby
after_save do
  state_changed?          # => false, the change is no longer pending
  saved_change_to_state?  # => true
  saved_change_to_state   # => ["draft", "paid"]
end
```

### What belongs in a callback

A simple test: does the callback only change the record itself? Filling a slug or
computing a total is fine. If it touches another model, sends something or calls an
API, it becomes a hidden effect of every `save`, including the ones in tests, in the
console and in data migrations. Make that step visible in an object that names the
operation:

```ruby
class PlaceOrder
  def self.call(order)
    order.save(context: :checkout) or return false

    OrderMailer.confirmation(order).deliver_later
    true
  end
end
```

### Concerns: sharing a role

A concern is a module with syntax to declare class level things:

```ruby
module Sluggable
  extend ActiveSupport::Concern

  included do
    before_validation :set_slug, if: -> { slug.blank? }
    validates :slug, presence: true
  end

  class_methods do
    def slug_from(attribute) = @slug_source = attribute
    def slug_source = @slug_source
  end

  private

  def set_slug = self.slug = public_send(self.class.slug_source).to_s.parameterize
end

class Post < ApplicationRecord
  include Sluggable
  slug_from :title
end
```

It also solves dependencies between modules. With plain Ruby and `self.included`, a
module that includes another does not pass on the class methods:

```ruby
class X
  include Dep # Dep includes PlainHook, which extends the base with `hi`
end
X.hi # NoMethodError: undefined method 'hi' for class X
```

With two concerns, the same call works. A good concern has the name of a role
(`Sluggable`, `Archivable`) and could be used by another model. `UserMethods` is only
the same large class in another file: every method still shares the same instance
variables and the same namespace.

## Trade-offs

- **Validating in the app and in the database duplicates the rule.** It is worth it
  when wrong data costs more than the duplication, such as uniqueness, required
  foreign keys and money. For the format of a nickname, the validation is enough.
- **Callbacks are convenient until they are not.** They guarantee that something
  always happens, and the day you need it not to happen, you find `skip_callback` and
  flags like `skip_email = true`.
- **Two objects for the same row, one `after_commit`.** In a transaction, only the
  first object that changed a given record fires the callback. In a test with two
  instances of the same order updated together, it ran once.
- **Explicit objects can be forgotten.** Whoever calls `order.save` directly skips
  `PlaceOrder`. That is the honest price of leaving the callback: the rule becomes a
  team convention, checked in review.

## Documentation Links

- [Active Record Validations, Rails Guides](https://guides.rubyonrails.org/active_record_validations.html) (doc)
- [Active Record Callbacks, Rails Guides](https://guides.rubyonrails.org/active_record_callbacks.html) (doc)
- [ActiveSupport::Concern, Rails API](https://api.rubyonrails.org/classes/ActiveSupport/Concern.html) (doc)
- [ActiveRecord::Relation: create_or_find_by, Rails API](https://api.rubyonrails.org/classes/ActiveRecord/Relation.html) (doc)
- [ActiveModel::Attributes::Normalization, Rails API](https://api.rubyonrails.org/classes/ActiveModel/Attributes/Normalization/ClassMethods.html) (doc)
