---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Active Storage connects files to records and keeps the bytes outside the database, on a disk
or in a service such as S3. It solves the common case well and leaves decisions that appear
later: who can open the link, what happens to the old file, and what a user can upload. This
concept shows each one with measurements. Tested on Rails 8.1.4.1, image_processing 2.3.1 and
ruby-vips 2.3.0, with the disk service.

## Use Cases

- A cover photo with a thumbnail.
- Sending large files without occupying a Puma thread.
- Private documents, such as invoices.
- Finding out why the storage bill only grows.

## Deep Dive

### Two tables and one service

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

The `tasks` table does not change. The blob is the description of the file (name, type, size,
checksum) and the attachment connects it to the record. So a list has the N+1 problem in
double. With 8 tasks, 17 queries became 5:

```ruby
Task.all.each { |task| task.cover.filename if task.cover.attached? }                 # 17 queries
Task.with_attached_cover.each { |task| task.cover.filename if task.cover.attached? } # 5 queries
```

### Variants: made once, when somebody asks

```erb
<%= image_tag task.cover.variant(:thumb) %>
```

The first request creates the image, and the next ones reuse it. With a photo of 3000 by 2000:

| | Time | Size |
| --- | --- | --- |
| Original | | 2,133,021 bytes |
| First `thumb` | 132.7 ms | 8,792 bytes |
| Following ones | 1.1 ms | 8,792 bytes |

A page with 30 new photos would do that work 30 times on the first visit. Add
`preprocessed: true` to the variant to create it in a job right after the upload.

A trap found while testing: with `image_processing` 2, the `ruby-vips` gem has to be in your
Gemfile. Without it, Rails only writes a warning in the log, and the variant fails with a
message that explains nothing, `undefined method 'new' for nil`.

```ruby
gem "image_processing", "~> 2.0"
gem "ruby-vips", "~> 2.3"
```

The machine also needs the `libvips` library.

### Validate, because nothing is validated

Active Storage accepts any file. In the test, a `q.exe` made the record valid. Write the
rules:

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

The type is not simply what the browser says. An HTML file sent as `photo.jpg`, with the type
`image/jpeg`, was stored as `text/html`, because Rails looks at the content. And when it was
served, it came as a download of `application/octet-stream`, so the script inside did not run
on your domain. Keep that list of safe types as it is.

With a direct upload this check changes, as shown below.

### The link does not ask who you are

`url_for(task.cover)` generates an address with a signed identifier. Nobody can guess another
one: an altered link returned 404. But **whoever has the link can open it**, without a login and
without an end date. The address redirects to the service with a URL that lasts 5 minutes, and
a new visit creates a new one.

For something private, use your own controller:

```ruby
class InvoicesController < ApplicationController
  def show
    invoice = Current.user.invoices.find(params[:id])
    redirect_to invoice.pdf.url(disposition: :attachment), allow_other_host: true
  end
end
```

And close the default routes, if everything is private, with
`config.active_storage.draw_routes = false`.

There are two ways to serve:

- **Redirect**, the default. Rails answers `302`, and the file comes from S3. Light for your
  server.
- **Proxy**. The bytes pass through Rails, with `Cache-Control: public, immutable`. It is made
  for a CDN in front. Without the CDN, each download occupies a thread.

### Direct upload

In a normal form, a file of 200 MB passes through your server before reaching S3. With
`direct_upload: true`, it does not:

```erb
<%= form.file_field :cover, direct_upload: true %>
```

What happens, step by step:

1. The JavaScript calculates the checksum and asks for permission: `POST
   /rails/active_storage/direct_uploads`.
2. Rails creates the blob and returns a `signed_id` and a temporary URL.
3. The browser sends the bytes to that URL.
4. The form is sent with the `signed_id`, not with the file.

The checksum is verified: with different bytes, the answer was `422`, and with the right ones,
`204`. In S3, you need to configure CORS to accept `PUT` from your domain.

Two cautions. That route accepts anyone, without a login, so limit it. And in step 2 the size
and the type are **declared** by the browser: the content is only examined later, when the
file is attached and analysed.

### What stays behind

```ruby
task.cover.attach(new_file) # the old one is deleted in a job (PurgeJob)
task.destroy                # files deleted in jobs
task.delete                 # nothing is deleted: the attachment and the file remain
```

`delete` and `delete_all` skip the callbacks, and direct uploads whose form was never sent also
leave files. Clean up with a recurring job:

```ruby
ActiveStorage::Blob.unattached.where(created_at: ..2.days.ago).find_each(&:purge_later)
```

One difference in `has_many_attached`: `attach` adds, and assigning **replaces**. A record with
two files, after `task.update(files: [third])`, had one. In an edit form, send the
`signed_id` of those that must stay.

## Trade-offs

- **Local disk only works with one server.** With two, half of the requests do not find the file.
  In a container, without a volume, the files disappear on the next deploy.
- **Processing images costs CPU and memory.** Doing it in the web process competes with the
  requests. A separate worker, or an external image service, isolates that.
- **Files from strangers are a risk.** Libraries that open images and PDFs have had serious
  flaws. Keep `libvips` updated, limit types and sizes, and use an antivirus if users
  exchange files.
- **Changing the service is not only configuration.** Each blob remembers where it was stored.
  To migrate, use the mirror service, copy the old ones and only then change.

## Documentation Links

- [Active Storage Overview, Rails Guides](https://guides.rubyonrails.org/active_storage_overview.html) (doc)
- [Configuring Rails Applications, Rails Guides](https://guides.rubyonrails.org/configuring.html) (doc)
- [File Upload Cheat Sheet, OWASP](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html) (doc)
