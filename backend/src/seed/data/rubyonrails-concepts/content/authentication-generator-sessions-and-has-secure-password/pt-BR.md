---
version: 1.0
updatedAt: 2026-12-23
title: "Gerador de autenticação, sessões e has_secure_password"
summary: O login que o Rails gera, da senha ao cookie. Por que 190 ms contra 0,1 ms entregam quem tem conta, como a sessão no banco permite encerrar o acesso, e o que você ainda precisa acrescentar.
---
## Objective

Desde a versão 8.0, o Rails gera um login completo: usuário, sessões no banco e
redefinição de senha. É pouco código e ele mora na sua aplicação, então você precisa
entendê-lo. Este concept acompanha um login da senha até o cookie, mostra os ataques que
o código gerado já evita, e completa o que ele deixa de fora. Testado em Rails 8.1.4.1
com bcrypt 3.1.22.

## Use Cases

- Colocar login em uma aplicação nova sem uma gem grande.
- Revisar um login feito à mão em busca das falhas mais comuns.
- Desconectar um usuário de todos os aparelhos depois de trocar a senha.
- Decidir entre o gerador, o Devise e um provedor de identidade externo.

## Deep Dive

### O que é gerado

```bash
bin/rails generate authentication
bin/rails db:migrate
```

Isso cria os models `User`, `Session` e `Current`, os controllers de sessão e de senha, o
mailer, as views, os testes e o concern `Authentication`. O concern fecha a aplicação
inteira, e cada controller abre o que é público:

```ruby
class SessionsController < ApplicationController
  allow_unauthenticated_access only: %i[ new create ]
```

Essa direção importa. Se você esquecer a linha, uma página pede login. No desenho
contrário, se você esquecer, uma página privada fica pública.

### A senha: lenta de propósito

O `has_secure_password` guarda só um hash bcrypt em `password_digest`. A mesma senha dá
resultados diferentes, porque cada hash tem o próprio salt:

```ruby
BCrypt::Password.create("password") # => "$2a$12$fq97oT6YoUkFQhTZEUi7lu..."
BCrypt::Password.create("password") # => "$2a$12$/kMVJTlM4Y4b1cU44rXd1O..."
```

O `12` é o custo: cada passo dobra o trabalho. No laboratório, um hash levou 193 ms. O
usuário não percebe, e quem tenta bilhões de palpites em um banco roubado percebe. Nos
testes, o Rails baixa o custo para o mínimo.

Só três coisas são validadas para você:

```ruby
User.new                                                # Password can't be blank
User.new(password: "a" * 73)                            # Password is too long
User.new(password: "abc", password_confirmation: "abd") # Password confirmation doesn't match Password
```

O limite é de 72 **bytes**, não caracteres: 40 letras `é` já foram recusadas. Uma senha
de uma letra é aceita, então o tamanho mínimo é tarefa sua.

### O tempo de resposta também fala

Este login parece correto, e conta para um atacante quais e-mails têm conta:

```ruby
user = User.find_by(email_address: params[:email_address])
user&.authenticate(params[:password])
```

Quando o usuário não existe, não há hash para calcular. O `authenticate_by`, usado pelo
código gerado, faz o trabalho nos dois casos. Média de cinco tentativas com senha
errada:

| | E-mail existe | E-mail não existe |
| --- | --- | --- |
| `find_by` e `authenticate` | 190,5 ms | 0,1 ms |
| `authenticate_by` | 191,3 ms | 190,8 ms |

As mensagens seguem a mesma ideia: "Try another email address or password", sem dizer
qual dos dois está errado.

### A sessão é uma linha

Depois do login, o Rails cria um registro e guarda o id dele em um cookie assinado:

```ruby
def start_new_session_for(user)
  user.sessions.create!(user_agent: request.user_agent, ip_address: request.remote_ip).tap do |session|
    Current.session = session
    cookies.signed.permanent[:session_id] = { value: session.id, httponly: true, same_site: :lax }
  end
end
```

O `signed` impede trocar o id: um cookie adulterado foi tratado como desconectado. O
`httponly` o esconde do JavaScript. E como a sessão está no banco, o servidor consegue
encerrá-la. No laboratório, depois de `session.destroy`, a requisição seguinte com o
mesmo cookie foi redirecionada para o login. Isso dá uma lista de aparelhos, e o "sair de
todos os lugares" em uma linha:

```ruby
Current.user.sessions.where.not(id: Current.session.id).destroy_all
```

### Redefinição de senha sem tabela

O link leva um token assinado, válido por 15 minutos:

```ruby
token = user.password_reset_token
User.find_by_password_reset_token(token)   # => the user

# 16 minutes later                         # => nil
# after the password changes               # => nil
```

O segundo `nil` vem do desenho: parte do salt da senha atual entra no token, então usá-lo
uma vez o invalida. A action `update` gerada também destrói todas as sessões do usuário,
o que desconecta quem tinha roubado a senha.

### O que você precisa acrescentar

**Cadastro.** O gerador não cria, porque cada produto tem as próprias regras:

```ruby
class RegistrationsController < ApplicationController
  allow_unauthenticated_access
  rate_limit to: 10, within: 3.minutes, only: :create

  def new = @user = User.new

  def create
    @user = User.new(params.expect(user: [ :email_address, :password, :password_confirmation ]))

    if @user.save
      start_new_session_for @user
      redirect_to after_authentication_url
    else
      render :new, status: :unprocessable_content
    end
  end
end
```

**Validações.** O e-mail tem índice único, mas sem validação um repetido vira exceção:

```ruby
validates :email_address, presence: true, uniqueness: true
validates :password, length: { minimum: 12 }, allow_nil: true
```

O `allow_nil` permite editar o perfil sem digitar a senha de novo.

**Um fim para a sessão.** O cookie criado em 2026 vencia em 2046: `permanent` significa
20 anos, e a linha nunca expira. Coloque o limite no servidor:

```ruby
class Session < ApplicationRecord
  belongs_to :user
  scope :active, -> { where(created_at: 30.days.ago..) }
end

# in the Authentication concern
Session.active.find_by(id: cookies.signed[:session_id])
```

Com essa mudança, o mesmo cookie parou de funcionar depois de 31 dias. Um job recorrente
pode apagar as linhas antigas. Mude também a conexão do Action Cable: o gerador escreve
outro `Session.find_by` lá.

**HTTPS.** Confira se `config.force_ssl = true` está ativo no `production.rb`. Ele também
marca os cookies como `secure`, para nunca viajarem em HTTP simples.

**Pedir a senha de novo.** Para uma mudança sensível, o `password_challenge` compara com
a senha atual:

```ruby
user.update(password: "new passphrase", password_challenge: "wrong")
user.errors.full_messages # => ["Password challenge is invalid"]
```

### O limite que pode não existir

O login aceita 10 tentativas a cada 3 minutos. O contador fica no cache, então depende do
armazenamento. Com `:null_store`, o padrão nos testes, 11 tentativas passaram sem
bloqueio. Com um armazenamento de verdade, a décima primeira recebeu "Try again later.".
Em produção, um armazenamento em memória conta separado em cada processo; use um
compartilhado, como o Solid Cache ou o Redis.

## Trade-offs

- **O código é seu, e as atualizações também.** Atualizar uma gem traz correções. O código
  gerado no ano passado não muda sozinho, então acompanhe o gerador nas notas de versão.
- **O gerador para na senha.** Confirmação de e-mail, dois fatores, login social e
  bloqueio de conta não estão lá. Se você precisa de vários deles, o Devise ou um provedor
  de identidade custa menos do que escrever cada um.
- **O bcrypt é um bom padrão, não o mais novo.** O OWASP recomenda o Argon2id para
  sistemas novos e aceita o bcrypt com custo 10 ou maior e o limite de 72 bytes.
- **Uma consulta por requisição.** Ler a sessão no banco é o que permite revogá-la. Um
  token autocontido evita a consulta e, em troca, continua válido até vencer.

## Documentation Links

- [Securing Rails Applications: Authentication, Rails Guides](https://guides.rubyonrails.org/security.html) (doc)
- [ActiveModel::SecurePassword, Rails API](https://api.rubyonrails.org/classes/ActiveModel/SecurePassword/ClassMethods.html) (doc)
- [ActiveRecord::SecurePassword: authenticate_by, Rails API](https://api.rubyonrails.org/classes/ActiveRecord/SecurePassword/ClassMethods.html) (doc)
- [Password Storage Cheat Sheet, OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) (doc)
- [Session Management Cheat Sheet, OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) (doc)
