---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

When an operation does not fit in one model, it needs a place of its own. The three most
used in Rails are the service, for an action; the form, for the input of a screen; and the
query, for a search with filters. This concept shows a small version of each, with plain Ruby
and what Rails already gives, and when none of them is needed. Tested on Rails 8.1.4.1.

## Use Cases

- A controller action with 40 lines that saves, charges and sends an e-mail.
- A sign-up screen that creates records in two tables.
- A list with optional filters built with `if`.
- Reviewing a project with 200 classes in `app/services`.

## Deep Dive

### Start without any of them

A rule about one record belongs in the model, and Rails gives a good place for it:

```ruby
class Order < ApplicationRecord
  def overdue? = state == "open" && due_on < Date.current
end
```

If all the behaviour leaves the models, they become only tables with setters. Martin Fowler
calls this an anemic domain model: the cost of the object remains and the benefit is lost.
Create another object when the operation touches several models, or something outside the
application.

### Service: one action with a name

```ruby
Result = Data.define(:order, :error) do
  def success? = error.nil?
end

class PayOrder
  def initialize(gateway: PaymentGateway.new)
    @gateway = gateway
  end

  def call(order)
    return Result.new(order:, error: :already_paid) if order.state == "paid"

    charge = @gateway.charge(order.total_cents, key: "order-#{order.id}")
    return Result.new(order:, error: charge.error) unless charge.ok

    order.update!(state: "paid")
    Result.new(order:, error: nil)
  end
end
```

Three decisions make it useful:

- **The name is a verb.** `PayOrder` says what happens; `OrderService` becomes a drawer.
- **What is external comes from outside.** A test passes a false gateway, without a
  library.
- **An expected failure is a return, not an exception.** A declined card is part of the
  business. A lost connection is not, and there the exception is right.

```ruby
pay = PayOrder.new(gateway: fake_gateway)
pay.call(order)      # success? => true
pay.call(order)      # success? => false, error => :already_paid
pay.call(big_order)  # success? => false, error => :declined
```

The controller only translates the result:

```ruby
def create
  result = PayOrder.new.call(@order)
  if result.success?
    redirect_to @order, notice: "Paid"
  else
    redirect_to @order, alert: t("payments.#{result.error}")
  end
end
```

Notice the charge outside a database transaction. A transaction does not undo a call to
another company, and would hold a connection while waiting for it.

### Form: one screen, several tables

The sign-up screen asks for the company and the e-mail, and creates an account and a member.
`ActiveModel` gives validations, types and integration with `form_with`:

```ruby
class Signup
  include ActiveModel::Model
  include ActiveModel::Attributes

  attribute :company, :string
  attribute :email, :string
  attribute :seats, :integer, default: 1
  attribute :terms, :boolean

  validates :company, :email, presence: true
  validates :seats, numericality: { in: 1..100 }
  validates :terms, acceptance: true, allow_nil: false

  attr_reader :account

  def save
    return false unless valid?

    ActiveRecord::Base.transaction do
      @account = Account.create!(name: company)
      @account.members.create!(email: email)
    end
    WelcomeJob.perform_later(@account)
    true
  rescue ActiveRecord::RecordInvalid => error
    errors.merge!(error.record.errors)
    false
  end
end
```

The types are converted, as in a model: `seats: "3"` becomes `3`, and `terms: "1"` becomes
`true`. The errors have the format that the view already knows:

```ruby
signup = Signup.new(company: "", email: "a@x.com", seats: "0", terms: "0")
signup.save # => false
signup.errors.full_messages
# => ["Company can't be blank", "Seats must be in 1..100", "Terms must be accepted"]
```

And the uniqueness of the e-mail, which is a rule of `Member`, also reaches the screen. The
transaction undid the account that had already been created:

```ruby
signup = Signup.new(company: "Beta", email: "a@x.com", terms: "1") # e-mail in use
signup.save                 # => false
signup.errors.full_messages # => ["Email has already been taken"]
Account.where(name: "Beta").count # => 0
```

One detail in the code: `acceptance` accepts `nil` by default. Without `allow_nil: false`,
whoever does not send the field passes.

The protection against unexpected parameters is still there: passing raw `params` raises
`ActiveModel::ForbiddenAttributesError`, and an unknown field raises
`ActiveModel::UnknownAttributeError`.

### Query: filters that return a relation

```ruby
class OrderSearch
  def initialize(params, scope: Order.all)
    @params = params
    @scope = scope
  end

  def results
    @scope
      .then { |orders| by_state(orders) }
      .then { |orders| by_customer(orders) }
      .order(id: :desc)
  end

  private

  def by_state(orders) = @params[:state].present? ? orders.where(state: @params[:state]) : orders

  def by_customer(orders)
    return orders if @params[:customer].blank?

    name = Order.sanitize_sql_like(@params[:customer])
    orders.joins(:customer).where("customers.name LIKE ?", "%#{name}%")
  end
end
```

Returning a relation, and not an array, is what matters. The caller can still paginate, count
or preload, and only one SQL runs:

```ruby
OrderSearch.new({ state: "paid", customer: "An" }).results.limit(2).pluck(:total_cents)
# => [3000, 2000]
```

The `scope:` closes the search to what the user can see:
`OrderSearch.new(params, scope: current_user.orders)`. A filter never opens it.

For one or two filters, a `scope` in the model is enough, and has a safety that a class method
does not have. When the condition is false, the scope returns everything, and the method
returns `nil`:

```ruby
scope :by_state, ->(state) { where(state: state) if state.present? }
def self.with_state(state) = (where(state: state) if state.present?)

Order.by_state(nil)   # all the orders
Order.with_state(nil) # => nil, and the next call in the chain fails
```

## Trade-offs

- **One more object is one more place to look.** A `CreateUser` that only calls `User.create`
  adds a file and no idea. Wait until there is a second step.
- **Services that call services hide the flow.** After three levels nobody knows what runs
  inside which transaction. Prefer one that coordinates and small objects that do not call
  others.
- **The form can repeat rules of the model.** Leave in the form what belongs to the screen,
  such as accepting the terms, and collect the rest from the models with `errors.merge!`.
- **A gem for this is optional.** There are libraries with contracts and pipelines of steps.
  A `call` and a `Data` cover most cases, and any Ruby developer reads them without a manual.

## Documentation Links

- [ActiveModel::API, Rails API](https://api.rubyonrails.org/classes/ActiveModel/API.html) (doc)
- [Service Layer, Martin Fowler](https://martinfowler.com/eaaCatalog/serviceLayer.html) (doc)
- [Query Object, Martin Fowler](https://martinfowler.com/eaaCatalog/queryObject.html) (doc)
- [Anemic Domain Model, Martin Fowler](https://martinfowler.com/bliki/AnemicDomainModel.html) (doc)
