---
version: 1.0
updatedAt: 2026-12-23
title: "Action Mailer: entrega e previews"
summary: Um e-mail roda fora da requisição, quase sempre dentro de um job, e o erro pode não aparecer em lugar nenhum. Como escrever, pré-visualizar, enviar e testar, e a cara de cada falha.
---
## Objective

O Action Mailer parece um controller cuja resposta é um e-mail. As diferenças são o que causa problemas: ele roda fora de uma
requisição, quase sempre dentro de um job, e um erro pode não aparecer em lugar nenhum. Este concept mostra como escrever,
pré-visualizar, enviar e testar um e-mail, e a cara de cada falha. Testado em Rails 8.1.4.1.

## Use Cases

- Uma confirmação com link e anexo.
- Ver o e-mail no navegador enquanto o escreve.
- Descobrir por que um e-mail não chegou e não há erro.
- Impedir que o ambiente de staging escreva para clientes reais.

## Deep Dive

### Um mailer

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

Crie `confirmation.html.erb` e `confirmation.text.erb`. Com os dois, o Rails monta uma mensagem com duas versões, e o programa de
quem lê escolhe. A versão em texto também ajuda com filtros de spam e acessibilidade.

### Links precisam de endereço completo

Fora de uma requisição, o Rails não conhece o domínio. O `order_path` nem existe em um mailer, e o `order_url` sem host
configurado é um erro:

```
Missing host to link to! Please provide the :host parameter, set default_url_options[:host]...
```

Defina em cada ambiente. O `production.rb` gerado vem com `example.com`, que não dá erro e envia links quebrados:

```ruby
config.action_mailer.default_url_options = { host: "shop.example.com", protocol: "https" }
```

### Veja antes de enviar

```ruby
# test/mailers/previews/order_mailer_preview.rb
class OrderMailerPreview < ActionMailer::Preview
  def confirmation
    OrderMailer.with(order: Order.first).confirmation
  end
end
```

Abra `/rails/mailers` em desenvolvimento. Ele mostra o HTML, o texto, os cabeçalhos e os anexos, e recarrega a cada mudança. Faça
um preview para cada variação: nome comprido, lista vazia, outro idioma.

### deliver_later, e o que entra no job

O `deliver_later` não guarda o e-mail pronto. Ele guarda **a receita**: a classe, o método e os argumentos.

```ruby
["OrderMailer", "confirmation", "deliver_now",
 { "params" => { "order" => { "_aj_globalid" => "gid://shop/Order/1049932704" } }, "args" => [] }]
```

O registro vai como um identificador, e é carregado de novo quando o job roda. Quatro consequências:

- O e-mail mostra os dados do momento do envio, não do momento do pedido.
- Se o registro foi apagado antes, o job falha com `ActiveJob::DeserializationError`.
- Um registro que ainda não foi salvo não pode ser enviado: `Unable to serialize Order without an id`.
- Alterar a mensagem antes do `deliver_later` lança uma exceção, porque a mudança seria perdida.

Os mailers usam o `ActionMailer::MailDeliveryJob`, que não herda do seu `ApplicationJob`. Então um `retry_on` ou `discard_on` escrito
lá não vale para os e-mails. Se o e-mail não faz sentido sem o registro, crie o seu próprio job de entrega:

```ruby
class MailJob < ActionMailer::MailDeliveryJob
  discard_on ActiveJob::DeserializationError
end

class ApplicationMailer < ActionMailer::Base
  self.delivery_job = MailJob
end
```

### Quando o servidor não responde

```ruby
OrderMailer.with(order: order).confirmation.deliver_now
# Errno::ECONNREFUSED, with raise_delivery_errors = true
# nothing, with raise_delivery_errors = false
```

O `development.rb` gerado vem com `false`: em desenvolvimento, um e-mail que falhou fica em silêncio. Em produção, deixe `true`,
para que o job falhe, tente de novo e apareça no monitoramento.

A conexão SMTP tem um limite de 5 segundos para abrir e 5 para ler. Com `deliver_now` dentro de uma requisição, o usuário espera por
isso. Use só dentro de algo que já é um job.

### Um interceptor para o staging

Uma cópia do banco de produção mais um SMTP ativo é um acidente conhecido. Um interceptor altera todas as mensagens antes de
saírem:

```ruby
class SandboxInterceptor
  def self.delivering_email(message)
    message.subject = "[to #{message.to.join(", ")}] #{message.subject}"
    message.to = ["qa@example.com"]
  end
end

ActionMailer::Base.register_interceptor(SandboxInterceptor) if ENV["MAIL_SANDBOX"]
```

No teste, a mensagem para `bruno@example.com` foi para o endereço do time, com o destinatário original no assunto. Limpe também o `cc` e
o `bcc`, se você os usa.

### Testar

Nos testes, nada é enviado: as mensagens vão para uma lista. Teste o conteúdo no mailer, e no resto só que ele foi enfileirado:

```ruby
email = OrderMailer.with(order: orders(:open_order)).confirmation
assert_equal ["ana@example.com"], email.to
assert_match "Thanks, Ana", email.text_part.decoded

assert_enqueued_emails 1 do
  post orders_path, params: { order: { customer_id: ana.id, total_cents: 1000 } }
end
```

## Trade-offs

- **Enviado não é entregue.** O servidor SMTP aceita a mensagem, e o resto acontece longe. Configure SPF, DKIM e DMARC para o domínio, e
  use os webhooks do provedor para saber das devoluções.
- **Enviar duas vezes é possível.** Se o job envia e cai antes de terminar, a fila roda de novo. Para a maioria dos e-mails isso é
  aceitável. Para os outros, registre o envio no banco.
- **O HTML de um e-mail não é o HTML de uma página.** Muitos programas ignoram CSS externo e parte do CSS moderno. Mantenha o layout
  simples, com estilos inline, e teste em programas reais.
- **Nunca coloque segredos ou documentos inteiros na mensagem.** Ela fica guardada em vários lugares que você não controla. Envie um link que
  pede login.

## Documentation Links

- [Action Mailer Basics, Rails Guides](https://guides.rubyonrails.org/action_mailer_basics.html) (doc)
- [Active Job Basics, Rails Guides](https://guides.rubyonrails.org/active_job_basics.html) (doc)
- [Testing Rails Applications: mailers, Rails Guides](https://guides.rubyonrails.org/testing.html) (doc)
