---
version: 1.0
updatedAt: 2026-12-23
title: "Atualizar o Rails: load_defaults e avisos de descontinuação"
summary: Atualizar o Rails são duas mudanças que parecem uma: a versão da gem e o comportamento padrão. Como separar as duas, fazer os avisos pararem o build e avançar em passos que dá para desfazer.
---
## Objective

Atualizar o Rails são duas mudanças que parecem uma: a versão da gem e o comportamento padrão do framework. O
`load_defaults` as separa, e os avisos de descontinuação dizem antes o que vai quebrar. Este concept mostra como
usar os dois para atualizar em passos pequenos, que podem ser desfeitos. Testado em Rails 8.1.4.1.

## Use Cases

- Ir do 7.2 para o 8.1 sem uma branch que vive três meses.
- Entender o arquivo `new_framework_defaults_8_1.rb`.
- Impedir usos novos de algo que será removido.
- Marcar um método seu como descontinuado.

## Deep Dive

### A gem e os padrões

```ruby
# config/application.rb
config.load_defaults 8.0
```

Esse número não é a versão do Rails. Ele diz qual geração de comportamentos padrão a aplicação aceita. Com o
Rails 8.1 instalado, o mesmo código se comporta de formas diferentes:

```ruby
render json: { k: "<&>" }
# load_defaults 8.0 => {"k":"\u003c\u0026\u003e"}
# load_defaults 8.1 => {"k":"<&>"}
```

Outro exemplo, com uma tabela sem chave primária, onde "primeiro" não tem sentido:

```ruby
Tag.first
# load_defaults 8.0 => works, with a warning that it will raise in Rails 8.2
# load_defaults 8.1 => ActiveRecord::MissingRequiredOrderError
```

Então você pode trocar a gem hoje, manter o número antigo, e aceitar os comportamentos novos um por vez.

### A ordem que funciona

1. **Tenha testes.** Sem eles, você só descobre o problema com os usuários.
2. **Resolva os avisos da versão atual.** O que é aviso agora é erro depois.
3. **Vá para o último patch**, depois uma versão menor por vez: 7.2, 8.0, 8.1. Uma versão pulada é um conjunto de
   avisos que você não viu.
4. **Atualize o Ruby separado.** Com duas mudanças juntas, você não sabe qual delas quebrou.
5. **Rode `bin/rails app:update`** e leia o diff de cada arquivo.
6. **Publique, ainda com o `load_defaults` antigo.** Voltar é só trocar o `Gemfile.lock`.
7. **Ligue os padrões novos**, alguns por deploy.

### app:update e o arquivo de padrões

O comando compara os seus arquivos de configuração com os da versão nova e pergunta sobre cada conflito. Não aceite
sem ler: as suas mudanças estão nesses arquivos.

```
   identical  config/environments/production.rb
    conflict  config/application.rb
      create  config/initializers/new_framework_defaults_8_1.rb
       rails  active_storage:update
```

O arquivo criado traz cada padrão novo comentado, com a explicação:

```ruby
# Rails.configuration.action_controller.escape_json_responses = false
```

Descomente um, rode os testes, publique. Quando todos estiverem ativos, escreva `config.load_defaults 8.1` e apague
o arquivo.

Olhe com mais atenção os que mudam **dados gravados ou assinados**: cookies, cache, criptografia, tokens. Durante o
deploy as duas versões rodam juntas, e a antiga precisa ler o que a nova escreve.

### Avisos que alguém lê

Por padrão, a aplicação gerada os escreve no log em desenvolvimento, imprime nos testes e desliga em produção. Em um
log cheio, ninguém os vê. Nos testes, faça com que parem o build, primeiro com uma lista do que não é mais aceito:

```ruby
# config/environments/test.rb
config.active_support.deprecation = :stderr
config.active_support.disallowed_deprecation = :raise
config.active_support.disallowed_deprecation_warnings = [
  /order dependent finder methods/
]
```

Quem escreve um uso novo daquilo recebe uma exceção, e os outros continuam como avisos. Cada tipo resolvido entra na
lista. Quando não sobrar nenhum, use `deprecation = :raise` para todos.

Em produção, antes de uma mudança grande, defina `report_deprecations = true` e envie os avisos para a sua ferramenta de
erros com `:notify` ou `:report` por alguns dias. Isso encontra o código que os testes não executam.

### Descontinuar o seu próprio código

A mesma ferramenta está disponível para um método usado por outros times:

```ruby
BILLING = ActiveSupport::Deprecation.new("3.0", "Billing")

class Invoice
  def amount = 2
  def total = amount
  deprecate total: "use amount instead", deprecator: BILLING
end

Invoice.new.total
# DEPRECATION WARNING: total is deprecated and will be removed from Billing 3.0
# (use amount instead) (called from ...)
```

O método continua funcionando, e o aviso diz quem chamou. Registre com
`Rails.application.deprecators[:billing] = BILLING`, para que ele siga a configuração do ambiente.

### Duas versões na mesma branch

Em uma aplicação grande, um segundo `Gemfile` permite rodar os testes com as duas versões no CI, enquanto o time
continua trabalhando na branch principal:

```ruby
# Gemfile
if ENV["NEXT"]
  gem "rails", "~> 8.1.0"
else
  gem "rails", "~> 8.0.0"
end
```

Cada versão precisa do próprio arquivo de lock. A gem `next_rails` automatiza isso. O resultado é uma série de correções
pequenas, compatíveis com as duas, em vez de um pull request gigante.

## Trade-offs

- **Ficar para trás também tem custo.** Versões antigas param de receber correções de segurança, e cada ano deixa o
  próximo passo maior. Atualizações pequenas e frequentes saem mais baratas.
- **Um `load_defaults` antigo para sempre é uma dívida.** A aplicação funciona, e difere do que a documentação e as
  pessoas novas esperam. Coloque o fim da lista no calendário.
- **As gems decidem o ritmo.** Muitas vezes o que trava é uma gem sem manutenção. Veja quais são primeiro, antes de
  prometer uma data.
- **`:raise` para tudo, no primeiro dia, trava o time.** Comece com a lista de proibidos, que cresce no ritmo em que você
  consegue corrigir.

## Documentation Links

- [Upgrading Ruby on Rails, Rails Guides](https://guides.rubyonrails.org/upgrading_ruby_on_rails.html) (doc)
- [Configuring Rails Applications: versioned default values, Rails Guides](https://guides.rubyonrails.org/configuring.html) (doc)
- [Ruby on Rails 8.1 Release Notes, Rails Guides](https://guides.rubyonrails.org/8_1_release_notes.html) (doc)
- [ActiveSupport::Deprecation, Rails API](https://api.rubyonrails.org/classes/ActiveSupport/Deprecation.html) (doc)
- [next_rails, README](https://github.com/fastruby/next_rails) (doc)
