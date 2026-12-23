---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

SQL injection and cross-site scripting (XSS) are the same bug in two places: a
string from the user is glued into a language that something else will execute,
SQL in the database or HTML in the browser. Rails closes both by default, so in
a Rails app these bugs live almost only where someone opted out of the default:
string interpolation in `where`, `html_safe`, `raw`, a URL nobody checked. This
concept shows exactly where the defaults stop, and how a Content Security Policy
(CSP) limits the damage when one of those opt-outs goes wrong. Every output below
came from Rails 8.1.4.1 on Ruby 4.0.10 with SQLite.

## Use Cases

- Reviewing a pull request that adds a search box, a sortable table or a report
  filter, and knowing which Active Record methods accept raw SQL.
- Deciding whether a `raw` or `html_safe` in a view is legitimate.
- Rendering user-supplied links, rich text or JSON inside a page.
- Turning on a CSP in an existing app without breaking it on day one.
- Explaining why a CSP made of a list of allowed domains gives little protection.

## Deep Dive

### SQL injection: the quote that ends your string

A product has a `hidden` flag, and the search should only see visible ones.
Compare the interpolated version with the bound one, given this input:

```ruby
q = "' OR 1=1) --"
visible = Product.where(hidden: false)

visible.where("name = '#{q}'").to_sql
# SELECT "products".* FROM "products"
#   WHERE "products"."hidden" = FALSE AND (name = '' OR 1=1) --')

visible.where("name = ?", q).to_sql
# SELECT "products".* FROM "products"
#   WHERE "products"."hidden" = FALSE AND (name = ''' OR 1=1) --')
```

In the first query the user's quote closed the string and `OR 1=1` became code.
In the second, Rails doubled the quote, so the whole input is still one value.
The first returns every visible product, the second returns nothing. These forms
are all safe, and the hash form should be your default:

```ruby
visible.where(name: q)
visible.where("name = ?", q)
visible.where("name = :name", name: q)
```

For `LIKE`, binding stops the injection but `%` and `_` keep their meaning as
wildcards. Escape them too:

```ruby
Product.where("name LIKE ?", "%#{Product.sanitize_sql_like(q)}%")

Product.sanitize_sql_like("100%_x") # => "100\\%\\_x"
```

### Methods that check their input, and methods that do not

`order` and `pluck` raise when they receive something that does not look like a
column or a simple function call:

```ruby
Product.pluck("(SELECT group_concat(name) FROM products)")
# ActiveRecord::UnknownAttributeReference: Dangerous query method (method whose
# arguments are used as raw SQL) called with non-attribute argument(s): ...
```

It is easy to conclude that every query method does this. It is not so. With one
visible product (`Lamp`) and one hidden (`Secret`, price 99):

```ruby
Product.where(hidden: false)
       .select("(SELECT group_concat(name) FROM products) AS name")
       .map(&:name)
# => ["Lamp,Secret"]

Product.sum("price_cents) FROM products WHERE hidden = 1 --")
# => 99
```

`select` and the calculation methods (`sum`, `average`, `maximum`) run what they
receive, and both calls leaked the hidden row. `group`, `having`, `joins` and
`from` also take SQL fragments. The rule that survives refactoring: a column name
that comes from the user goes through a map you wrote, never straight into a
query method.

```ruby
SORTS = { "name" => "name", "price" => "price_cents" }.freeze

def index
  column = SORTS.fetch(params[:sort], "name")
  @products = Product.order(column => :asc)
end
```

`Arel.sql(...)` turns the check off. It is a statement by the author that the
string is trusted, so it must never wrap `params`.

### XSS: what the view escapes for you

ERB in Rails escapes every `<%= %>` unless the string is marked as safe. Same
payload, different helpers:

```erb
<%= params[:q] %>
<%# &lt;img src=x onerror=alert(1)&gt; %>

<%= raw params[:q] %>
<%# <img src=x onerror=alert(1)>   the browser runs it %>

<%= sanitize params[:q] %>
<%# <img src="x">   tag kept, event handler removed %>
```

`html_safe` has a misleading name: it does not make anything safe, it only marks
the string so Rails stops escaping. `raw` does the same. When you need to build
markup, use the tag helpers, which escape what you concatenate:

```erb
<%= content_tag(:p, "Hi ".html_safe + params[:q]) %>
<%# <p>Hi &lt;img src=x onerror=alert(1)&gt;</p> %>
```

### Three places where escaping is not enough

**Links.** Escaping protects the HTML, not the meaning of the URL:

```erb
<%= link_to "site", params[:url] %>
<%# <a href="javascript:alert(1)">site</a> %>
```

There was no special character to escape. Validate the scheme on the model:

```ruby
class Profile < ApplicationRecord
  validates :website, allow_blank: true,
    format: { with: %r{\Ahttps?://}i, message: "must start with http:// or https://" }
end
```

Use `\A`, not `^`. In Ruby `^` matches at the start of any line, so
`"javascript:alert(1)\nhttp://x"` would pass.

**Attributes without quotes.** A space is enough to create a new attribute:

```erb
<a title=<%= params[:a] %>>x</a>
<%# <a title=x onmouseover=alert(1)>x</a> %>

<%= tag.div(title: params[:a]) %>
<%# <div title="x onmouseover=alert(1)"></div> %>
```

**Data inside `<script>`.** Prefer a data attribute read by JavaScript. The
helper escapes it correctly and no inline script is needed:

```erb
<%= tag.div data: { product: { name: params[:q] } } %>
```

### Content Security Policy: the second barrier

A CSP is a response header that tells the browser which scripts may run. If an
injection gets through, the browser refuses to execute it. The initializer that
Rails generates comes commented out, so a new app has no CSP. A strict starting
point based on nonces:

```ruby
# config/initializers/content_security_policy.rb
Rails.application.configure do
  config.content_security_policy do |policy|
    policy.default_src :self
    policy.script_src  :self
    policy.style_src   :self
    policy.object_src  :none
    policy.base_uri    :none
    policy.frame_ancestors :none
  end

  config.content_security_policy_nonce_generator = ->(_request) { SecureRandom.base64(16) }
  config.content_security_policy_nonce_directives = %w[script-src]
  config.content_security_policy_nonce_auto = true
end
```

The header and the tag carry the same random value:

```
content-security-policy: default-src 'self'; script-src 'self'
  'nonce-NnEgHQWlcrbFXZnL3s/IaQ=='; style-src 'self'; object-src 'none';
  base-uri 'none'; frame-ancestors 'none'
```

```erb
<%= javascript_tag "boot()" %>
<%# <script nonce="NnEgHQWlcrbFXZnL3s/IaQ=="> ... %>
```

An injected `<script>` does not know the nonce, and an injected `onerror` cannot
carry one, so neither runs. With `nonce_auto`, `javascript_tag`,
`javascript_include_tag` and `stylesheet_link_tag` receive the nonce without
`nonce: true` in each call.

### Why nonces and not a list of domains

Google researchers studied 26,011 distinct policies found on more than 1.6
million hosts. 94.72% of them could be bypassed, and 75.81% used script allowlists
that let an attacker around the policy, because allowed domains often host
something abusable (a JSONP endpoint, an old AngularJS). Note that the policy
suggested in the Rails initializer uses `script_src :self, :https`, which accepts
a script from any HTTPS host. It is a starting point, not a strict policy.

## Trade-offs

- **A random nonce defeats conditional GET.** The body changes on every request,
  and so does the ETag, so the browser never gets a `304`. Two requests to the
  same page in the test app:
  ```
  W/"c5ad946bfe6e54c14ed7a64cce392425"
  W/"23f78023a2bef120a4bb19ab605908b4"
  ```
  The Rails guide offers `request.session.id.to_s` as an alternative that keeps
  ETags stable, at the price of depending on the session id staying secret.
- **A strict policy breaks existing pages.** Inline handlers (`onclick="..."`),
  inline scripts and third-party widgets stop working. Start in report mode, read
  the violations, then enforce:
  ```ruby
  config.content_security_policy_report_only = true
  ```
- **`sanitize` is a filter, not a validator.** It removed the event handler but
  kept the `<img>`, so a user can still load an external image in your page. Pass
  `tags:` and `attributes:` when you want less than the default list.
- **CSP is not a reason to relax escaping.** It does not stop SQL injection, a
  phishing form or stolen data on a page that is already compromised. It is there
  for the day the first barrier fails.

## Documentation Links

- [Securing Rails Applications: injection, XSS and CSP, Rails Guides](https://guides.rubyonrails.org/security.html) (doc)
- [ActiveRecord::Sanitization::ClassMethods, Rails API](https://api.rubyonrails.org/classes/ActiveRecord/Sanitization/ClassMethods.html) (doc)
- [ActionView SanitizeHelper, Rails API](https://api.rubyonrails.org/classes/ActionView/Helpers/SanitizeHelper.html) (doc)
- [ActionDispatch::ContentSecurityPolicy, Rails API](https://api.rubyonrails.org/classes/ActionDispatch/ContentSecurityPolicy.html) (doc)
- [Content Security Policy Level 3, W3C](https://www.w3.org/TR/CSP3/) (doc)
- [CSP Is Dead, Long Live CSP! Weichselbaum et al., ACM CCS 2016](https://doi.org/10.1145/2976749.2978363) (doc)
