---
version: 1.0
updatedAt: 2026-12-23
title: "Pipeline de segurança no Rails: Brakeman, bundler-audit e bin/ci"
summary: O Rails 8.1 já nasce com um pipeline de segurança. Veja o que cada ferramenta pega de verdade, por que uma aplicação recém-criada pode reprovar e o que nenhuma delas enxerga.
---
## Objective

Uma aplicação Rails 8.1 já nasce com um pipeline de segurança: o Brakeman lê o seu
código, o bundler-audit lê o seu `Gemfile.lock`, o `importmap audit` lê os seus
pins de JavaScript, e o `bin/ci` roda todos eles junto com os testes, na sua
máquina ou na nuvem. As ferramentas são fáceis de rodar e fáceis de interpretar
mal. Este conceito mostra o que cada uma pega de verdade, o que significa o código
de saída, como aceitar um achado sem esconder o próximo, e o que nenhuma delas vai
enxergar. Tudo aqui foi executado com Rails 8.1.4.1, Brakeman 8.1.1 e
bundler-audit 0.9.3.

## Use Cases

- Adicionar verificações de segurança a uma aplicação antiga que não tem `bin/ci`.
- Decidir o que fazer quando o build fica vermelho por causa de uma gem em que
  você não mexeu.
- Registrar um falso positivo de um jeito que o próximo revisor entenda a decisão.
- Explicar a um auditor o que a automação cobre e o que precisa de uma pessoa.

## Deep Dive

### `bin/ci`: uma definição única de "pronto"

O `rails new` gera o `config/ci.rb`, uma lista simples de comandos:

```ruby
CI.run do
  step "Setup", "bin/setup --skip-server"
  step "Style: Ruby", "bin/rubocop"
  step "Security: Gem audit", "bin/bundler-audit"
  step "Security: Importmap vulnerability audit", "bin/importmap audit"
  step "Security: Brakeman code analysis", "bin/brakeman --quiet --no-pager --exit-on-warn --exit-on-error"
  step "Tests: Rails", "bin/rails test"
  step "Tests: Seeds", "env RAILS_ENV=test bin/rails db:seed:replant"
end
```

Cada `step` chama `system` e guarda o resultado. Um passo que falha não interrompe
os outros: você recebe a lista completa de problemas numa rodada só, e o código de
saída é 1 se algo falhou. Para rodar algo só quando tudo estiver verde, pergunte
`success?`:

```ruby
if success?
  step "Signoff: All systems go. Ready for merge and deploy.", "gh signoff"
else
  failure "Signoff: CI failed. Do not merge or deploy.", "Fix the issues and try again."
end
```

### Uma aplicação recém-criada pode reprovar, e está certo

Em 23/12/2026 gerei uma aplicação com `rails new` e rodei `bin/ci` sem escrever uma
linha de código:

```
Name: image_processing
Version: 1.14.0
GHSA: GHSA-jm85-wxjw-3vv5
Criticality: Critical
Title: Code execution through image_processing operation dispatch
Solution: update to '>= 2.0.3'
...
❌ Security: Gem audit failed in 0.23s
✅ Security: Importmap vulnerability audit passed in 0.55s
✅ Security: Brakeman code analysis passed in 1.63s
✅ Tests: Rails passed in 0.41s
❌ Continuous Integration failed in 5.10s
```

O `Gemfile` gerado pede `image_processing "~> 1.2"`, e o aviso publicado em
novembro de 2026 só está corrigido na 2.0.3. Esta é a propriedade mais importante
de uma auditoria de dependências: **o resultado muda sem nenhum commit**. Um build
verde ontem pode estar vermelho hoje, porque a base de avisos cresceu. A mesma
rodada também apontou a `json` 2.18.3, uma gem que vem com o Ruby e nem aparece no
`Gemfile`.

A correção é mudar a restrição e atualizar só aquela gem:

```ruby
gem "image_processing", "~> 2.0"
```

```bash
bundle update image_processing --conservative
bin/bundler-audit
```

### Brakeman: ler o código sem executar

O Brakeman analisa a aplicação e segue os valores de `params` até chamadas
perigosas. Para este controller:

```ruby
class ReportsController < ApplicationController
  def index
    @products = Product.where("name LIKE '%#{params[:q]}%'")
  end

  def export
    system("tar czf /tmp/out.tgz #{params[:dir]}")
    head :ok
  end

  def go
    redirect_to params[:url], allow_other_host: true
  end

  def show
    @product = Product.find(params[:id])
  end
end
```

mais uma view com `<%= raw params[:note] %>`, o relatório é:

| Achado | Confiança | CWE |
| --- | --- | --- |
| Injeção de comando, `system(...)` | High | 77 |
| Cross-Site Scripting, `raw` | High | 79 |
| Injeção de SQL, `where(...)` | High | 89 |
| Redirecionamento, `redirect_to` | Weak | 601 |

O código de saída foi 3. A confiança diz o quanto o Brakeman tem certeza, não a
gravidade do problema: o redirecionamento aberto é real e aparece como Weak. Por
isso filtrar o pipeline só por confiança alta (`-w 3`) é um atalho ruim.

### O que ele não apontou

Olhe o `show` de novo. Se cada produto pertence a um cliente,
`Product.find(params[:id])` deixa qualquer um ler qualquer registro trocando o
número na URL. O Brakeman não disse nada, porque o código é válido: o que falta é
uma regra de negócio. Análise estática encontra chamadas perigosas, não
verificações ausentes. Essa precisa de uma política e de um teste, assunto de
[Autorização, Mass Assignment e Criptografia do ActiveRecord](authorization-mass-assignment-and-encryption).

### Aceitar um achado sem ficar cego

Quando um aviso é falso positivo, registre em `config/brakeman.ignore`. O
`bin/brakeman -I` conduz você pelo processo. Cada entrada aponta para uma impressão
digital (fingerprint):

```json
{
  "ignored_warnings": [
    {
      "fingerprint": "4ef8b911f45573092837b486423918be7e6ac1fa4dee6f9ca1a0ae0269fd3a73",
      "note": "Target is validated against PARTNER_HOSTS in the before_action"
    }
  ]
}
```

Duas opções mantêm esse arquivo honesto. `--ensure-ignore-notes` falha quando uma
entrada não tem explicação, e `--ensure-no-obsolete-ignore-entries` falha quando
uma entrada não corresponde a mais nada:

```
[Error] Notes required for all ignored warnings when --ensure-ignore-notes is set.
exit 8
```

No bundler-audit o equivalente é o `config/bundler-audit.yml`. Escreva o motivo e
uma data para olhar de novo:

```yaml
ignore:
  # Só afeta JSON.dump(obj, io), que não chamamos. Rever em 2027-01-15.
  - CVE-2026-54696
```

### Local, nuvem e agendado

O `bin/ci` no notebook dá uma resposta rápida, mas depende de alguém lembrar de
rodar. O workflow do GitHub Actions gerado roda as mesmas ferramentas em cada pull
request. Como os avisos aparecem sem commits, adicione um terceiro momento, uma
rodada diária na branch principal:

```yaml
on:
  pull_request:
  push:
    branches: [ main ]
  schedule:
    - cron: "0 7 * * *"
```

## Trade-offs

- **O `bin/brakeman` pode falhar porque o Brakeman está velho, não por causa do seu
  código.** O binstub gerado acrescenta `--ensure-latest`, então uma versão nova
  deixa o build vermelho. Você sempre analisa com as regras atuais, mas um pull
  request sem relação paga pela atualização. A opção aceita um número de dias (1 a
  15) como tolerância:
  ```ruby
  ARGV.unshift("--ensure-latest", "7")
  ```
- **Uma auditoria só conhece avisos publicados.** Uma gem maliciosa lançada há uma
  hora ainda não tem aviso. Essa lacuna é coberta por checksums no lockfile e por
  um cooldown, não pelo bundler-audit.
- **Bloquear em todo aviso tem custo.** O da `json` acima é classificado como Low e
  depende de uma chamada que a aplicação talvez nem faça. Ignorar com um motivo é
  uma resposta válida. Ignorar sem motivo é como os críticos se perdem.
- **Verde não quer dizer seguro.** Estas ferramentas cobrem padrões de injeção
  e versões com vulnerabilidade conhecida. Autorização, lógica de negócio, segredos
  vazados e infraestrutura ficam de fora, e precisam de revisão, testes e outros
  scanners.

## Documentation Links

- [Rails 8.1 Release Notes: Local CI, Rails Guides](https://guides.rubyonrails.org/8_1_release_notes.html) (doc)
- [ActiveSupport::ContinuousIntegration, Rails API](https://api.rubyonrails.org/classes/ActiveSupport/ContinuousIntegration.html) (doc)
- [Ignoring False Positives, Brakeman](https://brakemanscanner.org/docs/ignoring_false_positives/) (doc)
- [Confidence Levels, Brakeman](https://brakemanscanner.org/docs/confidence/) (doc)
- [bundler-audit, GitHub](https://github.com/rubysec/bundler-audit) (doc)
- [ruby-advisory-db, GitHub](https://github.com/rubysec/ruby-advisory-db) (doc)
