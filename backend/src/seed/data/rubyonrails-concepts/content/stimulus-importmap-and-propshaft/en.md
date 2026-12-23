---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

A new Rails application has JavaScript without Node, without a bundler and without a build step
in development. Three parts make this possible: Propshaft delivers the files, the import map says
where each module is, and Stimulus connects behaviour to the HTML. This concept shows what each
one does and where the limit is. Tested on Rails 8.1.4.1, stimulus-rails 1.3.4 and Chromium 156.

## Use Cases

- A character counter, a menu or a "copy" button in a server-rendered page.
- Understanding why an event fires twice after navigating with Turbo.
- Using an npm package without `package.json`.
- Deciding whether the project needs a bundler.

## Deep Dive

### Propshaft: names with a fingerprint

In production, `bin/rails assets:precompile` copies each file with part of its content hash in the
name, and writes a manifest:

```json
{ "application.js": { "digested_path": "application-bfcdf840.js" } }
```

When the content changes, the name changes. So the browser can keep the file for a year. In the
view, always use the helper, which knows the final name:

```erb
<%= image_tag "logo.svg" %>
```

An asset that does not exist gives an error immediately, and not a broken image:
`Propshaft::MissingAssetError: The asset 'nothing.js' was not found in the load path.`

It also changes the `url(...)` of your CSS to the final names. It does not minify, does not join files, and does not convert TypeScript or
Sass.

### Import map: from a name to an address

Browsers understand `import`, but not a name such as `"@hotwired/stimulus"`. The import map
translates it:

```ruby
# config/importmap.rb
pin "application"
pin "@hotwired/turbo-rails", to: "turbo.min.js"
pin "@hotwired/stimulus", to: "stimulus.min.js"
pin_all_from "app/javascript/controllers", under: "controllers"
```

The `javascript_importmap_tags` helper writes the result on the page:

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

The gain appears on a deploy. If only one controller changed, only that file is downloaded again.
With a bundle, one changed line invalidates everything.

To use a package, `bin/importmap pin` downloads the file to `vendor/javascript`, and it goes into
Git. `bin/importmap audit` and `bin/importmap outdated` look for vulnerabilities and new versions.

### Stimulus: behaviour that follows the HTML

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

With "hello" typed, the output was `15`. The HTML says which controller it uses, which elements it
needs and which event calls which method. Reading the page, you know what happens.

`values` arrive converted to the declared type. When the attribute changes, `maxValueChanged` is
called, so the server can control the component just by changing the HTML.

### connect and disconnect are the point

Turbo changes the page without reloading the document. An `addEventListener` on `window` or a timer
created on one page is still alive on the next one, and appears twice when you come back. Stimulus
warns when the element enters and leaves:

```js
connect() {
  this.timer = setInterval(() => this.refresh(), 5000)
}

disconnect() {
  clearInterval(this.timer)
}
```

In the browser test, the sequence was:

| Action | Calls |
| --- | --- |
| Open the page | `connect` |
| Go to another page with Turbo | `disconnect`, and the timer stopped |
| Use the "back" button | `connect` |
| Insert HTML with `data-controller` | `connect` in the new element |

The last line is what makes Stimulus work with Streams and Frames: HTML that arrives later already
works, without calling an initialization function.

A rule follows from this: everything created in `connect` is undone in `disconnect`.

Another detail of the test: the "back" button shows a **copy** of the page as it was. An attribute
changed by JavaScript before leaving came back changed. Write `connect` so that it can run on HTML
that it has already changed.

### When a name is wrong

`data-controller="missing"`, without a file, **does not show any error**. The console was empty. If
nothing happens, check the name first: `date_picker_controller.js` becomes `date-picker`, and
`admin/menu_controller.js` becomes `admin--menu`.

## Trade-offs

- **Many small files.** Without a bundle, each module is a request. With HTTP/2 and
  `modulepreload` this is fine for dozens; with hundreds, a bundler wins.
- **No JSX, no TypeScript, no tree shaking.** If you need any of them, use `jsbundling-rails` with
  esbuild. Propshaft continues to deliver the result.
- **Not every npm package works.** The package needs an ES module version that runs in a browser.
  Some that depend on many others become a long list of pins.
- **Stimulus is not for large state.** It keeps the state in the HTML, which is great for small
  behaviours. An editor or a board with dozens of synchronized parts asks for another tool on that
  page.

## Documentation Links

- [Stimulus Handbook](https://stimulus.hotwired.dev/handbook/introduction) (doc)
- [Lifecycle Callbacks, Stimulus Reference](https://stimulus.hotwired.dev/reference/lifecycle-callbacks) (doc)
- [importmap-rails, README](https://github.com/rails/importmap-rails) (doc)
- [Propshaft, README](https://github.com/rails/propshaft) (doc)
