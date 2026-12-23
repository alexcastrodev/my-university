---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Action Mailer looks like a controller whose answer is an e-mail. The differences are what causes
problems: it runs outside a request, almost always inside a job, and an error may not appear
anywhere. This concept shows how to write, preview, send and test an e-mail, and what each failure
looks like. Tested on Rails 8.1.4.1.

## Use Cases

- A confirmation with a link and an attachment.
- Seeing the e-mail in the browser while writing it.
- Finding out why an e-mail did not arrive and there is no error.
- Preventing the staging environment from writing to real customers.

## Deep Dive

### A mailer

```ruby
class OrderMailer < ApplicationMailer
  before_action { @order = params[:order] }

  def confirmation
    attachments["receipt.txt"] = "Total: #{@order.total_cents}"
    mail to: email_address_with_name(@order.customer.email, @order.customer.name),
         subject: "Order ##{@order.id} confirmed"
  end
end

OrderMailer.with(order: order).confirmation.deliver_later
```

Create `confirmation.html.erb` and `confirmation.text.erb`. With both, Rails builds a message with
two versions, and the program of the person who reads chooses. The text version also helps with spam
filters and accessibility.

### Links need a complete address

Outside a request, Rails does not know the domain. `order_path` does not even exist in a mailer, and
`order_url` without a configured host is an error:

```
Missing host to link to! Please provide the :host parameter, set default_url_options[:host]...
```

Set it in each environment. The generated `production.rb` comes with `example.com`, which gives no
error and sends broken links:

```ruby
config.action_mailer.default_url_options = { host: "shop.example.com", protocol: "https" }
```

### See it before sending

```ruby
# test/mailers/previews/order_mailer_preview.rb
class OrderMailerPreview < ActionMailer::Preview
  def confirmation
    OrderMailer.with(order: Order.first).confirmation
  end
end
```

Open `/rails/mailers` in development. It shows the HTML, the text, the headers and the attachments,
and reloads after each change. Make a preview for each variation: long name, empty list, another
language.

### deliver_later, and what goes into the job

`deliver_later` does not keep the e-mail ready. It keeps **the recipe**: the class, the method and the
arguments.

```ruby
["OrderMailer", "confirmation", "deliver_now",
 { "params" => { "order" => { "_aj_globalid" => "gid://shop/Order/1049932704" } }, "args" => [] }]
```

The record goes as an identifier, and is loaded again when the job runs. Four consequences:

- The e-mail shows the data of the moment of sending, not of the moment of the order.
- If the record was deleted before, the job fails with `ActiveJob::DeserializationError`.
- A record that has not been saved yet cannot be sent: `Unable to serialize Order without an id`.
- Changing the message before `deliver_later` raises an exception, because the change would be lost.

Mailers use `ActionMailer::MailDeliveryJob`, which does not inherit from your `ApplicationJob`. So a
`retry_on` or `discard_on` written there does not apply to e-mails. If the e-mail makes no sense
without the record, create your own delivery job:

```ruby
class MailJob < ActionMailer::MailDeliveryJob
  discard_on ActiveJob::DeserializationError
end

class ApplicationMailer < ActionMailer::Base
  self.delivery_job = MailJob
end
```

### When the server does not answer

```ruby
OrderMailer.with(order: order).confirmation.deliver_now
# Errno::ECONNREFUSED, with raise_delivery_errors = true
# nothing, with raise_delivery_errors = false
```

The generated `development.rb` comes with `false`: in development, an e-mail that failed is silent. In
production, leave it `true`, so that the job fails, tries again and appears in the monitoring.

The SMTP connection has a timeout of 5 seconds to open and 5 to read. With `deliver_now` inside a
request, the user waits for this. Use it only inside something that is already a job.

### An interceptor for staging

A copy of the production database plus an active SMTP is a known accident. An interceptor changes all
the messages before they leave:

```ruby
class SandboxInterceptor
  def self.delivering_email(message)
    message.subject = "[to #{message.to.join(", ")}] #{message.subject}"
    message.to = ["qa@example.com"]
  end
end

ActionMailer::Base.register_interceptor(SandboxInterceptor) if ENV["MAIL_SANDBOX"]
```

In the test, the message for `bruno@example.com` went to the team's address, with the original
recipient in the subject. Clear `cc` and `bcc` as well, if you use them.

### Testing

In tests, nothing is sent: the messages go to a list. Test the content in the mailer, and in the rest
only that it was enqueued:

```ruby
email = OrderMailer.with(order: orders(:open_order)).confirmation
assert_equal ["ana@example.com"], email.to
assert_match "Thanks, Ana", email.text_part.decoded

assert_enqueued_emails 1 do
  post orders_path, params: { order: { customer_id: ana.id, total_cents: 1000 } }
end
```

## Trade-offs

- **Sent is not delivered.** The SMTP server accepts the message, and the rest happens far away.
  Configure SPF, DKIM and DMARC for the domain, and use the provider's webhooks to know about bounces.
- **Sending twice is possible.** If the job sends and falls before finishing, the queue runs it again.
  For most e-mails this is acceptable. For the others, register the sending in the database.
- **The HTML of an e-mail is not the HTML of a page.** Many programs ignore external CSS and part of
  modern CSS. Keep the layout simple, with inline styles, and test in real programs.
- **Never put secrets or whole documents in the message.** It is stored in several places that you do
  not control. Send a link that asks for a login.

## Documentation Links

- [Action Mailer Basics, Rails Guides](https://guides.rubyonrails.org/action_mailer_basics.html) (doc)
- [Active Job Basics, Rails Guides](https://guides.rubyonrails.org/active_job_basics.html) (doc)
- [Testing Rails Applications: mailers, Rails Guides](https://guides.rubyonrails.org/testing.html) (doc)
