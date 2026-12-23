---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

A Rails 8.1 app is born with a security pipeline: Brakeman reads your code,
bundler-audit reads your `Gemfile.lock`, `importmap audit` reads your JavaScript
pins, and `bin/ci` runs all of them with the tests, locally or in the cloud. The
tools are easy to run and easy to misread. This concept shows what each one really
catches, what its exit code means, how to accept a finding without hiding the next
one, and what none of them will ever see. Everything here was run on Rails
8.1.4.1, Brakeman 8.1.1 and bundler-audit 0.9.3.

## Use Cases

- Adding security checks to an older app that does not have `bin/ci`.
- Deciding what to do when the build turns red because of a gem you did not touch.
- Recording a false positive so the next reviewer understands the decision.
- Explaining to an auditor what is covered by automation and what needs a human.

## Deep Dive

### `bin/ci`: one definition of "ready"

`rails new` generates `config/ci.rb`, a plain list of commands:

```ruby
CI.run do
  step "Setup", "bin/setup --skip-server"
  step "Style: Ruby", "bin/rubocop"
  step "Security: Gem audit", "bin/bundler-audit"
  step "Security: Importmap vulnerability audit", "bin/importmap audit"
  step "Security: Brakeman code analysis", "bin/brakeman --quiet --no-pager --exit-on-warn --exit-on-error"
  step "Tests: Rails", "bin/rails test"
  step "Tests: Seeds", "env RAILS_ENV=test bin/rails db:seed:replant"
end
```

Each `step` calls `system` and stores the result. A failed step does not stop the
others: you get the complete list of problems in one run, and the exit code is 1
if anything failed. To run something only when all is green, ask `success?`:

```ruby
if success?
  step "Signoff: All systems go. Ready for merge and deploy.", "gh signoff"
else
  failure "Signoff: CI failed. Do not merge or deploy.", "Fix the issues and try again."
end
```

### A brand new app can fail, and that is correct

On 2026-12-23 I generated an app with `rails new` and ran `bin/ci` without writing
a line of code:

```
Name: image_processing
Version: 1.14.0
GHSA: GHSA-jm85-wxjw-3vv5
Criticality: Critical
Title: Code execution through image_processing operation dispatch
Solution: update to '>= 2.0.3'
...
❌ Security: Gem audit failed in 0.23s
✅ Security: Importmap vulnerability audit passed in 0.55s
✅ Security: Brakeman code analysis passed in 1.63s
✅ Tests: Rails passed in 0.41s
❌ Continuous Integration failed in 5.10s
```

The generated `Gemfile` asks for `image_processing "~> 1.2"`, and the advisory
published in November 2026 is only fixed in 2.0.3. This is the most important
property of a dependency audit: **the result changes without any commit**. A build
that was green yesterday can be red today, because the database of advisories
grew. The same run also reported `json` 2.18.3, a gem that ships with Ruby and
does not appear in the `Gemfile`.

The fix is to change the constraint and update only that gem:

```ruby
gem "image_processing", "~> 2.0"
```

```bash
bundle update image_processing --conservative
bin/bundler-audit
```

### Brakeman: reading code without running it

Brakeman parses the app and follows values from `params` to dangerous calls. For
this controller:

```ruby
class ReportsController < ApplicationController
  def index
    @products = Product.where("name LIKE '%#{params[:q]}%'")
  end

  def export
    system("tar czf /tmp/out.tgz #{params[:dir]}")
    head :ok
  end

  def go
    redirect_to params[:url], allow_other_host: true
  end

  def show
    @product = Product.find(params[:id])
  end
end
```

plus a view with `<%= raw params[:note] %>`, the report is:

| Finding | Confidence | CWE |
| --- | --- | --- |
| Command Injection, `system(...)` | High | 77 |
| Cross-Site Scripting, `raw` | High | 79 |
| SQL Injection, `where(...)` | High | 89 |
| Redirect, `redirect_to` | Weak | 601 |

The exit code was 3. Confidence says how sure Brakeman is, not how severe the
problem is: the open redirect is real and appears as Weak. That is why filtering
the pipeline by high confidence only (`-w 3`) is a bad shortcut.

### What it did not report

Look at `show` again. If each product belongs to a customer,
`Product.find(params[:id])` lets anyone read any record by changing the number in
the URL. Brakeman said nothing, because the code is valid: the missing part is a
business rule. Static analysis finds dangerous calls, not absent checks. That one
needs a policy and a test, covered in
[Authorization, Mass Assignment, and ActiveRecord Encryption](authorization-mass-assignment-and-encryption).

### Accepting a finding without going blind

When a warning is a false positive, record it in `config/brakeman.ignore`.
`bin/brakeman -I` walks you through it. Each entry points to a fingerprint:

```json
{
  "ignored_warnings": [
    {
      "fingerprint": "4ef8b911f45573092837b486423918be7e6ac1fa4dee6f9ca1a0ae0269fd3a73",
      "note": "Target is validated against PARTNER_HOSTS in the before_action"
    }
  ]
}
```

Two flags keep this file honest. `--ensure-ignore-notes` fails when an entry has
no explanation, and `--ensure-no-obsolete-ignore-entries` fails when an entry no
longer matches anything:

```
[Error] Notes required for all ignored warnings when --ensure-ignore-notes is set.
exit 8
```

For bundler-audit the equivalent is `config/bundler-audit.yml`. Write the reason
and a date to look again:

```yaml
ignore:
  # Only affects JSON.dump(obj, io), which we do not call. Review on 2027-01-15.
  - CVE-2026-54696
```

### Local, cloud and scheduled

`bin/ci` on a laptop gives a fast answer, but it depends on people remembering to
run it. The generated GitHub Actions workflow runs the same tools on each pull
request. Since advisories appear without commits, add a third moment, a daily run
on the main branch:

```yaml
on:
  pull_request:
  push:
    branches: [ main ]
  schedule:
    - cron: "0 7 * * *"
```

## Trade-offs

- **`bin/brakeman` can fail because Brakeman is old, not because of your code.** The
  generated binstub adds `--ensure-latest`, so a new release turns the build red.
  You always scan with current rules, but an unrelated pull request pays for the
  update. The option accepts a number of days (1 to 15) as a grace period:
  ```ruby
  ARGV.unshift("--ensure-latest", "7")
  ```
- **An audit only knows published advisories.** A malicious gem released an hour ago
  has no advisory yet. That gap is covered by lockfile checksums and a cooldown,
  not by bundler-audit.
- **Blocking on every advisory has a cost.** The `json` one above is rated Low and
  depends on a call the app may not make. Ignoring it with a reason is a valid
  answer. Ignoring it without a reason is how critical ones get lost.
- **Green does not mean secure.** These tools cover injection patterns and known
  vulnerable versions. Authorization, business logic, leaked secrets and
  infrastructure stay outside, and need review, tests and other scanners.

## Documentation Links

- [Rails 8.1 Release Notes: Local CI, Rails Guides](https://guides.rubyonrails.org/8_1_release_notes.html) (doc)
- [ActiveSupport::ContinuousIntegration, Rails API](https://api.rubyonrails.org/classes/ActiveSupport/ContinuousIntegration.html) (doc)
- [Ignoring False Positives, Brakeman](https://brakemanscanner.org/docs/ignoring_false_positives/) (doc)
- [Confidence Levels, Brakeman](https://brakemanscanner.org/docs/confidence/) (doc)
- [bundler-audit, GitHub](https://github.com/rubysec/bundler-audit) (doc)
- [ruby-advisory-db, GitHub](https://github.com/rubysec/ruby-advisory-db) (doc)
