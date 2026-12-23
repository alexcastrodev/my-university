---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Sooner or later a table needs to point at more than one kind of thing: comments on
articles and photos, a feed with messages and notes, vehicles that are cars or
trucks. Rails offers three tools, polymorphic associations, single-table
inheritance (STI) and delegated types, and they are not interchangeable. Each one
moves a cost to a different place: integrity, empty columns or extra queries. This
concept compares them by looking at the SQL and at what the database still
guarantees. Outputs come from Rails 8.1.4.1 with PostgreSQL 18.7.

## Use Cases

- Letting users comment on, like or attach files to several models.
- Modeling a hierarchy whose types share almost every column, or almost none.
- Showing a paginated feed that mixes different kinds of records.
- Reviewing a `*_type` column and deciding whether it should be a foreign key.

## Deep Dive

### Polymorphic: one association, many parents

```ruby
create_table :comments do |t|
  t.string :body
  t.references :commentable, polymorphic: true, null: false
end

class Comment < ApplicationRecord
  belongs_to :commentable, polymorphic: true
end

class Article < ApplicationRecord
  has_many :comments, as: :commentable, dependent: :destroy
end

class Photo < ApplicationRecord
  has_many :comments, as: :commentable
end
```

The reference is a pair of columns, and Rails stores the class name in one of them:

```ruby
Comment.where(commentable: article).to_sql
# SELECT "comments".* FROM "comments"
#   WHERE "comments"."commentable_type" = 'Article' AND "comments"."commentable_id" = 1
```

`includes` runs one query per type found, which is usually fine. A join is not
possible, because the table is only known row by row:

```ruby
Comment.includes(:commentable) # comments, then articles, then photos
Comment.joins(:commentable)
# ActiveRecord::EagerLoadPolymorphicError: Cannot eagerly load the polymorphic
# association :commentable
```

### What you lose: the foreign key

A database foreign key points to one table, so there is none here. `Photo` above has
no `dependent:`, and nobody complains when the parent disappears:

```ruby
photo.delete
Comment.count             # => 2
Comment.last.commentable  # => nil
```

The orphan stays, and the `NoMethodError` shows up later in a view. When the parents
are few and known, separate foreign keys with a check constraint give the guarantee
back:

```ruby
create_table :reviews do |t|
  t.references :article, foreign_key: true
  t.references :photo, foreign_key: true
  t.check_constraint "num_nonnulls(article_id, photo_id) = 1", name: "one_parent"
end
```

```ruby
Review.create!  # ActiveRecord::CheckViolation (no parent)
article.delete  # ActiveRecord::InvalidForeignKey (still has a review)
```

### STI: one table, many classes

With a `type` column, subclasses share the table and Rails builds the right class
for each row:

```ruby
create_table :vehicles do |t|
  t.string :type, null: false
  t.string :name
  t.integer :doors       # only makes sense for Car
  t.integer :payload_kg  # only makes sense for Truck
end

class Vehicle < ApplicationRecord; end
class Car < Vehicle
  validates :doors, presence: true
end
class SportsCar < Car; end
class Truck < Vehicle; end
```

```sql
-- Car.all includes the subclasses of Car
SELECT "vehicles".* FROM "vehicles" WHERE "vehicles"."type" IN ('Car', 'SportsCar')
-- Truck.all
SELECT "vehicles".* FROM "vehicles" WHERE "vehicles"."type" = 'Truck'
```

Listing, ordering and paginating all vehicles is one simple query, and that is the
great advantage. The price is that every class has every column:

```ruby
Truck.create!(name: "x", doors: 9).doors # => 9
Car.first.payload_kg                     # => nil
```

`doors` cannot be `NOT NULL`, since trucks do not have it. A conditional check
constraint restores the rule:

```ruby
add_check_constraint :vehicles, "type <> 'Car' OR doors IS NOT NULL", name: "car_doors"
```

STI fits when the classes differ in behavior and hardly in data. When each new
subclass brings five columns, the table becomes a spreadsheet full of blanks.

### Delegated types: a shared table plus one per type

The common columns stay in one real table, and each type keeps its own:

```ruby
class Entry < ApplicationRecord
  belongs_to :account
  delegated_type :entryable, types: %w[ Message Note ], dependent: :destroy
end

module Entryable
  extend ActiveSupport::Concern

  included do
    has_one :entry, as: :entryable, touch: true
  end
end

class Message < ApplicationRecord # subject, body
  include Entryable
end

class Note < ApplicationRecord    # content
  include Entryable
end
```

The feed paginates over a single table and then loads the details, one query per
type:

```ruby
account.entries.create!(entryable: Message.new(subject: "Hello", body: "..."))

account.entries.includes(:entryable).order(created_at: :desc).limit(50)
# SELECT "entries".* ... ORDER BY ... LIMIT 50
# SELECT "messages".* FROM "messages" WHERE "messages"."id" = 1
# SELECT "notes".* FROM "notes" WHERE "notes"."id" = 1
```

You also get helpers: `account.entries.messages`, `entry.message?`, `entry.message`
(or `nil` when it is a note) and `entry.entryable_name`.

### `types:` is not a validation

The list generates the helpers. It does not limit what can be saved:

```ruby
Entry.create!(account: account, entryable: Account.first).entryable_type
# => "Account"
```

If the value can come from outside, say so explicitly:

```ruby
validates :entryable_type, inclusion: { in: %w[ Message Note ] }
```

The same care applies to a polymorphic `commentable_type` received in `params`.

### How to choose

| Question | Polymorphic | STI | Delegated types |
| --- | --- | --- | --- |
| The types are... | unrelated parents | variations of one thing | one thing with different content |
| Columns of each type | in its own table | all in one table | shared ones in one, the rest in its own |
| Paginate all together | no | yes | yes |
| Foreign key to the type | no | not needed | no |
| Main cost | orphans | null columns | one more table and query |

## Trade-offs

- **The class name becomes data.** Polymorphic, STI and delegated types write
  `"Article"` or `"Car"` in the rows. Renaming the class breaks what is stored:
  ```ruby
  Vehicle.all.to_a # with a row whose type is 'Bike' and no class Bike
  # ActiveRecord::SubclassNotFound: The single-table inheritance mechanism failed to
  # locate the subclass: 'Bike'
  ```
  A rename needs a data migration, or `self.sti_name` and `polymorphic_name`.
- **Polymorphic trades integrity for flexibility.** It is a good deal for comments,
  likes and attachments. It is a bad one for money: an invoice line pointing to
  nothing is an accounting problem.
- **STI is cheap to start and expensive to leave.** Splitting a large table later
  involves copying data with the app running. If you already know that the types will
  diverge, start with delegated types.
- **Delegated types add moving parts.** Creating and deleting touch two tables in a
  transaction, and forgetting `dependent: :destroy` leaves the detail behind.

## Documentation Links

- [Active Record Associations: polymorphic, STI and delegated types, Rails Guides](https://guides.rubyonrails.org/association_basics.html) (doc)
- [ActiveRecord::DelegatedType, Rails API](https://api.rubyonrails.org/classes/ActiveRecord/DelegatedType.html) (doc)
- [ActiveRecord::Inheritance, Rails API](https://api.rubyonrails.org/classes/ActiveRecord/Inheritance.html) (doc)
- [Single Table Inheritance, Patterns of Enterprise Application Architecture (Martin Fowler)](https://martinfowler.com/eaaCatalog/singleTableInheritance.html) (doc)
- [Constraints, PostgreSQL docs](https://www.postgresql.org/docs/current/ddl-constraints.html) (doc)
