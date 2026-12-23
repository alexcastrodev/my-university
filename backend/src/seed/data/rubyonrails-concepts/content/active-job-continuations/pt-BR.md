---
version: 1.0
updatedAt: 2026-12-23
title: "Continuações no Active Job"
summary: Um job de uma hora interrompido por um deploy recomeça do zero. Com continuações, um worker derrubado de verdade processou 40 itens em 40 passos, contra 76 do job comum. Como funciona e o que não resolve.
---
## Objective

Cada deploy reinicia os workers. Um job de uma hora, interrompido no minuto 50, começa de novo do início, e com vários deploys por dia
pode nunca terminar. O Rails 8.1 trouxe as continuações: um job dividido em etapas, que guarda a posição e continua dali. Este concept
mostra o mecanismo com um worker interrompido de verdade, e o que ele não resolve. Testado em Rails 8.1.4.1 com Solid Queue 1.7.2.

## Use Cases

- Importar um arquivo com centenas de milhares de linhas.
- Preencher uma coluna nova em uma tabela grande.
- Uma sequência de etapas em que repetir as primeiras é caro.
- Permitir deploys a qualquer hora, sem esperar os jobs.

## Deep Dive

### Um job com etapas

```ruby
class ImportJob < ApplicationJob
  include ActiveJob::Continuable

  def perform(import_id)
    @import = Import.find(import_id) # always runs, also when resuming

    step(:validate) { @import.validate! }

    step(:process) do |step|
      @import.records.find_each(start: step.cursor) do |record|
        record.process
        step.advance! from: record.id
      end
    end

    step(:finish) { @import.finish! }
  end
end
```

Uma etapa que terminou não roda de novo. Dentro de uma etapa, o cursor diz até onde ela chegou. O `advance! from: record.id` guarda o id
seguinte, e o `find_each(start:)` começa ali.

O que está fora das etapas roda a cada execução. Carregue dados ali, e não coloque efeitos.

### O teste: interromper de verdade

Dois jobs com 40 itens, de 0,1 s cada, um comum e um com continuação. No meio, o processo do Solid Queue recebeu um `TERM`, como em um
deploy, e depois outro processo subiu:

| | Job comum | Com continuação |
| --- | --- | --- |
| Item em que estava depois da parada | 36 | 16 |
| Onde recomeçou | 1 | 17 |
| Itens processados no total | 76 | 40 |
| Itens repetidos | 36 | 0 |

O job comum usou todo o prazo de espera (2 segundos no teste) tentando terminar, foi cortado, e começou do zero. O outro percebeu a parada
no item seguinte e saiu logo, voltando para a fila com a posição:

```ruby
{ "continuation" => { "completed" => ["validate"], "current" => ["process", 17] },
  "resumptions" => 0 }
```

E o `validate` rodou uma vez só.

### Onde ele pode parar

O job não é interrompido em qualquer ponto. Ele pergunta para a fila "você está parando?" a cada ponto de verificação: entre etapas, e a cada
`advance!`, `set!` ou `checkpoint!`. Duas consequências:

- O tempo entre dois pontos precisa ser menor que o prazo de espera da fila. No Solid Queue são 5 segundos por padrão
  (`shutdown_timeout`).
- Uma etapa sem cursor que leva 10 minutos não está protegida. Divida, ou aceite que ela recomece.

Para uma etapa longa que não dá para dividir, o `isolated: true` faz com que ela rode em uma execução própria, com o progresso anterior já
salvo:

```ruby
step :call_slow_service, isolated: true
```

### Quando há um erro

Se o job avançou e depois falhou, ele é retomado da última posição, em vez de perder o progresso. Se falhar de novo **sem avançar**, o erro
sobe como em qualquer job:

```
i0, i1, i2, i3 fails > resumes at i3 > fails again > RuntimeError
```

Então um item defeituoso não causa um laço infinito, e também para o resto. Se uma linha ruim não deve impedir as outras, trate o erro dentro do
laço e registre a linha.

Há limites que você pode configurar:

```ruby
self.max_resumptions = 10
self.resume_options = { wait: 30.seconds }
```

### Repetir ainda é possível

A posição é salva quando o job **para de forma ordenada**. Com um `kill -9`, falta de memória ou uma máquina que desliga, o progresso daquela
execução se perde, e os itens rodam de novo a partir do último ponto salvo. Além disso, entre processar um item e chamar `advance!` há um espaço em
que o job pode cair.

Então cada item ainda precisa ser idempotente, ou seja, rodar duas vezes deve ter o mesmo efeito de uma:

```ruby
Contact.upsert_all(rows, unique_by: :email)
```

A continuação reduz trabalho repetido. Ela não garante "exatamente uma vez".

### Antes do 8.1, ou como alternativa

Outra forma de ter o mesmo resultado é dividir o trabalho: um job lista os lotes e enfileira um job pequeno por lote. Isso dá paralelismo, e cada um
falha sozinho. A continuação é melhor quando a ordem importa, ou quando milhares de jobs pequenos encheriam a fila.

## Trade-offs

- **A fila precisa colaborar.** O adaptador tem que dizer que está parando. O Solid Queue faz isso; para outros, confira a versão.
- **Mudar as etapas com jobs no meio é uma migração.** Os nomes das etapas concluídas estão na fila. Renomear ou reordenar durante um deploy confunde
  um job que está voltando. Crie uma classe nova para uma mudança grande.
- **O cursor segue a ordem do id.** O `find_each(start:)` funciona porque os ids crescem. Uma lista ordenada por outra coluna precisa de outro cursor.
- **Um ponto de verificação por item tem custo.** Ele é pequeno, e em um laço de milhões aparece. Processe em lotes de 500 e avance uma vez por lote.

## Documentation Links

- [ActiveJob::Continuation, Rails API](https://api.rubyonrails.org/classes/ActiveJob/Continuation.html) (doc)
- [Active Job Basics, Rails Guides](https://guides.rubyonrails.org/active_job_basics.html) (doc)
- [Ruby on Rails 8.1 Release Notes, Rails Guides](https://guides.rubyonrails.org/8_1_release_notes.html) (doc)
- [Solid Queue, README](https://github.com/rails/solid_queue) (doc)
