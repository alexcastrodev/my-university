---
version: 1.0
updatedAt: 2026-12-23
title: "Service, form e query objects"
summary: Onde colocar uma operação que não cabe em um model. Uma versão pequena de cada objeto, com Ruby puro e o que o Rails já oferece, e quando nenhum deles é necessário.
---
## Objective

Quando uma operação não cabe em um model, ela precisa de um lugar próprio. Os três mais usados
em Rails são o service, para uma ação; o form, para a entrada de uma tela; e a query, para uma
busca com filtros. Este concept mostra uma versão pequena de cada um, com Ruby puro e o que o
Rails já oferece, e quando nenhum deles é necessário. Testado em Rails 8.1.4.1.

## Use Cases

- Uma action de controller com 40 linhas que salva, cobra e envia um e-mail.
- Uma tela de cadastro que cria registros em duas tabelas.
- Uma lista com filtros opcionais montada com `if`.
- Revisar um projeto com 200 classes em `app/services`.

## Deep Dive

### Comece sem nenhum deles

Uma regra sobre um registro pertence ao model, e o Rails dá um bom lugar para ela:

```ruby
class Order < ApplicationRecord
  def overdue? = state == "open" && due_on < Date.current
end
```

Se todo o comportamento sair dos models, eles viram só tabelas com setters. Martin Fowler chama
isso de modelo de domínio anêmico: o custo do objeto fica e o benefício se perde. Crie outro
objeto quando a operação mexe em vários models, ou em algo fora da aplicação.

### Service: uma ação com nome

```ruby
Result = Data.define(:order, :error) do
  def success? = error.nil?
end

class PayOrder
  def initialize(gateway: PaymentGateway.new)
    @gateway = gateway
  end

  def call(order)
    return Result.new(order:, error: :already_paid) if order.state == "paid"

    charge = @gateway.charge(order.total_cents, key: "order-#{order.id}")
    return Result.new(order:, error: charge.error) unless charge.ok

    order.update!(state: "paid")
    Result.new(order:, error: nil)
  end
end
```

Três decisões o tornam útil:

- **O nome é um verbo.** `PayOrder` diz o que acontece; `OrderService` vira uma gaveta.
- **O que é externo vem de fora.** Um teste passa um gateway falso, sem biblioteca nenhuma.
- **Uma falha esperada é um retorno, não uma exceção.** Um cartão recusado faz parte do negócio.
  Uma conexão perdida não, e aí a exceção está certa.

```ruby
pay = PayOrder.new(gateway: fake_gateway)
pay.call(order)      # success? => true
pay.call(order)      # success? => false, error => :already_paid
pay.call(big_order)  # success? => false, error => :declined
```

O controller só traduz o resultado:

```ruby
def create
  result = PayOrder.new.call(@order)
  if result.success?
    redirect_to @order, notice: "Paid"
  else
    redirect_to @order, alert: t("payments.#{result.error}")
  end
end
```

Repare que a cobrança está fora de uma transação de banco. Uma transação não desfaz uma chamada a
outra empresa, e seguraria uma conexão enquanto espera por ela.

### Form: uma tela, várias tabelas

A tela de cadastro pede a empresa e o e-mail, e cria uma conta e um membro. O `ActiveModel` dá
validações, tipos e integração com o `form_with`:

```ruby
class Signup
  include ActiveModel::Model
  include ActiveModel::Attributes

  attribute :company, :string
  attribute :email, :string
  attribute :seats, :integer, default: 1
  attribute :terms, :boolean

  validates :company, :email, presence: true
  validates :seats, numericality: { in: 1..100 }
  validates :terms, acceptance: true, allow_nil: false

  attr_reader :account

  def save
    return false unless valid?

    ActiveRecord::Base.transaction do
      @account = Account.create!(name: company)
      @account.members.create!(email: email)
    end
    WelcomeJob.perform_later(@account)
    true
  rescue ActiveRecord::RecordInvalid => error
    errors.merge!(error.record.errors)
    false
  end
end
```

Os tipos são convertidos, como em um model: `seats: "3"` vira `3`, e `terms: "1"` vira `true`. Os
erros têm o formato que a view já conhece:

```ruby
signup = Signup.new(company: "", email: "a@x.com", seats: "0", terms: "0")
signup.save # => false
signup.errors.full_messages
# => ["Company can't be blank", "Seats must be in 1..100", "Terms must be accepted"]
```

E a unicidade do e-mail, que é uma regra de `Member`, também chega à tela. A transação desfez a
conta que já tinha sido criada:

```ruby
signup = Signup.new(company: "Beta", email: "a@x.com", terms: "1") # e-mail in use
signup.save                 # => false
signup.errors.full_messages # => ["Email has already been taken"]
Account.where(name: "Beta").count # => 0
```

Um detalhe no código: o `acceptance` aceita `nil` por padrão. Sem o `allow_nil: false`, quem não
envia o campo passa.

A proteção contra parâmetros inesperados continua lá: passar `params` cru lança
`ActiveModel::ForbiddenAttributesError`, e um campo desconhecido lança
`ActiveModel::UnknownAttributeError`.

### Query: filtros que devolvem uma relation

```ruby
class OrderSearch
  def initialize(params, scope: Order.all)
    @params = params
    @scope = scope
  end

  def results
    @scope
      .then { |orders| by_state(orders) }
      .then { |orders| by_customer(orders) }
      .order(id: :desc)
  end

  private

  def by_state(orders) = @params[:state].present? ? orders.where(state: @params[:state]) : orders

  def by_customer(orders)
    return orders if @params[:customer].blank?

    name = Order.sanitize_sql_like(@params[:customer])
    orders.joins(:customer).where("customers.name LIKE ?", "%#{name}%")
  end
end
```

Devolver uma relation, e não um array, é o que importa. Quem chama ainda pode paginar, contar ou
pré-carregar, e só um SQL roda:

```ruby
OrderSearch.new({ state: "paid", customer: "An" }).results.limit(2).pluck(:total_cents)
# => [3000, 2000]
```

O `scope:` fecha a busca no que o usuário pode ver:
`OrderSearch.new(params, scope: current_user.orders)`. Um filtro nunca a abre.

Para um ou dois filtros, um `scope` no model basta, e tem uma segurança que um método de classe não
tem. Quando a condição é falsa, o scope devolve tudo, e o método devolve `nil`:

```ruby
scope :by_state, ->(state) { where(state: state) if state.present? }
def self.with_state(state) = (where(state: state) if state.present?)

Order.by_state(nil)   # all the orders
Order.with_state(nil) # => nil, and the next call in the chain fails
```

## Trade-offs

- **Um objeto a mais é um lugar a mais para olhar.** Um `CreateUser` que só chama `User.create`
  acrescenta um arquivo e nenhuma ideia. Espere até existir um segundo passo.
- **Services que chamam services escondem o fluxo.** Depois de três níveis ninguém sabe o que roda
  dentro de qual transação. Prefira um que coordena e objetos pequenos que não chamam outros.
- **O form pode repetir regras do model.** Deixe no form o que é da tela, como aceitar os termos, e
  recolha o resto dos models com `errors.merge!`.
- **Uma gem para isso é opcional.** Existem bibliotecas com contratos e sequências de passos. Um
  `call` e um `Data` cobrem a maioria dos casos, e qualquer pessoa que programa em Ruby os lê sem
  manual.

## Documentation Links

- [ActiveModel::API, Rails API](https://api.rubyonrails.org/classes/ActiveModel/API.html) (doc)
- [Service Layer, Martin Fowler](https://martinfowler.com/eaaCatalog/serviceLayer.html) (doc)
- [Query Object, Martin Fowler](https://martinfowler.com/eaaCatalog/queryObject.html) (doc)
- [Anemic Domain Model, Martin Fowler](https://martinfowler.com/bliki/AnemicDomainModel.html) (doc)
