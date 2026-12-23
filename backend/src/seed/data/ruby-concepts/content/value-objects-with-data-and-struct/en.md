---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

A value object is a small object defined by what it contains, not by who it is: an
amount of money, a date range, a coordinate. Two of them with the same content are the
same value. Ruby has `Data`, made for this, and `Struct`, which looks similar and has
different promises. This concept compares both with a plain class and a hash. Tested on
Ruby 4.0.10.

## Use Cases

- Replacing a pair of loose arguments, such as `cents` and `currency`, that always travel
  together.
- Returning two or three values from a method without an anonymous hash.
- Using a composed key in a hash.
- Deciding whether an old `Struct` should become a `Data`.

## Deep Dive

### Data in one line

```ruby
Point = Data.define(:x, :y)

a = Point.new(1, 2)
b = Point.new(x: 1, y: 2)
a == b       # => true
a.frozen?    # => true
{ a => :here }[b] # => :here
```

You get a constructor, readers, equality by content, `to_h` and a readable `inspect`.
There are no setters, and a missing or unknown field is an error:

```ruby
Point.new(1)          # ArgumentError: missing keyword: :y
Point.new(x: 1, z: 2) # ArgumentError
a.x = 5               # NoMethodError: undefined method 'x='
```

Compare with a hash, where `{ x: 1 }[:z]` returns `nil` and the error appears far from
the cause.

### Rules in the constructor

Positional and keyword arguments both arrive in `initialize` as keywords. One method is
enough to convert, validate and give defaults:

```ruby
Money = Data.define(:cents, :currency) do
  def initialize(cents:, currency: "BRL")
    super(cents: Integer(cents), currency: currency.to_s.upcase.freeze)
  end

  def +(other)
    raise ArgumentError, "currency mismatch" unless currency == other.currency

    with(cents: cents + other.cents)
  end
end

Money.new(1000)                         # => #<data Money cents=1000, currency="BRL">
Money.new(cents: "1000", currency: :usd) # => #<data Money cents=1000, currency="USD">
Money.new(1) + Money.new(2, "USD")      # ArgumentError: currency mismatch
```

From here on, whoever receives a `Money` does not need to check it again. That is the
main gain: the rule lives where the value is born.

### Changing is making another

`with` returns a copy with some fields replaced, and goes through the same rules:

```ruby
Money.new(1).with(cents: 5)     # => #<data Money cents=5, currency="BRL">
Money.new(1).with(cents: "abc") # ArgumentError: invalid value for Integer(): "abc"
```

### The freeze is shallow

`Data` freezes itself, not what is inside:

```ruby
Post = Data.define(:tags)
post = Post.new(tags: ["a"])
post.tags << "b"
post # => #<data Post tags=["a", "b"]>
```

If a field is an array, a hash or a string, freeze it in `initialize`, as `Money` does
with the currency.

### Where Struct differs

`Struct` is older and mutable. Three differences cause real bugs. A missing field becomes
`nil`:

```ruby
Pair = Struct.new(:cents, :currency)
Pair.new(1) # => #<struct Pair cents=1, currency=nil>
```

A key that changes gets lost, because the hash value is computed from the content:

```ruby
prices = {}
pair = Pair.new(1, "BRL")
prices[pair] = :v
pair.cents = 2
prices[pair] # => nil
prices.size  # => 1, the entry is there and cannot be found
```

And a `Struct` behaves like a collection. It includes `Enumerable` and has `to_a`, so
`Array(pair)` takes it apart into `[1, "BRL"]`, while `Array(money)` returns a list with
one `Money`.

Use `Struct` when you want a mutable record, usually inside one method or one test.

### In pattern matching

Both work with `case/in`, by name or by position:

```ruby
case Money.new(500)
in { cents: 0 }                    then "free"
in { cents: Integer => c, currency: "BRL" } then "R$ #{c / 100}"
end
```

### What it costs

Average time to create one object, with a million repetitions:

| Form | Time |
| --- | --- |
| Hash `{ cents: 1, currency: 2 }` | 38 ns |
| Plain class | 57 ns |
| `Struct` | 67 ns |
| `Data` | 207 ns |
| `Money`, with the rules above | 370 ns |

`Data` is about three times slower to create than `Struct`. For a web request that
creates some hundreds, that is less than a tenth of a millisecond. In a loop over
millions of rows, measure.

In memory the order changes: `Struct`, `Data` and the class used 40 bytes with two
fields, and the hash used 160.

## Trade-offs

- **It does not become JSON by itself.** With the standard `json`, `to_json` on a `Data`
  gives a string with the `inspect`. Call `to_h` first.
- **Equality is by content, with a small print.** For a `Data` with one field, `1` and
  `1.0` are equal with `==` and different with `eql?`, which is the one hashes use.
- **Not every group of fields is a value.** A user with the same name and age as another
  is not the same user. If it has an identity that survives a change, it is an entity,
  and a normal class or a model represents it better.
- **More names in the code.** `Money` pays off because it has rules and appears in many
  places. For a value used once, two local variables are enough.

## Documentation Links

- [Data, Ruby 4.0 docs](https://docs.ruby-lang.org/en/4.0/Data.html) (doc)
- [Struct, Ruby 4.0 docs](https://docs.ruby-lang.org/en/4.0/Struct.html) (doc)
- [Value Object, Martin Fowler](https://martinfowler.com/bliki/ValueObject.html) (doc)
