---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Since version 8.0, Rails generates a complete login: user, sessions in the database
and password reset. It is a small amount of code that lives in your application, so
you need to understand it. This concept follows a login from the password to the
cookie, shows the attacks that the generated code already prevents, and completes
what it leaves out. Tested on Rails 8.1.4.1 with bcrypt 3.1.22.

## Use Cases

- Adding login to a new application without a large gem.
- Reviewing a hand-written login for the usual flaws.
- Signing a user out of all devices after a password change.
- Deciding between the generator, Devise and an external identity provider.

## Deep Dive

### What is generated

```bash
bin/rails generate authentication
bin/rails db:migrate
```

This creates the models `User`, `Session` and `Current`, the controllers for sessions
and passwords, the mailer, the views, the tests and the `Authentication` concern. The
concern closes the whole application, and each controller opens what is public:

```ruby
class SessionsController < ApplicationController
  allow_unauthenticated_access only: %i[ new create ]
```

That direction matters. If you forget the line, a page asks for a login. In the
opposite design, if you forget it, a private page becomes public.

### The password: slow on purpose

`has_secure_password` keeps only a bcrypt hash in `password_digest`. The same
password gives different results, because each hash has its own salt:

```ruby
BCrypt::Password.create("password") # => "$2a$12$fq97oT6YoUkFQhTZEUi7lu..."
BCrypt::Password.create("password") # => "$2a$12$/kMVJTlM4Y4b1cU44rXd1O..."
```

The `12` is the cost: each step doubles the work. In the lab, one hash took 193 ms.
A user does not notice, and somebody trying billions of guesses on a stolen database
does. In tests, Rails lowers the cost to the minimum.

Only three things are validated for you:

```ruby
User.new                                                # Password can't be blank
User.new(password: "a" * 73)                            # Password is too long
User.new(password: "abc", password_confirmation: "abd") # Password confirmation doesn't match Password
```

The limit is 72 **bytes**, not characters: 40 letters `é` were already refused. A
one-letter password is accepted, so the minimum length is your job.

### The answer time also talks

This login looks correct, and tells an attacker which e-mails have an account:

```ruby
user = User.find_by(email_address: params[:email_address])
user&.authenticate(params[:password])
```

When the user does not exist, there is no hash to compute. `authenticate_by`, used by
the generated code, does the work in both cases. Average of five attempts with a
wrong password:

| | E-mail exists | E-mail does not exist |
| --- | --- | --- |
| `find_by` and `authenticate` | 190.5 ms | 0.1 ms |
| `authenticate_by` | 191.3 ms | 190.8 ms |

The messages follow the same idea: "Try another email address or password", without
saying which one is wrong.

### The session is a row

After the login, Rails creates a record and keeps its id in a signed cookie:

```ruby
def start_new_session_for(user)
  user.sessions.create!(user_agent: request.user_agent, ip_address: request.remote_ip).tap do |session|
    Current.session = session
    cookies.signed.permanent[:session_id] = { value: session.id, httponly: true, same_site: :lax }
  end
end
```

`signed` prevents changing the id: a tampered cookie was treated as signed out.
`httponly` hides it from JavaScript. And because the session is in the database, the
server can end it. In the lab, after `session.destroy` the next request with the same
cookie was redirected to the login. That gives you a list of devices, and "sign out
everywhere" in one line:

```ruby
Current.user.sessions.where.not(id: Current.session.id).destroy_all
```

### Password reset without a table

The link carries a signed token, valid for 15 minutes:

```ruby
token = user.password_reset_token
User.find_by_password_reset_token(token)   # => the user

# 16 minutes later                         # => nil
# after the password changes               # => nil
```

The second `nil` comes from the design: part of the current password's salt goes into
the token, so using it once invalidates it. The generated `update` action also
destroys all sessions of the user, which signs out whoever had stolen the password.

### What you need to add

**Sign up.** The generator does not create it, because each product has its own rules:

```ruby
class RegistrationsController < ApplicationController
  allow_unauthenticated_access
  rate_limit to: 10, within: 3.minutes, only: :create

  def new = @user = User.new

  def create
    @user = User.new(params.expect(user: [ :email_address, :password, :password_confirmation ]))

    if @user.save
      start_new_session_for @user
      redirect_to after_authentication_url
    else
      render :new, status: :unprocessable_content
    end
  end
end
```

**Validations.** The e-mail has a unique index, but without a validation a duplicate
becomes an exception:

```ruby
validates :email_address, presence: true, uniqueness: true
validates :password, length: { minimum: 12 }, allow_nil: true
```

`allow_nil` lets you edit the profile without typing the password again.

**An end for the session.** The cookie created in 2026 expired in 2046: `permanent`
means 20 years, and the row never expires. Put the limit on the server:

```ruby
class Session < ApplicationRecord
  belongs_to :user
  scope :active, -> { where(created_at: 30.days.ago..) }
end

# in the Authentication concern
Session.active.find_by(id: cookies.signed[:session_id])
```

With this change, the same cookie stopped working after 31 days. A recurring job can
delete the old rows. Change the Action Cable connection too: the generator writes
another `Session.find_by` there.

**HTTPS.** Check that `config.force_ssl = true` is active in `production.rb`. It also
marks the cookies as `secure`, so they never travel over plain HTTP.

**Asking for the password again.** For a sensitive change, `password_challenge`
compares against the current one:

```ruby
user.update(password: "new passphrase", password_challenge: "wrong")
user.errors.full_messages # => ["Password challenge is invalid"]
```

### The limit that may not exist

The login accepts 10 attempts every 3 minutes. The counter lives in the cache, so it
depends on the store. With `:null_store`, the default in tests, 11 attempts passed
without a block. With a real store, the eleventh received "Try again later.". In
production, a memory store counts separately in each process; use a shared one, such
as Solid Cache or Redis.

## Trade-offs

- **The code is yours, and so are the updates.** Updating a gem brings
  fixes. Code generated last year does not change by itself, so follow the generator
  in the release notes.
- **The generator stops at the password.** E-mail confirmation, two factors, social
  login and account lockout are not there. If you need several of them, Devise or an
  identity provider costs less than writing each one.
- **bcrypt is a good default, not the newest.** OWASP recommends Argon2id for new
  systems and accepts bcrypt with a cost of 10 or more and the 72-byte limit.
- **One query per request.** Reading the session in the database is what makes it
  revocable. A self-contained token avoids the query and, in exchange, stays valid
  until it expires.

## Documentation Links

- [Securing Rails Applications: Authentication, Rails Guides](https://guides.rubyonrails.org/security.html) (doc)
- [ActiveModel::SecurePassword, Rails API](https://api.rubyonrails.org/classes/ActiveModel/SecurePassword/ClassMethods.html) (doc)
- [ActiveRecord::SecurePassword: authenticate_by, Rails API](https://api.rubyonrails.org/classes/ActiveRecord/SecurePassword/ClassMethods.html) (doc)
- [Password Storage Cheat Sheet, OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) (doc)
- [Session Management Cheat Sheet, OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) (doc)
