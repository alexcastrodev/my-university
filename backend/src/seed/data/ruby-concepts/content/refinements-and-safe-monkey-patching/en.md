---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

In Ruby you can reopen any class, including `String`, and the whole program sees the change. It is powerful, and
the source of bugs that are hard to locate. This concept shows what goes wrong, and three safer ways to do the same:
`prepend`, refinements, and not changing the class at all. Tested on Ruby 4.0.10.

## Use Cases

- Fixing a bug of a gem before the new version comes out.
- Adding `100.reais` without affecting the rest of the program.
- Finding out who changed a method.
- Reviewing the `lib/core_ext` folder of an old project.

## Deep Dive

### What can go wrong

Two files define the same method. The last one loaded wins, in silence:

```ruby
class String; def to_slug = "A"; end
class String; def to_slug = "B"; end # in another gem

"x".to_slug # => "B"
```

`ruby -w` warns (`method redefined; discarding old aa`), and almost nobody runs with it. The order depends on the
loading of the gems, so the behaviour can change after a `bundle update`.

To find the guilty one, ask the method:

```ruby
"x".method(:to_slug).source_location # => ["r8.rb", 27]
"x".method(:upcase).source_location  # => nil, it comes from Ruby itself, in C
String.ancestors.first(3)            # => [String, SlugExt, Comparable]
```

### The old way of extending: alias

```ruby
class Client
  alias_method :old_get, :get
  def get(path) = "[log] #{old_get(path)}"
end
```

It works once. If the same code runs again, by a double `load` or a second gem with the same alias name, the method
calls itself: `SystemStackError: stack level too deep`.

### prepend: in front, with super

```ruby
module ClientLogging
  def get(path) = "[log] #{super}"
end

Client.prepend(ClientLogging)

Client.new.get("/a")        # => "[log] GET /a"
Client.ancestors.first(2)   # => [ClientLogging, Client]
```

The original stays intact, `super` arrives at it, and the module appears in `ancestors` with a name. With `include` it
would not work: the module would go behind the class, and the original method would win.

### A patch with an expiry date

When correcting a gem, the danger is the patch that continues there after the gem has changed. Make it refuse to load
in a version that you did not check:

```ruby
# lib/patches/acme_client_timeout.rb
# Fixes the missing timeout. Remove when acme >= 2.4 (link to the pull request).
unless Gem.loaded_specs["acme"].version == Gem::Version.new("2.3.1")
  raise "acme changed version: review #{__FILE__}"
end

module AcmeClientTimeout
  def get(path, timeout: 5) = super
end

Acme::Client.prepend(AcmeClientTimeout)
```

The next `bundle update` fails immediately in the CI, with a clear message, and not in production with a strange
behaviour. Keep all the patches in one folder, one per file.

### Refinements: only in this file

```ruby
module MoneyFormat
  refine Integer do
    def reais = format("R$ %.2f", self / 100.0)
  end
end

using MoneyFormat
1050.reais                 # => "R$ 10.50"
[100, 200].map(&:reais)    # => ["R$ 1.00", "R$ 2.00"]
```

`using` applies from that line until the end of the file (or of the module where it was written). In another file, the
method does not exist:

```ruby
100.reais # NoMethodError: undefined method 'reais' for an instance of Integer
```

It is the scope of the **written code**, not of the execution. This surprises: a method defined in another file does not
see the refinement, even when called from here.

```ruby
# helper.rb, without using
def helper(value) = value.reais

# main.rb, with using MoneyFormat
helper(100) # NoMethodError
```

### Who sees a refinement

Results on Ruby 4.0.10, in a file with `using`:

| Form | Sees it? |
| --- | --- |
| `100.reais` and `map(&:reais)` | yes |
| `send`, `public_send`, `method` | yes |
| `respond_to?` | yes |
| Interpolation `"#{100}"`, with a refined `to_s` | yes |
| `[5].join`, with a refined `to_s` | no, the call happens inside Ruby |
| `Integer.instance_methods` and `100.methods` | no |

Some of these answers changed over the versions of Ruby. If you support old ones, test there.

`using` only works at the top of a file or in the body of a module. Inside a method it raises `RuntimeError:
Module#using is not permitted in methods`. And refining an existing method allows `super`, which calls the original.

The speed is the same: 23.1 ns per call for a common method and 23.0 ns for a refined one.

### Often, none of them is necessary

```ruby
module Money
  def self.format(cents) = Kernel.format("R$ %.2f", cents / 100.0)
end

Money.format(1050)
```

A function in a module has no scope, no loading order and no surprise. Any editor finds the definition. The only loss is
the appearance of the call.

### How to choose

1. A function or an object of yours, if possible.
2. **Refinement**, if the syntax is worth it and the use is in a few files.
3. **`prepend`** with a version check, to correct code that is not yours.
4. **Reopening the class**, only for a method that does not exist, in an application, never in a gem.

## Trade-offs

- **Refinements are little known.** Whoever reads `100.reais` and does not see the `using` at the top will lose time. In a
  gem, however, they are the polite way to extend a class of Ruby.
- **Rails reopens classes all the time**, with `2.days` and `blank?`. It works because it is documented, tested and
  everyone knows it. Your project does not have those three advantages.
- **`prepend` depends on the signature.** If the gem changes the arguments, your module breaks. If it renames the method, your
  version calls a `super` that does not exist, or worse, is never called again. That is why the version check exists.
- **A patch is a debt with interest.** Send the correction to the project, and note the link in the file. The best patch is
  the one you delete.

## Documentation Links

- [Refinements, Ruby 4.0 docs](https://docs.ruby-lang.org/en/4.0/syntax/refinements_rdoc.html) (doc)
- [Refinement, Ruby 4.0 docs](https://docs.ruby-lang.org/en/4.0/Refinement.html) (doc)
- [Module: prepend and using, Ruby 4.0 docs](https://docs.ruby-lang.org/en/4.0/Module.html) (doc)
