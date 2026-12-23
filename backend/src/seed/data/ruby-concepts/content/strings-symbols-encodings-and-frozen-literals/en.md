---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

In Ruby, a string is a sequence of bytes plus a label that says how to read them: the
encoding. Most text bugs, from `Ã©` on the screen to `invalid byte sequence`, are a wrong
label. This concept explains that label, the difference between strings and symbols, and
what changes with frozen literals. Tested on Ruby 4.0.10.

## Use Cases

- Importing a CSV that shows `JosÃ©` or raises an error in the middle.
- Comparing names that look equal and are not.
- Deciding between a string and a symbol as a hash key.
- Reading the warning "literal string will be frozen in the future".

## Deep Dive

### Bytes, characters and what the person sees

```ruby
"é".size     # => 1
"é".bytesize # => 2
"é".bytes    # => [195, 169]
```

A family emoji is worse: one symbol on the screen, 5 characters and 18 bytes.

```ruby
family = "👨‍👩‍👧"
family.size                    # => 5
family.grapheme_clusters.size  # => 1
```

So choose the ruler by the limit: `bytesize` for a column or a protocol, `size` for most
validations, `grapheme_clusters` for a counter that the user sees. Cutting by bytes can
break a character in half:

```ruby
"ação".byteslice(0, 2)                 # => "a\xC3"
"ação".byteslice(0, 2).valid_encoding? # => false
```

### Relabel or convert

These two methods look alike and do opposite things:

- `force_encoding` changes the label. The bytes stay.
- `encode` changes the bytes, so that the same text exists in another encoding.

An old file in ISO-8859-1 has the byte `E9` for `é`. Read as UTF-8, it is invalid:

```ruby
text = "caf\xE9"
text.valid_encoding? # => false
text =~ /c/          # ArgumentError: invalid byte sequence in UTF-8
```

Fix it by giving the right label and then converting:

```ruby
text.dup.force_encoding("ISO-8859-1").encode("UTF-8") # => "café"
```

The famous `Ã©` is the opposite mistake: UTF-8 bytes that somebody read as ISO-8859-1.

```ruby
"é".dup.force_encoding("ISO-8859-1").encode("UTF-8") # => "Ã©"
```

`text.encode("UTF-8")` does not help here. The string already says that it is UTF-8, so
nothing is converted and the invalid byte continues there. When the origin is unknown and
losing a character is acceptable, use `scrub`:

```ruby
text.scrub("?") # => "caf?"
```

### Handle it at the border

Declare the encoding when reading, and the rest of the program only sees UTF-8:

```ruby
File.read("old.csv", encoding: "ISO-8859-1:UTF-8") # converts while reading
File.read("excel.csv", encoding: "bom|utf-8")      # removes the BOM, if there is one
File.binread("photo.jpg")                          # no text, only bytes
```

The BOM is an invisible character that some programs write at the beginning of the file.
Without `bom|utf-8`, the first column is not called `id`, and `row["id"]` returns `nil`.

Joining incompatible texts raises an error, which is better than mixing them:

```ruby
"é" + "\xE9".b
# Encoding::CompatibilityError: incompatible character encodings: UTF-8 and BINARY (ASCII-8BIT)
```

### Equal on the screen, different in the bytes

`é` can be one character or an `e` followed by an accent:

```ruby
one = "é"
two = "e\u0301"
one == two                         # => false
one == two.unicode_normalize(:nfc) # => true
```

It happens with file names from macOS and with text pasted from PDFs. Normalize before
saving anything that will be compared, such as a login. To ignore upper and lower case,
use `casecmp?`, which knows accents: `"é".casecmp?("É")` is `true`.

### Symbols are names

A symbol is a name of your program: a method, an option, a state. The same symbol is
always the same object, and comparing two is comparing identity. A string is data.

```ruby
:paid.equal?(:paid)   # => true
"paid".equal?("paid") # => false
{ "a" => 1 }[:a]      # => nil
```

The last line is the most common trap: a JSON gives keys as strings, and the code looks
for symbols. Choose one side at the border, with `JSON.parse(body, symbolize_names: true)`
when you know the keys.

Symbols created from text are collected by the GC. After creating 100,000 with `to_sym`
and running `GC.start`, none was left. Old advice about a memory leak refers to versions
before Ruby 2.2.

### Frozen literals

Without the comment, each execution of a literal creates a new string. This method ran
1,000 times:

```ruby
def a = "abc"
```

| File | Objects created |
| --- | --- |
| without the comment | 1,003 |
| with `# frozen_string_literal: true` | 3 |

With the comment, changing the literal is an error:

```ruby
# frozen_string_literal: true
x = "abc"
x << "d" # FrozenError: can't modify frozen String: "abc"
```

When you do need a string to change, write `+""` or `String.new`. Interpolated text, such
as `"a#{1}b"`, is always new and not frozen.

Without the comment, Ruby 4.0 still lets you change a literal. It warns only when
deprecation warnings are on:

```
$ ruby -W:deprecated file.rb
file.rb:3: warning: literal string will be frozen in the future
```

The plan is to freeze by default one day, without a defined version. Running the tests
with `-W:deprecated` now shows what would break.

### Joining a lot of text

`+=` creates a new string on each step and copies everything again. `<<` grows the same
one. Joining 20,000 pieces of 10 characters took 75.2 ms with `+=` and 1.0 ms with `<<`.

## Trade-offs

- **`scrub` and `undef: :replace` lose data.** They are good for a log or a search. For a
  person's name, refuse the file and say which line has the problem.
- **`String.new` is not `""`.** Without arguments, it is born as BINARY, and an empty
  literal is born as UTF-8. For a text buffer, use `+""`.
- **The comment is noise at the top of each file.** In exchange, it finds changes to
  shared strings and reduces allocations. RuboCop can require it, and the cost is close
  to zero.
- **Symbols for keys are faster to write, not always right.** Data from outside, with
  names you do not control, is better as strings.

## Documentation Links

- [String, Ruby 4.0 docs](https://docs.ruby-lang.org/en/4.0/String.html) (doc)
- [Encodings, Ruby 4.0 docs](https://docs.ruby-lang.org/en/4.0/language/encodings_rdoc.html) (doc)
- [Symbol, Ruby 4.0 docs](https://docs.ruby-lang.org/en/4.0/Symbol.html) (doc)
- [Feature #20205: frozen string literals by default, Ruby bug tracker](https://bugs.ruby-lang.org/issues/20205) (doc)
