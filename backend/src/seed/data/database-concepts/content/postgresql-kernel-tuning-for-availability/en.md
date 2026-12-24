---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Linux comes configured for general use. On a server only for the database, a few settings avoid sudden stops: the system killing PostgreSQL due to lack of memory, and pauses when writing everything to disk at once. This lesson shows which ones still make sense today, and which ones you can ignore.

## Use Cases

- Prepare a Linux machine for PostgreSQL.
- Understand why all the connections fell at the same time.
- Review an old configuration copied from the internet.

## Deep Dive

### What happens when Linux kills a process

When memory runs out, Linux chooses a process and kills it. I killed **one** connection with `kill -9`, and all the others fell:

```text
server process (PID 109) was terminated by signal 9: Killed
all server processes terminated; reinitializing
```

PostgreSQL does this on purpose, because the shared memory may have been damaged. My test returned in less than 0.1 second. A busy server needs to redo the changes since the last checkpoint, and it can take minutes.

### The settings

```ini
# /etc/sysctl.d/30-postgresql.conf
vm.swappiness = 1
vm.overcommit_memory = 2
vm.overcommit_ratio = 80
# 64 MB and 512 MB
vm.dirty_background_bytes = 67108864
vm.dirty_bytes = 536870912
# for shared_buffers = 4GB, see below
vm.nr_hugepages = 2200
```

Apply with `sysctl --system`.

| Setting | Why |
|---|---|
| `swappiness` | the default 60 can take the database's memory to disk |
| `overcommit_memory = 2` | Linux refuses the request, and only **that query** fails, instead of killing a process |
| `dirty_*_bytes` | the default is a percentage: with 256 GB, 10% is a wave of 25 GB going to the disk |

`overcommit_memory = 2` is only for a machine **dedicated** to the database. With other programs, they may fail to start. In a container, the memory limit is what is valid: leave room above `shared_buffers`.

### Huge pages

With a lot of memory, Linux spends time finding each piece of 4 kB. With pages of 2 MB, the list becomes much smaller. PostgreSQL itself says how many to reserve, with the server stopped:

```bash
postgres -D /data -C shared_memory_size_in_huge_pages
```

| `shared_buffers` | Pages of 2 MB |
|---|---|
| 128 MB | 72 |
| 4 GB | 2123 |
| 16 GB | 8408 |

Put the number, with a small margin, in `vm.nr_hugepages`. With `huge_pages = on`, PostgreSQL refuses to start if they are missing; with `try`, the default, it continues without them and tells nobody.

This is usually worth it from about 8 GB of `shared_buffers`.

### Transparent huge pages are something else

Linux also tries to join pages by itself, and this can cause pauses. The PostgreSQL documentation advises against it. See the current value, and change it to `madvise` or `never`:

```bash
cat /sys/kernel/mm/transparent_hugepage/enabled
# to persist: transparent_hugepage=madvise on the kernel line of the boot
```

### What to ignore in old guides

- **`kernel.sched_migration_cost_ns`:** it no longer exists in `sysctl` in recent kernels. In my 7.0 it does not appear.
- **`vm.zone_reclaim_mode = 0`:** it has been the default for more than ten years.
- **`kernel.shmmax` and `shmall`:** they have not been necessary since PostgreSQL 9.3.

## Trade-offs

- **Measure before and after.** Correcting a query is almost always worth more than any setting here.
- **In a managed service, you do not have access to this,** and do not need it.
- **Keep the file in the repository,** with the reason for each line. In two years, nobody will remember.

## Documentation Links

- Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3rd Edition (Packt, 2020) — Chapter 3, "Minimizing Downtime", recipe "Applying bonus kernel tweaks", p. 132-136 — doc
- [PostgreSQL Documentation — Resource Consumption (huge_pages parameter, THP discouraged)](https://www.postgresql.org/docs/current/runtime-config-resource.html) — doc
- [PostgreSQL Documentation — Managing Kernel Resources](https://www.postgresql.org/docs/current/kernel-resources.html) — doc
- [Linux Kernel Documentation — Transparent Hugepage Support](https://www.kernel.org/doc/html/latest/admin-guide/mm/transhuge.html) — doc
- [Red Hat Enterprise Linux 9 Documentation — Configuring Transparent Huge Pages](https://docs.redhat.com/en/documentation/red_hat_enterprise_linux/9/html/monitoring_and_managing_system_status_and_performance/configuring-huge-pages_monitoring-and-managing-system-status-and-performance) — doc
