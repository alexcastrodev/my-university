---
version: 1.0
updatedAt: 2026-12-23
title: "Active Storage: uploads, variantes e upload direto"
summary: Quem pode abrir o link, o que acontece com o arquivo antigo e o que um usuário consegue enviar. As decisões que o Active Storage deixa para você, com medições.
---
## Objective

O Active Storage liga arquivos a registros e guarda os bytes fora do banco, em um disco ou em um
serviço como o S3. Ele resolve bem o caso comum e deixa decisões que aparecem depois: quem pode abrir
o link, o que acontece com o arquivo antigo, e o que um usuário pode enviar. Este concept mostra cada
uma com medições. Testado em Rails 8.1.4.1, image_processing 2.3.1 e ruby-vips 2.3.0, com o serviço de
disco.

## Use Cases

- Uma foto de capa com miniatura.
- Enviar arquivos grandes sem ocupar uma thread do Puma.
- Documentos privados, como notas fiscais.
- Descobrir por que a conta do armazenamento só cresce.

## Deep Dive

### Duas tabelas e um serviço

```bash
bin/rails active_storage:install && bin/rails db:migrate
```

```ruby
class Task < ApplicationRecord
  has_one_attached :cover do |cover|
    cover.variant :thumb, resize_to_limit: [300, 300]
  end
  has_many_attached :files
end
```

A tabela `tasks` não muda. O blob é a descrição do arquivo (nome, tipo, tamanho, checksum) e o
attachment o liga ao registro. Por isso uma lista tem o problema de N+1 em dobro. Com 8 tarefas, 17
consultas viraram 5:

```ruby
Task.all.each { |task| task.cover.filename if task.cover.attached? }                 # 17 queries
Task.with_attached_cover.each { |task| task.cover.filename if task.cover.attached? } # 5 queries
```

### Variantes: feitas uma vez, quando alguém pede

```erb
<%= image_tag task.cover.variant(:thumb) %>
```

A primeira requisição cria a imagem, e as seguintes a reaproveitam. Com uma foto de 3000 por 2000:

| | Tempo | Tamanho |
| --- | --- | --- |
| Original | | 2.133.021 bytes |
| Primeira `thumb` | 132,7 ms | 8.792 bytes |
| As seguintes | 1,1 ms | 8.792 bytes |

Uma página com 30 fotos novas faria esse trabalho 30 vezes na primeira visita. Acrescente
`preprocessed: true` à variante para criá-la em um job logo depois do upload.

Uma armadilha encontrada nos testes: com o `image_processing` 2, a gem `ruby-vips` precisa estar no seu
Gemfile. Sem ela, o Rails só escreve um aviso no log, e a variante falha com uma mensagem que não
explica nada, `undefined method 'new' for nil`.

```ruby
gem "image_processing", "~> 2.0"
gem "ruby-vips", "~> 2.3"
```

A máquina também precisa da biblioteca `libvips`.

### Valide, porque nada é validado

O Active Storage aceita qualquer arquivo. No teste, um `q.exe` deixou o registro válido. Escreva as
regras:

```ruby
validate :cover_is_acceptable

def cover_is_acceptable
  return unless cover.attached?

  errors.add(:cover, "is too big") if cover.blob.byte_size > 1.megabyte
  unless cover.blob.content_type.in?(%w[image/jpeg image/png image/webp])
    errors.add(:cover, "must be a JPEG, PNG or WebP")
  end
end
```

O tipo não é simplesmente o que o navegador diz. Um arquivo HTML enviado como `photo.jpg`, com o tipo
`image/jpeg`, foi gravado como `text/html`, porque o Rails olha o conteúdo. E, ao ser servido, veio como
download de `application/octet-stream`, então o script lá dentro não rodou no seu domínio. Mantenha essa
lista de tipos seguros como está.

Com upload direto essa conferência muda, como mostrado mais abaixo.

### O link não pergunta quem é você

O `url_for(task.cover)` gera um endereço com um identificador assinado. Ninguém consegue adivinhar outro:
um link alterado devolveu 404. Mas **quem tem o link consegue abrir**, sem login e sem data de validade. O
endereço redireciona para o serviço com uma URL que dura 5 minutos, e uma nova visita cria outra.

Para algo privado, use o seu próprio controller:

```ruby
class InvoicesController < ApplicationController
  def show
    invoice = Current.user.invoices.find(params[:id])
    redirect_to invoice.pdf.url(disposition: :attachment), allow_other_host: true
  end
end
```

E feche as rotas padrão, se tudo for privado, com `config.active_storage.draw_routes = false`.

Há duas formas de servir:

- **Redirecionamento**, o padrão. O Rails responde `302`, e o arquivo vem do S3. Leve para o seu servidor.
- **Proxy**. Os bytes passam pelo Rails, com `Cache-Control: public, immutable`. É feito para ter uma CDN na
  frente. Sem a CDN, cada download ocupa uma thread.

### Upload direto

Em um formulário normal, um arquivo de 200 MB passa pelo seu servidor antes de chegar ao S3. Com
`direct_upload: true`, não passa:

```erb
<%= form.file_field :cover, direct_upload: true %>
```

O que acontece, passo a passo:

1. O JavaScript calcula o checksum e pede permissão: `POST
   /rails/active_storage/direct_uploads`.
2. O Rails cria o blob e devolve um `signed_id` e uma URL temporária.
3. O navegador envia os bytes para essa URL.
4. O formulário é enviado com o `signed_id`, não com o arquivo.

O checksum é conferido: com bytes diferentes, a resposta foi `422`, e com os certos, `204`. No S3, você
precisa configurar o CORS para aceitar `PUT` do seu domínio.

Dois cuidados. Essa rota aceita qualquer pessoa, sem login, então coloque um limite nela. E no passo 2 o
tamanho e o tipo são **declarados** pelo navegador: o conteúdo só é examinado depois, quando o arquivo é
anexado e analisado.

### O que fica para trás

```ruby
task.cover.attach(new_file) # the old one is deleted in a job (PurgeJob)
task.destroy                # files deleted in jobs
task.delete                 # nothing is deleted: the attachment and the file remain
```

O `delete` e o `delete_all` pulam os callbacks, e uploads diretos cujo formulário nunca foi enviado também
deixam arquivos. Limpe com um job recorrente:

```ruby
ActiveStorage::Blob.unattached.where(created_at: ..2.days.ago).find_each(&:purge_later)
```

Uma diferença no `has_many_attached`: o `attach` acrescenta, e atribuir **substitui**. Um registro com dois
arquivos, depois de `task.update(files: [third])`, ficou com um. Em um formulário de edição, envie o
`signed_id` dos que devem ficar.

## Trade-offs

- **Disco local só funciona com um servidor.** Com dois, metade das requisições não encontra o arquivo. Em um
  container, sem volume, os arquivos somem no próximo deploy.
- **Processar imagens custa CPU e memória.** Fazer isso no processo web compete com as requisições. Um worker
  separado, ou um serviço externo de imagens, isola esse custo.
- **Arquivos de desconhecidos são um risco.** Bibliotecas que abrem imagens e PDFs já tiveram falhas sérias.
  Mantenha a `libvips` atualizada, limite tipos e tamanhos, e use um antivírus se os usuários trocam arquivos.
- **Trocar de serviço não é só configuração.** Cada blob lembra onde foi guardado. Para migrar, use o serviço de
  espelho (mirror), copie os antigos e só então troque.

## Documentation Links

- [Active Storage Overview, Rails Guides](https://guides.rubyonrails.org/active_storage_overview.html) (doc)
- [Configuring Rails Applications, Rails Guides](https://guides.rubyonrails.org/configuring.html) (doc)
- [File Upload Cheat Sheet, OWASP](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html) (doc)
