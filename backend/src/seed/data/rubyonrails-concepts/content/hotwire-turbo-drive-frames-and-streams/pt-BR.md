---
version: 1.0
updatedAt: 2026-12-23
title: "Hotwire: Turbo Drive, Frames e Streams"
summary: As quatro ferramentas do Turbo vistas pela requisição que cada uma faz, em um navegador real. Quando escolher cada uma, e o que significam Content missing e o formulário que não faz nada.
---
## Objective

O Hotwire envia HTML em vez de JSON, e deixa o servidor no controle da tela. A parte
principal, o Turbo, tem quatro ferramentas: Drive, Frames, Streams e atualização de
página. Este concept mostra a requisição que cada uma faz, quando escolher cada uma, e os
erros que aparecem quando o servidor responde do jeito errado. Testado no Chromium 156
com turbo-rails 2.0.23 (Turbo 8.0.23) e Rails 8.1.4.1.

## Use Cases

- Editar um item dentro de uma lista sem sair da página.
- Atualizar um contador e uma lista depois de enviar um formulário.
- Mostrar para todos em uma página o que outra pessoa acabou de mudar.
- Entender o "Content missing" ou um formulário que não faz nada.

## Deep Dive

### Drive: a página muda, o documento fica

O Turbo Drive intercepta links e formulários, busca a próxima página e troca o `<body>`.
Você escreve Rails normal. Para provar, o teste deixou uma marca em `window` e clicou em
um link para outra página:

```ruby
page.execute_script("window.marker = 1")
click_on "Details"
page.evaluate_script("window.marker") # => 1
```

A marca sobreviveu, então o navegador não carregou um documento novo. É por isso que a
navegação é rápida, e que variáveis globais e timers também sobrevivem. Código que espera
uma página nova a cada clique precisa mudar: coloque em um controller Stimulus, que
conecta e desconecta junto com o elemento.

### O contrato com o formulário

O Drive precisa do código de status para saber o que fazer:

| Resultado | Resposta |
| --- | --- |
| Sucesso | redirecionamento, `303 See Other` |
| Erro de validação | página com `422` |

```ruby
def create
  @task = Task.new(params.expect(task: [:title]))
  if @task.save
    redirect_to tasks_path, status: :see_other
  else
    render :index, status: :unprocessable_content
  end
end
```

Sem o `status:` no `render`, a resposta é 200. A tela não muda, o usuário não vê mensagem
nenhuma, e o único sinal está no console:

```
Error: Form responses must redirect to another location
```

Para `DELETE`, use sempre 303. Um 302 funcionou no laboratório porque o formulário do Rails
envia um `POST` com `_method=delete`, e os navegadores transformam um 302 depois de um
`POST` em `GET`. Em uma requisição `DELETE` de verdade o método pode ser mantido, e a
próxima página receberia um `DELETE`.

### Frames: um pedaço com navegação própria

Um frame limita links e formulários a um pedaço da página. O mesmo helper vai na lista e
na página de edição:

```erb
<%# _task.html.erb %>
<%= turbo_frame_tag task do %>
  <span class="title"><%= task.title %></span>
  <%= link_to "Edit", edit_task_path(task) %>
  <%= link_to "Details", task_path(task), data: { turbo_frame: "_top" } %>
<% end %>

<%# edit.html.erb %>
<%= turbo_frame_tag @task do %>
  <%= render "form", task: @task %>
<% end %>
```

Clicar em "Edit" envia o cabeçalho `Turbo-Frame: task_1`, e só aquele pedaço é trocado. O
endereço no navegador continua o mesmo. Para uma requisição com esse cabeçalho, o
`turbo-rails` usa um layout mínimo: a lista com 50 tarefas tinha 11.013 bytes, e a
resposta da edição, 406.

Se a resposta não tem um frame com o mesmo id, o usuário vê "Content missing". Em geral é
um link que deveria sair do frame: use `data: { turbo_frame: "_top" }`, como em "Details".

Um frame também pode carregar sozinho, só quando fica visível:

```erb
<%= turbo_frame_tag "comments", src: comments_path, loading: :lazy do %>
  Loading...
<% end %>
```

Isso tira uma parte lenta da primeira resposta. Cada frame desses é mais uma requisição,
então vinte deles em uma página são um problema novo.

### Streams: vários pedaços de uma vez

Quando uma ação muda lugares diferentes, responda com instruções:

```ruby
respond_to do |format|
  format.turbo_stream
  format.html { redirect_to tasks_path, status: :see_other }
end
```

```erb
<%# create.turbo_stream.erb %>
<%= turbo_stream.append "tasks", @task %>
<%= turbo_stream.update "count", "#{Task.count} tasks" %>
<%= turbo_stream.replace "form", partial: "tasks/form", locals: { task: Task.new } %>
```

O que viaja é HTML com uma ação e um alvo, com o tipo `text/vnd.turbo-stream.html`:

```html
<turbo-stream action="update" target="count"><template>51 tasks</template></turbo-stream>
```

Mantenha o `format.html`. Ele atende quem está sem JavaScript e deixa simples o teste de
requisição. O Turbo só pede um stream no envio de formulários; um link `GET` precisa de
`data-turbo-stream`.

### Atualização de página: avise que mudou

Streams têm um custo: cada ação descreve quais partes da tela mudam, e essa lista fica
desatualizada. Com o morphing, o servidor só avisa que algo mudou, e cada navegador pede a
página de novo e aplica as diferenças:

```ruby
class Task < ApplicationRecord
  broadcasts_refreshes
end
```

```erb
<%# board.html.erb %>
<% turbo_refreshes_with method: :morph, scroll: :preserve %>
<%= turbo_stream_from "tasks" %>
<input id="draft" data-turbo-permanent>
```

Para as tags chegarem, o layout precisa de `<%= yield :head %>` dentro do `<head>`. No
teste, uma tarefa criada fora do navegador apareceu na página, e o texto que estava sendo
digitado em `draft` ficou lá. É o `data-turbo-permanent` que protege esse campo.

Cada pessoa renderiza a página com a própria sessão, então ninguém recebe HTML feito para
outro usuário. Em troca, uma mudança com 500 pessoas na página causa 500 requisições.

### Qual escolher

Comece pelo topo e desça só quando não bastar:

1. **Drive**, com um redirecionamento normal.
2. **Redirecionamento com morphing**, se perder a posição da rolagem incomoda.
3. **Frame**, se um pedaço tem vida própria, como a edição no lugar.
4. **Stream**, se uma ação muda pedaços distantes.
5. **Broadcast**, se outras pessoas precisam ver sem recarregar.

## Trade-offs

- **A tela depende da rede.** Cada interação é uma ida e volta ao servidor. Para um editor
  de desenho ou uso sem conexão, uma aplicação no cliente serve melhor.
- **Ids são um contrato que ninguém confere.** Renomear um `target` quebra o stream sem
  erro no servidor. Use `dom_id` e cubra os caminhos principais com um teste de sistema.
- **Broadcast precisa de infraestrutura.** Ele usa o Action Cable, e o adaptador `async` só
  alcança o mesmo processo. Em produção, com um console ou um job em outro processo, você
  precisa do Solid Cable ou do Redis.
- **O nome do stream é assinado, não autorizado.** O `turbo_stream_from` impede inventar um
  nome, mas quem o recebeu pode continuar ouvindo. Renderize só para quem pode ver os
  dados, e use o registro no nome, como `turbo_stream_from @project`.

## Documentation Links

- [Turbo Drive, Turbo Handbook](https://turbo.hotwired.dev/handbook/drive) (doc)
- [Turbo Frames, Turbo Handbook](https://turbo.hotwired.dev/handbook/frames) (doc)
- [Turbo Streams, Turbo Handbook](https://turbo.hotwired.dev/handbook/streams) (doc)
- [Smooth page refreshes with morphing, Turbo Handbook](https://turbo.hotwired.dev/handbook/page_refreshes) (doc)
- [turbo-rails, README](https://github.com/hotwired/turbo-rails) (doc)
