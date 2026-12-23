---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Hotwire sends HTML instead of JSON, and lets the server keep control of the screen.
Its main part, Turbo, has four tools: Drive, Frames, Streams and page refreshes. This
concept shows the request each one makes, when to choose each, and the errors that
appear when the server answers in the wrong way. Tested in Chromium 156 with
turbo-rails 2.0.23 (Turbo 8.0.23) and Rails 8.1.4.1.

## Use Cases

- Editing an item inside a list without leaving the page.
- Updating a counter and a list after sending one form.
- Showing to everyone on a page what another person just changed.
- Understanding "Content missing" or a form that does nothing.

## Deep Dive

### Drive: the page changes, the document stays

Turbo Drive intercepts links and forms, fetches the next page and replaces the
`<body>`. You write normal Rails. To prove it, the test left a mark in `window` and
clicked on a link to another page:

```ruby
page.execute_script("window.marker = 1")
click_on "Details"
page.evaluate_script("window.marker") # => 1
```

The mark survived, so the browser did not load a new document. That is why navigation
is fast, and why global variables and timers also survive. Code that assumes a
new page on each click needs to change: put it in a Stimulus controller, which
connects and disconnects with the element.

### The contract with the form

Drive needs the status code to know what to do:

| Result | Answer |
| --- | --- |
| Success | redirect, `303 See Other` |
| Validation error | page with `422` |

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

Without the `status:` in the `render`, the answer is 200. The screen does not change,
the user sees no message, and the only sign is in the console:

```
Error: Form responses must redirect to another location
```

For `DELETE`, always use 303. A 302 worked in the lab because the Rails form sends a
`POST` with `_method=delete`, and browsers turn a 302 after a `POST` into a `GET`. In
a real `DELETE` request the method can be kept, and the next page would receive a
`DELETE`.

### Frames: one piece with its own navigation

A frame limits links and forms to a piece of the page. The same helper goes in the
list and in the edit page:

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

Clicking on "Edit" sends the `Turbo-Frame: task_1` header, and only that piece is
replaced. The address in the browser stays the same. For a request with this header,
`turbo-rails` uses a minimal layout: the list with 50 tasks had 11,013 bytes, and the
edit answer had 406.

If the answer does not contain a frame with the same id, the user sees "Content
missing". It usually means a link that should leave the frame: use
`data: { turbo_frame: "_top" }`, as in "Details".

A frame can also load by itself, only when it becomes visible:

```erb
<%= turbo_frame_tag "comments", src: comments_path, loading: :lazy do %>
  Loading...
<% end %>
```

This takes a slow part out of the first response. Each lazy frame is one more
request, so twenty of them on a page is a new problem.

### Streams: several pieces at once

When one action changes different places, answer with instructions:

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

What travels is HTML with an action and a target, with the type
`text/vnd.turbo-stream.html`:

```html
<turbo-stream action="update" target="count"><template>51 tasks</template></turbo-stream>
```

Keep `format.html`. It serves whoever has no JavaScript, and makes the request test
simple. Turbo only asks for a stream in form submissions; a `GET` link needs
`data-turbo-stream`.

### Page refreshes: say that it changed

Streams have a cost: each action describes which parts of the screen change, and this
list goes out of date. With morphing, the server only announces a change, and each
browser asks for the page again and applies the differences:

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

For the tags to arrive, the layout needs `<%= yield :head %>` inside `<head>`. In the
test, a task created outside the browser appeared on the page, and the text being
typed in `draft` stayed there. `data-turbo-permanent` is what protects that field.

Everyone renders the page with their own session, so nobody receives HTML made for
another user. In exchange, one change with 500 people on the page causes 500 requests.

### Which one to choose

Start at the top and go down only when it is not enough:

1. **Drive**, with a normal redirect.
2. **Redirect with morphing**, if losing the scroll position is a nuisance.
3. **Frame**, if one piece has its own life, such as inline editing.
4. **Stream**, if one action changes distant pieces.
5. **Broadcast**, if other people need to see it without reloading.

## Trade-offs

- **The screen depends on the network.** Each interaction is a round trip to the
  server. For a drawing editor or offline use, a client-side application fits better.
- **Ids are a contract that nobody checks.** Renaming a `target` breaks the stream
  without an error on the server. Use `dom_id` and cover the main paths with a system
  test.
- **A broadcast needs infrastructure.** It uses Action Cable, and the `async` adapter
  only reaches the same process. In production, with a console or a job in another
  process, you need Solid Cable or Redis.
- **The stream name is signed, not authorized.** `turbo_stream_from` prevents making up
  a name, but whoever received it can keep listening. Only render it for those who may
  see the data, and use the record in the name, such as `turbo_stream_from @project`.

## Documentation Links

- [Turbo Drive, Turbo Handbook](https://turbo.hotwired.dev/handbook/drive) (doc)
- [Turbo Frames, Turbo Handbook](https://turbo.hotwired.dev/handbook/frames) (doc)
- [Turbo Streams, Turbo Handbook](https://turbo.hotwired.dev/handbook/streams) (doc)
- [Smooth page refreshes with morphing, Turbo Handbook](https://turbo.hotwired.dev/handbook/page_refreshes) (doc)
- [turbo-rails, README](https://github.com/hotwired/turbo-rails) (doc)
