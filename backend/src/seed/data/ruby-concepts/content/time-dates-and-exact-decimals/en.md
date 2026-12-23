---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Money and time look like simple numbers, and both have a classic error that only appears
in production: the cent that disappears and the event on the wrong day. This concept shows
where each error comes from and which Ruby types avoid it. Tested on Ruby 4.0.10 with
bigdecimal 4.0.1; the zone examples also on Active Support 8.1.4.1.

## Use Cases

- Storing and dividing amounts of money.
- Scheduling something for "tomorrow at the same time".
- Reading a date typed by a person or received from an API.
- Measuring how long an operation took.

## Deep Dive

### Float does not store 0.1

A `Float` is binary, and 0.1 has no exact form in binary, the same way that 1/3 has none
in decimal:

```ruby
0.1 + 0.2        # => 0.30000000000000004
0.1 + 0.2 == 0.3 # => false
4.35 * 100       # => 434.99999999999994
(4.35 * 100).to_i # => 434
```

The last line is a price of 4.35 that became 434 cents. No exception, no warning.

### Whole cents, or BigDecimal

For money in one currency, store whole cents. Sums are exact, and the database column is a
simple integer. Division needs a decision about the remainder:

```ruby
def split(cents, parts)
  share, rest = cents.divmod(parts)
  Array.new(parts) { |i| i < rest ? share + 1 : share }
end

split(1000, 3) # => [334, 333, 333]
```

The sum is still 1000. Dividing and rounding each part would give 999.

For rates, taxes and quantities with decimals, use `BigDecimal`, always from a string:

```ruby
require "bigdecimal"

BigDecimal("0.1") + BigDecimal("0.2") == BigDecimal("0.3") # => true
(BigDecimal("4.35") * 100).to_i  # => 435
BigDecimal("10.5").to_s          # => "0.105e2"
BigDecimal("10.5").to_s("F")     # => "10.5"
```

Be careful when reading what a person typed. `BigDecimal()` refuses, `to_d` guesses:

```ruby
BigDecimal("1,50") # ArgumentError: invalid value for BigDecimal(): "1,50"
"1,50".to_d        # => 0.1e1, the cents are gone
```

`bigdecimal` is a bundled gem since Ruby 3.4: in a project with Bundler, put it in the
Gemfile.

### Rounding is a business rule

```ruby
2.5.round              # => 3
2.5.round(half: :even) # => 2
3.5.round(half: :even) # => 4
```

The second form, "banker's rounding", does not push the total always up. Ask which one the
invoice uses, and round once, at the end.

Integer division is another surprise: `7 / 2` is 3 and `-7 / 2` is -4, because Ruby rounds
down.

### An instant is not a date

An instant is the same for the whole world. The date depends on where you are:

```ruby
t = Time.new(2026, 12, 23, 22, 30, 0) # in São Paulo
t.to_date        # 2026-12-23
t.getutc.to_date # 2026-12-24
```

A server in UTC that uses `Date.today` closes the day at 21:00 for a customer in São
Paulo. Two rules solve most cases:

- What happened (a payment, a login): store the instant, in UTC. Convert when showing.
- What was agreed on the calendar (a birthday, a due date): store a `Date`, without time.

In Rails, `Time.zone.today` and `Time.current` follow the configured zone. `Date.today` and
`Time.now` follow the machine.

### One day is not always 24 hours

In New York, on 8 March 2026, the clock jumped from 2:00 to 3:00. Between noon on the 7th
and noon on the 8th there were 23 hours:

```ruby
noon = Time.new(2026, 3, 7, 12, 0, 0) # in New York
noon + 86_400 # => 2026-03-08 13:00:00 -0400
```

Adding seconds advances the instant. To advance the calendar, use Active Support, which
separates both:

```ruby
noon = Time.zone.local(2026, 3, 7, 12)
noon + 1.day    # => 2026-03-08 12:00:00 -0400
noon + 24.hours # => 2026-03-08 13:00:00 -0400
```

And 2:30 on that day did not exist: Ruby returns 3:30 without a warning.

Months have the same kind of trap. Adding one month twice is not adding two:

```ruby
d = Date.new(2026, 1, 31)
d >> 1        # 2026-02-28
(d >> 1) >> 1 # 2026-03-28
d >> 2        # 2026-03-31
```

For a monthly charge, always calculate from the first date.

### Read dates in a strict way

`parse` tries to help and accepts almost anything:

```ruby
Date.parse("monday is fine") # => 2026-12-21
Date.parse("01/02/2026")     # => 2026-02-01, day first
Time.parse("2026-02-30")     # => 2026-03-02, a day that does not exist
```

At the border of the system, declare the format:

```ruby
Time.iso8601("2026-12-23T10:00:00Z")          # => 2026-12-23 10:00:00 UTC
Time.iso8601("2026-12-23 10:00")              # ArgumentError
Date.iso8601("01/02/2026")                    # Date::Error: invalid date
Date.strptime("01/02/2026", "%m/%d/%Y")       # => 2026-01-02
```

### Measure with the other clock

`Time.now` can go back, when the machine adjusts its clock. For a duration, use the
monotonic clock, which only advances:

```ruby
start = Process.clock_gettime(Process::CLOCK_MONOTONIC)
work
elapsed = Process.clock_gettime(Process::CLOCK_MONOTONIC) - start
```

## Trade-offs

- **Whole cents need a scale.** Not every currency has two decimals, and a unit price may
  need four. If this appears, store the scale or use `BigDecimal` with a `numeric` column.
- **BigDecimal does not solve 1/3.** The division stops at some precision: the result had
  32 digits. For exact fractions there is `Rational`, such as `1/3r`.
- **Float is right for measurements.** Temperature, distance and averages already have an
  error larger than that of the type, and `Float` is faster. The rule is about values that
  people check by hand.
- **UTC is not enough for the future.** An appointment for 9:00 in one year depends on the
  law of that place, which can change. Store the local time and the name of the zone, such
  as `America/Sao_Paulo`, and not only the converted instant.

## Documentation Links

- [Time, Ruby 4.0 docs](https://docs.ruby-lang.org/en/4.0/Time.html) (doc)
- [Date, Ruby 4.0 docs](https://docs.ruby-lang.org/en/4.0/Date.html) (doc)
- [bigdecimal, README](https://github.com/ruby/bigdecimal) (doc)
- [ActiveSupport::TimeZone, Rails API](https://api.rubyonrails.org/classes/ActiveSupport/TimeZone.html) (doc)
