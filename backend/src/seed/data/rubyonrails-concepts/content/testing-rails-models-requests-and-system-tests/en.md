---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

A Rails application has three useful levels of test: the model, the request and the
browser. This concept shows what each one proves and what it costs, writes the same
tests in Minitest with fixtures and in RSpec with factories, and lists the traps that
make a suite slow or unreliable. Everything ran on Rails 8.1.4.1, Minitest 6.0.0,
rspec-rails 8.1.0, factory_bot_rails 6.5.1 and Chromium 156.

## Use Cases

- Deciding at which level to test a new rule.
- Choosing between fixtures and factories, or reading a project that uses the other.
- Catching an N+1 query before it reaches production.
- Finding out why a test passes alone and fails with the rest.

## Deep Dive

### The example

An order belongs to a customer, needs a positive total, and sends a receipt in a job:

```ruby
class Order < ApplicationRecord
  belongs_to :customer
  validates :total_cents, numericality: { greater_than: 0 }
  scope :open, -> { where(state: "open") }
end

class OrdersController < ApplicationController
  def index = @orders = Order.includes(:customer).order(:id)

  def create
    @order = Order.new(params.expect(order: [:customer_id, :total_cents]))
    if @order.save
      ReceiptJob.perform_later(@order)
      redirect_to @order, notice: "Order placed"
    else
      @orders = Order.includes(:customer).order(:id)
      render :index, status: :unprocessable_content
    end
  end
end
```

### Model tests: the rule

With fixtures, the data is a YAML file loaded once, before the tests:

```yaml
# test/fixtures/orders.yml
open_order:
  customer: ana
  total_cents: 5000
paid_order:
  customer: bruno
  total_cents: 900
  state: paid
```

```ruby
class OrderTest < ActiveSupport::TestCase
  test "refuses a total of zero" do
    order = Order.new(customer: customers(:ana), total_cents: 0)
    assert_not order.valid?
    assert_includes order.errors[:total_cents], "must be greater than 0"
  end

  test "open does not include paid orders" do
    assert_equal [orders(:open_order)], Order.open.to_a
  end
end
```

With factories, each test builds what it needs:

```ruby
FactoryBot.define do
  factory :customer do
    name { "Ana" }
    sequence(:email) { |n| "customer#{n}@example.com" }
  end

  factory :order do
    customer
    total_cents { 5000 }

    trait(:paid) { state { "paid" } }
  end
end

RSpec.describe Order do
  it "open does not include paid orders" do
    open_order = create(:order)
    create(:order, :paid)

    expect(Order.open).to eq([open_order])
  end
end
```

### Request tests: the behaviour

They go through the router, the middleware, the controller and the view, without a
browser. This is where most of the behaviour of an application is best tested:

```ruby
class OrdersControllerTest < ActionDispatch::IntegrationTest
  include ActiveJob::TestHelper

  test "creates the order and enqueues the receipt" do
    assert_difference("Order.count", 1) do
      assert_enqueued_with(job: ReceiptJob) do
        post orders_path, params: { order: { customer_id: customers(:ana).id, total_cents: 1000 } }
      end
    end
    assert_redirected_to order_path(Order.last)
  end

  test "invalid order returns 422 and shows the error" do
    post orders_path, params: { order: { customer_id: customers(:ana).id, total_cents: 0 } }
    assert_response :unprocessable_content
    assert_select "p.error", "Total cents must be greater than 0"
  end
end
```

The first one in RSpec:

```ruby
RSpec.describe "Orders", type: :request do
  include ActiveJob::TestHelper

  it "creates the order and enqueues the receipt" do
    customer = create(:customer)

    expect { post orders_path, params: { order: { customer_id: customer.id, total_cents: 1000 } } }
      .to change(Order, :count).by(1).and have_enqueued_job(ReceiptJob)
    expect(response).to redirect_to(order_path(Order.last))
  end
end
```

`type: :request` is required. Without it, the same file failed with `undefined local
variable or method 'orders_path'`. The folder name is only used if you turn on
`config.infer_spec_type_from_file_location!`, which the generated `rails_helper.rb`
leaves commented out.

### Counting queries

`assert_queries_count` turns an N+1 into a red test. Create enough rows for the
problem to appear:

```ruby
test "the list does not run one query per order" do
  10.times do |i|
    customer = Customer.create!(name: "C#{i}", email: "c#{i}@example.com")
    Order.create!(customer: customer, total_cents: 10)
  end

  assert_queries_count(3) { get orders_path }
end
```

The three queries are the orders, their customers and the list in the form. After
removing the `includes`:

```
14 instead of 3 queries were executed.
```

### System tests: the real browser

They prove that the page, the JavaScript and the server work together:

```ruby
class OrdersTest < ApplicationSystemTestCase
  test "placing an order" do
    visit orders_path
    select "Ana", from: "Customer"
    fill_in "Total cents", with: "2500"
    click_on "Place order"
    assert_text "Order placed"
  end
end
```

`assert_text` waits for the text to appear. Do not add `sleep`: too short and the
test fails at random, too long and every run pays for it.

In the lab, five model and request tests took 0.09 s together. This single system
test took 0.69 s, including the start of the browser. Keep system tests for the paths
that cannot break, such as signing in and paying, and run them with
`bin/rails test:system`, because `bin/rails test` does not include them.

### What a factory costs

The number of `INSERT`s explains most slow suites:

| Call | INSERTs |
| --- | --- |
| `create(:order)` | 2 (order and customer) |
| `create_list(:order, 10)` | 20 |
| `create_list(:order, 10, customer: customer)`, creating one customer | 11 |
| `build(:order)` or `build_stubbed(:order)` | 0 |

On average, `create(:order)` took 0.74 ms, `build_stubbed(:order)` took 0.18 ms, and
finding a fixture by id took 0.05 ms. That was SQLite with two small models. The cost
grows with each association that a factory creates in silence. If the test does not
query the database, use `build`.

### The transaction around each test

Rails opens a transaction before each test and rolls it back at the end, so one test
does not see the rows of another. `after_commit` still runs, which was confirmed in
the lab. What is not undone is everything outside the database: files, global
variables, the cache, `ENV`.

Do not mix the two styles over one database without care. After running the Minitest
suite, the fixtures stay in the tables, and the RSpec example expecting only
`open_order` failed because it also found the fixture. With an empty database, all
passed.

## Trade-offs

- **Fixtures are fast and shared, factories are explicit and slower.** Changing one
  fixture can break distant tests; a factory shows in the test itself what matters.
  Choose one per project. Rails generates fixtures by default.
- **Fixtures skip validations.** They are written straight to the database, so an
  invalid one loads without complaint. A test that calls `valid?` on every fixture
  catches this.
- **Mocks isolate and also hide.** A stub keeps answering the old way after the real
  method changes. Use them at the border, for a payment API or the clock (`travel_to`),
  and not for your own models. In Minitest 6 they left the gem: `require
  "minitest/mock"` raises `LoadError` until you add `minitest-mock` to the Gemfile.
- **Parallel is not always faster.** Rails only starts more processes above 50 tests,
  because each one needs its own database. Below that it runs in a single process, as
  the output says: `parallelization threshold is 50`.

## Documentation Links

- [Testing Rails Applications, Rails Guides](https://guides.rubyonrails.org/testing.html) (doc)
- [rspec-rails, README](https://github.com/rspec/rspec-rails) (doc)
- [factory_bot, README](https://github.com/thoughtbot/factory_bot) (doc)
- [minitest-mock, README](https://github.com/minitest/minitest-mock) (doc)
- [Test Pyramid, Martin Fowler](https://martinfowler.com/bliki/TestPyramid.html) (doc)
- [Mocks Aren't Stubs, Martin Fowler](https://martinfowler.com/articles/mocksArentStubs.html) (doc)
