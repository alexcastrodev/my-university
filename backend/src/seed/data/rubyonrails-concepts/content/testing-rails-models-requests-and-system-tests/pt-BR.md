---
version: 1.0
updatedAt: 2026-12-23
title: "Testes em Rails: models, requests e testes de sistema"
summary: O mesmo pedido testado no model, na requisição e em um navegador real, em Minitest com fixtures e em RSpec com factories. O que cada nível prova, quanto custa e as armadilhas que deixam a suíte lenta.
---
## Objective

Uma aplicação Rails tem três níveis úteis de teste: o model, a requisição e o
navegador. Este concept mostra o que cada um prova e quanto custa, escreve os mesmos
testes em Minitest com fixtures e em RSpec com factories, e lista as armadilhas que
deixam a suíte lenta ou pouco confiável. Tudo rodou em Rails 8.1.4.1, Minitest 6.0.0,
rspec-rails 8.1.0, factory_bot_rails 6.5.1 e Chromium 156.

## Use Cases

- Decidir em que nível testar uma regra nova.
- Escolher entre fixtures e factories, ou ler um projeto que usa a outra opção.
- Pegar uma consulta N+1 antes que ela chegue em produção.
- Descobrir por que um teste passa sozinho e falha junto com os outros.

## Deep Dive

### O exemplo

Um pedido pertence a um cliente, precisa de um total positivo e envia um recibo em
um job:

```ruby
class Order < ApplicationRecord
  belongs_to :customer
  validates :total_cents, numericality: { greater_than: 0 }
  scope :open, -> { where(state: "open") }
end

class OrdersController < ApplicationController
  def index = @orders = Order.includes(:customer).order(:id)

  def create
    @order = Order.new(params.expect(order: [:customer_id, :total_cents]))
    if @order.save
      ReceiptJob.perform_later(@order)
      redirect_to @order, notice: "Order placed"
    else
      @orders = Order.includes(:customer).order(:id)
      render :index, status: :unprocessable_content
    end
  end
end
```

### Testes de model: a regra

Com fixtures, os dados são um arquivo YAML carregado uma vez, antes dos testes:

```yaml
# test/fixtures/orders.yml
open_order:
  customer: ana
  total_cents: 5000
paid_order:
  customer: bruno
  total_cents: 900
  state: paid
```

```ruby
class OrderTest < ActiveSupport::TestCase
  test "refuses a total of zero" do
    order = Order.new(customer: customers(:ana), total_cents: 0)
    assert_not order.valid?
    assert_includes order.errors[:total_cents], "must be greater than 0"
  end

  test "open does not include paid orders" do
    assert_equal [orders(:open_order)], Order.open.to_a
  end
end
```

Com factories, cada teste monta o que precisa:

```ruby
FactoryBot.define do
  factory :customer do
    name { "Ana" }
    sequence(:email) { |n| "customer#{n}@example.com" }
  end

  factory :order do
    customer
    total_cents { 5000 }

    trait(:paid) { state { "paid" } }
  end
end

RSpec.describe Order do
  it "open does not include paid orders" do
    open_order = create(:order)
    create(:order, :paid)

    expect(Order.open).to eq([open_order])
  end
end
```

### Testes de requisição: o comportamento

Eles passam pelas rotas, pelo middleware, pelo controller e pela view, sem navegador.
É aqui que a maior parte do comportamento de uma aplicação é mais bem testada:

```ruby
class OrdersControllerTest < ActionDispatch::IntegrationTest
  include ActiveJob::TestHelper

  test "creates the order and enqueues the receipt" do
    assert_difference("Order.count", 1) do
      assert_enqueued_with(job: ReceiptJob) do
        post orders_path, params: { order: { customer_id: customers(:ana).id, total_cents: 1000 } }
      end
    end
    assert_redirected_to order_path(Order.last)
  end

  test "invalid order returns 422 and shows the error" do
    post orders_path, params: { order: { customer_id: customers(:ana).id, total_cents: 0 } }
    assert_response :unprocessable_content
    assert_select "p.error", "Total cents must be greater than 0"
  end
end
```

O primeiro deles em RSpec:

```ruby
RSpec.describe "Orders", type: :request do
  include ActiveJob::TestHelper

  it "creates the order and enqueues the receipt" do
    customer = create(:customer)

    expect { post orders_path, params: { order: { customer_id: customer.id, total_cents: 1000 } } }
      .to change(Order, :count).by(1).and have_enqueued_job(ReceiptJob)
    expect(response).to redirect_to(order_path(Order.last))
  end
end
```

O `type: :request` é obrigatório. Sem ele, o mesmo arquivo falhou com `undefined local
variable or method 'orders_path'`. O nome da pasta só é usado se você ligar o
`config.infer_spec_type_from_file_location!`, que o `rails_helper.rb` gerado deixa
comentado.

### Contar consultas

O `assert_queries_count` transforma um N+1 em teste vermelho. Crie linhas suficientes
para o problema aparecer:

```ruby
test "the list does not run one query per order" do
  10.times do |i|
    customer = Customer.create!(name: "C#{i}", email: "c#{i}@example.com")
    Order.create!(customer: customer, total_cents: 10)
  end

  assert_queries_count(3) { get orders_path }
end
```

As três consultas são os pedidos, os clientes deles e a lista do formulário. Depois de
tirar o `includes`:

```
14 instead of 3 queries were executed.
```

### Testes de sistema: o navegador real

Eles provam que a página, o JavaScript e o servidor funcionam juntos:

```ruby
class OrdersTest < ApplicationSystemTestCase
  test "placing an order" do
    visit orders_path
    select "Ana", from: "Customer"
    fill_in "Total cents", with: "2500"
    click_on "Place order"
    assert_text "Order placed"
  end
end
```

O `assert_text` espera o texto aparecer. Não acrescente `sleep`: curto demais, o teste
falha ao acaso; longo demais, toda execução paga por ele.

No laboratório, cinco testes de model e de requisição levaram 0,09 s juntos. Este único
teste de sistema levou 0,69 s, contando a abertura do navegador. Guarde os testes de
sistema para os caminhos que não podem quebrar, como entrar e pagar, e rode com
`bin/rails test:system`, porque o `bin/rails test` não os inclui.

### Quanto custa uma factory

O número de `INSERT`s explica a maioria das suítes lentas:

| Chamada | INSERTs |
| --- | --- |
| `create(:order)` | 2 (pedido e cliente) |
| `create_list(:order, 10)` | 20 |
| `create_list(:order, 10, customer: customer)`, criando um cliente | 11 |
| `build(:order)` ou `build_stubbed(:order)` | 0 |

Em média, `create(:order)` levou 0,74 ms, `build_stubbed(:order)` levou 0,18 ms, e
buscar uma fixture pelo id levou 0,05 ms. Isso com SQLite e dois models pequenos. O
custo cresce a cada associação que uma factory cria em silêncio. Se o teste não consulta
o banco, use `build`.

### A transação em volta de cada teste

O Rails abre uma transação antes de cada teste e desfaz no fim, por isso um teste não vê
as linhas do outro. O `after_commit` roda mesmo assim, o que foi confirmado no
laboratório. O que não é desfeito é tudo que está fora do banco: arquivos, variáveis
globais, o cache, o `ENV`.

Não misture os dois estilos no mesmo banco sem cuidado. Depois de rodar a suíte de
Minitest, as fixtures ficam nas tabelas, e o exemplo de RSpec que esperava só o
`open_order` falhou porque encontrou também a fixture. Com o banco vazio, todos
passaram.

## Trade-offs

- **Fixtures são rápidas e compartilhadas, factories são explícitas e mais lentas.**
  Mudar uma fixture pode quebrar testes distantes; uma factory mostra no próprio teste o
  que importa. Escolha uma por projeto. O Rails gera fixtures por padrão.
- **Fixtures pulam as validações.** Elas são gravadas direto no banco, então uma inválida
  carrega sem reclamar. Um teste que chama `valid?` em todas as fixtures pega isso.
- **Mocks isolam e também escondem.** Um stub continua respondendo do jeito antigo depois
  que o método real muda. Use na fronteira, para uma API de pagamento ou o relógio
  (`travel_to`), e não nos seus próprios models. No Minitest 6 eles saíram da gem:
  `require "minitest/mock"` dá `LoadError` até você colocar a `minitest-mock` no Gemfile.
- **Paralelo nem sempre é mais rápido.** O Rails só abre mais processos acima de 50
  testes, porque cada um precisa do próprio banco. Abaixo disso, roda em um processo só,
  como diz a saída: `parallelization threshold is 50`.

## Documentation Links

- [Testing Rails Applications, Rails Guides](https://guides.rubyonrails.org/testing.html) (doc)
- [rspec-rails, README](https://github.com/rspec/rspec-rails) (doc)
- [factory_bot, README](https://github.com/thoughtbot/factory_bot) (doc)
- [minitest-mock, README](https://github.com/minitest/minitest-mock) (doc)
- [Test Pyramid, Martin Fowler](https://martinfowler.com/bliki/TestPyramid.html) (doc)
- [Mocks Aren't Stubs, Martin Fowler](https://martinfowler.com/articles/mocksArentStubs.html) (doc)
