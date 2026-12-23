---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Each deploy restarts the workers. A job of one hour, interrupted at minute 50, starts again from the
beginning, and with several deploys a day it may never finish. Rails 8.1 brought continuations: a job
divided into steps, which keeps its position and continues from there. This concept shows the mechanism
with a worker really interrupted, and what it does not solve. Tested on Rails 8.1.4.1 with Solid Queue
1.7.2.

## Use Cases

- Importing a file with hundreds of thousands of lines.
- Filling a new column in a large table.
- A sequence of steps in which repeating the first ones is expensive.
- Allowing deploys at any time, without waiting for the jobs.

## Deep Dive

### A job with steps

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

A step that finished does not run again. Inside a step, the cursor says how far it got. `advance!
from: record.id` stores the following id, and `find_each(start:)` begins there.

What is outside the steps runs on each execution. Load data there, and do not put effects.

### The test: interrupting for real

Two jobs with 40 items, one of 0.1 s each, one common and one with continuation. In the middle, the
Solid Queue process received a `TERM`, as in a deploy, and then another process started:

| | Common job | With continuation |
| --- | --- | --- |
| Item where it was after the stop | 36 | 16 |
| Where it started again | 1 | 17 |
| Items processed in total | 76 | 40 |
| Repeated items | 36 | 0 |

The common job used the whole waiting period (2 seconds in the test) trying to finish, was cut, and
started from zero. The other noticed the stop at the next item and left right away, putting itself back
in the queue with the position:

```ruby
{ "continuation" => { "completed" => ["validate"], "current" => ["process", 17] },
  "resumptions" => 0 }
```

And `validate` ran only once.

### Where it can stop

The job is not interrupted at any point. It asks the queue "are you stopping?" at each checkpoint:
between steps, and on each `advance!`, `set!` or `checkpoint!`. Two consequences:

- The time between two checkpoints must be shorter than the queue's waiting period. In Solid Queue it
  is 5 seconds by default (`shutdown_timeout`).
- A step without a cursor that takes 10 minutes is not protected. Divide it, or accept that it starts
  again.

For a long step that cannot be divided, `isolated: true` makes it run in its own execution, with the
previous progress already saved:

```ruby
step :call_slow_service, isolated: true
```

### When there is an error

If the job advanced and then failed, it is resumed from the last position, instead of losing the
progress. If it fails again **without advancing**, the error goes up as in any job:

```
i0, i1, i2, i3 fails > resumes at i3 > fails again > RuntimeError
```

So a defective item does not cause an infinite loop, and also stops the rest. If one bad line should
not prevent the others, handle the error inside the loop and register the line.

There are limits you can configure:

```ruby
self.max_resumptions = 10
self.resume_options = { wait: 30.seconds }
```

### Repeating is still possible

The position is saved when the job **stops in an orderly way**. With a `kill -9`, a lack of memory or a
machine that turns off, the progress of that execution is lost, and the items run again from the last
saved point. Also, between processing an item and calling `advance!` there is a space in which the job
can fall.

So each item still needs to be idempotent, that is, running it twice must have the same effect as once:

```ruby
Contact.upsert_all(rows, unique_by: :email)
```

Continuation reduces repeated work. It does not guarantee "exactly once".

### Before 8.1, or as an alternative

Another way to have the same result is to divide the work: one job lists the batches and enqueues one
small job per batch. It gives parallelism, and each one fails alone. Continuation is better when the
order matters, or when thousands of small jobs would fill the queue.

## Trade-offs

- **The queue needs to collaborate.** The adapter has to say that it is stopping. Solid Queue does this;
  for others, check the version.
- **Changing the steps with jobs in the middle is a migration.** The names of the completed steps are in
  the queue. Renaming or reordering them during a deploy confuses a job that is coming back. Create a new
  class for a large change.
- **The cursor follows the order of the id.** `find_each(start:)` works because the ids grow. A list
  ordered by another column needs another cursor.
- **A checkpoint per item has a cost.** It is small, and in a loop of millions it appears. Process in
  batches of 500 and advance once per batch.

## Documentation Links

- [ActiveJob::Continuation, Rails API](https://api.rubyonrails.org/classes/ActiveJob/Continuation.html) (doc)
- [Active Job Basics, Rails Guides](https://guides.rubyonrails.org/active_job_basics.html) (doc)
- [Ruby on Rails 8.1 Release Notes, Rails Guides](https://guides.rubyonrails.org/8_1_release_notes.html) (doc)
- [Solid Queue, README](https://github.com/rails/solid_queue) (doc)
