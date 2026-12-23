---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

A log line is made for a person to read. When you need to count, filter or create an alert, you need
data. Rails 8.1 brought `Rails.event`, to publish events with a name and fields, and since version 7
there has been `Rails.error`, a single door for errors. This concept shows both, with the real output,
and when to use each. Tested on Rails 8.1.4.1.

## Use Cases

- Counting how many payments failed per hour, by reason.
- Finding everything that happened in one request.
- Changing the error monitoring service without touching the code.
- Continuing when something secondary fails, without hiding the error.

## Deep Dive

### An event

```ruby
Rails.event.notify("order.paid", order_id: 1, total_cents: 500)
```

By itself, this does not write anything. A subscriber receives the event and decides where to send it:

```ruby
# config/initializers/events.rb
class JsonEvents
  def emit(event)
    Rails.logger.info(event.slice(:name, :payload, :tags, :context, :timestamp).to_json)
  end
end

Rails.event.subscribe(JsonEvents.new)
```

What arrives there:

```ruby
{ name: "order.paid",
  payload: { order_id: 1, total_cents: 500 },
  tags: {}, context: {},
  timestamp: 1798030085565505057, # nanoseconds
  source_location: { filepath: "/lab/up/ev.rb", lineno: 4, label: "<main>" } }
```

Compare with `logger.info "Order 1 paid: 500"`. To know the total paid by hour, the first is a sum. The
second is a regular expression that breaks when somebody improves the sentence.

### Context and tags

The context applies to everything that comes after it, in the same request:

```ruby
class ApplicationController < ActionController::Base
  before_action { Rails.event.set_context(request_id: request.request_id, user_id: Current.user&.id) }
end
```

Tags apply to a block:

```ruby
Rails.event.tagged("checkout", store: 3) do
  Rails.event.notify("order.paid", order_id: 1)
end
# tags: { checkout: true, store: 3 }, context: { request_id: "abc" }
```

With `request_id` in all the events, one search shows the whole story of a request.

### Personal data

The payload in hash form passes through the same filter as the parameters:

```ruby
Rails.event.notify("user.created", email: "a@x.com", password: "secret")
# payload: { email: "[FILTERED]", password: "[FILTERED]" }
```

An event can also be an object, which fixes the fields and avoids typing errors:

```ruby
OrderPaid = Data.define(:order_id, :total_cents)
Rails.event.notify(OrderPaid.new(order_id: 1, total_cents: 500))
# name: "OrderPaid", payload: #<data OrderPaid order_id=1, total_cents=500>
```

But the object arrives whole at the subscriber, **without a filter**. Whoever converts it is responsible
for leaving out what cannot be registered.

### The events of Rails

Rails itself publishes events, such as `action_controller.request_started` and
`action_controller.request_completed`, and others for jobs, views and Active Storage. To receive only
yours, filter when subscribing:

```ruby
Rails.event.subscribe(JsonEvents.new) { |event| event[:name].start_with?("order.") }
```

`Rails.event.debug` only publishes in debug mode, which can be turned on for one block with
`with_debug`.

In tests, a subscriber that fails raises the exception. In production, the error is reported and the
request continues.

### Errors: three ways

```ruby
# 1. It is secondary: report and continue
tags = Rails.error.handle(Redis::BaseError, fallback: -> { [] }) { redis.smembers("tags") }

# 2. It is important: report and let it go up
Rails.error.record(context: { order_id: order.id }) { gateway.charge(order) }

# 3. I already have the error in hand
Rails.error.report(error, handled: true, severity: :info)
```

| Method | Registers | Raises again | Default severity |
| --- | --- | --- | --- |
| `handle` | yes | no | `warning` |
| `record` | yes | yes | `error` |

Give the class to `handle`. In the test, `handle(ArgumentError)` let a `RuntimeError` pass, as it should.
Without a class, it hides any `StandardError`, including a typing error of yours.

This replaces the most dangerous line of a system:

```ruby
rescue => e
  nil
end
```

For something that "should never happen", use `unexpected`. In development and tests it raises an
exception. In production it reports and continues:

```ruby
Rails.error.unexpected("order without a customer") if order.customer.nil?
```

### One subscriber, any service

```ruby
class ErrorSubscriber
  def report(error, handled:, severity:, context:, source: nil)
    ErrorService.notify(error, level: severity, extra: context.merge(handled: handled))
  end
end

Rails.error.subscribe(ErrorSubscriber.new)
```

Errors not handled in requests and jobs also arrive there. The gems of the main monitoring services
already bring this subscriber: check before writing yours, or each error will be sent twice by different
ways. The same error object reported twice only arrives once.

### Which one to use

- **Event**: something of the business or the system happened, and somebody will count it.
- **Error**: something went wrong, and somebody needs to look.
- **Log**: details to investigate later.
- **Trace** (OpenTelemetry): where the time of a request that passes through several services goes.

## Trade-offs

- **The name of an event is a contract.** Panels and alerts depend on it. Choose a standard, such as
  `object.action`, and write the list down.
- **Many events cost money.** Storage services charge by volume. Register the result of an operation, not
  each step of a loop.
- **The subscriber runs in the same thread.** Sending each event by HTTP slows down the request. Write to
  the standard output, and let a collector take it from there.
- **`handle` can hide a problem.** The page works, and nobody notices that the cache has been down for a
  week. An error reported without an alert is only a quieter silence.

## Documentation Links

- [ActiveSupport::EventReporter, Rails API](https://api.rubyonrails.org/classes/ActiveSupport/EventReporter.html) (doc)
- [Error Reporting in Rails Applications, Rails Guides](https://guides.rubyonrails.org/error_reporting.html) (doc)
- [ActiveSupport::ErrorReporter, Rails API](https://api.rubyonrails.org/classes/ActiveSupport/ErrorReporter.html) (doc)
- [Ruby on Rails 8.1 Release Notes, Rails Guides](https://guides.rubyonrails.org/8_1_release_notes.html) (doc)
