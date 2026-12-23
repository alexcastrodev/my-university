---
version: 1.0
updatedAt: 2026-12-23
title: "Stimulus, import maps e Propshaft"
summary: JavaScript em Rails sem Node e sem bundler. O que faz cada uma das três peças, por que um timer sobrevive à navegação com Turbo, e onde esse caminho deixa de valer a pena.
---
## Objective

Uma aplicação Rails nova tem JavaScript sem Node, sem bundler e sem etapa de build em desenvolvimento. Três
peças tornam isso possível: o Propshaft entrega os arquivos, o import map diz onde está cada módulo, e o
Stimulus liga comportamento ao HTML. Este concept mostra o que cada uma faz e onde está o limite. Testado em
Rails 8.1.4.1, stimulus-rails 1.3.4 e Chromium 156.

## Use Cases

- Um contador de caracteres, um menu ou um botão "copiar" em uma página renderizada no servidor.
- Entender por que um evento dispara duas vezes depois de navegar com o Turbo.
- Usar um pacote do npm sem `package.json`.
- Decidir se o projeto precisa de um bundler.

## Deep Dive

### Propshaft: nomes com impressão digital

Em produção, o `bin/rails assets:precompile` copia cada arquivo com parte do hash do conteúdo no nome, e grava um
manifesto:

```json
{ "application.js": { "digested_path": "application-bfcdf840.js" } }
```

Quando o conteúdo muda, o nome muda. Por isso o navegador pode guardar o arquivo por um ano. Na view, use sempre o
helper, que conhece o nome final:

```erb
<%= image_tag "logo.svg" %>
```

Um asset que não existe dá erro na hora, e não uma imagem quebrada:
`Propshaft::MissingAssetError: The asset 'nothing.js' was not found in the load path.`

Ele também troca os `url(...)` do seu CSS pelos nomes finais. Não minifica, não junta arquivos, e não converte
TypeScript nem Sass.

### Import map: de um nome para um endereço

Os navegadores entendem `import`, mas não um nome como `"@hotwired/stimulus"`. O import map traduz:

```ruby
# config/importmap.rb
pin "application"
pin "@hotwired/turbo-rails", to: "turbo.min.js"
pin "@hotwired/stimulus", to: "stimulus.min.js"
pin_all_from "app/javascript/controllers", under: "controllers"
```

O helper `javascript_importmap_tags` escreve o resultado na página:

```html
<script type="importmap">{
  "imports": {
    "application": "/assets/application-bfcdf840.js",
    "@hotwired/stimulus": "/assets/stimulus.min-4b1e420e.js"
  }
}</script>
<link rel="modulepreload" href="/assets/application-bfcdf840.js">
<script type="module">import "application"</script>
```

O ganho aparece em um deploy. Se só um controller mudou, só aquele arquivo é baixado de novo. Com um bundle, uma
linha alterada invalida tudo.

Para usar um pacote, o `bin/importmap pin` baixa o arquivo para `vendor/javascript`, e ele vai para o Git. O
`bin/importmap audit` e o `bin/importmap outdated` procuram vulnerabilidades e versões novas.

### Stimulus: comportamento que acompanha o HTML

```html
<div data-controller="counter" data-counter-max-value="20">
  <input data-counter-target="input" data-action="input->counter#update">
  <span data-counter-target="output"></span>
</div>
```

```js
// app/javascript/controllers/counter_controller.js
import { Controller } from "@hotwired/stimulus"

export default class extends Controller {
  static targets = [ "input", "output" ]
  static values = { max: { type: Number, default: 10 } }

  update() {
    this.outputTarget.textContent = this.maxValue - this.inputTarget.value.length
  }
}
```

Com "hello" digitado, a saída foi `15`. O HTML diz qual controller usa, de quais elementos precisa e qual evento chama
qual método. Lendo a página, você sabe o que acontece.

Os `values` chegam convertidos para o tipo declarado. Quando o atributo muda, o `maxValueChanged` é chamado, então o
servidor consegue controlar o componente só mudando o HTML.

### connect e disconnect são o ponto central

O Turbo troca a página sem recarregar o documento. Um `addEventListener` em `window` ou um timer criado em uma página
continua vivo na seguinte, e aparece em dobro quando você volta. O Stimulus avisa quando o elemento entra e sai:

```js
connect() {
  this.timer = setInterval(() => this.refresh(), 5000)
}

disconnect() {
  clearInterval(this.timer)
}
```

No teste no navegador, a sequência foi:

| Ação | Chamadas |
| --- | --- |
| Abrir a página | `connect` |
| Ir para outra página com o Turbo | `disconnect`, e o timer parou |
| Usar o botão "voltar" | `connect` |
| Inserir HTML com `data-controller` | `connect` no elemento novo |

A última linha é o que faz o Stimulus combinar com Streams e Frames: o HTML que chega depois já funciona, sem chamar uma
função de inicialização.

Daí sai uma regra: tudo que é criado no `connect` é desfeito no `disconnect`.

Outro detalhe do teste: o botão "voltar" mostra uma **cópia** da página como ela estava. Um atributo alterado por
JavaScript antes de sair voltou alterado. Escreva o `connect` de um jeito que ele possa rodar sobre um HTML que ele mesmo
já mudou.

### Quando um nome está errado

`data-controller="missing"`, sem arquivo, **não mostra erro nenhum**. O console ficou vazio. Se nada acontece, confira
primeiro o nome: `date_picker_controller.js` vira `date-picker`, e `admin/menu_controller.js` vira `admin--menu`.

## Trade-offs

- **Muitos arquivos pequenos.** Sem bundle, cada módulo é uma requisição. Com HTTP/2 e `modulepreload` isso vai bem com
  dezenas; com centenas, um bundler ganha.
- **Sem JSX, sem TypeScript, sem tree shaking.** Se você precisa de algum deles, use o `jsbundling-rails` com o esbuild. O
  Propshaft continua entregando o resultado.
- **Nem todo pacote do npm funciona.** O pacote precisa ter uma versão em módulo ES que rode no navegador. Alguns que
  dependem de muitos outros viram uma lista longa de pins.
- **Stimulus não é para estado grande.** Ele guarda o estado no HTML, o que é ótimo para comportamentos pequenos. Um editor
  ou um quadro com dezenas de partes sincronizadas pede outra ferramenta naquela página.

## Documentation Links

- [Stimulus Handbook](https://stimulus.hotwired.dev/handbook/introduction) (doc)
- [Lifecycle Callbacks, Stimulus Reference](https://stimulus.hotwired.dev/reference/lifecycle-callbacks) (doc)
- [importmap-rails, README](https://github.com/rails/importmap-rails) (doc)
- [Propshaft, README](https://github.com/rails/propshaft) (doc)
