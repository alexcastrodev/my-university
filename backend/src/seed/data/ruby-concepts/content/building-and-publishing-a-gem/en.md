---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

A gem is a compressed file with code and a description. Making one takes minutes; the work is in what
comes after, when other people depend on it: versions, compatibility and publishing with security. This
concept builds a small gem, looks inside the package, and shows the mistakes that only appear on somebody
else's machine. Tested on Ruby 4.0.10 with Bundler 4.0.20.

## Use Cases

- Sharing code between two applications of the company.
- Publishing a library on RubyGems.
- Finding out why the gem works in the project and fails after being installed.
- Deciding the number of the next version.

## Deep Dive

### The skeleton

```bash
bundle gem brl --test=minitest --ci=github --linter=rubocop
```

What matters in what is created:

```
brl.gemspec            the description: name, version, files, dependencies
lib/brl.rb             the entry, loaded by `require "brl"`
lib/brl/version.rb     only the version number
sig/brl.rbs            types, optional
test/                  tests
Rakefile               the tasks: test, build, release
```

The code:

```ruby
# lib/brl.rb
require_relative "brl/version"

module Brl
  class Error < StandardError; end

  def self.format(cents)
    raise Error, "cents must be an Integer" unless cents.is_a?(Integer)

    "R$ #{cents / 100},#{(cents % 100).to_s.rjust(2, "0")}"
  end
end
```

Two conventions are there. Everything lives inside a module with the name of the gem, so as not to collide
with the code of others. And errors have a base class, `Brl::Error`, so whoever uses it can handle only what
comes from here.

### The gemspec

```ruby
Gem::Specification.new do |spec|
  spec.name = "brl"
  spec.version = Brl::VERSION
  spec.authors = ["Ana"]
  spec.summary = "Formats Brazilian money"
  spec.homepage = "https://example.com/brl"
  spec.license = "MIT"
  spec.required_ruby_version = ">= 3.2.0"
  spec.metadata["rubygems_mfa_required"] = "true"

  spec.files = IO.popen(%w[git ls-files -z], chdir: __dir__, &:read).split("\x0").grep(%r{\A(lib|sig|README)})

  # spec.add_dependency "bigdecimal", ">= 4.0"
end
```

- **Dependencies of whoever uses it** go here. Those of whoever develops it go in the `Gemfile`.
- **Do not close the version without a reason.** The RubyGems guide recommends `>=`, because you do not
  know today what the next major version will break. An exact version in a gem prevents the application
  from updating, and causes conflicts between two gems.
- **`required_ruby_version`** should be what your CI really tests.

### Look inside the package

```bash
gem build brl.gemspec
tar -xOf brl-0.1.0.gem data.tar.gz | tar -tz
```

```
README.md
lib/brl.rb
lib/brl/version.rb
sig/brl.rbs
```

The list comes from `git ls-files`, that is, only what Git knows. In the test, there were two more files in the
folder:

- `.env`, with a secret, stayed out. Good. With `Dir["**/*"]`, common in old gems, the visible files would all go,
  including those that you did not mean to publish.
- `lib/brl/extra.rb`, new and not yet added to Git, **also stayed out, without a warning**. In the project the tests
  pass, and whoever installs the gem receives a `LoadError`.

So the test that counts is with the gem installed, outside the folder:

```bash
gem install --local ./brl-0.1.0.gem
cd / && ruby -e 'require "brl"; puts Brl.format(1005)' # => R$ 10,05
```

### Which number comes next

With semantic versioning, `MAJOR.MINOR.PATCH` is a promise:

| Change | Example | Next after 1.4.2 |
| --- | --- | --- |
| Correction, same interface | wrong rounding | 1.4.3 |
| Something new, nothing breaks | new optional argument | 1.5.0 |
| Something stops working | method removed or renamed | 2.0.0 |

Others depend on this in `~>`:

```ruby
Gem::Requirement.new("~> 1.2").satisfied_by?(Gem::Version.new("1.9"))   # => true
Gem::Requirement.new("~> 1.2.0").satisfied_by?(Gem::Version.new("1.3")) # => false
```

Increasing the minimum Ruby version, changing a default value or the class of an error also break somebody. If in
doubt, imagine the person who runs `bundle update` on a Friday.

Before removing, warn during one version, with `warn "...", category: :deprecated`. To test a large change with
volunteers, publish `2.0.0.pre1`: the letters make it a pre-release, which is only installed by those who ask for
it.

### Publishing

`bundle exec rake release` builds the package, creates the version tag in Git and sends both. The first version can go
from your machine. For the following ones, prefer the CI with Trusted Publishing: RubyGems trusts a specific workflow
of your repository, and no permanent key exists to be stolen.

A published version is never replaced. If it came out with a defect, publish the next one. `gem yank` removes a
version, breaks the build of whoever already uses it, and does not delete the copies already downloaded. Keep it for a
serious flaw, and if a secret leaked, change the secret.

For code of the company, there are private servers. Set `allowed_push_host` in the metadata: it prevents a distracted
`gem push` from publishing it for the world.

## Trade-offs

- **A gem costs more than a folder.** Each change becomes a version, a release and an update in each application. While
  only one application uses the code, leave it in `lib/`. Between two projects of the same repository, `path:` in the
  Gemfile is enough.
- **Each dependency is inherited by everyone.** A gem that brings ActiveSupport to use `blank?` is a high price for a
  small convenience.
- **What is public is hard to take back.** Every method that somebody can call will be called. Mark what is internal
  with `private_constant` and `# :nodoc:`.
- **Publishing is a commitment.** Questions, security flaws and new Ruby versions will come. Say in the README what
  people can expect.

## Documentation Links

- [Make your own gem, RubyGems Guides](https://guides.rubygems.org/make-your-own-gem/) (doc)
- [Specification Reference, RubyGems Guides](https://guides.rubygems.org/specification-reference/) (doc)
- [Versioning and compatibility, RubyGems Guides](https://guides.rubygems.org/versioning/) (doc)
- [Publishing your gem, RubyGems Guides](https://guides.rubygems.org/publishing/) (doc)
- [Trusted Publishing, RubyGems Guides](https://guides.rubygems.org/trusted-publishing/) (doc)
