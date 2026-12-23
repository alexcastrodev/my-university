---
version: 1.0
updatedAt: 2026-12-23
title: "Injeção, XSS e Content Security Policy no Rails"
summary: O Rails escapa SQL e HTML por padrão, então esses bugs moram onde alguém desligou o padrão. Veja quais métodos aceitam SQL cru, onde o escape não basta e como uma CSP com nonce segura o estrago.
---
## Objective

Injeção de SQL e cross-site scripting (XSS) são o mesmo bug em dois lugares: uma
string do usuário é colada dentro de uma linguagem que outra coisa vai executar,
SQL no banco ou HTML no navegador. O Rails fecha os dois por padrão, então numa
aplicação Rails esses bugs aparecem quase só onde alguém desligou o padrão:
interpolação de string no `where`, `html_safe`, `raw`, uma URL que ninguém
conferiu. Este conceito mostra exatamente onde os padrões param, e como uma
Content Security Policy (CSP) limita o estrago quando uma dessas exceções dá
errado. Todas as saídas abaixo vieram do Rails 8.1.4.1 no Ruby 4.0.10 com SQLite.

## Use Cases

- Revisar um pull request que adiciona uma busca, uma tabela ordenável ou um
  filtro de relatório, sabendo quais métodos do Active Record aceitam SQL cru.
- Decidir se um `raw` ou `html_safe` numa view é legítimo.
- Renderizar links, texto rico ou JSON enviados pelo usuário dentro da página.
- Ligar uma CSP numa aplicação existente sem quebrá-la no primeiro dia.
- Explicar por que uma CSP feita de uma lista de domínios permitidos protege pouco.

## Deep Dive

### Injeção de SQL: a aspa que fecha a sua string

Um produto tem a flag `hidden`, e a busca só deveria enxergar os visíveis.
Compare a versão interpolada com a parametrizada, para esta entrada:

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

Na primeira consulta a aspa do usuário fechou a string e `OR 1=1` virou código.
Na segunda, o Rails dobrou a aspa, então a entrada inteira continua sendo um valor
só. A primeira devolve todos os produtos visíveis, a segunda não devolve nada.
Todas estas formas são seguras, e a de hash deve ser o seu padrão:

```ruby
visible.where(name: q)
visible.where("name = ?", q)
visible.where("name = :name", name: q)
```

No `LIKE`, parametrizar impede a injeção, mas `%` e `_` continuam valendo como
curingas. Escape os dois também:

```ruby
Product.where("name LIKE ?", "%#{Product.sanitize_sql_like(q)}%")

Product.sanitize_sql_like("100%_x") # => "100\\%\\_x"
```

### Métodos que conferem a entrada, e métodos que não conferem

`order` e `pluck` levantam erro quando recebem algo que não parece uma coluna ou
uma chamada simples de função:

```ruby
Product.pluck("(SELECT group_concat(name) FROM products)")
# ActiveRecord::UnknownAttributeReference: Dangerous query method (method whose
# arguments are used as raw SQL) called with non-attribute argument(s): ...
```

É fácil concluir que todo método de consulta faz isso. Não faz. Com um produto
visível (`Lamp`) e um escondido (`Secret`, preço 99):

```ruby
Product.where(hidden: false)
       .select("(SELECT group_concat(name) FROM products) AS name")
       .map(&:name)
# => ["Lamp,Secret"]

Product.sum("price_cents) FROM products WHERE hidden = 1 --")
# => 99
```

`select` e os métodos de cálculo (`sum`, `average`, `maximum`) executam o que
recebem, e as duas chamadas vazaram a linha escondida. `group`, `having`, `joins`
e `from` também aceitam trechos de SQL. A regra que sobrevive a refatorações: um
nome de coluna que vem do usuário passa por um mapa que você escreveu, nunca
direto para um método de consulta.

```ruby
SORTS = { "name" => "name", "price" => "price_cents" }.freeze

def index
  column = SORTS.fetch(params[:sort], "name")
  @products = Product.order(column => :asc)
end
```

`Arel.sql(...)` desliga a verificação. É uma declaração do autor de que a string é
confiável, então nunca pode envolver `params`.

### XSS: o que a view escapa por você

O ERB no Rails escapa todo `<%= %>`, a não ser que a string esteja marcada como
segura. Mesma entrada, helpers diferentes:

```erb
<%= params[:q] %>
<%# &lt;img src=x onerror=alert(1)&gt; %>

<%= raw params[:q] %>
<%# <img src=x onerror=alert(1)>   o navegador executa %>

<%= sanitize params[:q] %>
<%# <img src="x">   tag mantida, evento removido %>
```

`html_safe` tem um nome enganoso: ele não torna nada seguro, só marca a string
para o Rails parar de escapar. `raw` faz o mesmo. Quando precisar montar
marcação, use os helpers de tag, que escapam o que você concatena:

```erb
<%= content_tag(:p, "Hi ".html_safe + params[:q]) %>
<%# <p>Hi &lt;img src=x onerror=alert(1)&gt;</p> %>
```

### Três lugares em que escapar não basta

**Links.** O escape protege o HTML, não o significado da URL:

```erb
<%= link_to "site", params[:url] %>
<%# <a href="javascript:alert(1)">site</a> %>
```

Não havia nenhum caractere especial para escapar. Valide o esquema no model:

```ruby
class Profile < ApplicationRecord
  validates :website, allow_blank: true,
    format: { with: %r{\Ahttps?://}i, message: "must start with http:// or https://" }
end
```

Use `\A`, não `^`. Em Ruby, `^` casa com o começo de qualquer linha, então
`"javascript:alert(1)\nhttp://x"` passaria.

**Atributos sem aspas.** Um espaço basta para criar um atributo novo:

```erb
<a title=<%= params[:a] %>>x</a>
<%# <a title=x onmouseover=alert(1)>x</a> %>

<%= tag.div(title: params[:a]) %>
<%# <div title="x onmouseover=alert(1)"></div> %>
```

**Dados dentro de `<script>`.** Prefira um atributo data lido pelo JavaScript. O
helper escapa do jeito certo e nenhum script inline é necessário:

```erb
<%= tag.div data: { product: { name: params[:q] } } %>
```

### Content Security Policy: a segunda barreira

Uma CSP é um cabeçalho de resposta que diz ao navegador quais scripts podem rodar.
Se uma injeção passar, o navegador se recusa a executá-la. O initializer que o
Rails gera vem comentado, então uma aplicação nova não tem CSP. Um ponto de
partida estrito, baseado em nonce:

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

O cabeçalho e a tag levam o mesmo valor aleatório:

```
content-security-policy: default-src 'self'; script-src 'self'
  'nonce-NnEgHQWlcrbFXZnL3s/IaQ=='; style-src 'self'; object-src 'none';
  base-uri 'none'; frame-ancestors 'none'
```

```erb
<%= javascript_tag "boot()" %>
<%# <script nonce="NnEgHQWlcrbFXZnL3s/IaQ=="> ... %>
```

Um `<script>` injetado não conhece o nonce, e um `onerror` injetado nem tem como
levar um, então nenhum dos dois roda. Com `nonce_auto`, `javascript_tag`,
`javascript_include_tag` e `stylesheet_link_tag` recebem o nonce sem precisar de
`nonce: true` em cada chamada.

### Por que nonce, e não uma lista de domínios

Pesquisadores do Google estudaram 26.011 políticas distintas, encontradas em mais
de 1,6 milhão de hosts. 94,72% delas podiam ser contornadas, e 75,81% usavam listas
de scripts permitidos que deixavam o atacante passar, porque os domínios liberados
costumam hospedar algo explorável (um endpoint JSONP, um AngularJS antigo).
Repare que a política sugerida no initializer do Rails usa
`script_src :self, :https`, que aceita script de qualquer host HTTPS. É um ponto de
partida, não uma política estrita.

## Trade-offs

- **Um nonce aleatório anula o GET condicional.** O corpo muda a cada requisição, e
  o ETag também, então o navegador nunca recebe um `304`. Duas requisições à mesma
  página na aplicação de teste:
  ```
  W/"c5ad946bfe6e54c14ed7a64cce392425"
  W/"23f78023a2bef120a4bb19ab605908b4"
  ```
  O guia do Rails oferece `request.session.id.to_s` como alternativa que mantém os
  ETags estáveis, ao preço de depender de o id da sessão continuar secreto.
- **Uma política estrita quebra páginas existentes.** Eventos inline
  (`onclick="..."`), scripts inline e widgets de terceiros param de funcionar.
  Comece no modo de relatório, leia as violações e só depois aplique:
  ```ruby
  config.content_security_policy_report_only = true
  ```
- **`sanitize` é um filtro, não um validador.** Ele removeu o evento mas manteve o
  `<img>`, então o usuário ainda consegue carregar uma imagem externa na sua
  página. Passe `tags:` e `attributes:` quando quiser menos do que a lista padrão.
- **CSP não é motivo para relaxar o escape.** Ela não impede injeção de SQL, um
  formulário de phishing nem o roubo de dados numa página já comprometida. Ela
  existe para o dia em que a primeira barreira falhar.

## Documentation Links

- [Securing Rails Applications: injection, XSS and CSP, Rails Guides](https://guides.rubyonrails.org/security.html) (doc)
- [ActiveRecord::Sanitization::ClassMethods, Rails API](https://api.rubyonrails.org/classes/ActiveRecord/Sanitization/ClassMethods.html) (doc)
- [ActionView SanitizeHelper, Rails API](https://api.rubyonrails.org/classes/ActionView/Helpers/SanitizeHelper.html) (doc)
- [ActionDispatch::ContentSecurityPolicy, Rails API](https://api.rubyonrails.org/classes/ActionDispatch/ContentSecurityPolicy.html) (doc)
- [Content Security Policy Level 3, W3C](https://www.w3.org/TR/CSP3/) (doc)
- [CSP Is Dead, Long Live CSP! Weichselbaum et al., ACM CCS 2016](https://doi.org/10.1145/2976749.2978363) (doc)
