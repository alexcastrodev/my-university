---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Rails comes with what it needs to go to production on a machine of your own: a Dockerfile,
Thruster in front of Puma, and Kamal to publish. This concept explains the role of each part
and measures the most important promise, which is changing the version without losing requests.
The proxy and Thruster were tested in containers, with kamal-proxy, Thruster 0.1.30 and Kamal
2.13.0. The complete `kamal deploy` over SSH was not part of the test.

## Use Cases

- Putting an application on a virtual machine without Kubernetes.
- Understanding what happens between `kamal deploy` and the new version online.
- Finding out why a deploy stops with "target failed to become healthy".
- Preparing a migration that does not break the old version.

## Deep Dive

### Who does what

```
browser > kamal-proxy > Thruster > Puma > Rails
          (host)        (inside the application container)
```

- **kamal-proxy**: one per machine. Receives ports 80 and 443, handles the certificate and
  chooses the container.
- **Thruster**: compresses, keeps a cache of public answers and delivers files.
- **Kamal**: runs on your computer or in the CI. Connects by SSH and commands Docker. Nothing of
  it stays running on the server.

### The configuration

```yaml
# config/deploy.yml
service: shop
image: ana/shop
servers:
  web:
    - 192.0.2.10
  job:
    hosts:
      - 192.0.2.11
    cmd: bin/jobs
proxy:
  ssl: true
  host: shop.example.com
registry:
  username: ana
  password:
    - KAMAL_REGISTRY_PASSWORD
env:
  clear:
    WEB_CONCURRENCY: 2
  secret:
    - RAILS_MASTER_KEY
volumes:
  - shop_storage:/rails/storage
asset_path: /rails/public/assets
builder:
  arch: amd64
```

`kamal config` validates this file without touching any server. The secret names listed there
are looked up in `.kamal/secrets`, which should read from a password manager or the environment,
never contain the values:

```bash
# .kamal/secrets
KAMAL_REGISTRY_PASSWORD=$KAMAL_REGISTRY_PASSWORD
RAILS_MASTER_KEY=$(cat config/master.key)
```

`kamal setup` prepares a new machine, installing Docker. After that, `kamal deploy` builds the
image, sends it to the registry, starts the new container next to the old one and asks the proxy
to change.

### The change, measured

The test had 8 clients asking without stopping, while the version changed. The new version took 3
seconds to start.

| Method | v1 answers | v2 answers | Errors |
| --- | --- | --- | --- |
| kamal-proxy | 376 | 384 | 0 |
| Stop the old one, start the new one | 128 | 184 | 712 refused connections |

The proxy asks `/up` once per second. While the new container does not answer with 200, the old
one continues to serve. Then new requests go to the new one, and the old one has up to 30 seconds
to finish what it started.

And if the new version is broken? In the test, `/up` always answered 500:

```
Error: target failed to become healthy within configured timeout (5s)
```

The command failed, and the 504 requests made during that time were all answered by the previous
version. That is why `/up` matters. The one in Rails says that the application **started**. Do not
put an external API there: a problem in another company would prevent you from publishing, even a
fix.

### Thruster, in numbers

A CSS file of 20,000 bytes, marked as public:

| Request | `X-Cache` | Bytes sent |
| --- | --- | --- |
| First, without compression | miss | 20,000 |
| With `Accept-Encoding: gzip` | hit | 100 |

(The file was repetitive, so the compression was much better than usual.) An answer with
`Cache-Control: private` was not stored: two requests, two `miss`. The cache respects the header,
so a wrong `public` on a page with user data is a leak.

### Two versions at the same time

During the change, the old and the new version use **the same database**. By default, the
Dockerfile entrypoint runs `db:prepare` when the server starts, before the change. So the old
code runs for some seconds with the new schema.

A migration that removes or renames a column breaks the old version. Do it in two deploys: first
the code stops using the column, then the migration removes it.

The same goes for assets. The page already open asks for `application-abc123.css`, which only
exists in the old version. `asset_path` keeps both sets available during the change.

### When something goes wrong

```bash
kamal app logs                          # logs of all the machines
kamal app exec -i "bin/rails console"   # console in production
kamal rollback <version>                # goes back to a container kept on the server
kamal audit                             # who published what
```

The rollback is fast because the previous containers stay on the machine, 5 by default. It changes
the code and **does not undo migrations**, which is one more reason to do them in steps.

## Trade-offs

- **The machine is yours, with everything.** System updates, firewall, backups and disk space are
  now your work. A managed platform charges for exactly that.
- **The database as an accessory has no safety net.** Kamal starts a PostgreSQL container, but
  does not make backups or failover. For data that matters, consider a managed service, and test a
  restore.
- **The automatic certificate needs one server.** With `ssl: true`, Let's Encrypt works when the
  application is deployed to one web server. With several, put a load balancer in front, and it
  handles the TLS.
- **It does not decide how many machines you need.** There is no automatic scaling or moving
  containers from a dead machine. When this becomes a frequent need, Kubernetes starts to pay for
  its complexity.

## Documentation Links

- [Kamal, configuration overview](https://kamal-deploy.org/docs/configuration/overview/) (doc)
- [Kamal, proxy](https://kamal-deploy.org/docs/configuration/proxy/) (doc)
- [Kamal, rollback](https://kamal-deploy.org/docs/commands/rollback/) (doc)
- [kamal-proxy, README](https://github.com/basecamp/kamal-proxy) (doc)
- [Thruster, README](https://github.com/basecamp/thruster) (doc)
