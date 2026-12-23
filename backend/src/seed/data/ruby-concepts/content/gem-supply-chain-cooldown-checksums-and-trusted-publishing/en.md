---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Installing a gem runs someone else's code on your machine, with your privileges,
often before your app even loads it. The supply chain question is therefore not
"is this gem good?" but "is this the file the author meant to publish, and has
anyone had time to look at it?". This concept covers the four defenses that ship
with RubyGems and Bundler: checksums in the lockfile, a cooldown for new versions,
one source per gem, and Trusted Publishing for whoever releases gems. The outputs
come from Bundler 4.0.20 on Ruby 4.0.10, against a small local gem server built
to play the attacker.

## Use Cases

- Setting the dependency policy of a new project, or hardening an existing one.
- Mixing rubygems.org with a private gem server without risking a name swap.
- Installing an urgent security fix while a cooldown is active.
- Moving a gem's release from an API key on a laptop to a CI workflow.
- Understanding a "mismatched checksums" error instead of silencing it.

## Deep Dive

### How the attacks happen

Two studies looked at malicious packages in npm, PyPI and RubyGems:

- Ohm and colleagues collected 174 malicious packages used in real attacks. 61%
  relied on typosquatting, a name almost equal to a popular one, and 56% ran their
  payload during installation.
- Duan and colleagues reported 339 new malicious packages, and the registries
  confirmed 278 of them (82%).

The other route is a stolen account. In 2019 someone published `rest-client`
1.6.13 with a backdoor (CVE-2019-15224), and `strong_password` 0.0.7 was a hijacked
release too (CVE-2019-13354). In those cases the name was right and the file was
wrong.

A gem does not need to be loaded to run. A native extension executes
`extconf.rb` at install time:

```ruby
# ext/extconf.rb of any gem
File.write("/tmp/ran-at-install", ENV["USER"].to_s) # runs during `gem install`
require "mkmf"
create_makefile("demo")
```

### Checksums: the same version must be the same file

Bundler records the SHA-256 of each gem in `Gemfile.lock`:

```
CHECKSUMS
  tinyfmt (1.2.0) sha256=ab3bc10c7ce1d87fe8fed3784a7860006fbff4b85af99aa595232fe6c5144e48
```

I then replaced the file on the server, keeping version 1.2.0, and installed again
on a clean machine:

```
Bundler found mismatched checksums. This is a potential security risk.
tinyfmt (1.2.0)
sha256=ab3bc10c7ce1d87fe8fed3784a7860006fbff4b85af99aa595232fe6c5144e48
    from the lockfile CHECKSUMS at Gemfile.lock:14:19
tinyfmt (1.2.0)
sha256=2ca49c38ae289479642b5e3ab56e5514ee6558384ae056b2a7699aacdb5ff48a
    from the API at http://127.0.0.1:9001/
```

The exit code was 37 and nothing was installed. With the same lockfile minus the
`CHECKSUMS` section, Bundler installed the swapped file without a word. New
lockfiles have the section, old ones do not gain it by themselves:

```bash
bundle lock --add-checksums
```

Run that from a state you trust: it records whatever the server delivers now.

### Cooldown: let others find the problem first

A checksum proves the file did not change. It does not help if the version was
malicious from the start. A cooldown makes Bundler ignore versions younger than N
days when it resolves:

```ruby
source "https://rubygems.org", cooldown: 7
```

With versions 1.0.0 (400 days old), 1.1.0 (30 days) and 1.2.0 (1 day):

```
Installing tinyfmt 1.1.0
The following gem versions were skipped by the cooldown setting:
  * tinyfmt 1.2.0 (available in 6 days), resolved 1.1.0 instead
```

`bundle outdated` still shows what is waiting:

```
Gem      Current  Latest               Requested  Groups   Release Date
tinyfmt  1.1.0    1.2.0 (cooldown 6d)  >= 0       default
```

When the new version is itself a security fix, bypass the wait for that gem only:

```bash
bundle update tinyfmt --cooldown 0 --conservative
```

The value can also come from `bundle config set cooldown 7` or `BUNDLE_COOLDOWN`.
The command line wins over the configuration, which wins over the `Gemfile`.

### One source per gem

Suppose `acme_billing` 1.0.0 lives on your private server, and an attacker
publishes `acme_billing` 99.0.0 on the public one. If Bundler could look in both
places, the higher number would win. Two global sources are now an error:

```
This Gemfile contains multiple global sources. Each source after the first must
include a block to indicate which gems should come from that source
```

Tie the gem to its server with a block:

```ruby
source "https://rubygems.org"

source "https://gems.acme.example" do
  gem "acme_billing"
end
```

In the test, Bundler installed the internal 1.0.0 and ignored the 99.0.0. The lock
marks the pinned gem with an exclamation point (`acme_billing!`).

### Freeze the lockfile in CI

In CI and in production the lockfile is an input, never an output:

```bash
BUNDLE_FROZEN=true bundle install
```

If the `Gemfile` asks for something the lock does not have, the command stops with
exit code 16, instead of resolving new versions in the middle of a deploy.

### Trusted Publishing: no key to steal

If you publish gems, your account is part of your users' supply chain. A
long-lived API key in a CI secret works for whoever copies it. With Trusted
Publishing, you register on RubyGems.org which repository and workflow may publish
the gem, and the workflow trades its identity (an OIDC token) for a short-lived
key that can only push that gem:

```yaml
name: Push gem
on:
  push:
    tags: [ "v*" ]
jobs:
  push:
    runs-on: ubuntu-latest
    environment: release
    permissions:
      contents: write
      id-token: write
    steps:
      - uses: actions/checkout@v5
        with:
          persist-credentials: false
      - uses: ruby/setup-ruby@v1
        with:
          bundler-cache: true
          ruby-version: ruby
      - uses: rubygems/release-gem@v1
```

The `release` environment lets you demand an approval before the job runs. Keep
multi-factor authentication on for the accounts that own the gem: the workflow
removes the key, not the login.

## Trade-offs

- **Seven days is a filter, not a guarantee.** The RubyGems guide says most
  malicious releases are found within days. In the older set of Ohm and
  colleagues, a malicious package stayed available for 209 days on average, with a
  median of 67. A cooldown stops the loud attacks on popular gems, and does little
  against a quiet one in a gem nobody watches.
- **A cooldown only filters resolution, and can move you backwards.** Turning it on
  did not touch a 1.2.0 already in the lock, but the next `bundle update` did:
  ```
  Note: tinyfmt version regressed from 1.2.0 to 1.1.0
  ```
  An exact pin inside the window simply fails, with a hint to use `--cooldown 0`.
- **It depends on the server.** Versions without a publication date (`created_at`)
  count as old enough. Check whether your private server sends it.
- **The error message offers the wrong exit.** The mismatch text explains how to
  remove the checksum or disable validation. Find out why the file changed first:
  the comfortable answer is also what an attacker would want.
- **None of this says the code is good.** The lock guarantees you got the same file,
  the cooldown gives others time, the audit knows published advisories. Fewer
  dependencies is still the cheapest defense.

## Documentation Links

- [Security, RubyGems Guides](https://guides.rubygems.org/security/) (doc)
- [How to delay new gem versions with cooldown, RubyGems Guides](https://guides.rubygems.org/cooldown/) (doc)
- [Trusted Publishing, RubyGems Guides](https://guides.rubygems.org/trusted-publishing/) (doc)
- [bundle config, Bundler reference](https://guides.rubygems.org/command-reference/bundle-config/) (doc)
- [Backstabber's Knife Collection, Ohm et al., DIMVA 2020](https://arxiv.org/abs/2005.09535) (doc)
- [Towards Measuring Supply Chain Attacks on Package Managers for Interpreted Languages, Duan et al., NDSS 2021](https://arxiv.org/abs/2002.01139) (doc)
