---
version: 1.0
updatedAt: 2026-12-23
title: "Associações no Active Record: polimórficas, STI e delegated types"
summary: Três formas de uma tabela apontar para mais de um tipo de coisa, comparadas pelo SQL que geram e pelo que o banco ainda garante. Cada uma cobra em um lugar diferente.
---
## Objective

Cedo ou tarde uma tabela precisa apontar para mais de um tipo de coisa: comentários
em artigos e fotos, um feed com mensagens e notas, veículos que são carros ou
caminhões. O Rails oferece três ferramentas, associações polimórficas, herança em
tabela única (STI) e delegated types, e elas não são intercambiáveis. Cada uma leva
o custo para um lugar diferente: integridade, colunas vazias ou consultas a mais.
Este conceito compara as três olhando o SQL e o que o banco ainda garante. As saídas
são do Rails 8.1.4.1 com PostgreSQL 18.7.

## Use Cases

- Deixar usuários comentarem, curtirem ou anexarem arquivos em vários models.
- Modelar uma hierarquia cujos tipos compartilham quase todas as colunas, ou quase
  nenhuma.
- Mostrar um feed paginado que mistura tipos diferentes de registro.
- Revisar uma coluna `*_type` e decidir se ela deveria ser uma chave estrangeira.

## Deep Dive

### Polimórfica: uma associação, muitos pais

```ruby
create_table :comments do |t|
  t.string :body
  t.references :commentable, polymorphic: true, null: false
end

class Comment < ApplicationRecord
  belongs_to :commentable, polymorphic: true
end

class Article < ApplicationRecord
  has_many :comments, as: :commentable, dependent: :destroy
end

class Photo < ApplicationRecord
  has_many :comments, as: :commentable
end
```

A referência é um par de colunas, e o Rails guarda o nome da classe em uma delas:

```ruby
Comment.where(commentable: article).to_sql
# SELECT "comments".* FROM "comments"
#   WHERE "comments"."commentable_type" = 'Article' AND "comments"."commentable_id" = 1
```

O `includes` faz uma consulta por tipo encontrado, o que costuma ser aceitável. Já um
join não é possível, porque a tabela só é conhecida linha a linha:

```ruby
Comment.includes(:commentable) # comments, depois articles, depois photos
Comment.joins(:commentable)
# ActiveRecord::EagerLoadPolymorphicError: Cannot eagerly load the polymorphic
# association :commentable
```

### O que você perde: a chave estrangeira

Uma chave estrangeira do banco aponta para uma tabela, então aqui não existe
nenhuma. O `Photo` acima não tem `dependent:`, e ninguém reclama quando o pai some:

```ruby
photo.delete
Comment.count             # => 2
Comment.last.commentable  # => nil
```

O órfão fica, e o `NoMethodError` aparece depois, numa view. Quando os pais são
poucos e conhecidos, chaves estrangeiras separadas com uma check constraint devolvem
a garantia:

```ruby
create_table :reviews do |t|
  t.references :article, foreign_key: true
  t.references :photo, foreign_key: true
  t.check_constraint "num_nonnulls(article_id, photo_id) = 1", name: "one_parent"
end
```

```ruby
Review.create!  # ActiveRecord::CheckViolation (sem pai)
article.delete  # ActiveRecord::InvalidForeignKey (ainda tem uma review)
```

### STI: uma tabela, muitas classes

Com uma coluna `type`, as subclasses dividem a tabela e o Rails monta a classe certa
para cada linha:

```ruby
create_table :vehicles do |t|
  t.string :type, null: false
  t.string :name
  t.integer :doors       # só faz sentido para Car
  t.integer :payload_kg  # só faz sentido para Truck
end

class Vehicle < ApplicationRecord; end
class Car < Vehicle
  validates :doors, presence: true
end
class SportsCar < Car; end
class Truck < Vehicle; end
```

```sql
-- Car.all inclui as subclasses de Car
SELECT "vehicles".* FROM "vehicles" WHERE "vehicles"."type" IN ('Car', 'SportsCar')
-- Truck.all
SELECT "vehicles".* FROM "vehicles" WHERE "vehicles"."type" = 'Truck'
```

Listar, ordenar e paginar todos os veículos é uma consulta simples, e essa é a grande
vantagem. O preço é que toda classe tem todas as colunas:

```ruby
Truck.create!(name: "x", doors: 9).doors # => 9
Car.first.payload_kg                     # => nil
```

`doors` não pode ser `NOT NULL`, já que caminhões não têm esse dado. Uma check
constraint condicional recupera a regra:

```ruby
add_check_constraint :vehicles, "type <> 'Car' OR doors IS NOT NULL", name: "car_doors"
```

STI serve quando as classes diferem no comportamento e quase nada nos dados. Quando
cada subclasse nova traz cinco colunas, a tabela vira uma planilha cheia de buracos.

### Delegated types: uma tabela comum mais uma por tipo

As colunas comuns ficam numa tabela de verdade, e cada tipo guarda as suas:

```ruby
class Entry < ApplicationRecord
  belongs_to :account
  delegated_type :entryable, types: %w[ Message Note ], dependent: :destroy
end

module Entryable
  extend ActiveSupport::Concern

  included do
    has_one :entry, as: :entryable, touch: true
  end
end

class Message < ApplicationRecord # subject, body
  include Entryable
end

class Note < ApplicationRecord    # content
  include Entryable
end
```

O feed pagina sobre uma tabela só e depois carrega os detalhes, uma consulta por
tipo:

```ruby
account.entries.create!(entryable: Message.new(subject: "Hello", body: "..."))

account.entries.includes(:entryable).order(created_at: :desc).limit(50)
# SELECT "entries".* ... ORDER BY ... LIMIT 50
# SELECT "messages".* FROM "messages" WHERE "messages"."id" = 1
# SELECT "notes".* FROM "notes" WHERE "notes"."id" = 1
```

Você também ganha helpers: `account.entries.messages`, `entry.message?`,
`entry.message` (ou `nil` quando é uma nota) e `entry.entryable_name`.

### `types:` não é uma validação

A lista gera os helpers. Ela não limita o que pode ser salvo:

```ruby
Entry.create!(account: account, entryable: Account.first).entryable_type
# => "Account"
```

Se o valor pode vir de fora, diga isso de forma explícita:

```ruby
validates :entryable_type, inclusion: { in: %w[ Message Note ] }
```

O mesmo cuidado vale para um `commentable_type` polimórfico recebido em `params`.

### Como escolher

| Pergunta | Polimórfica | STI | Delegated types |
| --- | --- | --- | --- |
| Os tipos são... | pais sem relação entre si | variações de uma coisa | uma coisa com conteúdos diferentes |
| Colunas de cada tipo | na própria tabela | todas numa tabela só | as comuns em uma, o resto na própria |
| Paginar tudo junto | não | sim | sim |
| Chave estrangeira para o tipo | não | não precisa | não |
| Custo principal | órfãos | colunas nulas | uma tabela e uma consulta a mais |

## Trade-offs

- **O nome da classe vira dado.** Polimórfica, STI e delegated types gravam
  `"Article"` ou `"Car"` nas linhas. Renomear a classe quebra o que está salvo:
  ```ruby
  Vehicle.all.to_a # com uma linha de type 'Bike' e nenhuma classe Bike
  # ActiveRecord::SubclassNotFound: The single-table inheritance mechanism failed to
  # locate the subclass: 'Bike'
  ```
  Uma renomeação pede uma migração de dados, ou `self.sti_name` e `polymorphic_name`.
- **A polimórfica troca integridade por flexibilidade.** É um bom negócio para
  comentários, curtidas e anexos. É um mau negócio para dinheiro: uma linha de fatura
  apontando para nada é um problema contábil.
- **STI é barato para começar e caro para sair.** Dividir uma tabela grande depois
  envolve copiar dados com a aplicação rodando. Se você já sabe que os tipos vão
  divergir, comece com delegated types.
- **Delegated types têm mais peças.** Criar e apagar mexem em duas tabelas dentro de
  uma transação, e esquecer o `dependent: :destroy` deixa o detalhe para trás.

## Documentation Links

- [Active Record Associations: polymorphic, STI and delegated types, Rails Guides](https://guides.rubyonrails.org/association_basics.html) (doc)
- [ActiveRecord::DelegatedType, Rails API](https://api.rubyonrails.org/classes/ActiveRecord/DelegatedType.html) (doc)
- [ActiveRecord::Inheritance, Rails API](https://api.rubyonrails.org/classes/ActiveRecord/Inheritance.html) (doc)
- [Single Table Inheritance, Patterns of Enterprise Application Architecture (Martin Fowler)](https://martinfowler.com/eaaCatalog/singleTableInheritance.html) (doc)
- [Constraints, PostgreSQL docs](https://www.postgresql.org/docs/current/ddl-constraints.html) (doc)
