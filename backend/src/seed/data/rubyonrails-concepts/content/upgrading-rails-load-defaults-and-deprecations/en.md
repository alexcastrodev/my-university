---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Updating Rails is two changes that seem to be one: the version of the gem and the default
behaviour of the framework. `load_defaults` separates them, and the deprecation warnings say in
advance what will break. This concept shows how to use both to update in small steps, any of which
can be undone. Tested on Rails 8.1.4.1.

## Use Cases

- Going from 7.2 to 8.1 without a branch that lives for three months.
- Understanding the file `new_framework_defaults_8_1.rb`.
- Preventing new uses of something that will be removed.
- Marking a method of your own as deprecated.

## Deep Dive

### The gem and the defaults

```ruby
# config/application.rb
config.load_defaults 8.0
```

This number is not the version of Rails. It says which generation of default behaviours the
application accepts. With Rails 8.1 installed, the same code behaves in different ways:

```ruby
render json: { k: "<&>" }
# load_defaults 8.0 => {"k":"\u003c\u0026\u003e"}
# load_defaults 8.1 => {"k":"<&>"}
```

Another example, with a table that has no primary key, where "first" has no meaning:

```ruby
Tag.first
# load_defaults 8.0 => works, with a warning that it will raise in Rails 8.2
# load_defaults 8.1 => ActiveRecord::MissingRequiredOrderError
```

So you can change the gem today, keep the old number, and accept the new behaviours one at a time.

### The order that works

1. **Have tests.** Without them, you only discover the problem with the users.
2. **Resolve the warnings of the current version.** What is a warning now is an error later.
3. **Go to the last patch**, then one minor version at a time: 7.2, 8.0, 8.1. A skipped version is
   a set of warnings that you did not see.
4. **Update Ruby separately.** With two changes together, you do not know which one broke.
5. **Run `bin/rails app:update`** and read the diff of each file.
6. **Publish, still with the old `load_defaults`.** Going back is only changing the
   `Gemfile.lock`.
7. **Turn on the new defaults**, a few per deploy.

### app:update and the defaults file

The command compares your configuration files with those of the new version and asks about each
conflict. Do not accept without reading: your changes are in those files.

```
   identical  config/environments/production.rb
    conflict  config/application.rb
      create  config/initializers/new_framework_defaults_8_1.rb
       rails  active_storage:update
```

The file created has each new default commented out, with its explanation:

```ruby
# Rails.configuration.action_controller.escape_json_responses = false
```

Uncomment one, run the tests, publish. When all are active, write `config.load_defaults 8.1` and
delete the file.

Look with more attention at the ones that change **stored or signed data**: cookies, cache,
encryption, tokens. During the deploy the two versions run together, and the old one needs to read
what the new one writes.

### Warnings that somebody reads

By default, the generated application writes them in the log in development, prints them in tests,
and turns them off in production. In a full log, nobody sees them. In tests, make them stop the
build, first with a list of what is not accepted any more:

```ruby
# config/environments/test.rb
config.active_support.deprecation = :stderr
config.active_support.disallowed_deprecation = :raise
config.active_support.disallowed_deprecation_warnings = [
  /order dependent finder methods/
]
```

Whoever writes a new use of that receives an exception, and the others continue as warnings. Each
type resolved enters the list. When there are none left, use `deprecation = :raise` for all.

In production, before a big change, set `report_deprecations = true` and send them to your error
tool with `:notify` or `:report` for some days. That finds the code that the tests do not run.

### Deprecating your own code

The same tool is available for a method used by other teams:

```ruby
BILLING = ActiveSupport::Deprecation.new("3.0", "Billing")

class Invoice
  def amount = 2
  def total = amount
  deprecate total: "use amount instead", deprecator: BILLING
end

Invoice.new.total
# DEPRECATION WARNING: total is deprecated and will be removed from Billing 3.0
# (use amount instead) (called from ...)
```

The method continues to work, and the warning says who called. Register it with
`Rails.application.deprecators[:billing] = BILLING`, so that it follows the configuration of the
environment.

### Two versions in the same branch

For a large application, a second `Gemfile` allows running the tests with both versions in the CI,
while the team continues to work on the main branch:

```ruby
# Gemfile
if ENV["NEXT"]
  gem "rails", "~> 8.1.0"
else
  gem "rails", "~> 8.0.0"
end
```

Each version needs its own lock file. The `next_rails` gem automates this. The result is a series of
small fixes, compatible with both, instead of a giant pull request.

## Trade-offs

- **Staying behind also has a cost.** Old versions stop receiving security fixes, and each year
  makes the next step bigger. Small and frequent updates are cheaper.
- **Old `load_defaults` forever is a debt.** The application works, and differs from what the
  documentation and new people expect. Put the end of the list on the calendar.
- **The gems decide the rhythm.** Often what blocks is a gem without maintenance. See which ones
  first, before promising a date.
- **`:raise` for everything, on the first day, stops the team.** Start with the list of forbidden
  ones, which grows at the rhythm you can fix.

## Documentation Links

- [Upgrading Ruby on Rails, Rails Guides](https://guides.rubyonrails.org/upgrading_ruby_on_rails.html) (doc)
- [Configuring Rails Applications: versioned default values, Rails Guides](https://guides.rubyonrails.org/configuring.html) (doc)
- [Ruby on Rails 8.1 Release Notes, Rails Guides](https://guides.rubyonrails.org/8_1_release_notes.html) (doc)
- [ActiveSupport::Deprecation, Rails API](https://api.rubyonrails.org/classes/ActiveSupport/Deprecation.html) (doc)
- [next_rails, README](https://github.com/fastruby/next_rails) (doc)
