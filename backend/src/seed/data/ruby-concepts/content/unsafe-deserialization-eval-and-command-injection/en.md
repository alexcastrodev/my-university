---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Ruby is generous with ways to turn data into behavior: `Marshal.load` rebuilds
objects, `eval` runs text, `send` calls a method by name, backticks talk to a
shell. Each is useful with data you wrote and dangerous with data you received,
because the attacker stops choosing a value and starts choosing what your program
does. This concept shows where that line is in Ruby 4.0, which defaults already
protect you, which old advice is out of date, and the safe form for each case. The
outputs come from Ruby 4.0.10, with Psych 5.3.1 and JSON 2.18.3.

## Use Cases

- Choosing the format for a cache, a job payload, a cookie or a file upload.
- Calling a command line tool (ImageMagick, `tar`, `git`) with a user's file name.
- Building a feature where the user picks a column, a format or an operation.
- Reviewing code that contains `Marshal`, `YAML.unsafe_load`, `eval`, `send`,
  `constantize` or backticks.

## Deep Dive

### Marshal: loading is already executing

`Marshal.load` rebuilds objects of any loaded class and calls their hooks while it
does it:

```ruby
class Audit
  attr_reader :who
  def initialize(who) = @who = who
  def marshal_dump = [@who]
  def marshal_load(data)
    @who = data[0]
    puts "marshal_load ran for #{@who}"
  end
end

Marshal.load(Marshal.dump(Audit.new("mallory")))
# prints: marshal_load ran for mallory
```

Your code did not call `marshal_load`, the data did. In a real app hundreds of
classes are loaded, and an attacker chains their hooks (a "gadget chain") until
one reaches a command. The Ruby documentation is direct: never unmarshal user
supplied input.

Checking the type after loading is too late. The filter argument does not help
either, since the proc receives each object after it has been rebuilt. For data
that leaves your process, use a format that only has simple types, and sign it if
the client can hold it:

```ruby
require "openssl"
require "json"

payload   = JSON.generate(user_id: 7)
signature = OpenSSL::HMAC.hexdigest("SHA256", key, payload)

# on the way back
expected = OpenSSL::HMAC.hexdigest("SHA256", key, payload)
raise "tampered" unless OpenSSL.secure_compare(expected, signature)
data = JSON.parse(payload)
```

### YAML and JSON: know which method you called

Much of the old advice about YAML is out of date. Since Psych 4, `YAML.load` is
restrictive:

```ruby
yaml = "--- !ruby/object:Audit\nwho: mallory\n"

YAML.load(yaml)
# Psych::DisallowedClass: Tried to load unspecified class: Audit

YAML.unsafe_load(yaml).who
# => "mallory"
```

`YAML.load` still accepts symbols, and `YAML.safe_load` does not. When you need
one more type, name it, instead of moving to `unsafe_load`:

```ruby
YAML.safe_load("d: 2026-01-01", permitted_classes: [Date])
```

In JSON the trap is the pair `parse` and `load`. With a class that defines
`json_create`:

```ruby
input = '{"json_class":"Point","x":1}'

JSON.parse(input)  # => {"json_class" => "Point", "x" => 1}
JSON.load(input)   # => calls Point.json_create, with a deprecation warning
```

In JSON 2.18.3 `JSON.load` still creates objects, and warns that this will be
removed in 3.0. For input from outside, always `JSON.parse`.

### Shell commands: one string or many arguments

```ruby
name = "ok.txt; echo INJECTED"

`cat #{name}`
# => "hello\nINJECTED\n"

Open3.capture2e("cat", name).first
# => "cat: 'ok.txt; echo INJECTED': No such file or directory\n"
```

With one string, Ruby hands the line to a shell and `;` separates commands. With
several arguments there is no shell: the second one is a file name, however
strange. The same goes for `system`, `spawn`, `exec` and
`IO.popen(["cat", name])`. `Shellwords.escape` also works, but depends on nobody
forgetting it.

### No shell, and still an injection

The program receiving the argument has its own language: options.

```ruby
Open3.capture2e("sort", "--output=pwned.txt", "ok.txt")
File.exist?("pwned.txt") # => true
```

If the user controls that argument, they write files without any shell. Use `--`
to mark the end of the options, when the program supports it:

```ruby
Open3.capture2e("sort", "--", "--output=p2.txt")
# => sort: cannot read: '--output=p2.txt': No such file or directory
```

Better still, do not let the user's text reach the command: generate the file name
yourself and keep the original one as data.

### An old trap that Ruby 4.0 closed

For years, `open("| command")` ran the command, so opening a "file" named by the
user was enough. On Ruby 4.0 the pipe is just part of the name:

```ruby
open("| echo hi")
# Errno::ENOENT: No such file or directory @ rb_sysopen - | echo hi
```

`IO.read` behaves the same way. On older versions the behavior exists, so prefer
`File.open` and `File.read` in code that must run on both.

### `eval`, `send` and names chosen by the user

`eval` with outside data has no safe form. `send` is more subtle, because it
reaches private methods, and every object has `system` as a private method:

```ruby
order.send("system", "echo via-send")  # runs the command
order.public_send("secret")            # NoMethodError: private method 'secret' called
```

`public_send` looks like the fix, and it is not enough:

```ruby
order.public_send("destroy!")
order.public_send("instance_eval", "`echo via-instance-eval`")
# => "via-instance-eval\n"
```

`instance_eval` is public. This is not theoretical. In 2022, the
`image_processing` gem, used by Active Storage, allowed a command to run when it
received operations from the user (CVE-2022-24720). The fix swapped in
`public_send`. In November 2026 a new advisory showed a way around that fix and
around the denylist added later. The current version uses an allowlist, which is
the pattern to copy:

```ruby
class ReportJob
  EXPORTS = { "csv" => :to_csv, "json" => :to_json_report }.freeze

  def export(format) = public_send(EXPORTS.fetch(format))
end

ReportJob.new.export("instance_eval")
# KeyError: key not found: "instance_eval"
```

The user chooses a key of a hash you wrote. The method name never comes from
outside. The same map replaces `Object.const_get(params[:type])`.

### Templates are code

```ruby
ERB.new("Hi <%= `echo from-erb` %>").result
# => "Hi from-erb\n"
```

If users can edit an e-mail or document template, do not give them ERB. Use a
format with simple substitution or a language made for that, such as Liquid.

### Validate the whole string

```ruby
"ok.txt\nrm -rf".match?(/^[a-z.]+$/)   # => true
"ok.txt\nrm -rf".match?(/\A[a-z.]+\z/) # => false
```

In Ruby, `^` and `$` match at each line. To validate input, use `\A` and `\z`.

## Trade-offs

- **Marshal is fast and faithful, inside your own process boundary.** It keeps
  classes, symbols and references that JSON loses. It is reasonable for a cache
  only your app writes, as long as you accept that whoever can write to that cache
  can run code in the app.
- **An allowlist costs maintenance.** Each new export needs a line in the hash. That
  line is the moment someone decides the option may exist, and the reason a new
  public method does not become an entry point by accident.
- **Several arguments mean giving up the shell.** Pipes, redirection and `$HOME`
  stop working, which is the point:
  ```ruby
  Open3.capture2e(["echo", "echo"], "$HOME").first # => "$HOME\n"
  ```
  To chain programs, use `Open3.pipeline` instead of going back to a string.
- **Safe defaults depend on the version.** `YAML.load` and `open` changed over time.
  Write the explicit form (`YAML.safe_load`, `File.open`), so the code does not
  depend on which version is installed.

## Documentation Links

- [Marshal: security considerations, Ruby 4.0 docs](https://docs.ruby-lang.org/en/4.0/Marshal.html) (doc)
- [Command Injection, Ruby 4.0 docs](https://docs.ruby-lang.org/en/4.0/security/command_injection_rdoc.html) (doc)
- [Psych, Ruby 4.0 docs](https://docs.ruby-lang.org/en/4.0/Psych.html) (doc)
- [Open3, Ruby 4.0 docs](https://docs.ruby-lang.org/en/4.0/Open3.html) (doc)
- [OS Command Injection Defense Cheat Sheet, OWASP](https://cheatsheetseries.owasp.org/cheatsheets/OS_Command_Injection_Defense_Cheat_Sheet.html) (doc)
- [Code execution through image_processing operation dispatch, GitHub advisory](https://github.com/janko/image_processing/security/advisories/GHSA-jm85-wxjw-3vv5) (doc)
