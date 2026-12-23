---
version: 1.0
updatedAt: 2026-12-23
title: "Eventos estruturados e relato de erros"
summary: Uma linha de log é feita para uma pessoa ler; para contar e alertar você precisa de dados. O Rails.event do Rails 8.1 e o Rails.error, com a saída real, o que é filtrado e o que não é.
---
## Objective

Uma linha de log é feita para uma pessoa ler. Quando você precisa contar, filtrar ou criar um alerta, precisa de dados. O Rails 8.1 trouxe o
`Rails.event`, para publicar eventos com nome e campos, e desde a versão 7 existe o `Rails.error`, uma porta única para os erros. Este concept mostra
os dois, com a saída real, e quando usar cada um. Testado em Rails 8.1.4.1.

## Use Cases

- Contar quantos pagamentos falharam por hora, por motivo.
- Encontrar tudo que aconteceu em uma requisição.
- Trocar o serviço de monitoramento de erros sem mexer no código.
- Continuar quando algo secundário falha, sem esconder o erro.

## Deep Dive

### Um evento

```ruby
Rails.event.notify("order.paid", order_id: 1, total_cents: 500)
```

Sozinho, isso não escreve nada. Um assinante recebe o evento e decide para onde mandar:

```ruby
# config/initializers/events.rb
class JsonEvents
  def emit(event)
    Rails.logger.info(event.slice(:name, :payload, :tags, :context, :timestamp).to_json)
  end
end

Rails.event.subscribe(JsonEvents.new)
```

O que chega lá:

```ruby
{ name: "order.paid",
  payload: { order_id: 1, total_cents: 500 },
  tags: {}, context: {},
  timestamp: 1798030085565505057, # nanoseconds
  source_location: { filepath: "/lab/up/ev.rb", lineno: 4, label: "<main>" } }
```

Compare com `logger.info "Order 1 paid: 500"`. Para saber o total pago por hora, o primeiro é uma soma. O segundo é uma expressão regular que quebra
quando alguém melhora a frase.

### Contexto e tags

O contexto vale para tudo que vem depois dele, na mesma requisição:

```ruby
class ApplicationController < ActionController::Base
  before_action { Rails.event.set_context(request_id: request.request_id, user_id: Current.user&.id) }
end
```

As tags valem para um bloco:

```ruby
Rails.event.tagged("checkout", store: 3) do
  Rails.event.notify("order.paid", order_id: 1)
end
# tags: { checkout: true, store: 3 }, context: { request_id: "abc" }
```

Com o `request_id` em todos os eventos, uma busca mostra a história inteira de uma requisição.

### Dados pessoais

O payload em forma de hash passa pelo mesmo filtro dos parâmetros:

```ruby
Rails.event.notify("user.created", email: "a@x.com", password: "secret")
# payload: { email: "[FILTERED]", password: "[FILTERED]" }
```

Um evento também pode ser um objeto, o que fixa os campos e evita erros de digitação:

```ruby
OrderPaid = Data.define(:order_id, :total_cents)
Rails.event.notify(OrderPaid.new(order_id: 1, total_cents: 500))
# name: "OrderPaid", payload: #<data OrderPaid order_id=1, total_cents=500>
```

Mas o objeto chega inteiro ao assinante, **sem filtro**. Quem o converte é responsável por deixar de fora o que não pode ser registrado.

### Os eventos do Rails

O próprio Rails publica eventos, como `action_controller.request_started` e `action_controller.request_completed`, e outros para jobs, views e Active
Storage. Para receber só os seus, filtre ao assinar:

```ruby
Rails.event.subscribe(JsonEvents.new) { |event| event[:name].start_with?("order.") }
```

O `Rails.event.debug` só publica em modo de depuração, que pode ser ligado para um bloco com `with_debug`.

Nos testes, um assinante que falha lança a exceção. Em produção, o erro é relatado e a requisição continua.

### Erros: três formas

```ruby
# 1. It is secondary: report and continue
tags = Rails.error.handle(Redis::BaseError, fallback: -> { [] }) { redis.smembers("tags") }

# 2. It is important: report and let it go up
Rails.error.record(context: { order_id: order.id }) { gateway.charge(order) }

# 3. I already have the error in hand
Rails.error.report(error, handled: true, severity: :info)
```

| Método | Registra | Lança de novo | Severidade padrão |
| --- | --- | --- | --- |
| `handle` | sim | não | `warning` |
| `record` | sim | sim | `error` |

Informe a classe ao `handle`. No teste, `handle(ArgumentError)` deixou passar um `RuntimeError`, como deve ser. Sem classe, ele esconde qualquer
`StandardError`, inclusive um erro de digitação seu.

Isso substitui a linha mais perigosa de um sistema:

```ruby
rescue => e
  nil
end
```

Para algo que "nunca deveria acontecer", use o `unexpected`. Em desenvolvimento e nos testes ele lança uma exceção. Em produção, relata e continua:

```ruby
Rails.error.unexpected("order without a customer") if order.customer.nil?
```

### Um assinante, qualquer serviço

```ruby
class ErrorSubscriber
  def report(error, handled:, severity:, context:, source: nil)
    ErrorService.notify(error, level: severity, extra: context.merge(handled: handled))
  end
end

Rails.error.subscribe(ErrorSubscriber.new)
```

Erros não tratados em requisições e jobs também chegam lá. As gems dos principais serviços de monitoramento já trazem esse assinante: confira antes de escrever o
seu, ou cada erro será enviado duas vezes por caminhos diferentes. O mesmo objeto de erro relatado duas vezes só chega uma.

### Qual usar

- **Evento**: algo do negócio ou do sistema aconteceu, e alguém vai contar.
- **Erro**: algo deu errado, e alguém precisa olhar.
- **Log**: detalhes para investigar depois.
- **Trace** (OpenTelemetry): para onde vai o tempo de uma requisição que passa por vários serviços.

## Trade-offs

- **O nome de um evento é um contrato.** Painéis e alertas dependem dele. Escolha um padrão, como `objeto.acao`, e escreva a lista.
- **Muitos eventos custam dinheiro.** Serviços de armazenamento cobram por volume. Registre o resultado de uma operação, não cada passo de um laço.
- **O assinante roda na mesma thread.** Enviar cada evento por HTTP deixa a requisição lenta. Escreva na saída padrão, e deixe um coletor levar dali.
- **O `handle` pode esconder um problema.** A página funciona, e ninguém percebe que o cache está fora do ar há uma semana. Um erro relatado sem alerta é só um
  silêncio mais discreto.

## Documentation Links

- [ActiveSupport::EventReporter, Rails API](https://api.rubyonrails.org/classes/ActiveSupport/EventReporter.html) (doc)
- [Error Reporting in Rails Applications, Rails Guides](https://guides.rubyonrails.org/error_reporting.html) (doc)
- [ActiveSupport::ErrorReporter, Rails API](https://api.rubyonrails.org/classes/ActiveSupport/ErrorReporter.html) (doc)
- [Ruby on Rails 8.1 Release Notes, Rails Guides](https://guides.rubyonrails.org/8_1_release_notes.html) (doc)
