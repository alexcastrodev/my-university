---
version: 1.0
updatedAt: 2026-12-23
title: "Validações, callbacks e concerns"
summary: Uma validação não é garantia, um callback roda dentro de uma transação que você pode não estar vendo, e um concern muda o código de lugar sem separar responsabilidades. Os limites de cada um, com saídas reais.
---
## Objective

Validações, callbacks e concerns são como um model Rails cresce. Também são como ele
vira o arquivo que ninguém quer abrir. Os três têm limites precisos: uma validação não
é uma garantia, um callback roda dentro de uma transação em que você pode não estar
pensando, e um concern muda o código de lugar sem separar responsabilidades. Este
conceito mostra esses limites com saídas reais, e dá uma regra para o que pertence ao
model. Testado no Rails 8.1.4.1 com PostgreSQL 18.7.

## Use Cases

- Decidir entre uma validação, uma constraint do banco, ou as duas.
- Descobrir por que um registro foi salvo com um valor inválido.
- Escolher entre `after_save` e `after_commit` para um e-mail ou um job.
- Dividir um model grande sem só esconder as linhas em outros arquivos.

## Deep Dive

### Uma validação é uma pergunta educada

`uniqueness` pergunta ao banco antes de escrever:

```ruby
class User < ApplicationRecord
  validates :email, presence: true, uniqueness: true
end

User.new(email: "b@x.com").valid?
# SELECT 1 AS one FROM "users" WHERE "users"."email" = 'b@x.com' LIMIT 1
```

Entre o `SELECT` e o `INSERT`, outra requisição pode fazer o mesmo. Com duas threads
criando o mesmo e-mail ao mesmo tempo, as duas passaram:

```ruby
{ race: [true, true], rows: 2 }
```

Só um índice único decide essa disputa:

```ruby
add_index :users, :email, unique: true
```

Mantenha os dois. O índice garante, a validação produz uma boa mensagem. Quando a
corrida acontecer, transforme a exceção na mesma mensagem:

```ruby
def register(user)
  user.save
rescue ActiveRecord::RecordNotUnique
  user.errors.add(:email, :taken)
  false
end
```

Uma armadilha: `create_or_find_by` depende da exceção do índice. Se o model também tem
a validação `uniqueness`, a validação falha primeiro e você recebe um registro não
salvo:

```ruby
user = User.create_or_find_by(email: "a@x.com") # já existe
user.persisted?           # => false
user.errors.full_messages # => ["Email has already been taken"]
```

Nesse caso use `find_or_create_by`, que procura primeiro.

### Métodos que pulam as validações

Com `validates :age, numericality: { greater_than: 0 }`, só a primeira linha recusa o
valor:

```ruby
user.update(age: -1)                        # => false
user.update_attribute(:age, -5)             # salvou, callbacks rodam
user.update_column(:age, -1)                # salvou, sem callbacks
user.increment!(:age, -1)                   # salvou
User.where(id: user.id).update_all(age: -2) # salvou
User.insert_all([{ email: "z@x.com", age: -9 }]) # salvou
```

Eles existem por bons motivos, velocidade em lote acima de tudo. Se uma regra nunca
pode ser quebrada, ela pertence também ao banco, como `NOT NULL`, uma check constraint
ou uma chave estrangeira.

### Regras para um momento só

Um rascunho pode estar incompleto, um checkout não. Use um contexto em vez de uma pilha
de `if:`:

```ruby
class Order < ApplicationRecord
  validates :total_cents, presence: true, on: :checkout
end

order.valid?                   # => true
order.save(context: :checkout) # => false
```

Para limpar dados antes de validar, `normalizes` é mais claro que um callback, e também
vale para as consultas:

```ruby
normalizes :email, with: ->(email) { email.strip.downcase }

User.new(email: " Foo@X.com ").email       # => "foo@x.com"
User.where(email: " A@X.COM ").count       # => 1
```

### Callbacks: a ordem, e onde está a transação

Ordem observada ao criar um registro:

```
before_validation > after_validation > before_save > around_save (in) >
before_create > after_create > around_save (out) > after_save > after_commit
```

Tudo até o `after_save` acontece dentro da transação. Um erro ali desfaz a escrita. No
`after_commit` já é tarde:

```ruby
after_save   { raise "smtp down" } # exceção, pedido NÃO salvo
after_commit { raise "smtp down" } # exceção, pedido salvo
```

Nenhum dos dois serve para um e-mail: no primeiro, um servidor de e-mail instável
interrompe as vendas; no segundo, o usuário vê um erro para um pedido que existe.
Enfileire um job depois do commit, e deixe o job tentar de novo.

Para impedir um save, `throw :abort`. Devolver `false` não faz nada desde o Rails 5.1:

```ruby
before_save { throw :abort if total_cents.zero? } # save => false
before_save { false }                             # save => true
```

Dentro do `after_save`, pergunte o que foi salvo, não o que está pendente:

```ruby
after_save do
  state_changed?          # => false, a mudança não está mais pendente
  saved_change_to_state?  # => true
  saved_change_to_state   # => ["draft", "paid"]
end
```

### O que pertence a um callback

Um teste simples: o callback só altera o próprio registro? Preencher um slug ou
calcular um total está bem. Se ele mexe em outro model, envia algo ou chama uma API,
vira um efeito escondido de todo `save`, inclusive os dos testes, do console e das
migrações de dados. Deixe esse passo visível num objeto que dá nome à operação:

```ruby
class PlaceOrder
  def self.call(order)
    order.save(context: :checkout) or return false

    OrderMailer.confirmation(order).deliver_later
    true
  end
end
```

### Concerns: compartilhar um papel

Um concern é um módulo com uma sintaxe para declarar coisas no nível da classe:

```ruby
module Sluggable
  extend ActiveSupport::Concern

  included do
    before_validation :set_slug, if: -> { slug.blank? }
    validates :slug, presence: true
  end

  class_methods do
    def slug_from(attribute) = @slug_source = attribute
    def slug_source = @slug_source
  end

  private

  def set_slug = self.slug = public_send(self.class.slug_source).to_s.parameterize
end

class Post < ApplicationRecord
  include Sluggable
  slug_from :title
end
```

Ele também resolve dependências entre módulos. Com Ruby puro e `self.included`, um
módulo que inclui outro não repassa os métodos de classe:

```ruby
class X
  include Dep # Dep inclui PlainHook, que estende a base com `hi`
end
X.hi # NoMethodError: undefined method 'hi' for class X
```

Com dois concerns, a mesma chamada funciona. Um bom concern tem o nome de um papel
(`Sluggable`, `Archivable`) e poderia ser usado por outro model. `UserMethods` é só a
mesma classe grande em outro arquivo: todos os métodos continuam dividindo as mesmas
variáveis de instância e o mesmo espaço de nomes.

## Trade-offs

- **Validar na aplicação e no banco duplica a regra.** Vale a pena quando o dado errado
  custa mais que a duplicação, como unicidade, chaves estrangeiras obrigatórias e
  dinheiro. Para o formato de um apelido, a validação basta.
- **Callbacks são convenientes até deixarem de ser.** Eles garantem que algo sempre
  acontece, e no dia em que você precisa que não aconteça, aparecem o `skip_callback` e
  flags como `skip_email = true`.
- **Dois objetos para a mesma linha, um `after_commit`.** Numa transação, só o primeiro
  objeto que alterou aquele registro dispara o callback. Num teste com duas instâncias
  do mesmo pedido atualizadas juntas, ele rodou uma vez.
- **Objetos explícitos podem ser esquecidos.** Quem chama `order.save` direto pula o
  `PlaceOrder`. Esse é o preço honesto de sair do callback: a regra vira uma convenção
  do time, conferida em revisão.

## Documentation Links

- [Active Record Validations, Rails Guides](https://guides.rubyonrails.org/active_record_validations.html) (doc)
- [Active Record Callbacks, Rails Guides](https://guides.rubyonrails.org/active_record_callbacks.html) (doc)
- [ActiveSupport::Concern, Rails API](https://api.rubyonrails.org/classes/ActiveSupport/Concern.html) (doc)
- [ActiveRecord::Relation: create_or_find_by, Rails API](https://api.rubyonrails.org/classes/ActiveRecord/Relation.html) (doc)
- [ActiveModel::Attributes::Normalization, Rails API](https://api.rubyonrails.org/classes/ActiveModel/Attributes/Normalization/ClassMethods.html) (doc)
